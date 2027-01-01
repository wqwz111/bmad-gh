#!/usr/bin/env node

/**
 * Shared issue-first Intake domain primitives.
 *
 * This module owns repository-qualified issue identity, admission provenance,
 * adapters for legacy policies, and strict retired-label checks shared by the
 * controller, feedback intake and migration CLI.
 */

import { createHash } from 'node:crypto';

export const INTAKE_MARKER_PREFIX = '<!-- bmad-gh-intake:';
export const LEGACY_AUTOPILOT_MARKER_PREFIX = '<!-- bmad-gh-autopilot:';
export const RETIRED_INTERNAL_LABEL_PREFIX = 'autopilot:';
export const RETIRED_INTERNAL_LABELS = Object.freeze([
  'autopilot:paused',
  'autopilot:failed',
  'autopilot:approved',
  'autopilot:retry',
]);

export const ISSUE_FIRST_ADMISSION = 'issue_first';
export const ADMISSION_ORIGINS = Object.freeze([
  'planned_issue',
  'external_feedback',
  'legacy_backfill',
]);
export const INTAKE_ACTIONS = Object.freeze(['off', 'observe', 'assist', 'auto']);
export const CONTENT_DRIFT_ACTIONS = Object.freeze(['record', 'hold', 'explicit_sync']);
export const TRIAGE_PROPOSAL_MODES = Object.freeze(['off', 'proposal', 'auto']);
export const HUMAN_GATE_REASONS = Object.freeze([
  'external_feedback',
  'high_risk',
  'needs_clarification',
]);

export class IssueFirstError extends Error {
  constructor(code, message, details = {}) {
    super(`issue-first invariant failed: ${message}`);
    this.name = 'IssueFirstError';
    this.code = code;
    this.details = details;
  }
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonicalJson(value[key])]),
    );
  }
  return value;
}

export function sha256Json(value) {
  return createHash('sha256')
    .update(JSON.stringify(canonicalJson(value)))
    .digest('hex');
}

export function normalizeRepoIdentity(repo, { defaultHost = 'github.com' } = {}) {
  if (typeof repo !== 'string' || !repo.trim()) return null;
  const parts = repo
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\/+$/, '')
    .split('/');
  if (parts.length !== 2 && parts.length !== 3) return null;
  const host = (parts.length === 3 ? parts[0] : defaultHost).toLowerCase();
  const owner = parts.at(-2);
  const name = parts.at(-1);
  if (!/^[a-z0-9][a-z0-9.-]*$/i.test(host) || !owner || !name) return null;
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(name)) return null;
  if (name === '.' || name === '..') return null;
  const full = host === 'github.com' ? `${owner}/${name}` : `${host}/${owner}/${name}`;
  return {
    host,
    owner,
    name,
    repo: full.toLowerCase(),
    display: full,
    key: full.toLowerCase(),
  };
}

export function parseIssueUrlIdentity(url, options = {}) {
  if (typeof url !== 'string' || !url.trim()) return null;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    return null;
  }
  const match = /^\/([^/]+)\/([^/]+)\/issues\/([1-9]\d*)\/?$/.exec(parsed.pathname);
  if (!match) return null;
  const repo = normalizeRepoIdentity(`${parsed.hostname}/${match[1]}/${match[2]}`, options);
  const number = Number(match[3]);
  if (!repo || !Number.isSafeInteger(number) || number <= 0) return null;
  return {
    ...repo,
    number,
    issueKey: `${repo.key}#${number}`,
    url: `${parsed.protocol}//${parsed.host}/${match[1]}/${match[2]}/issues/${number}`,
  };
}

