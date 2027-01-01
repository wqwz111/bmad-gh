#!/usr/bin/env node

/**
 * Deterministic collection and writeback around the isolated triage model job.
 * Collect sanitizes untrusted issue content; writeback validates schema, hash,
 * source repository and policy freshness before appending one proposal comment.
 * Neither mode classifies with keyword rules or mutates labels/tickets directly.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

async function loadFirst(candidates, name) {
  for (const specifier of candidates) {
    try {
      return await import(specifier);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(`${name} was not found beside triage-pipeline.mjs or in the shared skills.`);
}

const autopilot = await loadFirst(
  ['./bmad-gh-autopilot.mjs', '../../bmad-gh-autopilot/scripts/autopilot.mjs'],
  'bmad-gh-autopilot.mjs',
);
const feedbackCore = await loadFirst(
  ['./feedback-core.mjs', '../../bmad-gh-feedback-intake/scripts/feedback-core.mjs'],
  'feedback-core.mjs',
);
const feedbackProposal = await loadFirst(
  ['./feedback-proposal.mjs', '../../bmad-gh-feedback-intake/scripts/feedback-proposal.mjs'],
  'feedback-proposal.mjs',
);
const githubCore = await loadFirst(
  ['./github-core.mjs', '../../bmad-gh-github-ops/scripts/github-core.mjs'],
  'github-core.mjs',
);

const ANALYSIS_INPUT_SCHEMA = 'bmad-gh-feedback-analysis-input/v1';
const TRIAGE_ROLE = 'triage';
const TRIAGE_ANALYSIS = Object.freeze({
  max_attempts: 2,
  timeout_seconds: 60,
  max_output_chars: 64000,
});
const SECRET_ENV_RE = /(?:^|_)(?:TOKEN|API_KEY|SECRET|PASSWORD|DEPLOY_KEY)$/i;

function secretValuesFromEnvironment(env = process.env) {
  return Object.entries(env)
    .filter(
      ([name, value]) => typeof value === 'string' && value.length >= 4 && SECRET_ENV_RE.test(name),
    )
    .map(([, value]) => value)
    .filter((value, index, values) => values.indexOf(value) === index);
}

function intakeCanWrite(policy) {
  if (policy?.enabled === false) return false;
  const mode = policy?.intake?.mode ?? policy?.mode ?? 'observe';
  return ['assist', 'auto'].includes(mode);
}

function readJson(path) {
  return JSON.parse(readFileSync(resolve(path), 'utf-8'));
}

function writeJsonAtomic(path, value) {
  const target = resolve(path);
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try {
    renameSync(temp, target);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function parseRepoIdentity(value) {
  return githubCore.parseRepo(String(value ?? '').trim());
}

function sameRepo(left, right) {
  return githubCore.sameResolvedRepo(left, right, { defaultHost: 'github.com' });
}

function issueRepoFor(projectRoot, report, liveIssue = null) {
  const store = githubCore.readStoreConfig(projectRoot);
  const configured =
    report?.issue_repo ||
    store.repo ||
    process.env.GITHUB_REPOSITORY ||
    liveIssue?.source_repo ||
    '';
  return String(configured).trim();
}

function issueGhEnvironment({ issueRepo, codeRepo, crossRepo, host = '' }) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (
      /(?:^|_)(?:TOKEN|API_KEY|SECRET|PASSWORD|DEPLOY_KEY)$/i.test(name) ||
      name.startsWith('ACTIONS_')
    ) {
      delete env[name];
    }
  }
  env.GH_PROMPT_DISABLED = '1';
  if (!crossRepo && sameRepo(issueRepo, codeRepo)) {
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
    if (token) env.GH_TOKEN = token;
    return { ok: Boolean(token), env, tokenSource: 'code' };
  }
  const token = String(process.env.TICKET_ISSUE_TOKEN ?? '').trim();
  if (!token) return { ok: false, env, tokenSource: 'issue' };
  const normalizedHost = String(host ?? '')
    .trim()
    .toLowerCase();
  if (normalizedHost && normalizedHost !== 'github.com' && !normalizedHost.endsWith('.ghe.com')) {
    env.GH_ENTERPRISE_TOKEN = token;
    env.GH_HOST = normalizedHost;
  } else {
    env.GH_TOKEN = token;
  }
  return { ok: true, env, tokenSource: 'issue' };
}

function runGh(args, env) {
  const result = spawnSync('gh', args, {
    encoding: 'utf-8',
    env,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(String(result.stderr || result.stdout || `gh exited ${result.status}`).trim());
  }
  return result.stdout;
}

function fetchIssue({ number, issueRepo, codeRepo }) {
  const parsed = parseRepoIdentity(issueRepo);
  if (!parsed) throw new Error(`invalid issue repository ${issueRepo}`);
  const crossRepo = !sameRepo(issueRepo, codeRepo);
  const auth = issueGhEnvironment({
    issueRepo,
    codeRepo,
    crossRepo,
    host: parsed.host || '',
  });
  if (!auth.ok) {
    throw new Error('issue repository token is unavailable for triage read/write');
  }
  const args = [
    'issue',
    'view',
    String(number),
    ...(crossRepo ? ['-R', githubCore.repoReference(issueRepo)] : []),
    '--json',
    'number,title,body,state,stateReason,labels,assignees,author,createdAt,updatedAt,url,milestone,comments',
  ];
  const issue = JSON.parse(runGh(args, auth.env));
  issue.source_repo = githubCore.canonicalRepo(issueRepo);
  return { issue, auth };
}

function currentStorePolicy(projectRoot, policyPath) {
  const loaded = autopilot.loadPolicy(policyPath, { projectRoot });
  return loaded;
}

function analysisConfig(policy) {
  const triage = policy?.intake?.triage ?? {};
  const profileName =
    triage.selected_profile ?? triage.model_profile ?? policy?.models?.roles?.triage ?? null;
  const profile = profileName ? policy?.models?.profiles?.[profileName] : null;
  const apiKeyEnv =
    profile?.api_key_env ?? (profile?.provider === 'openai' ? 'OPENAI_API_KEY' : null);
  return {
    ok: Boolean(profileName && profile && apiKeyEnv && triage.mode !== 'off'),
    modelProfile: profileName,
    profile,
    apiKeyEnv,
  };
}

function officialDeepSeekBaseUrl(value) {
  const raw =
    typeof value === 'string' && value.trim() ? value.trim() : 'https://api.deepseek.com/';
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(/\/+$/, '');
    return (
      url.protocol === 'https:' &&
      url.hostname.toLowerCase() === 'api.deepseek.com' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (path === '' || path === '/v1')
    );
  } catch {
    return false;
  }
}

function deepseekSecretFallbackAllowed(config) {
  return Boolean(
    config?.ok &&
      config.apiKeyEnv === 'TRIAGE_API_KEY' &&
      config.profile?.provider === 'deepseek' &&
      officialDeepSeekBaseUrl(config.profile.base_url),
  );
}

function sanitizedPolicy(policy) {
  return {
    max_body_chars: policy?.external_feedback?.max_body_chars ?? 12000,
    max_comments: policy?.external_feedback?.max_comments ?? 50,
    templates: policy?.external_feedback?.templates ?? [],
  };
}

function buildAnalysisInput({ issue, issueRepo, policy, policyHash, now, secrets = [] }) {
  const config = analysisConfig(policy);
  if (!config.ok) return { ok: false, reason: 'triage_profile_unavailable' };
  const envelope = feedbackCore.buildUntrustedFeedbackEnvelope({
    issue,
    comments: issue.comments ?? [],
    policy: sanitizedPolicy(policy),
    sourceRepo: issueRepo,
    remote: issue.url ?? null,
    now,
    secrets,
  });
  return {
    ok: true,
    input: {
      schema: ANALYSIS_INPUT_SCHEMA,
      kind: 'triage',
      issue: Number(issue.number),
      source_repo: issueRepo,
      remote: issue.url ?? null,
      source_hash: envelope.content_sha256,
      policy_hash: policyHash,
      proposal_version: feedbackProposal.FEEDBACK_PROPOSAL_VERSION,
      schema_version: feedbackProposal.FEEDBACK_PROPOSAL_SCHEMA_VERSION,
      envelope,
      references: { issues: [], tickets: [], covers: [] },
      analysis: {
        model_profile: config.modelProfile,
        model_role: TRIAGE_ROLE,
        api_key_env: config.apiKeyEnv,
        profile: {
          provider: config.profile.provider,
          model: config.profile.model,
          ...(config.profile.base_url ? { base_url: config.profile.base_url } : {}),
          ...(config.profile.reasoning_effort
            ? { reasoning_effort: config.profile.reasoning_effort }
            : {}),
          ...(config.profile.wire_api ? { wire_api: config.profile.wire_api } : {}),
          api_key_env: config.apiKeyEnv,
        },
        ...TRIAGE_ANALYSIS,
      },
    },
  };
}

function collectTriageInputs({ projectRoot, policyPath, planReportPath, outputDir, now }) {
  const loaded = currentStorePolicy(projectRoot, policyPath);
  const report = readJson(planReportPath);
  const issueRepo = issueRepoFor(projectRoot, report);
  const codeRepo = report?.code_repo || process.env.GITHUB_REPOSITORY || issueRepo;
  const policyHash = autopilot.computePolicyHash(loaded.policy);
  const deepseekFallback = deepseekSecretFallbackAllowed(analysisConfig(loaded.policy));
  if (
    !loaded.policy.intake.triage.mode ||
    loaded.policy.intake.triage.mode === 'off' ||
    !intakeCanWrite(loaded.policy)
  ) {
    const reason =
      loaded.policy.intake.triage.mode === 'off' ? 'triage_disabled' : 'intake_mode_observe';
    const manifest = {
      schema_version: 1,
      generated_at: now,
      issue_repo: issueRepo,
      code_repo: codeRepo,
      policy_hash: policyHash,
      deepseek_api_key_fallback: false,
      requests: [],
      skipped: [],
      reason,
    };
    writeJsonAtomic(join(outputDir, 'manifest.json'), manifest);
    return { ok: true, manifest, output_dir: outputDir, reason };
  }
  const candidates = Array.isArray(report?.intake_triage?.analysis_candidates)
    ? report.intake_triage.analysis_candidates
    : [];
  const secrets = secretValuesFromEnvironment(process.env);
  const requests = [];
  for (const candidate of candidates) {
    const number = Number(candidate?.issue);
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    let fetched;
    try {
      fetched = fetchIssue({ number, issueRepo, codeRepo });
    } catch (error) {
      requests.push({ issue: number, skipped: 'issue_fetch_failed', reason: error.message });
      continue;
    }
    if (String(fetched.issue.state ?? '').toUpperCase() !== 'OPEN') {
      requests.push({ issue: number, skipped: 'issue_closed' });
      continue;
    }
    const built = buildAnalysisInput({
      issue: fetched.issue,
      issueRepo,
      policy: loaded.policy,
      policyHash,
      now,
      secrets,
    });
    if (!built.ok) {
      requests.push({ issue: number, skipped: built.reason });
      continue;
    }
    const inputFile = join(outputDir, 'issues', `${number}.json`);
    writeJsonAtomic(inputFile, built.input);
    requests.push({
      issue: number,
      input_file: inputFile,
      source_hash: built.input.source_hash,
    });
  }
  const manifest = {
    schema_version: 1,
    generated_at: now,
    issue_repo: issueRepo,
    code_repo: codeRepo,
    policy_hash: policyHash,
    deepseek_api_key_fallback: deepseekFallback,
    requests: requests.filter((item) => !item.skipped),
    skipped: requests.filter((item) => item.skipped),
  };
  writeJsonAtomic(join(outputDir, 'manifest.json'), manifest);
  return { ok: true, manifest, output_dir: outputDir };
}

function writebackTriageProposal({ projectRoot, policyPath, proposalPath, now }) {
  const base = {
    schema_version: 1,
    command: 'triage-writeback',
    generated_at: now,
    applied: false,
    no_side_effects: true,
    status: 'skipped',
    reason: null,
    issue: null,
    proposal_hash: null,
    result: null,
  };
  const loaded = currentStorePolicy(projectRoot, policyPath);
  const analysis = readJson(proposalPath);
  const proposal = analysis?.proposal;
  if (!loaded.policy.intake.triage.mode || loaded.policy.intake.triage.mode === 'off') {
    return { ...base, reason: 'triage_disabled', result: analysis };
  }
  if (!intakeCanWrite(loaded.policy)) {
    return { ...base, reason: 'intake_mode_observe', result: analysis };
  }
  if (!analysis?.ok || !proposal) {
    return { ...base, reason: analysis?.reason ?? 'model_failed', result: analysis };
  }
  if (proposal.model_role !== TRIAGE_ROLE) {
    return { ...base, reason: 'invalid_model_role', proposal_hash: proposal.proposal_hash ?? null };
  }
  const validation = feedbackProposal.validateFeedbackProposal(proposal, { requireHash: true });
  if (!validation.ok) {
    return {
      ...base,
      reason: 'proposal_invalid',
      proposal_hash: proposal.proposal_hash ?? null,
      errors: validation.errors,
    };
  }
  const issueNumber = Number(proposal.issue);
  const configuredIssueRepo = issueRepoFor(projectRoot, null, null);
  const issueRepo = issueRepoFor(projectRoot, null, { source_repo: proposal.source_repo });
  if (
    configuredIssueRepo &&
    proposal.source_repo &&
    !sameRepo(configuredIssueRepo, proposal.source_repo)
  ) {
    return { ...base, issue: issueNumber, reason: 'source_repo_mismatch' };
  }
  const codeRepo = process.env.GITHUB_REPOSITORY || issueRepo;
  const policyHash = autopilot.computePolicyHash(loaded.policy);
  if (proposal.policy_hash !== policyHash) {
    return { ...base, issue: issueNumber, reason: 'policy_changed' };
  }
  let fetched;
  try {
    fetched = fetchIssue({ number: issueNumber, issueRepo, codeRepo });
  } catch (error) {
    return { ...base, issue: issueNumber, reason: 'issue_unavailable', message: error.message };
  }
  const issue = fetched.issue;
  if (String(issue.state ?? '').toUpperCase() !== 'OPEN') {
    return { ...base, issue: issueNumber, reason: 'issue_closed' };
  }
  const secrets = secretValuesFromEnvironment(process.env);
  const envelope = feedbackCore.buildUntrustedFeedbackEnvelope({
    issue,
    comments: issue.comments ?? [],
    policy: sanitizedPolicy(loaded.policy),
    sourceRepo: issueRepo,
    remote: issue.url ?? null,
    now,
    secrets,
  });
  if (envelope.content_sha256 !== proposal.source_hash) {
    return { ...base, issue: issueNumber, reason: 'source_changed' };
  }
  let body;
  try {
    body = feedbackProposal.renderFeedbackProposalComment(proposal);
  } catch (error) {
    return { ...base, issue: issueNumber, reason: 'render_failed', message: error.message };
  }
  const crossRepo = !sameRepo(issueRepo, codeRepo);
  const result = spawnSync(
    'gh',
    [
      'issue',
      'comment',
      String(issueNumber),
      ...(crossRepo ? ['-R', issueRepo] : []),
      '--body-file',
      '-',
    ],
    {
      encoding: 'utf-8',
      env: fetched.auth.env,
      input: body,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  if (result.status !== 0) {
    return {
      ...base,
      issue: issueNumber,
      reason: 'comment_failed',
      message: String(result.stderr || result.stdout || 'gh issue comment failed').trim(),
    };
  }
  return {
    ...base,
    applied: true,
    no_side_effects: false,
    status: 'written',
    issue: issueNumber,
    proposal_hash: proposal.proposal_hash,
    classification: proposal.classification,
    source_hash: proposal.source_hash,
  };
}

function parseArgs(argv) {
  const options = {
    command: null,
    policyPath: '_bmad/custom/gh-intake.toml',
    projectRoot: process.cwd(),
    planReport: null,
    proposal: null,
    output: null,
    outputDir: null,
    now: new Date().toISOString(),
    help: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!options.command && ['collect', 'writeback'].includes(arg)) {
      options.command = arg;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const value = argv[++index];
    if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
    if (arg === '--policy') options.policyPath = value;
    else if (arg === '--project-root') options.projectRoot = value;
    else if (arg === '--plan-report') options.planReport = value;
    else if (arg === '--proposal') options.proposal = value;
    else if (arg === '--output') options.output = value;
    else if (arg === '--output-dir') options.outputDir = value;
    else if (arg === '--now') options.now = value;
    else throw new Error(`Unknown argument "${arg}".`);
  }
  return options;
}

function usage() {
  return [
    'Usage:',
    '  node triage-pipeline.mjs collect --policy FILE --plan-report FILE --output-dir DIR [--now ISO]',
    '  node triage-pipeline.mjs writeback --policy FILE --proposal FILE --output FILE [--now ISO]',
    '',
  ].join('\n');
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  const projectRoot = resolve(options.projectRoot);
  const policyPath = isAbsolute(options.policyPath)
    ? options.policyPath
    : resolve(projectRoot, options.policyPath);
  if (options.command === 'collect') {
    if (!options.planReport || !options.outputDir) {
      throw new Error('collect requires --plan-report and --output-dir');
    }
    const result = collectTriageInputs({
      projectRoot,
      policyPath,
      planReportPath: options.planReport,
      outputDir: resolve(options.outputDir),
      now: options.now,
    });
    writeJsonAtomic(join(options.outputDir, 'collection-result.json'), result);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }
  if (options.command === 'writeback') {
    if (!options.proposal || !options.output) {
      throw new Error('writeback requires --proposal and --output');
    }
    const result = writebackTriageProposal({
      projectRoot,
      policyPath,
      proposalPath: options.proposal,
      outputPath: options.output,
      now: options.now,
    });
    writeJsonAtomic(options.output, result);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }
  process.stderr.write(usage());
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(`Error: ${error.message}\n`);
      process.exitCode = 1;
    });
}

export {
  buildAnalysisInput,
  collectTriageInputs,
  issueGhEnvironment,
  issueRepoFor,
  writebackTriageProposal,
};
