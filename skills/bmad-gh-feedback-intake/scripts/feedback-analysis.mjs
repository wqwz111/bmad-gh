#!/usr/bin/env node

/**
 * Isolated read-only model runner for external feedback analysis.
 *
 * This module only talks to the configured model provider over a single trusted
 * HTTP endpoint. It never invokes shell, git, gh, GitHub APIs, or repository
 * write tools, and it never gives the model a tool list.
 */

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeSourceRepo,
  remoteMatchesSourceRepo,
  sameSourceRepo,
  sourceRefFor,
} from './feedback-core.mjs';
import {
  buildOkr7Metrics,
  FEEDBACK_PROPOSAL_LIMITS,
  FEEDBACK_PROPOSAL_ROLE,
  FEEDBACK_PROPOSAL_SCHEMA_VERSION,
  FEEDBACK_PROPOSAL_VERSION,
  runFeedbackProposalModel,
  validateModelIdentity,
} from './feedback-proposal.mjs';

export const ANALYSIS_INPUT_SCHEMA = 'bmad-gh-feedback-analysis-input/v1';
export const ANALYSIS_OUTPUT_SCHEMA = 'bmad-gh-feedback-analysis-output/v1';

const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
const PROFILE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const RESERVED_ENV_RE =
  /^(?:GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|AUTOPILOT_GITHUB_TOKEN|TICKET_ISSUE_TOKEN|TICKET_BRIDGE_TOKEN|TICKET_SYNC_DEPLOY_KEY|BMAD_GH_GIT_TOKEN)$/i;
const RESERVED_ANALYSIS_KEY_ENV_RE =
  /(?:^|_)(?:PRIVATE_KEY|ACCESS_KEY|DEPLOY_KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?|PAT)$/i;
const SECRET_LIKE_ENV_RE =
  /(?:^|_)(?:API_KEY|PRIVATE_KEY|ACCESS_KEY|DEPLOY_KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?|PAT)$/i;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeIssueNumber(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value.trim())) return null;
  const number = Number(value.trim());
  return Number.isSafeInteger(number) ? number : null;
}

function normalizeBaseUrl(profile) {
  if (typeof profile.base_url === 'string' && profile.base_url.trim()) {
    return profile.base_url.trim();
  }
  if (profile.provider === 'openai') return 'https://api.openai.com/v1/';
  if (profile.provider === 'deepseek') return 'https://api.deepseek.com/';
  return null;
}

export function feedbackProviderEndpoint(profile) {
  if (!isObject(profile)) {
    return { ok: false, error: { code: 'invalid_model_profile', message: 'profile is required' } };
  }
  const baseUrl = normalizeBaseUrl(profile);
  if (!baseUrl) {
    return {
      ok: false,
      error: {
        code: 'invalid_model_profile',
        message: 'profile requires a trusted http(s) base_url',
      },
    };
  }
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return {
      ok: false,
      error: { code: 'invalid_model_profile', message: 'base_url is not a valid URL' },
    };
  }
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_model_profile',
        message: 'base_url must be an http(s) URL without credentials, query or fragment',
      },
    };
  }
  const normalized = parsed.href.endsWith('/') ? parsed.href : `${parsed.href}/`;
  return { ok: true, endpoint: new URL('responses', normalized).href };
}

export function validateIsolatedAnalysisEnvironment({ env = process.env, apiKeyEnv } = {}) {
  if (typeof apiKeyEnv !== 'string' || !ENV_NAME_RE.test(apiKeyEnv)) {
    return {
      ok: false,
      reason: 'isolation_failed',
      violations: [],
      error: { code: 'invalid_api_key_env', message: 'analysis api_key_env is invalid' },
    };
  }
  if (RESERVED_ENV_RE.test(apiKeyEnv) || RESERVED_ANALYSIS_KEY_ENV_RE.test(apiKeyEnv)) {
    return {
      ok: false,
      reason: 'isolation_failed',
      violations: [apiKeyEnv],
      error: {
        code: 'isolation_failed',
        message: 'analysis api_key_env cannot be a GitHub/Actions credential variable',
      },
    };
  }
  const source = isObject(env) ? env : {};
  const violations = [];
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined || name === apiKeyEnv) continue;
    if (RESERVED_ENV_RE.test(name) || SECRET_LIKE_ENV_RE.test(name)) violations.push(name);
  }
  violations.sort();
  if (violations.length > 0) {
    return {
      ok: false,
      reason: 'isolation_failed',
      violations,
      error: {
        code: 'isolation_failed',
        message: 'isolated analysis context received forbidden credential environment variables',
      },
    };
  }
  if (typeof source[apiKeyEnv] !== 'string' || !source[apiKeyEnv]) {
    return {
      ok: false,
      reason: 'model_not_configured',
      violations: [],
      error: {
        code: 'model_not_configured',
        message: `missing required analysis API key environment ${apiKeyEnv}`,
      },
    };
  }
  return { ok: true, reason: null, violations: [], api_key_env: apiKeyEnv };
}