export function issueIdentity(issue, options = {}) {
  const { issueRepo = '', expectedNumber = null, defaultHost = 'github.com' } = options;
  const number = Number(issue?.number ?? expectedNumber);
  if (!Number.isSafeInteger(number) || number <= 0) {
    return { ok: false, code: 'invalid_issue_number', message: 'issue number must be positive' };
  }
  const expectedRepo = issueRepo ? normalizeRepoIdentity(issueRepo, { defaultHost }) : null;
  if (issueRepo && !expectedRepo) {
    return { ok: false, code: 'invalid_issue_repo', message: 'configured issueRepo is invalid' };
  }
  const fromUrl = issue?.url ? parseIssueUrlIdentity(issue.url, { defaultHost }) : null;
  const fromSource = issue?.source_repo
    ? normalizeRepoIdentity(issue.source_repo, { defaultHost })
    : null;
  const fromRemote = issue?.remote ? parseIssueUrlIdentity(issue.remote, { defaultHost }) : null;
  const derived = fromUrl ?? fromSource ?? fromRemote;
  if (!derived) {
    return {
      ok: false,
      code: 'remote_missing',
      message: 'live issue must provide a repository-qualified URL',
    };
  }
  if (expectedRepo && derived.key !== expectedRepo.key) {
    return {
      ok: false,
      code: 'remote_repo_mismatch',
      message: `issue repository ${derived.display} does not match ${expectedRepo.display}`,
      identity: derived,
    };
  }
  if (derived.number !== number) {
    return {
      ok: false,
      code: 'issue_number_mismatch',
      message: `issue URL number ${derived.number} does not match ${number}`,
      identity: derived,
    };
  }
  return {
    ok: true,
    host: derived.host,
    owner: derived.owner,
    name: derived.name,
    repo: derived.display.toLowerCase(),
    key: `${derived.key}#${number}`,
    number,
    url: issue.url ?? derived.url,
  };
}

