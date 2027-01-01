#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const options = { issue: null, projectRoot: process.cwd(), policyPath: null };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--issue') {
      const value = argv[++index];
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new Error('--issue requires a positive integer');
      }
      options.issue = Number(value);
    } else if (arg === '--project-root') {
      const value = argv[++index];
      if (!value) throw new Error('--project-root requires a path');
      options.projectRoot = resolve(value);
    } else if (arg === '--policy') {
      const value = argv[++index];
      if (!value) throw new Error('--policy requires a path');
      options.policyPath = value;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        'Usage: node feedback-guard.mjs --issue <n> [--project-root <dir>] [--policy <file>]\n',
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument ${JSON.stringify(arg)}`);
    }
  }
  if (!options.issue) throw new Error('--issue is required');
  return options;
}

const SECRET_ENV_RE =
  /(?:^|_)(?:API_KEY|PRIVATE_KEY|ACCESS_KEY|DEPLOY_KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?|PAT)$/i;

function baseChildEnvironment() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (SECRET_ENV_RE.test(key)) delete env[key];
  }
  delete env.GH_REPO;
  delete env.GH_HOST;
  delete env.GITHUB_ACTIONS;
  return env;
}

function isGitHubEnterpriseServerHost(host) {
  const value = String(host || '')
    .trim()
    .toLowerCase();
  return Boolean(value) && value !== 'github.com' && !value.endsWith('.ghe.com');
}

function issueGhEnvironment({ sameRepo, host = '' }) {
  const env = baseChildEnvironment();
  const token = sameRepo
    ? String(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim()
    : String(process.env.TICKET_ISSUE_TOKEN || '').trim();
  if (!sameRepo && !token && String(process.env.GITHUB_ACTIONS || '').toLowerCase() === 'true') {
    throw new Error('TICKET_ISSUE_TOKEN is required for cross-repository feedback checks.');
  }
  if (host && host !== 'github.com') {
    env.GH_HOST = host;
    if (token && isGitHubEnterpriseServerHost(host)) env.GH_ENTERPRISE_TOKEN = token;
    else if (token) env.GH_TOKEN = token;
    return env;
  }
  if (token) env.GH_TOKEN = token;
  return env;
}

function runGh(args, projectRoot, env = process.env) {
  return execFileSync('gh', args, {
    cwd: projectRoot,
    encoding: 'utf-8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function codeGhEnvironment() {
  const env = baseChildEnvironment();
  const token = String(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  let host = '';
  try {
    const hostname = new URL(process.env.GITHUB_SERVER_URL || '').hostname.toLowerCase();
    if (hostname && hostname !== 'github.com') host = hostname;
  } catch {
    host = '';
  }
  if (host) {
    env.GH_HOST = host;
    if (token && isGitHubEnterpriseServerHost(host)) env.GH_ENTERPRISE_TOKEN = token;
    else if (token) env.GH_TOKEN = token;
  } else if (token) {
    env.GH_TOKEN = token;
  }
  return env;
}

function resolveCodeCheckout(projectRoot) {
  const data = JSON.parse(
    runGh(
      ['repo', 'view', '--json', 'owner,name,defaultBranchRef,url'],
      projectRoot,
      codeGhEnvironment(),
    ),
  );
  const owner = data.owner?.login ?? data.owner?.name;
  const name = data.name;
  let host = '';
  try {
    const hostname = data.url ? new URL(data.url).hostname.toLowerCase() : '';
    if (hostname && hostname !== 'github.com') host = hostname;
  } catch {
    host = '';
  }
  if (!owner || !name) throw new Error('GitHub code repository identity is unavailable.');
  return {
    repo: host ? `${host}/${owner}/${name}` : `${owner}/${name}`,
    host,
    owner,
    name,
    defaultBranch: data.defaultBranchRef?.name || 'main',
  };
}

async function loadSharedGithubCore() {
  for (const specifier of [
    '../../bmad-gh-github-ops/scripts/github-core.mjs',
    './github-core.mjs',
  ]) {
    try {
      return await import(specifier);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error('github-core.mjs was not found in the shared skill.');
}

function authorMetadata(projectRoot, ownerRepo, issue, ghEnv) {
  const login = String(issue?.author?.login ?? '').trim();
  if (!login) throw new Error('issue author login is unavailable');
  const issueNumber = Number(issue.number);
  const association = runGh(
    [
      'api',
      'graphql',
      ...(ownerRepo.host ? ['--hostname', ownerRepo.host] : []),
      '-f',
      `owner=${ownerRepo.owner}`,
      '-f',
      `repo=${ownerRepo.name}`,
      '-F',
      `num=${issueNumber}`,
      '-f',
      'query=query($owner: String!, $repo: String!, $num: Int!) { repository(owner: $owner, name: $repo) { issue(number: $num) { authorAssociation } } }',
      '--jq',
      '.data.repository.issue.authorAssociation',
    ],
    projectRoot,
    ghEnv,
  ).toUpperCase();
  const permission = runGh(
    [
      'api',
      ...(ownerRepo.host ? ['--hostname', ownerRepo.host] : []),
      `repos/${ownerRepo.owner}/${ownerRepo.name}/collaborators/${encodeURIComponent(login)}/permission`,
      '--jq',
      '.permission',
    ],
    projectRoot,
    ghEnv,
  ).toLowerCase();
  if (
    !association ||
    !permission ||
    !['admin', 'maintain', 'write', 'triage', 'read', 'none'].includes(permission)
  ) {
    throw new Error('author metadata is unavailable');
  }
  return {
    author_login: login,
    author_association: association,
    author_permission: permission,
  };
}

async function evaluateGuard({ projectRoot, policyPath, issue }) {
  const resolvedPolicy = policyPath
    ? isAbsolute(policyPath)
      ? policyPath
      : resolve(projectRoot, policyPath)
    : (() => {
        const canonical = join(projectRoot, '_bmad/custom/gh-intake.toml');
        const legacy = join(projectRoot, '_bmad/custom/gh-autopilot.toml');
        return existsSync(canonical) ? canonical : legacy;
      })();
  if (!existsSync(resolvedPolicy)) {
    if (policyPath) return { ok: false, blocked: true, issue, reason: 'policy_missing' };
    return { ok: true, blocked: false, issue, reason: null };
  }
  let sharedModules;
  try {
    sharedModules = {
      ...(await import('../../bmad-gh-autopilot/scripts/autopilot.mjs')),
      ...(await import('../../bmad-gh-feedback-intake/scripts/feedback-core.mjs')),
      ...(await import('../../bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs')),
    };
  } catch {
    return { ok: false, blocked: true, issue, reason: 'feedback_guard_unavailable' };
  }
  let sharedGithub;
  try {
    sharedGithub = await loadSharedGithubCore();
  } catch {
    return { ok: false, blocked: true, issue, reason: 'feedback_guard_unavailable' };
  }
  let policy;
  try {
    policy = sharedModules.loadPolicy(resolvedPolicy, { projectRoot }).policy;
  } catch {
    return { ok: false, blocked: true, issue, reason: 'policy_invalid' };
  }
  const externalFeedback = policy.external_feedback;
  if (!externalFeedback?.enabled) {
    return { ok: true, blocked: false, issue, reason: null };
  }

  let boundary;
  try {
    const config = sharedGithub.readStoreConfig(projectRoot, {
      env: baseChildEnvironment(),
    });
    const checkout = resolveCodeCheckout(projectRoot);
    boundary = sharedGithub.resolveRepositoryBoundary(projectRoot, config, {
      cwd: projectRoot,
      checkout,
    });
  } catch {
    return { ok: false, blocked: true, issue, reason: 'source_metadata_unavailable' };
  }
  const ownerRepo = sharedGithub.parseRepo(boundary.issueRepo);
  if (!ownerRepo) {
    return { ok: false, blocked: true, issue, reason: 'source_metadata_unavailable' };
  }
  let ghEnv;
  try {
    ghEnv = issueGhEnvironment({
      sameRepo: boundary.sameRepo,
      host: ownerRepo.host || '',
    });
  } catch {
    return { ok: false, blocked: true, issue, reason: 'issue_token_missing' };
  }
  const issueArgs = [
    'issue',
    'view',
    String(issue),
    '--json',
    'number,body,labels,comments,author,url',
    '-R',
    boundary.issueRepo,
  ];
  const issueData = JSON.parse(runGh(issueArgs, projectRoot, ghEnv));
  if (!Array.isArray(issueData?.comments)) throw new Error('issue comments are unavailable');
  const viewer = (() => {
    try {
      return (
        runGh(
          [
            'api',
            'user',
            ...(ownerRepo.host ? ['--hostname', ownerRepo.host] : []),
            '--jq',
            '.login',
          ],
          projectRoot,
          ghEnv,
        ).trim() || null
      );
    } catch {
      return null;
    }
  })();
  const markers = sharedModules
    .readAutopilotMarkers(issueData.comments, {
      commandUsers: policy.consume.command_users,
      trustedLogins: viewer ? [viewer] : [],
    })
    .feedback.filter((marker) => marker?.external !== false);
  if (
    markers.some(
      (marker) =>
        !sharedModules.feedbackMarkerSourceMatches(marker, {
          issue: issueData,
          issueNumber: issue,
          issueRepo: boundary.issueRepo,
        }),
    )
  ) {
    return { ok: false, blocked: true, issue, reason: 'source_repo_mismatch' };
  }
  if (
    sharedModules
      .parseFeedbackAcceptanceMarkers(issueData.comments, {
        policy,
        issue: issueData,
        issueRepo: boundary.issueRepo,
        remote: issueData.url ?? null,
        viewerLogin: viewer,
        trustedLogins: viewer ? [viewer] : [],
      })
      .ignored.some((item) => item.reason === 'source_repo_mismatch')
  ) {
    return { ok: false, blocked: true, issue, reason: 'source_repo_mismatch' };
  }
  if (markers.some((marker) => marker?.accepted === true)) {
    return { ok: true, blocked: false, issue, reason: null };
  }
  if (
    markers.some((marker) => marker?.accepted !== true) ||
    sharedModules.feedbackLabelsOn(issueData, externalFeedback.status_labels).length > 0
  ) {
    return {
      ok: false,
      blocked: true,
      issue,
      reason: 'unaccepted_external_feedback',
    };
  }
  const form = sharedModules.parseIssueForm(issueData.body, externalFeedback.templates);
  if (!form) return { ok: true, blocked: false, issue, reason: null };
  const metadata = authorMetadata(projectRoot, ownerRepo, issueData, ghEnv);
  const author = sharedModules.assessFeedbackAuthor({
    association: metadata.author_association,
    permission: metadata.author_permission,
    policy: externalFeedback,
  });
  if (author.error || author.external) {
    return {
      ok: false,
      blocked: true,
      issue,
      reason: author.error ? 'source_metadata_unavailable' : 'unaccepted_external_feedback',
    };
  }
  return { ok: true, blocked: false, issue, reason: null };
}

async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, blocked: true, issue: null, reason: 'invalid_arguments', detail: error.message })}\n`,
    );
    return 2;
  }
  try {
    const result = await evaluateGuard(options);
    process.stdout.write(`${JSON.stringify({ schema_version: 1, ...result })}\n`);
    return result.blocked ? 2 : 0;
  } catch {
    process.stdout.write(
      `${JSON.stringify({
        schema_version: 1,
        ok: false,
        blocked: true,
        issue: options.issue,
        reason: 'github_query_failed',
      })}\n`,
    );
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => {
    process.exitCode = code;
  });
}

export { evaluateGuard, main, parseArgs };