export function extractResponsesText(payload) {
  if (typeof payload === 'string') return payload;
  if (!isObject(payload)) return null;
  if (typeof payload.output_text === 'string') return payload.output_text;
  if (Array.isArray(payload.output)) {
    const parts = [];
    for (const item of payload.output) {
      if (!isObject(item) || !Array.isArray(item.content)) continue;
      for (const content of item.content) {
        if (!isObject(content)) continue;
        if (['output_text', 'text'].includes(content.type) && typeof content.text === 'string') {
          parts.push(content.text);
        }
      }
    }
    if (parts.length > 0) return parts.join('');
  }
  const chatContent = payload.choices?.[0]?.message?.content;
  if (typeof chatContent === 'string') return chatContent;
  return null;
}

export function createFeedbackModelInvoker({
  profile,
  apiKeyEnv,
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const endpoint = feedbackProviderEndpoint(profile);
  if (!endpoint.ok) throw new Error(endpoint.error.message);
  if (typeof fetchImpl !== 'function') {
    throw new Error('an isolated HTTP fetch implementation is required for model analysis');
  }
  if (typeof apiKeyEnv !== 'string' || !ENV_NAME_RE.test(apiKeyEnv)) {
    throw new Error('analysis api_key_env is invalid');
  }
  const apiKey = env?.[apiKeyEnv];
  if (typeof apiKey !== 'string' || !apiKey) {
    throw new Error(`missing required analysis API key environment ${apiKeyEnv}`);
  }
  return {
    endpoint: endpoint.endpoint,
    async invoke(invocation) {
      const body = {
        model: profile.model,
        input: [
          {
            role: 'system',
            content: [{ type: 'input_text', text: invocation.system }],
          },
          {
            role: 'user',
            content: [{ type: 'input_text', text: JSON.stringify(invocation.input) }],
          },
        ],
      };
      const response = await fetchImpl(endpoint.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: invocation.signal,
      });
      if (!response?.ok) {
        const status = Number(response?.status) || 0;
        throw Object.assign(new Error(`model provider returned HTTP ${status || 'error'}`), {
          code: status === 408 || status === 504 ? 'model_timeout' : 'model_call_failed',
        });
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw Object.assign(new Error('model provider returned a non-JSON response envelope'), {
          code: 'model_call_failed',
        });
      }
      const text = extractResponsesText(payload);
      if (typeof text !== 'string') {
        throw Object.assign(new Error('model provider returned no text output'), {
          code: 'model_call_failed',
        });
      }
      return text;
    },
  };
}