export function issueLabelNames(issue) {
  return (issue?.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((label) => typeof label === 'string' && label.trim())
    .map((label) => label.trim());
}

export function isRetiredInternalLabel(label) {
  return String(label ?? '')
    .trim()
    .toLowerCase()
    .startsWith(RETIRED_INTERNAL_LABEL_PREFIX);
}

export function findRetiredInternalLabels(labels = []) {
  return labels
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((label) => isRetiredInternalLabel(label));
}

export function assertNoRetiredInternalLabels(labels = [], context = 'labels') {
  const retired = findRetiredInternalLabels(labels);
  if (retired.length > 0) {
    throw new IssueFirstError(
      'retired_internal_label',
      `${context} must not reference retired internal labels: ${retired.join(', ')}`,
      { labels: retired },
    );
  }
}

export function computeIssueSourceHash(issue) {
  const normalize = (value) => String(value ?? '').replace(/\r\n?/g, '\n');
  return createHash('sha256')
    .update(JSON.stringify({ title: normalize(issue?.title), body: normalize(issue?.body) }))
    .digest('hex');
}

export function issueTypeFromLabels(labels = [], typeLabels = null) {
  const mapping = typeLabels ?? {
    story: ['story', 'type:story'],
    spike: ['spike', 'type:spike'],
    bug: ['bug', 'type:bug'],
    epic: ['epic', 'type:epic'],
  };
  const selected = issueLabelNames({ labels }).map((label) => label.toLowerCase());
  const matched = [];
  for (const [type, aliases] of Object.entries(mapping)) {
    if ((aliases ?? []).some((alias) => selected.includes(String(alias).toLowerCase()))) {
      matched.push(type);
    }
  }
  return {
    type: matched.length === 1 ? matched[0] : null,
    matched,
    conflict: matched.length > 1,
  };
}

export function validateLiveIssue(issue, options = {}) {
  const {
    issueRepo = '',
    issueNumber = null,
    expectedType = null,
    expectedState = null,
    typeLabels = null,
    allowRetiredLabels = true,
    defaultHost = 'github.com',
  } = options;
  if (!isObject(issue)) {
    return { ok: false, code: 'live_issue_missing', message: 'live GitHub issue is unavailable' };
  }
  const identity = issueIdentity(issue, { issueRepo, expectedNumber: issueNumber, defaultHost });
  if (!identity.ok) return identity;
  if (
    expectedState &&
    String(issue.state ?? '').toUpperCase() !== String(expectedState).toUpperCase()
  ) {
    return {
      ok: false,
      code: 'issue_state_mismatch',
      message: `issue state ${issue.state ?? 'unknown'} does not match ${expectedState}`,
      identity,
    };
  }
  if (!issue.title || !String(issue.title).trim()) {
    return {
      ok: false,
      code: 'live_issue_invalid',
      message: 'live issue title is empty',
      identity,
    };
  }
  const labels = issueLabelNames(issue);
  if (!allowRetiredLabels) {
    const retired = findRetiredInternalLabels(labels);
    if (retired.length > 0) {
      return {
        ok: false,
        code: 'retired_internal_label',
        message: `live issue still references retired labels: ${retired.join(', ')}`,
        identity,
        labels: retired,
      };
    }
  }
  const type = issueTypeFromLabels(labels, typeLabels);
  if (type.conflict) {
    return {
      ok: false,
      code: 'type_conflict',
      message: `issue has conflicting type labels: ${type.matched.join(', ')}`,
      identity,
    };
  }
  if (expectedType && type.type && type.type !== expectedType) {
    return {
      ok: false,
      code: 'type_mismatch',
      message: `issue type ${type.type} does not match expected ${expectedType}`,
      identity,
      type: type.type,
    };
  }
  return {
    ok: true,
    identity,
    issue,
    type: type.type ?? expectedType ?? null,
    labels,
  };
}

export function admissionMetadata(options = {}) {
  const source = options.source ?? 'planned_issue';
  if (!ADMISSION_ORIGINS.includes(source)) {
    return {
      ok: false,
      code: 'invalid_admission_origin',
      message: `unsupported admission origin ${JSON.stringify(source)}`,
    };
  }
  const live = validateLiveIssue(options.liveIssue ?? options.issue, {
    issueRepo: options.issueRepo,
    issueNumber: options.issue?.number,
    typeLabels: options.typeLabels,
    allowRetiredLabels: options.allowRetiredLabels ?? true,
  });
  if (!live.ok) return live;
  const supplied = String(options.admittedFromHash ?? '').replace(/^sha256:/i, '');
  const proposalHash = String(options.proposalHash ?? '').replace(/^sha256:/i, '');
  let digest = /^[a-f0-9]{64}$/i.test(proposalHash)
    ? proposalHash.toLowerCase()
    : /^[a-f0-9]{64}$/i.test(supplied)
      ? supplied.toLowerCase()
      : computeIssueSourceHash(options.liveIssue ?? options.issue);
  if (!/^[a-f0-9]{64}$/.test(digest))
    digest = computeIssueSourceHash(options.liveIssue ?? options.issue);
  return {
    ok: true,
    tracker_id: String(live.identity.number),
    remote: live.identity.url,
    origin: source,
    admitted_at: options.admittedAt ?? new Date().toISOString(),
    admitted_from_hash: `sha256:${digest}`,
    issue_repo: live.identity.repo,
  };
}

export function evaluateAdmittedTicket(ticket, options = {}) {
  const trackerId = String(ticket?.tracker_id ?? '').trim();
  const remote = String(ticket?.remote ?? '').trim();
  if (!/^[1-9]\d*$/.test(trackerId)) {
    return { ok: false, code: 'missing_tracker_id', message: 'ticket has no tracker_id' };
  }
  if (!remote) {
    return { ok: false, code: 'missing_remote', message: 'ticket has no remote' };
  }
  const parsed = parseIssueUrlIdentity(remote, {
    defaultHost: options.defaultHost ?? 'github.com',
  });
  if (!parsed) {
    return { ok: false, code: 'invalid_remote', message: 'ticket remote is not an issue URL' };
  }
  if (parsed.number !== Number(trackerId)) {
    return {
      ok: false,
      code: 'tracker_remote_mismatch',
      message: 'tracker_id does not match remote issue number',
    };
  }
  const expected = options.issueRepo
    ? normalizeRepoIdentity(options.issueRepo, { defaultHost: options.defaultHost ?? 'github.com' })
    : null;
  if (options.issueRepo && !expected) {
    return { ok: false, code: 'invalid_issue_repo', message: 'configured issueRepo is invalid' };
  }
  if (expected && parsed.key !== expected.key) {
    return {
      ok: false,
      code: 'remote_repo_mismatch',
      message: 'ticket remote does not match configured issueRepo',
    };
  }
  if (options.liveIssue === undefined || options.liveIssue === null) {
    return { ok: false, code: 'live_issue_missing', message: 'live GitHub issue is unavailable' };
  }
  const live = validateLiveIssue(options.liveIssue, {
    issueRepo: options.issueRepo,
    issueNumber: parsed.number,
    expectedType: ticket?.type ?? null,
    typeLabels: options.typeLabels,
    allowRetiredLabels: options.allowRetiredLabels ?? true,
  });
  if (!live.ok) return live;
  if (live.identity.key !== `${parsed.key}#${parsed.number}`) {
    return {
      ok: false,
      code: 'live_issue_mismatch',
      message: 'live GitHub issue does not match ticket remote',
    };
  }
  return {
    ok: true,
    tracker_id: trackerId,
    remote,
    identity: live.identity,
    liveIssue: options.liveIssue,
    type: live.type,
  };
}

export function assertAdmittedTicket(ticket, options = {}) {
  const result = evaluateAdmittedTicket(ticket, options);
  if (!result.ok) throw new IssueFirstError(result.code, result.message, result);
  return result;
}

export function auditIssueFirstTickets(tickets = [], options = {}) {
  const liveIssues = Array.isArray(options.liveIssues) ? options.liveIssues : [];
  const liveByKey = new Map();
  for (const issue of liveIssues) {
    const identity = issueIdentity(issue, {
      issueRepo: options.issueRepo ?? '',
      defaultHost: options.defaultHost ?? 'github.com',
    });
    if (identity.ok) liveByKey.set(identity.key, issue);
  }
  const violations = [];
  const mapped = [];
  const seenTrackers = new Map();
  if (options.strict && Array.isArray(options.liveIssues)) {
    for (const live of liveIssues) {
      const retired = findRetiredInternalLabels(live?.labels ?? []);
      if (retired.length > 0) {
        violations.push({
          ref: null,
          issue: Number(live?.number) || null,
          code: 'retired_internal_label',
          message: `live issue still carries retired internal labels: ${retired.join(', ')}`,
          labels: retired,
        });
      }
    }
  }
  const strict = options.strict === true;
  for (const ticket of tickets ?? []) {
    const ref = ticket.ref ?? ticket.id ?? ticket.title ?? null;
    const trackerId = String(ticket.tracker_id ?? '').trim();
    const remote = String(ticket.remote ?? '').trim();
    let hasViolation = false;
    const legacyCompleted = ['done', 'dropped'].includes(
      String(ticket.tracker_status ?? ticket.state ?? ticket.status ?? '').toLowerCase(),
    );
    if (strict && !legacyCompleted) {
      const origin = String(ticket.origin ?? '').trim();
      if (!ADMISSION_ORIGINS.includes(origin)) {
        violations.push({
          ref,
          code: 'missing_admission_origin',
          message: 'formal ticket has no valid admission origin',
        });
        hasViolation = true;
      }
      const admittedAt = String(ticket.admitted_at ?? '').trim();
      if (!admittedAt || Number.isNaN(Date.parse(admittedAt))) {
        violations.push({
          ref,
          code: 'missing_admitted_at',
          message: 'formal ticket has no valid admitted_at timestamp',
        });
        hasViolation = true;
      }
      const admittedHash = String(ticket.admitted_from_hash ?? '').replace(/^sha256:/i, '');
      if (!/^[a-f0-9]{64}$/i.test(admittedHash)) {
        violations.push({
          ref,
          code: 'missing_admitted_from_hash',
          message: 'formal ticket has no valid admitted_from_hash',
        });
        hasViolation = true;
      }
    }
    if (/^[1-9]\d*$/.test(trackerId) && seenTrackers.has(trackerId)) {
      violations.push({
        ref,
        code: 'duplicate_tracker_id',
        message: `tracker_id ${trackerId} is already mapped to ${seenTrackers.get(trackerId)}`,
      });
      hasViolation = true;
    } else if (/^[1-9]\d*$/.test(trackerId)) {
      seenTrackers.set(trackerId, ref);
    }
    if (!/^[1-9]\d*$/.test(trackerId)) {
      violations.push({
        ref,
        code: 'missing_tracker_id',
        message: 'formal ticket has no tracker_id',
      });
      hasViolation = true;
    }
    if (!remote) {
      violations.push({ ref, code: 'missing_remote', message: 'formal ticket has no remote' });
      hasViolation = true;
    }
    let identity = null;
    if (remote) {
      const parsed = parseIssueUrlIdentity(remote, {
        defaultHost: options.defaultHost ?? 'github.com',
      });
      const expected = options.issueRepo
        ? normalizeRepoIdentity(options.issueRepo, {
            defaultHost: options.defaultHost ?? 'github.com',
          })
        : null;
      if (!parsed) {
        violations.push({ ref, code: 'invalid_remote', message: 'remote is not an issue URL' });
        hasViolation = true;
      } else if (expected && parsed.key !== expected.key) {
        violations.push({
          ref,
          code: 'remote_repo_mismatch',
          message: 'remote does not match issueRepo',
        });
        hasViolation = true;
      } else if (/^[1-9]\d*$/.test(trackerId) && parsed.number !== Number(trackerId)) {
        violations.push({
          ref,
          code: 'tracker_remote_mismatch',
          message: 'tracker_id does not match remote issue number',
        });
        hasViolation = true;
      } else {
        identity = parsed;
      }
    }
    if (options.liveIssues !== undefined) {
      const live = identity ? liveByKey.get(`${identity.key}#${identity.number}`) : null;
      if (!live) {
        violations.push({
          ref,
          code: 'live_issue_missing',
          message: 'formal ticket has no matching live GitHub issue',
        });
        hasViolation = true;
      } else if (strict) {
        const liveValidation = validateLiveIssue(live, {
          issueRepo: options.issueRepo ?? '',
          issueNumber: identity?.number ?? null,
          expectedType: ticket.type ?? null,
          typeLabels: options.typeLabels,
          allowRetiredLabels: true,
          defaultHost: options.defaultHost ?? 'github.com',
        });
        if (!liveValidation.ok) {
          violations.push({
            ref,
            code: liveValidation.code,
            message: liveValidation.message,
          });
          hasViolation = true;
        }
      }
    }
    if (!hasViolation) mapped.push(ticket);
  }
  return { ok: violations.length === 0, violations, mapped, checked: (tickets ?? []).length };
}

function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function cleanRetiredLabels(labels, warnings) {
  if (!Array.isArray(labels)) return labels;
  const kept = [];
  for (const label of labels) {
    if (isRetiredInternalLabel(label)) {
      warnings.push(`removed retired internal label ${JSON.stringify(label)} during migration`);
    } else {
      kept.push(label);
    }
  }
  return kept;
}

export function migratePolicyV1ToV2(raw, options = {}) {
  if (!isObject(raw)) return { policy: raw, warnings: [] };
  if (raw.version === 2) return { policy: cloneJson(raw), warnings: [] };
  const warnings = [];
  const topMode = ['observe', 'assist', 'auto'].includes(raw.mode) ? raw.mode : 'observe';
  const intakeRaw = isObject(raw.intake) ? raw.intake : {};
  const consumeRaw = isObject(raw.consume) ? cloneJson(raw.consume) : {};
  const intakeMode = intakeRaw.mode === 'off' ? 'off' : topMode;
  const issueEdit = intakeRaw.issue_edit ?? 'warn';
  const contentDrift =
    issueEdit === 'sync' ? 'explicit_sync' : issueEdit === 'pause' ? 'hold' : 'record';
  if (intakeRaw.issue_edit && issueEdit !== contentDrift) {
    warnings.push(
      `intake.issue_edit=${issueEdit} migrated to intake.content_drift=${contentDrift}`,
    );
  }
  const excluded = cleanRetiredLabels(consumeRaw.exclude_labels ?? [], warnings) ?? [];
  if (consumeRaw.command_users !== undefined) {
    warnings.push('consume.command_users migrated to intake.control.command_users');
  }
  if (consumeRaw.lease_ttl_minutes !== undefined) {
    warnings.push('consume.lease_ttl_minutes migrated to intake.control.lease_ttl_minutes');
  }
  const leaseTtl = intakeRaw.control?.lease_ttl_minutes ?? consumeRaw.lease_ttl_minutes ?? 180;
  const commandUsers =
    intakeRaw.control?.command_users ?? consumeRaw.command_users ?? 'maintainers';
  delete consumeRaw.command_users;
  delete consumeRaw.lease_ttl_minutes;
  consumeRaw.mode = topMode;
  consumeRaw.exclude_labels = excluded;
  consumeRaw.scope_labels = cleanRetiredLabels(consumeRaw.scope_labels ?? [], warnings) ?? [];

  const oldTriage = isObject(intakeRaw.triage) ? intakeRaw.triage : {};
  const oldRules = Array.isArray(oldTriage.rules) ? oldTriage.rules : [];
  const requestedProfile =
    options.triageModelProfile ?? options.triage_model_profile ?? oldTriage.model_profile ?? null;
  if (oldTriage.mode === 'opt_in' || oldRules.length > 0) {
    warnings.push(
      'legacy keyword triage rules were removed; automatic classification stays disabled unless a triage model profile is explicitly selected',
    );
  }
  if (requestedProfile) {
    warnings.push(`triage proposals use explicitly selected model profile ${requestedProfile}`);
  }
  const triageMode = options.enableProposal && requestedProfile ? 'proposal' : 'off';
  let feedback = isObject(intakeRaw.external_feedback)
    ? cloneJson(intakeRaw.external_feedback)
    : isObject(raw.external_feedback)
      ? cloneJson(raw.external_feedback)
      : { enabled: false };
  if (!isObject(feedback)) feedback = { enabled: false };
  if (options.allowExternalAutoAcceptLowRisk === true) {
    feedback.require_human_acceptance = false;
  }
  const v2 = {
    version: 2,
    enabled: raw.enabled,
    timezone: raw.timezone,
    intake: {
      mode: intakeMode,
      admission: 'issue_first',
      default_target: intakeRaw.default_target ?? 'backlog',
      content_drift: contentDrift,
      type_labels: cloneJson(intakeRaw.type_labels) ?? {
        story: ['story', 'type:story'],
        spike: ['spike', 'type:spike'],
        bug: ['bug', 'type:bug'],
        epic: ['epic', 'type:epic'],
      },
      triage: {
        mode: triageMode,
        ...(requestedProfile ? { model_profile: requestedProfile } : {}),
        author_associations: cloneJson(oldTriage.author_associations) ?? ['OWNER', 'MEMBER'],
        require_human_for: ['external_feedback', 'high_risk', 'needs_clarification'],
      },
      external_feedback: feedback,
      control: {
        command_users: commandUsers,
        human_gate_labels:
          intakeRaw.control?.human_gate_labels ??
          excluded.filter((label) => !isRetiredInternalLabel(label)),
        lease_ttl_minutes: leaseTtl,
      },
      legacy_backfill: 'closed',
    },
    consume: consumeRaw,
    models: cloneJson(raw.models),
    schedule: cloneJson(raw.schedule),
  };
  return { policy: v2, warnings };
}

export function normalizePolicyV2Shape(raw) {
  const errors = [];
  const checkKeys = (obj, allowed, path) => {
    if (!isObject(obj)) return;
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key)) errors.push(`${path}.${key}: unknown key (未知字段)`);
    }
  };
  if (!isObject(raw)) return { ok: false, errors: ['policy: root must be a TOML table'] };
  for (const [path, value] of [
    ['intake', raw.intake],
    ['consume', raw.consume],
    ['models', raw.models],
    ['schedule', raw.schedule],
  ]) {
    if (value !== undefined && !isObject(value)) {
      errors.push(`${path}: must be a table (必须为表)`);
    }
  }
  for (const path of [
    'intake.type_labels',
    'intake.triage',
    'intake.external_feedback',
    'intake.control',
    'intake.external_feedback.acceptance',
    'intake.external_feedback.analysis',
    'intake.external_feedback.status_labels',
  ]) {
    const value = path.split('.').reduce((current, key) => current?.[key], raw);
    if (value !== undefined && !isObject(value)) {
      errors.push(`${path}: must be a table (必须为表)`);
    }
  }
  const typeLabels = raw.intake?.type_labels;
  if (isObject(typeLabels)) {
    for (const [type, aliases] of Object.entries(typeLabels)) {
      if (
        !Array.isArray(aliases) ||
        aliases.length === 0 ||
        aliases.some((label) => typeof label !== 'string' || !label.trim())
      ) {
        errors.push(`intake.type_labels.${type}: must be a non-empty list of labels`);
      }
    }
  }
  for (const [path, value] of [
    ['intake.triage.author_associations', raw.intake?.triage?.author_associations],
    ['intake.triage.require_human_for', raw.intake?.triage?.require_human_for],
    ['intake.control.human_gate_labels', raw.intake?.control?.human_gate_labels],
    ['intake.external_feedback.templates', raw.intake?.external_feedback?.templates],
    ['consume.statuses', raw.consume?.statuses],
    ['consume.scope_labels', raw.consume?.scope_labels],
    ['consume.exclude_labels', raw.consume?.exclude_labels],
    ['consume.allowed_paths', raw.consume?.allowed_paths],
    ['consume.forbid_paths', raw.consume?.forbid_paths],
  ]) {
    if (value !== undefined && !Array.isArray(value)) {
      errors.push(`${path}: must be a list (必须为列表)`);
    }
  }
  checkKeys(
    raw,
    ['version', 'enabled', 'timezone', 'intake', 'consume', 'models', 'schedule'],
    'policy',
  );
  checkKeys(
    raw.intake,
    [
      'mode',
      'admission',
      'default_target',
      'content_drift',
      'type_labels',
      'triage',
      'external_feedback',
      'control',
      'legacy_backfill',
    ],
    'intake',
  );
  checkKeys(
    raw.intake?.triage,
    ['mode', 'model_profile', 'author_associations', 'require_human_for'],
    'intake.triage',
  );
  checkKeys(
    raw.intake?.control,
    ['command_users', 'human_gate_labels', 'lease_ttl_minutes'],
    'intake.control',
  );
  checkKeys(
    raw.intake?.external_feedback,
    [
      'enabled',
      'require_human_acceptance',
      'auto_accept_low_risk',
      'author_associations',
      'max_body_chars',
      'max_comments',
      'max_per_run',
      'max_per_author_open',
      'acceptance',
      'analysis',
      'status_labels',
      'templates',
    ],
    'intake.external_feedback',
  );
  checkKeys(
    raw.consume,
    [
      'mode',
      'statuses',
      'max_parallel',
      'max_attempts',
      'implement_timeout_minutes',
      'review_timeout_minutes',
      'retry_backoff_minutes',
      'scope_labels',
      'exclude_labels',
      'auto_merge',
      'require_ci_green',
      'max_changed_files',
      'allowed_paths',
      'forbid_paths',
      'max_daily_runs',
      'accept_unmerged_close',
      'ci_timeout_minutes',
    ],
    'consume',
  );
  if (raw.intake?.admission !== 'issue_first') {
    errors.push('intake.admission: must be "issue_first"');
  }
  return { ok: errors.length === 0, errors };
}

export function assertPolicyKeysV2(raw) {
  const result = normalizePolicyV2Shape(raw);
  if (!result.ok) {
    throw new IssueFirstError('invalid_policy_v2', result.errors.join('; '), result);
  }
  return true;
}

export { canonicalJson, cloneJson };
