#!/usr/bin/env node

/**
 * Read-only collection, manual host-model preparation and deterministic
 * external-feedback writeback. This process never calls a model; model output
 * enters only through validated proposal artifacts.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANALYSIS_INPUT_SCHEMA } from './feedback-analysis.mjs';
import * as feedbackCore from './feedback-core.mjs';
import * as feedbackProposal from './feedback-proposal.mjs';

export const COLLECT_MANIFEST_SCHEMA = 'bmad-gh-feedback-analysis-manifest/v1';
export const MANUAL_PROPOSAL_SCHEMA = 'bmad-gh-feedback-proposal-build/v1';
export const WRITEBACK_RESULT_SCHEMA = 'bmad-gh-feedback-writeback-result/v1';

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

async function loadSharedGithubCore() {
  for (const load of [
    () => import('./github-core.mjs'),
    () => import('../../bmad-gh-github-ops/scripts/github-core.mjs'),
  ]) {
    try {
      return await load();
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
    'github-core.mjs was not found beside feedback-pipeline.mjs or in the shared skill.',
  );
}

async function loadAutopilot() {
  for (const load of [
    () => import('./bmad-gh-autopilot.mjs'),
    () => import('../../bmad-gh-autopilot/scripts/autopilot.mjs'),
  ]) {
    try {
      return await load();
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
    'bmad-gh-autopilot.mjs was not found beside feedback-pipeline.mjs or in the autopilot skill.',
  );
}

const sharedGithub = await loadSharedGithubCore();
const autopilot = await loadAutopilot();

function safeCall(fn, fallback = null) {
  if (typeof fn !== 'function') return fallback;
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function providerProfile(profile) {
  if (!isObject(profile)) return null;
  return {
    provider: profile.provider,
    model: profile.model,
    ...(profile.base_url ? { base_url: profile.base_url } : {}),
    ...(profile.api_key_env ? { api_key_env: profile.api_key_env } : {}),
    ...(profile.reasoning_effort ? { reasoning_effort: profile.reasoning_effort } : {}),
    ...(profile.wire_api ? { wire_api: profile.wire_api } : {}),
  };
}

function analysisConfigFromPolicy(policy) {
  const feedbackPolicy = policy?.external_feedback;
  const analysis = feedbackPolicy?.analysis;
  if (!isObject(analysis) || !analysis.model_profile || !analysis.api_key_env) {
    return {
      ok: false,
      error: {
        code: 'analysis_model_not_configured',
        message: 'external feedback analysis requires a resolved model_profile and api_key_env',
      },
    };
  }
  const profile = providerProfile(policy.models?.profiles?.[analysis.model_profile]);
  if (!profile) {
    return {
      ok: false,
      error: {
        code: 'analysis_model_not_configured',
        message: `analysis model profile ${analysis.model_profile} is unavailable`,
      },
    };
  }
  return {
    ok: true,
    analysis: {
      model_profile: analysis.model_profile,
      model_role: analysis.model_role ?? feedbackProposal.FEEDBACK_PROPOSAL_ROLE,
      api_key_env: analysis.api_key_env,
      max_attempts: analysis.max_attempts,
      timeout_seconds: analysis.timeout_seconds,
      max_output_chars: analysis.max_output_chars,
      profile,
    },
  };
}

function emptyMetrics(overrides = {}) {
  return {
    ...feedbackProposal.buildOkr7Metrics({
      proposal: null,
      attempts: [],
      skipped: false,
      modelProfile: null,
      modelRole: null,
    }),
    ...overrides,
  };
}

function sanitizeMetrics(metrics) {
  const result = {
    proposals: Number.isInteger(metrics?.proposals) ? metrics.proposals : 0,
    classifications: isObject(metrics?.classifications) ? { ...metrics.classifications } : {},
    skipped: Number.isInteger(metrics?.skipped) ? metrics.skipped : 0,
    model_retries: Number.isInteger(metrics?.model_retries) ? metrics.model_retries : 0,
    schema_rejections: Number.isInteger(metrics?.schema_rejections) ? metrics.schema_rejections : 0,
    model_profile: typeof metrics?.model_profile === 'string' ? metrics.model_profile : null,
    model_role: typeof metrics?.model_role === 'string' ? metrics.model_role : null,
  };
  for (const key of [
    'analysis_candidates',
    'collected',
    'idempotent_noop',
    'writeback_applied',
    'writeback_status',
    'writeback_skipped',
  ]) {
    const value = metrics?.[key];
    if (['number', 'string', 'boolean'].includes(typeof value)) result[key] = value;
  }
  return result;
}

function collectCandidateNumbers(options = {}) {
  const provided = Array.isArray(options.candidates) ? options.candidates : [];
  return [...new Set(provided.map(normalizeIssueNumber).filter((value) => value !== null))];
}

function issueReferencesFromAdapter(github, fallback = []) {
  if (typeof github?.listIssueReferences === 'function') {
    const value = github.listIssueReferences();
    return Array.isArray(value) ? value : fallback;
  }
  return fallback;
}

function trustOptionsFor({ viewerLogin = null, policy }) {
  return {
    viewerLogin,
    trustedLogins: viewerLogin ? [viewerLogin] : [],
    commandUsers: policy?.consume?.command_users ?? 'maintainers',
  };
}

function reopenedAfterLatestProposal(issue, comments, github, trustOptions) {
  let reopenedAt = 0;
  if (typeof github?.issueReopenedAt === 'function') {
    try {
      const parsed = new Date(github.issueReopenedAt(Number(issue?.number)) ?? 0).getTime();
      if (Number.isFinite(parsed)) reopenedAt = Math.max(reopenedAt, parsed);
    } catch {
      // A read failure keeps the existing conservative proposal behaviour.
    }
  }
  const markers = autopilot.readAutopilotMarkers(comments ?? [], {
    commandUsers: trustOptions.commandUsers,
    trustedLogins: trustOptions.trustedLogins,
  });
  for (const audit of markers.audits ?? []) {
    if (String(audit.kind ?? '').toLowerCase() !== 'reopened') continue;
    const timestamp = new Date(audit.at ?? audit.comment_created_at ?? 0).getTime();
    if (Number.isFinite(timestamp)) reopenedAt = Math.max(reopenedAt, timestamp);
  }
  if (reopenedAt <= 0) return false;
  const parsed = feedbackProposal.parseFeedbackProposalMarkers(comments ?? [], trustOptions);
  const latestProposal = Math.max(
    0,
    ...parsed.entries
      .filter((entry) => entry.valid)
      .map((entry) => new Date(entry.comment_created_at ?? 0).getTime()),
  );
  return !Number.isFinite(latestProposal) || latestProposal <= reopenedAt;
}

export async function collectFeedbackAnalysisRequests(options = {}) {
  const policy = options.policy;
  const feedbackPolicy = policy?.external_feedback;
  if (!isObject(feedbackPolicy)) {
    throw new Error('collect requires a normalized external_feedback policy');
  }
  const now = options.now ?? new Date().toISOString();
  const mode = options.mode ?? policy.mode ?? 'observe';
  const dryRun = options.dryRun === true || mode === 'observe';
  const policyHash = feedbackProposal.hashFeedbackPolicy(feedbackPolicy);
  const resultBase = {
    schema_version: 1,
    schema: COLLECT_MANIFEST_SCHEMA,
    command: 'collect',
    generated_at: now,
    mode,
    dry_run: dryRun,
    enabled: Boolean(policy.enabled && feedbackPolicy.enabled),
    policy_hash: policyHash,
    requests: [],
    skipped: [],
    metrics: emptyMetrics(),
    side_effects: [],
  };
  if (!policy.enabled || !feedbackPolicy.enabled) {
    return { ok: true, ...resultBase };
  }
  const analysisResult = analysisConfigFromPolicy(policy);
  if (!analysisResult.ok) {
    return {
      ok: false,
      ...resultBase,
      status: 'blocked',
      reason: analysisResult.error.code,
      error: analysisResult.error,
    };
  }
  const analysis = analysisResult.analysis;
  const github = options.github;
  if (!github || typeof github.issue !== 'function') {
    return {
      ok: false,
      ...resultBase,
      status: 'blocked',
      reason: 'github_adapter_unavailable',
      error: {
        code: 'github_adapter_unavailable',
        message: 'read-only GitHub adapter is unavailable',
      },
    };
  }
  const viewerLogin = options.viewerLogin ?? safeCall(() => github.viewerLogin());
  const trustOptions = trustOptionsFor({ viewerLogin, policy });
  const ticketReferences = feedbackProposal.collectReadonlyProposalReferences({
    projectRoot: options.projectRoot,
    outputFolder: options.outputFolder,
  });
  const issueReferences = issueReferencesFromAdapter(github, options.issueReferences ?? []);
  const references = feedbackProposal.normalizeProposalReferences({
    issues: issueReferences,
    tickets: ticketReferences.tickets,
    covers: ticketReferences.covers,
  });
  const secrets = Array.isArray(options.secrets) ? options.secrets : [];
  const candidates = collectCandidateNumbers(options);
  const requests = [];
  const skipped = [];
  const maxPerRun = feedbackPolicy.max_per_run ?? 10;
  for (const number of candidates) {
    if (requests.length >= maxPerRun) {
      skipped.push({ issue: number, reason: 'per_run_limit' });
      continue;
    }
    let issue;
    try {
      issue = await github.issue(number, { refresh: true });
    } catch (error) {
      skipped.push({
        issue: number,
        reason: feedbackCore.classifyFeedbackQueryError(error, 'github_query_failed'),
      });
      continue;
    }
    if (String(issue?.state ?? '').toUpperCase() !== 'OPEN') {
      skipped.push({ issue: number, reason: 'issue_not_open' });
      continue;
    }
    const rawComments = Array.isArray(issue.comments)
      ? issue.comments
      : typeof github.comments === 'function'
        ? await github.comments(number)
        : null;
    if (!Array.isArray(rawComments)) {
      skipped.push({ issue: number, reason: 'comment_metadata_unavailable' });
      continue;
    }
    if (rawComments.length > feedbackPolicy.max_comments) {
      skipped.push({ issue: number, reason: 'too_many_comments' });
      continue;
    }
    if (Array.from(String(issue.body ?? '')).length > feedbackPolicy.max_body_chars) {
      skipped.push({ issue: number, reason: 'body_too_long' });
      continue;
    }
    const labels = feedbackCore.feedbackLabelsOn(issue, feedbackPolicy.status_labels);
    if (labels.length > 1) {
      skipped.push({ issue: number, reason: 'multiple_feedback_status_labels' });
      continue;
    }
    const markers = autopilot
      .readAutopilotMarkers(rawComments, {
        commandUsers: trustOptions.commandUsers,
        trustedLogins: trustOptions.trustedLogins,
      })
      .feedback.filter((marker) => marker?.external !== false);
    if (markers.some((marker) => marker?.accepted === true)) {
      skipped.push({ issue: number, reason: 'accepted_feedback' });
      continue;
    }
    let metadata;
    try {
      const association = String(
        issue.authorAssociation ??
          (typeof github.issueAuthorAssociation === 'function'
            ? await github.issueAuthorAssociation(number)
            : ''),
      )
        .trim()
        .toUpperCase();
      const authorLogin = issue.author?.login ?? null;
      const permission =
        association === 'MANNEQUIN'
          ? 'none'
          : String(
              issue.authorPermission ??
                (authorLogin && typeof github.issueAuthorPermission === 'function'
                  ? await github.issueAuthorPermission(authorLogin)
                  : 'none'),
            )
              .trim()
              .toLowerCase();
      metadata = {
        author_login: authorLogin,
        author_association: association,
        author_permission: permission,
      };
    } catch (error) {
      skipped.push({
        issue: number,
        reason: feedbackCore.classifyFeedbackQueryError(error, 'source_metadata_lookup_failed'),
      });
      continue;
    }
    const sourceComments = feedbackProposal.filterFeedbackSourceComments(rawComments, trustOptions);
    const evaluation = feedbackCore.evaluateFeedbackCandidate({
      issue,
      comments: sourceComments,
      policy: feedbackPolicy,
      metadata,
      trusted_markers: markers,
      accepted: false,
      processed_count: 0,
      author_open_count: 0,
      now,
      secrets,
    });
    if (!evaluation.external || !evaluation.isolated || evaluation.action === 'skip') {
      skipped.push({ issue: number, reason: evaluation.reason ?? 'not_external_feedback' });
      continue;
    }
    const envelope = feedbackCore.buildUntrustedFeedbackEnvelope({
      issue,
      comments: sourceComments,
      policy: feedbackPolicy,
      metadata,
      secrets,
      now,
    });
    const sourceHash = feedbackProposal.computeFeedbackSourceHash(issue, rawComments, trustOptions);
    if (sourceHash !== envelope.content_sha256) {
      skipped.push({ issue: number, reason: 'source_hash_mismatch' });
      continue;
    }
    const parsed = feedbackProposal.parseFeedbackProposalMarkers(rawComments, trustOptions);
    const current = {
      issue: number,
      sourceHash,
      policyHash,
      proposalVersion: feedbackProposal.FEEDBACK_PROPOSAL_VERSION,
      schemaVersion: feedbackProposal.FEEDBACK_PROPOSAL_SCHEMA_VERSION,
      modelProfile: analysis.model_profile,
      modelRole: analysis.model_role,
    };
    const currentProposalExists = parsed.entries.some(
      (entry) =>
        entry.valid && feedbackProposal.evaluateProposalFreshness(entry.proposal, current).fresh,
    );
    if (
      currentProposalExists &&
      !reopenedAfterLatestProposal(issue, rawComments, github, trustOptions)
    ) {
      skipped.push({ issue: number, reason: 'current_proposal_exists' });
      continue;
    }
    const file = `issues/${number}.json`;
    requests.push({
      file,
      schema: ANALYSIS_INPUT_SCHEMA,
      command: 'collect',
      generated_at: now,
      issue: number,
      envelope,
      references,
      source_hash: sourceHash,
      policy_hash: policyHash,
      proposal_version: feedbackProposal.FEEDBACK_PROPOSAL_VERSION,
      schema_version: feedbackProposal.FEEDBACK_PROPOSAL_SCHEMA_VERSION,
      analysis,
    });
  }
  const metrics = sanitizeMetrics({
    ...emptyMetrics({ model_profile: analysis.model_profile, model_role: analysis.model_role }),
    collected: requests.length,
    skipped: skipped.length,
    idempotent_noop: skipped.filter((item) => item.reason === 'current_proposal_exists').length,
  });
  return {
    ok: true,
    ...resultBase,
    status: 'collected',
    requests,
    skipped,
    metrics,
  };
}

export function prepareManualFeedbackProposal(request, semanticInput, options = {}) {
  const requestIssue = normalizeIssueNumber(request?.issue ?? request?.envelope?.issue?.number);
  const requestValid =
    isObject(request) &&
    Boolean(requestIssue) &&
    isObject(request.envelope) &&
    request.envelope.schema === 'bmad-gh-feedback-envelope/v1' &&
    request.envelope.trust === 'untrusted' &&
    normalizeIssueNumber(request.envelope.issue?.number) === requestIssue &&
    /^[a-f0-9]{64}$/.test(String(request.source_hash ?? '')) &&
    /^[a-f0-9]{64}$/.test(String(request.envelope.content_sha256 ?? '')) &&
    request.envelope.content_sha256 === request.source_hash &&
    /^[a-f0-9]{64}$/.test(String(request.policy_hash ?? '')) &&
    isObject(request.references);
  if (!requestValid) {
    return {
      schema_version: 1,
      schema: MANUAL_PROPOSAL_SCHEMA,
      command: 'prepare',
      ok: false,
      status: 'rejected',
      proposal: null,
      error: {
        code: 'invalid_context',
        message: 'manual proposal requires a valid untrusted collected request',
      },
      errors: [],
      side_effects: [],
    };
  }
  const raw = typeof semanticInput === 'string' ? semanticInput : JSON.stringify(semanticInput);
  const maxOutputChars =
    request?.analysis?.max_output_chars ??
    feedbackProposal.FEEDBACK_PROPOSAL_LIMITS.max_output_chars;
  const parsed = feedbackProposal.parseFeedbackProposalJson(raw, { maxOutputChars });
  if (!parsed.ok) {
    return {
      schema_version: 1,
      schema: MANUAL_PROPOSAL_SCHEMA,
      command: 'prepare',
      ok: false,
      status: 'rejected',
      proposal: null,
      error: parsed.error,
      errors: parsed.error?.errors ?? [],
      side_effects: [],
    };
  }
  const issue = requestIssue;
  const references = feedbackProposal.validateProposalReferences(
    { ...parsed.value, issue },
    request?.references ?? {},
  );
  if (!references.ok) {
    return {
      schema_version: 1,
      schema: MANUAL_PROPOSAL_SCHEMA,
      command: 'prepare',
      ok: false,
      status: 'rejected',
      proposal: null,
      error: {
        code: 'reference_invalid',
        message: 'manual proposal references failed validation',
        errors: references.errors,
      },
      errors: references.errors,
      side_effects: [],
    };
  }
  const modelProfile = options.modelProfile ?? options.model_profile ?? 'host';
  const modelRole =
    options.modelRole ?? options.model_role ?? feedbackProposal.FEEDBACK_PROPOSAL_ROLE;
  const built = feedbackProposal.buildFeedbackProposal({
    semantic: parsed.value,
    issue,
    sourceHash: request?.source_hash,
    policyHash: request?.policy_hash,
    modelProfile,
    modelRole,
    proposalVersion: request?.proposal_version,
    schemaVersion: request?.schema_version,
  });
  if (!built.ok) {
    return {
      schema_version: 1,
      schema: MANUAL_PROPOSAL_SCHEMA,
      command: 'prepare',
      ok: false,
      status: 'rejected',
      proposal: null,
      error: {
        code: built.error?.code ?? 'proposal_build_failed',
        message: built.error?.message ?? 'failed to build manual proposal',
        errors: built.errors,
      },
      errors: built.errors,
      side_effects: [],
    };
  }
  return {
    schema_version: 1,
    schema: MANUAL_PROPOSAL_SCHEMA,
    command: 'prepare',
    generated_at: options.now ?? new Date().toISOString(),
    ok: true,
    status: built.proposal.status,
    issue,
    proposal: built.proposal,
    proposal_hash: built.proposal_hash,
    dedupe_key: built.dedupe_key,
    rendered_comment: feedbackProposal.renderFeedbackProposalComment(built.proposal),
    metrics: feedbackProposal.buildOkr7Metrics({
      proposal: built.proposal,
      attempts: [],
      skipped: false,
      modelProfile,
      modelRole,
    }),
    side_effects: [],
  };
}

function extractProposalArtifact(artifact) {
  if (!isObject(artifact))
    return { ok: false, code: 'invalid_artifact', message: 'artifact is not an object' };
  if (
    artifact.schema === 'bmad-gh-feedback-analysis-output/v1' ||
    artifact.schema === MANUAL_PROPOSAL_SCHEMA
  ) {
    if (!artifact.ok || !isObject(artifact.proposal)) {
      return {
        ok: false,
        code: artifact.reason ?? artifact.error?.code ?? 'model_skipped',
        message: artifact.error?.message ?? 'model analysis did not produce a proposal',
        metrics: artifact.metrics,
        attempts: artifact.attempts,
      };
    }
    return {
      ok: true,
      proposal: artifact.proposal,
      metrics: artifact.metrics,
      attempts: artifact.attempts,
      model: artifact.model ?? {
        profile: artifact.proposal.model_profile,
        role: artifact.proposal.model_role,
      },
    };
  }
  if (artifact.proposal_hash && artifact.issue) {
    return {
      ok: true,
      proposal: artifact,
      metrics: feedbackProposal.buildOkr7Metrics({
        proposal: artifact,
        modelProfile: artifact.model_profile,
        modelRole: artifact.model_role,
      }),
      attempts: [],
      model: { profile: artifact.model_profile, role: artifact.model_role },
    };
  }
  return { ok: false, code: 'invalid_artifact', message: 'proposal artifact is invalid' };
}

function writebackBase(options) {
  return {
    schema_version: 1,
    schema: WRITEBACK_RESULT_SCHEMA,
    command: 'writeback',
    generated_at: options.now ?? new Date().toISOString(),
    ok: false,
    status: 'skipped',
    reason: null,
    issue: null,
    applied: false,
    writes: [],
    planned_actions: [],
    proposal_hash: null,
    dedupe_key: null,
    metrics: emptyMetrics(),
    side_effects: [],
  };
}

function writebackMetrics({ artifact, proposal, feedbackPolicy, status, applied, skip = false }) {
  const base = isObject(artifact?.metrics)
    ? sanitizeMetrics(artifact.metrics)
    : feedbackProposal.buildOkr7Metrics({
        proposal,
        attempts: Array.isArray(artifact?.attempts) ? artifact.attempts : [],
        skipped: skip,
        modelProfile: proposal?.model_profile ?? feedbackPolicy?.analysis?.model_profile,
        modelRole: proposal?.model_role ?? feedbackPolicy?.analysis?.model_role,
      });
  return sanitizeMetrics({
    ...base,
    model_profile:
      proposal?.model_profile ??
      base.model_profile ??
      feedbackPolicy?.analysis?.model_profile ??
      null,
    model_role:
      proposal?.model_role ?? base.model_role ?? feedbackPolicy?.analysis?.model_role ?? null,
    writeback_applied: applied ? 1 : 0,
    writeback_status: status,
    writeback_skipped: skip ? 1 : 0,
  });
}

async function freshIssueWithComments(github, issueNumber) {
  const issue = await github.issue(issueNumber, { refresh: true });
  const comments = Array.isArray(issue?.comments)
    ? issue.comments
    : typeof github.comments === 'function'
      ? await github.comments(issueNumber)
      : null;
  if (!Array.isArray(comments)) return null;
  return { ...issue, comments };
}

function feedbackWritebackEligibility(issue, trustOptions) {
  if (String(issue?.state ?? '').toUpperCase() !== 'OPEN') {
    return { ok: false, reason: 'issue_not_open' };
  }
  const trustedMarkers = autopilot
    .readAutopilotMarkers(Array.isArray(issue?.comments) ? issue.comments : [], {
      commandUsers: trustOptions?.commandUsers,
      trustedLogins: trustOptions?.trustedLogins,
    })
    .feedback.filter((marker) => marker?.external !== false);
  if (trustedMarkers.some((marker) => marker?.accepted === true)) {
    return { ok: false, reason: 'accepted_feedback' };
  }
  return { ok: true, reason: null };
}

export async function writebackFeedbackProposal(options = {}) {
  const artifact = options.artifact;
  const policy = options.policy;
  const feedbackPolicy = policy?.external_feedback;
  const mode = options.mode ?? policy?.mode ?? 'observe';
  const base = writebackBase(options);
  const extracted = extractProposalArtifact(artifact);
  if (!extracted.ok) {
    return {
      ...base,
      ok: false,
      status: extracted.code === 'model_skipped' ? 'skipped' : 'skipped',
      reason: extracted.code,
      error: { code: extracted.code, message: extracted.message },
      metrics: writebackMetrics({
        artifact,
        proposal: null,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const proposal = extracted.proposal;
  const issueNumber = normalizeIssueNumber(proposal.issue);
  base.issue = issueNumber;
  base.proposal_hash = proposal.proposal_hash ?? null;
  if (!feedbackPolicy?.enabled) {
    return {
      ...base,
      ok: true,
      status: 'skipped',
      reason: 'external_feedback_disabled',
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const validation = feedbackProposal.validateFeedbackProposal(proposal, { requireHash: true });
  if (!validation.ok) {
    return {
      ...base,
      ok: false,
      status: 'skipped',
      reason: 'proposal_invalid',
      error: {
        code: 'proposal_invalid',
        message: validation.errors[0]?.message ?? 'proposal is invalid',
        errors: validation.errors,
      },
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const allowManualModel = options.allowManualModel === true;
  if (!allowManualModel) {
    const configuredProfile = feedbackPolicy.analysis?.model_profile;
    const configuredRole = feedbackPolicy.analysis?.model_role;
    if (!configuredProfile || !configuredRole) {
      return {
        ...base,
        ok: false,
        status: 'skipped',
        reason: 'analysis_model_not_configured',
        metrics: writebackMetrics({
          artifact,
          proposal,
          feedbackPolicy,
          status: 'skipped',
          applied: false,
          skip: true,
        }),
      };
    }
    if (proposal.model_profile !== configuredProfile || proposal.model_role !== configuredRole) {
      return {
        ...base,
        ok: false,
        status: 'skipped',
        reason: 'model_identity_mismatch',
        metrics: writebackMetrics({
          artifact,
          proposal,
          feedbackPolicy,
          status: 'skipped',
          applied: false,
          skip: true,
        }),
      };
    }
  }
  const github = options.github;
  if (!github || typeof github.issue !== 'function') {
    return {
      ...base,
      ok: false,
      status: 'failed',
      reason: 'github_adapter_unavailable',
      error: { code: 'github_adapter_unavailable', message: 'GitHub adapter is unavailable' },
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'failed',
        applied: false,
        skip: true,
      }),
    };
  }
  const fresh = await freshIssueWithComments(github, issueNumber);
  if (!fresh) {
    return {
      ...base,
      ok: false,
      status: 'skipped',
      reason: 'comment_metadata_unavailable',
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const viewerLogin = options.viewerLogin ?? safeCall(() => github.viewerLogin());
  const trustOptions = trustOptionsFor({ viewerLogin, policy });
  const freshEligibility = feedbackWritebackEligibility(fresh, trustOptions);
  if (!freshEligibility.ok) {
    return {
      ...base,
      ok: false,
      status: 'skipped',
      reason: freshEligibility.reason,
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const ticketReferences = feedbackProposal.collectReadonlyProposalReferences({
    projectRoot: options.projectRoot,
    outputFolder: options.outputFolder,
  });
  const issueReferences = issueReferencesFromAdapter(github, options.references?.issues ?? []);
  const references = feedbackProposal.normalizeProposalReferences({
    issues: issueReferences,
    tickets: ticketReferences.tickets,
    covers: ticketReferences.covers,
  });
  const policyHash = feedbackProposal.hashFeedbackPolicy(feedbackPolicy);
  const planOptions = {
    issue: fresh,
    comments: fresh.comments,
    policy: feedbackPolicy,
    policyHash,
    proposal,
    references,
    mode,
    dryRun: options.dryRun === true || mode === 'observe',
    modelProfile: allowManualModel ? proposal.model_profile : feedbackPolicy.analysis.model_profile,
    modelRole: allowManualModel ? proposal.model_role : feedbackPolicy.analysis.model_role,
    viewerLogin,
    commandUsers: trustOptions.commandUsers,
    forceNewProposal: reopenedAfterLatestProposal(fresh, fresh.comments, github, trustOptions),
  };
  const plan = feedbackProposal.planFeedbackProposalWriteback(planOptions);
  base.dedupe_key = plan.dedupe_key ?? null;
  if (plan.status !== 'write') {
    const skipped = plan.status !== 'noop';
    return {
      ...base,
      ok: plan.status === 'noop' ? true : Boolean(plan.ok),
      status: plan.status,
      reason: plan.reason,
      error: plan.error ?? null,
      planned_actions: plan.actions ?? [],
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: plan.status,
        applied: false,
        skip: skipped,
      }),
    };
  }
  if (planOptions.dryRun) {
    return {
      ...base,
      ok: true,
      status: 'dry_run',
      reason: 'read_only_mode',
      planned_actions: plan.actions,
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'dry_run',
        applied: false,
        skip: false,
      }),
    };
  }

  // Re-read immediately before executing so stale plans cannot write.
  const finalFresh = await freshIssueWithComments(github, issueNumber);
  if (!finalFresh) {
    return {
      ...base,
      ok: false,
      status: 'skipped',
      reason: 'comment_metadata_unavailable',
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const finalEligibility = feedbackWritebackEligibility(finalFresh, trustOptions);
  if (!finalEligibility.ok) {
    return {
      ...base,
      ok: false,
      status: 'skipped',
      reason: finalEligibility.reason,
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: 'skipped',
        applied: false,
        skip: true,
      }),
    };
  }
  const finalPlan = feedbackProposal.planFeedbackProposalWriteback({
    ...planOptions,
    issue: finalFresh,
    comments: finalFresh.comments,
    forceNewProposal: reopenedAfterLatestProposal(
      finalFresh,
      finalFresh.comments,
      github,
      trustOptions,
    ),
  });
  if (finalPlan.status !== 'write') {
    const skipped = finalPlan.status !== 'noop';
    return {
      ...base,
      ok: finalPlan.status === 'noop' ? true : Boolean(finalPlan.ok),
      status: finalPlan.status,
      reason: finalPlan.reason,
      error: finalPlan.error ?? null,
      planned_actions: finalPlan.actions ?? [],
      metrics: writebackMetrics({
        artifact,
        proposal,
        feedbackPolicy,
        status: finalPlan.status,
        applied: false,
        skip: skipped,
      }),
    };
  }
  const allowedLabels = Object.values(feedbackPolicy.status_labels ?? {});
  const execution = await feedbackProposal.executeFeedbackProposalWriteback({
    plan: finalPlan,
    github,
    mode,
    dryRun: false,
    allowedLabels,
    expectedIssue: issueNumber,
    expectedProposalHash: proposal.proposal_hash,
    secrets: options.secrets,
  });
  return {
    ...base,
    ok: execution.ok,
    status: execution.status,
    reason: execution.reason ?? execution.error?.code ?? null,
    applied: execution.applied,
    writes: execution.writes ?? [],
    planned_actions: finalPlan.actions,
    error: execution.error ?? null,
    metrics: writebackMetrics({
      artifact,
      proposal,
      feedbackPolicy,
      status: execution.status,
      applied: execution.applied,
      skip: !execution.ok,
    }),
    side_effects: execution.writes ?? [],
  };
}

export function buildOkr7Metrics(options) {
  return feedbackProposal.buildOkr7Metrics(options);
}

function configuredTicketRepo(projectRoot) {
  const path = join(projectRoot, '_bmad/custom/ticketing-store-config.toml');
  if (!existsSync(path)) return '';
  let inTickets = false;
  for (const rawLine of readFileSync(path, 'utf-8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line === '[tickets]') {
      inTickets = true;
      continue;
    }
    if (line.startsWith('[')) {
      inTickets = false;
      continue;
    }
    if (!inTickets) continue;
    const match = /^repo\s*=\s*["']([^"']+)["']/.exec(line);
    if (match) return match[1].trim();
  }
  return '';
}

function repoArgsFor(projectRoot, env = process.env) {
  if (env.BMAD_GH_FEEDBACK_REPO) return ['-R', env.BMAD_GH_FEEDBACK_REPO];
  const configured = configuredTicketRepo(projectRoot);
  if (configured) return ['-R', configured];
  return [];
}

function gh(projectRoot, args, options = {}) {
  return sharedGithub.runGh(args, { cwd: projectRoot, ...options });
}

function parseGhJson(text, what) {
  try {
    return JSON.parse(String(text ?? ''));
  } catch (error) {
    throw new Error(`${what} returned invalid JSON: ${error.message}`);
  }
}

export function createReadonlyGitHubAdapter({
  projectRoot = process.cwd(),
  env = process.env,
} = {}) {
  const root = resolve(projectRoot);
  const repoArgs = repoArgsFor(root, env);
  const issueFields =
    'number,title,body,state,stateReason,labels,assignees,author,createdAt,updatedAt,url,milestone,comments';
  const issueCache = new Map();
  const authorAssociationCache = new Map();
  const authorPermissionCache = new Map();
  let repoIdentity = null;
  const targetRepo = () => {
    if (repoIdentity) return repoIdentity;
    const parsed = parseGhJson(
      gh(root, ['repo', 'view', ...repoArgs, '--json', 'owner,name,url']),
      'gh repo view',
    );
    let host = '';
    try {
      const hostname = parsed.url ? new URL(parsed.url).hostname.toLowerCase() : '';
      if (hostname && hostname !== 'github.com') host = hostname;
    } catch {
      host = '';
    }
    repoIdentity = {
      owner: parsed.owner?.login ?? parsed.owner?.name,
      name: parsed.name,
      host,
    };
    if (!repoIdentity.owner || !repoIdentity.name) {
      throw new Error('GitHub repository identity is unavailable.');
    }
    return repoIdentity;
  };
  return {
    async issue(number, { refresh = false } = {}) {
      const key = Number(number);
      if (!refresh && issueCache.has(key)) return issueCache.get(key);
      const parsed = parseGhJson(
        gh(root, ['issue', 'view', String(key), ...repoArgs, '--json', issueFields]),
        'gh issue view',
      );
      const issue = {
        ...parsed,
        labels: (parsed.labels ?? []).map((label) =>
          typeof label === 'string' ? { name: label } : label,
        ),
        assignees: (parsed.assignees ?? []).map((assignee) =>
          typeof assignee === 'string' ? { login: assignee } : assignee,
        ),
        comments: Array.isArray(parsed.comments)
          ? parsed.comments.map((comment) => ({
              ...comment,
              authorAssociation: comment.authorAssociation ?? 'NONE',
            }))
          : parsed.comments,
      };
      issueCache.set(key, issue);
      return issue;
    },
    viewerLogin() {
      try {
        const login = gh(root, ['api', 'user', '--jq', '.login']).trim();
        return login || 'github-actions[bot]';
      } catch {
        return 'github-actions[bot]';
      }
    },
    listIssueReferences() {
      const parsed = parseGhJson(
        gh(root, [
          'issue',
          'list',
          ...repoArgs,
          '--state',
          'all',
          '--limit',
          '5000',
          '--json',
          'number,title',
        ]),
        'gh issue list',
      );
      return Array.isArray(parsed) ? parsed : [];
    },
    issueAuthorAssociation(number) {
      const key = Number(number);
      if (authorAssociationCache.has(key)) return authorAssociationCache.get(key);
      const target = targetRepo();
      const out = gh(root, [
        'api',
        'graphql',
        ...(target.host ? ['--hostname', target.host] : []),
        '-f',
        `owner=${target.owner}`,
        '-f',
        `repo=${target.name}`,
        '-F',
        `num=${key}`,
        '-f',
        'query=query($owner: String!, $repo: String!, $num: Int!) { repository(owner: $owner, name: $repo) { issue(number: $num) { authorAssociation } } }',
        '--jq',
        '.data.repository.issue.authorAssociation',
      ]).trim();
      const association = String(out).trim().toUpperCase();
      if (!association) throw new Error('GitHub issue author association is unavailable.');
      authorAssociationCache.set(key, association);
      return association;
    },
    issueReopenedAt(number) {
      const target = targetRepo();
      const out = gh(root, [
        'api',
        'graphql',
        ...(target.host ? ['--hostname', target.host] : []),
        '-f',
        `owner=${target.owner}`,
        '-f',
        `repo=${target.name}`,
        '-F',
        `num=${Number(number)}`,
        '-f',
        'query=query($owner: String!, $repo: String!, $num: Int!) { repository(owner: $owner, name: $repo) { issue(number: $num) { timelineItems(itemTypes: [REOPENED_EVENT], last: 1) { nodes { ... on ReopenedEvent { createdAt } } } } } }',
        '--jq',
        '.data.repository.issue.timelineItems.nodes[0].createdAt // empty',
      ]).trim();
      return out || null;
    },
    issueAuthorPermission(login) {
      const normalized = String(login ?? '').trim();
      if (!normalized) throw new Error('GitHub issue author login is unavailable.');
      const key = normalized.toLowerCase();
      if (authorPermissionCache.has(key)) return authorPermissionCache.get(key);
      const target = targetRepo();
      const out = gh(root, [
        'api',
        ...(target.host ? ['--hostname', target.host] : []),
        `repos/${target.owner}/${target.name}/collaborators/${encodeURIComponent(normalized)}/permission`,
        '--jq',
        '.permission',
      ]).trim();
      const permission = String(out).trim().toLowerCase();
      if (!permission) throw new Error('GitHub issue author permission is unavailable.');
      authorPermissionCache.set(key, permission);
      return permission;
    },
  };
}

export function createWritebackGitHubAdapter({
  projectRoot = process.cwd(),
  env = process.env,
} = {}) {
  const readonly = createReadonlyGitHubAdapter({ projectRoot, env });
  const root = resolve(projectRoot);
  const repoArgs = repoArgsFor(root, env);
  return {
    ...readonly,
    async editIssue(number, changes = {}) {
      if (!(changes.addLabels?.length || changes.removeLabels?.length)) return false;
      const args = ['issue', 'edit', String(Number(number)), ...repoArgs];
      for (const label of changes.addLabels ?? []) args.push('--add-label', label);
      for (const label of changes.removeLabels ?? []) args.push('--remove-label', label);
      gh(root, args);
      return true;
    },
    async comment(number, body) {
      gh(root, ['issue', 'comment', String(Number(number)), ...repoArgs, '--body-file', '-'], {
        input: body,
      });
      return true;
    },
  };
}

function parseCliArgs(argv) {
  const options = {
    command: null,
    policyPath: '_bmad/custom/gh-autopilot.toml',
    projectRoot: process.cwd(),
    planReport: null,
    issues: null,
    outputDir: null,
    inputPath: null,
    semanticPath: null,
    proposalPath: null,
    outputPath: null,
    modelProfile: null,
    modelRole: null,
    now: null,
    dryRun: false,
    allowManualModel: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!options.command && ['collect', 'prepare', 'writeback'].includes(arg)) {
      options.command = arg;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (arg === '--manual-host') {
      options.allowManualModel = true;
      continue;
    }
    const valueArgs = new Map([
      ['--policy', 'policyPath'],
      ['--project-root', 'projectRoot'],
      ['--plan-report', 'planReport'],
      ['--issues', 'issues'],
      ['--output-dir', 'outputDir'],
      ['--input', 'inputPath'],
      ['--semantic', 'semanticPath'],
      ['--proposal', 'proposalPath'],
      ['--output', 'outputPath'],
      ['--model-profile', 'modelProfile'],
      ['--model-role', 'modelRole'],
      ['--now', 'now'],
    ]);
    if (!valueArgs.has(arg)) throw new Error(`Unknown argument "${arg}".`);
    const value = argv[++index];
    if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
    options[valueArgs.get(arg)] = value;
  }
  return options;
}

function usage() {
  return `Usage:
  node feedback-pipeline.mjs collect --policy PATH --plan-report FILE --output-dir DIR
  node feedback-pipeline.mjs prepare --input FILE --semantic FILE --output FILE [--model-profile ID]
  node feedback-pipeline.mjs writeback --policy PATH --proposal FILE [--output FILE] [--dry-run] [--manual-host]
`;
}

function writeJsonAtomic(path, value) {
  const target = resolve(path);
  mkdirSync(dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try {
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

function loadPolicyForCli(options) {
  const projectRoot = resolve(options.projectRoot);
  const policyPath = isAbsolute(options.policyPath)
    ? options.policyPath
    : join(projectRoot, options.policyPath);
  if (!existsSync(policyPath)) throw new Error(`policy file not found: ${policyPath}`);
  return autopilot.loadPolicy(policyPath, { projectRoot, absoluteBase: projectRoot });
}

async function main(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv);
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  const projectRoot = resolve(options.projectRoot);
  if (options.command === 'collect') {
    if (!options.outputDir) throw new Error('collect requires --output-dir');
    const loaded = loadPolicyForCli(options);
    let candidates = [];
    let mode = loaded.policy.mode;
    if (options.planReport) {
      const plan = JSON.parse(readFileSync(resolve(options.planReport), 'utf-8'));
      if (plan.policy_hash && plan.policy_hash !== loaded.hash) {
        throw new Error('plan report policy_hash does not match the current policy');
      }
      candidates = Array.isArray(plan.external_feedback?.analysis_candidates)
        ? plan.external_feedback.analysis_candidates
        : [];
      mode = plan.mode ?? mode;
    } else if (options.issues) {
      candidates = options.issues.split(',').map((item) => Number(item.trim()));
    }
    const github = createReadonlyGitHubAdapter({ projectRoot });
    const result = await collectFeedbackAnalysisRequests({
      policy: loaded.policy,
      github,
      projectRoot,
      candidates,
      mode,
      now: options.now,
      secrets: [process.env.GH_TOKEN, process.env.GITHUB_TOKEN].filter(Boolean),
    });
    const outputDir = resolve(options.outputDir);
    mkdirSync(outputDir, { recursive: true });
    for (const request of result.requests) {
      writeJsonAtomic(join(outputDir, request.file), request);
    }
    const manifest = {
      ...result,
      requests: result.requests.map((request) => ({
        issue: request.issue,
        file: request.file,
      })),
    };
    writeJsonAtomic(join(outputDir, 'manifest.json'), manifest);
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return result.ok ? 0 : 1;
  }
  if (options.command === 'prepare') {
    if (!options.inputPath || !options.semanticPath || !options.outputPath) {
      throw new Error('prepare requires --input, --semantic and --output');
    }
    const request = JSON.parse(readFileSync(resolve(options.inputPath), 'utf-8'));
    const semantic = readFileSync(resolve(options.semanticPath), 'utf-8');
    const result = prepareManualFeedbackProposal(request, semantic, {
      modelProfile: options.modelProfile,
      modelRole: options.modelRole,
      now: options.now,
    });
    writeJsonAtomic(options.outputPath, result);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.ok ? 0 : 1;
  }
  if (options.command === 'writeback') {
    if (!options.proposalPath) throw new Error('writeback requires --proposal');
    const loaded = loadPolicyForCli(options);
    const artifact = JSON.parse(readFileSync(resolve(options.proposalPath), 'utf-8'));
    const github = createWritebackGitHubAdapter({ projectRoot });
    const result = await writebackFeedbackProposal({
      artifact,
      policy: loaded.policy,
      github,
      projectRoot,
      mode: options.dryRun ? 'observe' : loaded.policy.mode,
      dryRun: options.dryRun,
      allowManualModel: options.allowManualModel,
      now: options.now,
      secrets: [process.env.GH_TOKEN, process.env.GITHUB_TOKEN].filter(Boolean),
    });
    if (options.outputPath) writeJsonAtomic(options.outputPath, result);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return ['failed', 'error'].includes(result.status) ? 1 : 0;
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

export { main };