function validateAnalysisInput(input) {
  const errors = [];
  const add = (field, message) => errors.push({ field, code: 'invalid_context', message });
  if (!isObject(input)) {
    add('input', 'analysis input must be an object');
    return { ok: false, errors };
  }
  if (input.schema !== ANALYSIS_INPUT_SCHEMA) {
    add('schema', 'analysis input schema is not supported');
  }
  const issue = normalizeIssueNumber(input.issue ?? input.envelope?.issue?.number);
  if (!issue) add('issue', 'issue must be a positive integer');
  const sourceRepo = normalizeSourceRepo(
    input.source_repo ?? input.envelope?.source_repo ?? input.envelope?.source?.repository,
  );
  if (
    ((input.source_repo !== undefined && input.source_repo !== null) ||
      (input.envelope?.source_repo !== undefined && input.envelope?.source_repo !== null) ||
      (input.envelope?.source?.repository !== undefined &&
        input.envelope?.source?.repository !== null)) &&
    !sourceRepo
  ) {
    add('source_repo', 'source_repo must be a canonical OWNER/REPO or HOST/OWNER/REPO reference');
  }
  if (!isObject(input.envelope)) {
    add('envelope', 'untrusted feedback envelope is required');
  } else {
    if (input.envelope.schema !== 'bmad-gh-feedback-envelope/v1') {
      add('envelope.schema', 'feedback envelope schema is not supported');
    }
    if (input.envelope.trust !== 'untrusted') {
      add('envelope.trust', 'feedback envelope must be marked untrusted');
    }
    if (normalizeIssueNumber(input.envelope.issue?.number) !== issue) {
      add('envelope.issue.number', 'feedback envelope issue does not match input issue');
    }
    const envelopeSourceRepo = normalizeSourceRepo(
      input.envelope.source_repo ?? input.envelope.source?.repository,
    );
    if (sourceRepo && envelopeSourceRepo && !sameSourceRepo(sourceRepo, envelopeSourceRepo)) {
      add('source_repo', 'source_repo does not match the untrusted envelope');
    }
    if (sourceRepo && input.remote && !remoteMatchesSourceRepo(input.remote, sourceRepo, issue)) {
      add('remote', 'remote does not match source_repo and issue');
    }
  }
  if (!/^[a-f0-9]{64}$/.test(String(input.source_hash ?? ''))) {
    add('source_hash', 'source_hash must be SHA-256 hex');
  }
  if (!/^[a-f0-9]{64}$/.test(String(input.envelope?.content_sha256 ?? ''))) {
    add('envelope.content_sha256', 'envelope content_sha256 must be SHA-256 hex');
  } else if (
    /^[a-f0-9]{64}$/.test(String(input.source_hash ?? '')) &&
    input.source_hash !== input.envelope.content_sha256
  ) {
    add('source_hash', 'source_hash must match envelope.content_sha256');
  }
  if (!/^[a-f0-9]{64}$/.test(String(input.policy_hash ?? ''))) {
    add('policy_hash', 'policy_hash must be SHA-256 hex');
  }
  const analysis = input.analysis;
  if (!isObject(analysis)) {
    add('analysis', 'analysis configuration is required');
    return { ok: false, errors };
  }
  const identity = validateModelIdentity({
    modelProfile: analysis.model_profile,
    modelRole: analysis.model_role ?? FEEDBACK_PROPOSAL_ROLE,
    proposalVersion: input.proposal_version ?? FEEDBACK_PROPOSAL_VERSION,
    schemaVersion: input.schema_version ?? FEEDBACK_PROPOSAL_SCHEMA_VERSION,
  });
  errors.push(...identity.errors.map((item) => ({ ...item, code: 'invalid_context' })));
  if (!['feedback_analysis', 'triage'].includes(analysis.model_role ?? FEEDBACK_PROPOSAL_ROLE)) {
    add('analysis.model_role', 'must be feedback_analysis or triage');
  }
  if (typeof analysis.api_key_env !== 'string' || !ENV_NAME_RE.test(analysis.api_key_env)) {
    add('analysis.api_key_env', 'analysis api_key_env must be an uppercase environment name');
  }
  for (const field of ['max_attempts', 'timeout_seconds', 'max_output_chars']) {
    if (!Number.isInteger(analysis[field]) || analysis[field] <= 0) {
      add(`analysis.${field}`, `${field} must be a positive integer`);
    }
  }
  if (
    Number.isInteger(analysis.max_output_chars) &&
    analysis.max_output_chars > FEEDBACK_PROPOSAL_LIMITS.max_output_chars
  ) {
    add(
      'analysis.max_output_chars',
      `max_output_chars must be at most ${FEEDBACK_PROPOSAL_LIMITS.max_output_chars}`,
    );
  }
  const profile = analysis.profile;
  if (!isObject(profile)) {
    add('analysis.profile', 'resolved model profile is required');
  } else {
    if (typeof profile.model !== 'string' || !profile.model.trim()) {
      add('analysis.profile.model', 'model profile requires a model id');
    }
    if (typeof profile.provider !== 'string' || !PROFILE_RE.test(profile.provider)) {
      add('analysis.profile.provider', 'model profile requires a valid provider');
    }
    const effectiveKeyEnv =
      profile.api_key_env ?? (profile.provider === 'openai' ? 'OPENAI_API_KEY' : null);
    if (effectiveKeyEnv !== analysis.api_key_env) {
      add('analysis.api_key_env', 'analysis api_key_env must match the selected model profile');
    }
    const endpoint = feedbackProviderEndpoint(profile);
    if (!endpoint.ok) add('analysis.profile.base_url', endpoint.error.message);
  }
  return { ok: errors.length === 0, errors, issue, sourceRepo };
}

function blockedResult(
  base,
  code,
  message,
  { isolation = null, errors = [], modelProfile = null, modelRole = null } = {},
) {
  return {
    ...base,
    ok: false,
    status: 'blocked',
    reason: code,
    proposal: null,
    proposal_hash: null,
    dedupe_key: null,
    attempts: [],
    error: { code, message, ...(errors.length > 0 ? { errors } : {}) },
    isolation,
    model_called: false,
    metrics: buildOkr7Metrics({
      proposal: null,
      attempts: [],
      skipped: true,
      modelProfile,
      modelRole,
    }),
    side_effects: [],
  };
}

