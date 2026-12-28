#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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

function runGh(args, projectRoot) {
  return execFileSync('gh', args, {
    cwd: projectRoot,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function parseStoreRepo(projectRoot, parseToml) {
  const path = join(projectRoot, '_bmad/custom/ticketing-store-config.toml');
  if (!existsSync(path)) return null;
  try {
    const raw = parseToml(readFileSync(path, 'utf-8'));
    const repo = String(raw?.tickets?.repo ?? '').trim();
    return repo || null;
  } catch {
    return null;
  }
}

function repoParts(repo) {
  if (!repo) return null;
  const parts = repo.split('/').filter(Boolean);
  if (parts.length === 2) return { host: '', owner: parts[0], name: parts[1] };
  if (parts.length === 3) return { host: parts[0], owner: parts[1], name: parts[2] };
  return null;
}

function issueOwnerRepo(projectRoot, storeRepo) {
  if (storeRepo) return repoParts(storeRepo);
  const raw = JSON.parse(runGh(['repo', 'view', '--json', 'owner,name'], projectRoot));
  const owner = raw?.owner?.login ?? raw?.owner?.name;
  if (!owner || !raw?.name) throw new Error('repository identity is unavailable');
  return { host: '', owner, name: raw.name };
}

function authorMetadata(projectRoot, ownerRepo, issue) {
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
    : join(projectRoot, '_bmad/custom/gh-autopilot.toml');
  if (!existsSync(resolvedPolicy)) {
    if (policyPath) return { ok: false, blocked: true, issue, reason: 'policy_missing' };
    return { ok: true, blocked: false, issue, reason: null };
  }
  let sharedModules;
  try {
    sharedModules = {
      ...(await import('../../bmad-gh-autopilot/scripts/autopilot.mjs')),
      ...(await import('../../bmad-gh-feedback-intake/scripts/feedback-core.mjs')),
    };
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

  const storeRepo = parseStoreRepo(projectRoot, sharedModules.parseToml);
  const issueArgs = [
    'issue',
    'view',
    String(issue),
    '--json',
    'number,body,labels,comments,author',
  ];
  if (storeRepo) issueArgs.push('-R', storeRepo);
  const issueData = JSON.parse(runGh(issueArgs, projectRoot));
  if (!Array.isArray(issueData?.comments)) throw new Error('issue comments are unavailable');
  const viewer = (() => {
    try {
      return runGh(['api', 'user', '--jq', '.login'], projectRoot).trim() || null;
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
  const ownerRepo = issueOwnerRepo(projectRoot, storeRepo);
  if (!ownerRepo) throw new Error('repository identity is unavailable');
  const metadata = authorMetadata(projectRoot, ownerRepo, issueData);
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