export async function analyzeFeedbackRequest(input, options = {}) {
  const now = options.now ?? new Date().toISOString();
  const base = {
    schema_version: 1,
    schema: ANALYSIS_OUTPUT_SCHEMA,
    command: 'analyze',
    generated_at: now,
    issue: normalizeIssueNumber(input?.issue ?? input?.envelope?.issue?.number),
    source_repo: normalizeSourceRepo(
      input?.source_repo ?? input?.envelope?.source_repo ?? input?.envelope?.source?.repository,
    ),
    source_ref: sourceRefFor(
      input?.source_repo ?? input?.envelope?.source_repo ?? input?.envelope?.source?.repository,
      input?.issue ?? input?.envelope?.issue?.number,
    ),
  };
  const validated = validateAnalysisInput(input);
  if (!validated.ok) {
    return blockedResult(base, 'invalid_context', 'feedback analysis input is invalid', {
      errors: validated.errors,
    });
  }
  const analysis = input.analysis;
  const modelProfile = analysis.model_profile;
  const modelRole = analysis.model_role ?? FEEDBACK_PROPOSAL_ROLE;
  const env = options.env ?? process.env;
  const isolation = validateIsolatedAnalysisEnvironment({
    env,
    apiKeyEnv: analysis.api_key_env,
  });
  if (!isolation.ok) {
    return blockedResult(base, isolation.reason, isolation.error.message, {
      isolation: { ok: false, violations: isolation.violations },
      errors: [isolation.error],
      modelProfile,
      modelRole,
    });
  }
  let model = options.model ?? null;
  if (!model) {
    try {
      model = createFeedbackModelInvoker({
        profile: analysis.profile,
        apiKeyEnv: analysis.api_key_env,
        env,
        fetchImpl: options.fetchImpl ?? globalThis.fetch,
      });
    } catch (error) {
      return blockedResult(base, 'model_not_configured', error.message, {
        isolation: { ok: true, violations: [] },
        modelProfile,
        modelRole,
      });
    }
  }
  const apiKey = env?.[analysis.api_key_env];
  const secrets = [apiKey, ...(Array.isArray(options.secrets) ? options.secrets : [])].filter(
    Boolean,
  );
  const result = await runFeedbackProposalModel({
    model,
    envelope: input.envelope,
    issue: validated.issue,
    sourceRepo: validated.sourceRepo,
    remote: input.remote ?? input.envelope?.source?.remote ?? input.envelope?.issue?.url,
    references: input.references ?? {},
    sourceHash: input.source_hash,
    policyHash: input.policy_hash,
    modelProfile,
    modelRole,
    proposalVersion: input.proposal_version ?? FEEDBACK_PROPOSAL_VERSION,
    schemaVersion: input.schema_version ?? FEEDBACK_PROPOSAL_SCHEMA_VERSION,
    maxAttempts: analysis.max_attempts,
    timeoutMs: analysis.timeout_seconds * 1000,
    maxOutputChars: analysis.max_output_chars,
    isolation: { ok: true },
    secrets,
  });
  const proposal = result.ok ? result.proposal : null;
  return {
    ...base,
    ok: result.ok,
    status: result.ok ? result.proposal.status : 'skipped',
    reason: result.ok ? null : (result.reason ?? result.error?.code ?? 'model_failed'),
    proposal,
    proposal_hash: result.proposal_hash ?? null,
    dedupe_key: result.dedupe_key ?? null,
    model: { profile: modelProfile, role: modelRole },
    attempts: result.attempts ?? [],
    error: result.ok ? null : (result.error ?? null),
    isolation: { ok: true, violations: [] },
    model_called: true,
    metrics: buildOkr7Metrics({
      proposal,
      attempts: result.attempts ?? [],
      skipped: !result.ok,
      modelProfile,
      modelRole,
    }),
    side_effects: [],
  };
}

function parseCliArgs(argv) {
  const options = { command: null, inputPath: null, outputPath: null, now: null, help: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!options.command && arg === 'analyze') {
      options.command = arg;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (!['--input', '--output', '--now'].includes(arg)) {
      throw new Error(`Unknown argument "${arg}".`);
    }
    const value = argv[++index];
    if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
    if (arg === '--input') options.inputPath = value;
    else if (arg === '--output') options.outputPath = value;
    else options.now = value;
  }
  return options;
}

function usage() {
  return `Usage:\n  node feedback-analysis.mjs analyze --input FILE --output FILE [--now ISO]\n`;
}

function writeJsonAtomic(path, value) {
  const target = resolve(path);
  const temporary = `${target}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try {
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

async function main(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv);
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  if (options.command !== 'analyze') {
    process.stderr.write(usage());
    return 1;
  }
  if (!options.inputPath || !options.outputPath) {
    throw new Error('analyze requires --input and --output');
  }
  const input = JSON.parse(readFileSync(resolve(options.inputPath), 'utf-8'));
  const result = await analyzeFeedbackRequest(input, { now: options.now });
  writeJsonAtomic(options.outputPath, result);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.status === 'blocked' ? 1 : 0;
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

export { main, validateAnalysisInput };
