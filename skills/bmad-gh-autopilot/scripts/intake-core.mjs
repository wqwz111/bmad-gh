#!/usr/bin/env node

/**
 * Shared issue-first Intake domain primitives.
 *
 * Owns repository-qualified issue identity, admission provenance, lifecycle
 * and evidence metadata, scratch-draft classification, the entry-point
 * inventory, and the Ticket => live GitHub Issue invariants shared by the
 * readiness, consume, and PR entry points.
 */

import { createHash } from 'node:crypto';

export const ADMISSION_ORIGINS = Object.freeze([
  'planned_issue',
  'external_feedback',
  'legacy_backfill',
]);

export const TICKET_LIFECYCLE_STATES = Object.freeze([
  'draft',
  'planned',
  'admitted',
  'ready',
  'in_progress',
  'review',
  'blocked',
  'done',
  'dropped',
]);

const EVIDENCE_FIELDS = Object.freeze([
  'tracker_id',
  'remote',
  'origin',
  'admitted_at',
  'admitted_from_hash',
]);

export const ADMISSION_EVIDENCE_TABLE = Object.freeze(
  Object.fromEntries(
    ADMISSION_ORIGINS.map((origin) => [
      origin,
      Object.freeze({
        origin,
        lifecycle: 'admitted',
        required_fields: EVIDENCE_FIELDS,
        description:
          origin === 'planned_issue'
            ? '本地规划工单必须先获得 live GitHub Issue，再进入 ready/consume/PR 路径。'
            : origin === 'external_feedback'
              ? '外部反馈经接纳后绑定 live GitHub Issue 与来源哈希。'
              : '旧工单仅可通过显式 backfill 绑定 live GitHub Issue。',
      }),
    ]),
  ),
);

export const ENTRY_POINT_INVENTORY = Object.freeze([
  Object.freeze({
    id: 'tickets-add',
    phase: 'create',
    path: '_bmad/method/scripts/tickets.py',
    command: 'tickets.py add',
    invariant:
      'tickets.py add 是暂存入口：本地新增正式工单在绑定 live Issue 身份前不会进入 ready/consume/PR 路径',
  }),
  Object.freeze({
    id: 'feedback-acceptance',
    phase: 'create',
    path: 'skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs',
    command: 'acceptFeedbackProposal',
    invariant: '接纳外部反馈时写入 tracker_id、remote、origin 与来源哈希',
  }),
  Object.freeze({
    id: 'autopilot-intake',
    phase: 'create',
    path: 'skills/bmad-gh-autopilot/scripts/autopilot.mjs',
    command: 'consume/materialize',
    invariant: 'Autopilot 在 ready/consume 前校验 Ticket => live GitHub Issue',
  }),
  Object.freeze({
    id: 'story-sync',
    phase: 'consume',
    path: 'skills/bmad-gh-story-sync/scripts/sync-github-status.mjs',
    command: 'sync-github-status',
    invariant: '正式工单缺少 live Issue 身份时 fail-closed，scratch 草稿跳过',
  }),
  Object.freeze({
    id: 'github-ops',
    phase: 'consume',
    path: 'skills/bmad-gh-github-ops/scripts/github-ops.mjs',
    command: 'pr-checks',
    invariant: 'PR 路径拒绝缺少 tracker_id/remote 或仓库不匹配的正式工单',
  }),
  Object.freeze({
    id: 'story-ready',
    phase: 'consume',
    path: '_bmad/method/scripts/tickets.py',
    command: 'tickets.py next --synced',
    invariant: 'ready 路径隐藏缺少 live Issue 身份的正式工单并报告缺口',
  }),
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

function text(value) {
  return String(value ?? '').trim();
}

const REPO_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;
const HOST_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

function validHost(value) {
  const host = text(value).toLowerCase();
  return Boolean(host) && host.length <= 253 && HOST_RE.test(host) && !host.includes('..');
}

function validRepoPart(value, allowHost = false) {
  const part = text(value);
  if (!part || part === '.' || part === '..') return false;
  return allowHost ? HOST_RE.test(part) && !part.includes('..') : REPO_SEGMENT_RE.test(part);
}

function buildRepoIdentity(hostValue, ownerValue, nameValue) {
  const host = text(hostValue).toLowerCase();
  const owner = text(ownerValue);
  const name = text(nameValue);
  if (!validHost(host) || !validRepoPart(owner) || !validRepoPart(name)) return null;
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

function rawUrlAuthority(raw) {
  const withoutScheme = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  return withoutScheme.split(/[/?#]/, 1)[0] ?? '';
}

function hasForbiddenUrlParts(raw, parsed) {
  const authority = rawUrlAuthority(raw);
  return Boolean(
    parsed.username ||
      parsed.password ||
      parsed.port ||
      authority.includes('@') ||
      authority.includes(':') ||
      /[?#]/.test(raw) ||
      parsed.search ||
      parsed.hash,
  );
}

function canonicalIssueUrl(repo, number) {
  return `https://${repo.host}/${repo.owner}/${repo.name}/issues/${number}`;
}

export function normalizeRepoIdentity(repo, { defaultHost = 'github.com' } = {}) {
  if (typeof repo !== 'string' || !repo.trim()) return null;
  const raw = repo.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || hasForbiddenUrlParts(raw, parsed)) {
      return null;
    }
    const match = /^\/([^/]+)\/([^/]+)\/?$/.exec(parsed.pathname);
    if (!match) return null;
    return buildRepoIdentity(parsed.hostname, match[1], match[2]);
  }
  if (/[?#]/.test(raw)) return null;
  const parts = raw.replace(/\/+$/, '').split('/');
  if (parts.length !== 2 && parts.length !== 3) return null;
  if (parts.some((part) => !part)) return null;
  const host = parts.length === 3 ? parts[0] : defaultHost;
  return buildRepoIdentity(host, parts.at(-2), parts.at(-1));
}

export function parseIssueUrlIdentity(url, options = {}) {
  if (typeof url !== 'string' || !url.trim()) return null;
  const raw = url.trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || hasForbiddenUrlParts(raw, parsed)) {
    return null;
  }
  const match = /^\/([^/]+)\/([^/]+)\/issues\/([1-9]\d*)\/?$/.exec(parsed.pathname);
  if (!match) return null;
  const repo = buildRepoIdentity(parsed.hostname, match[1], match[2]);
  const number = Number(match[3]);
  if (!repo || !Number.isSafeInteger(number) || number <= 0) return null;
  return {
    ...repo,
    number,
    issueKey: `${repo.key}#${number}`,
    url: `${parsed.protocol}//${parsed.hostname.toLowerCase()}/${match[1]}/${match[2]}/issues/${number}`,
  };
}

export function issueIdentity(issue, options = {}) {
  const { issueRepo = '', expectedNumber = null, defaultHost = 'github.com' } = options;
  const hasIssueNumber = issue?.number !== undefined && issue?.number !== null && text(issue.number) !== '';
  const hasExpectedNumber =
    expectedNumber !== undefined && expectedNumber !== null && text(expectedNumber) !== '';
  const actualNumber = hasIssueNumber ? Number(issue.number) : null;
  const expected = hasExpectedNumber ? Number(expectedNumber) : null;
  if (hasIssueNumber && (!Number.isSafeInteger(actualNumber) || actualNumber <= 0)) {
    return { ok: false, code: 'invalid_issue_number', message: 'issue number must be positive' };
  }
  if (hasExpectedNumber && (!Number.isSafeInteger(expected) || expected <= 0)) {
    return { ok: false, code: 'invalid_issue_number', message: 'expected issue number must be positive' };
  }
  if (actualNumber !== null && expected !== null && actualNumber !== expected) {
    return {
      ok: false,
      code: 'issue_number_mismatch',
      message: `issue number ${actualNumber} does not match expected ${expected}`,
    };
  }
  const number = actualNumber ?? expected;
  if (!Number.isSafeInteger(number) || number <= 0) {
    return { ok: false, code: 'invalid_issue_number', message: 'issue number must be positive' };
  }
  const expectedRepo = issueRepo ? normalizeRepoIdentity(issueRepo, { defaultHost }) : null;
  if (issueRepo && !expectedRepo) {
    return { ok: false, code: 'invalid_issue_repo', message: 'configured issueRepo is invalid' };
  }
  let derived = null;
  if (text(issue?.url)) {
    derived = parseIssueUrlIdentity(issue.url, { defaultHost });
    if (!derived) {
      return { ok: false, code: 'invalid_issue_url', message: 'live issue URL is not a canonical issue URL' };
    }
  } else if (text(issue?.source_repo)) {
    const sourceRepo = normalizeRepoIdentity(issue.source_repo, { defaultHost });
    if (!sourceRepo) {
      return {
        ok: false,
        code: 'invalid_source_repo',
        message: 'live issue source_repo is invalid',
      };
    }
    derived = { ...sourceRepo, number, url: canonicalIssueUrl(sourceRepo, number) };
  } else if (text(issue?.remote)) {
    derived = parseIssueUrlIdentity(issue.remote, { defaultHost });
    if (!derived) {
      return { ok: false, code: 'invalid_remote', message: 'live issue remote is not an issue URL' };
    }
  }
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
    url: derived.url,
  };
}

export function issueLabelNames(issue) {
  return (issue?.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((label) => typeof label === 'string' && label.trim())
    .map((label) => label.trim());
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
  const defaultHost = options.defaultHost ?? 'github.com';
  const liveIssue = options.liveIssue ?? options.issue;
  const live = validateLiveIssue(liveIssue, {
    issueRepo: options.issueRepo,
    issueNumber: liveIssue?.number,
    typeLabels: options.typeLabels,
    defaultHost,
  });
  if (!live.ok) return live;
  let admittedAt = new Date().toISOString();
  if (options.admittedAt !== undefined) {
    if (!validIsoTimestamp(options.admittedAt)) {
      return {
        ok: false,
        code: 'invalid_admitted_at',
        message: 'admitted_at must be an ISO timestamp',
      };
    }
    admittedAt = text(options.admittedAt);
  }
  let suppliedDigest = null;
  if (options.admittedFromHash !== undefined && options.admittedFromHash !== null) {
    const parsed = parseSha256(options.admittedFromHash);
    if (!parsed.ok) {
      return {
        ok: false,
        code: 'invalid_admitted_from_hash',
        message: 'admitted_from_hash must be sha256:<64-hex> or 64 hex characters',
      };
    }
    suppliedDigest = parsed.hex;
  }
  let proposalDigest = null;
  if (options.proposalHash !== undefined && options.proposalHash !== null) {
    const parsed = parseSha256(options.proposalHash);
    if (!parsed.ok) {
      return {
        ok: false,
        code: 'invalid_proposal_hash',
        message: 'proposalHash must be sha256:<64-hex> or 64 hex characters',
      };
    }
    proposalDigest = parsed.hex;
  }
  const digest =
    proposalDigest ?? suppliedDigest ?? computeIssueSourceHash(liveIssue);
  return {
    ok: true,
    tracker_id: String(live.identity.number),
    remote: live.identity.url,
    origin: source,
    admitted_at: admittedAt,
    admitted_from_hash: `sha256:${digest}`,
    issue_repo: live.identity.repo,
  };
}

export function evaluateAdmittedTicket(ticket, options = {}) {
  const trackerId = text(ticket?.tracker_id);
  const remote = text(ticket?.remote);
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
    defaultHost: options.defaultHost ?? 'github.com',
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

function flagEnabled(value) {
  if (value === true) return true;
  return (
    String(value ?? '')
      .trim()
      .toLowerCase() === 'true'
  );
}

function hasIssueIdentity(ticket) {
  return Boolean(text(ticket?.tracker_id) || text(ticket?.remote));
}

export function isScratchDraft(ticket) {
  if (!isObject(ticket)) return false;
  if (hasIssueIdentity(ticket)) return false;
  if (flagEnabled(ticket.scratch) || flagEnabled(ticket.draft) || flagEnabled(ticket.planning)) {
    return true;
  }
  if (
    ticket.formal === false ||
    String(ticket.formal ?? '')
      .trim()
      .toLowerCase() === 'false'
  ) {
    return true;
  }
  const origin = text(ticket.origin).toLowerCase();
  if (['local_scratch', 'scratch', 'planning', 'draft'].includes(origin)) return true;
  const status = text(ticket.status).toLowerCase();
  return ['draft', 'planning', 'scratch'].includes(status);
}

export function isFormalTicket(ticket) {
  if (!isObject(ticket)) return false;
  const type = text(ticket.type).toLowerCase();
  if (type === 'plan' || type === 'result') return false;
  return !isScratchDraft(ticket);
}

function validSha256(value) {
  return parseSha256(value).ok;
}

function parseSha256(value) {
  const match = /^(?:sha256:)?([a-f0-9]{64})$/i.exec(text(value));
  return match ? { ok: true, hex: match[1].toLowerCase() } : { ok: false, hex: null };
}

function validIsoTimestamp(value) {
  const raw = text(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)) {
    return false;
  }
  return !Number.isNaN(Date.parse(raw));
}

export function auditIssueFirstTickets(tickets = [], options = {}) {
  const defaultHost = options.defaultHost ?? 'github.com';
  const liveIssues = Array.isArray(options.liveIssues) ? options.liveIssues : [];
  const liveByKey = new Map();
  for (const issue of liveIssues) {
    const identity = issueIdentity(issue, {
      issueRepo: options.issueRepo ?? '',
      defaultHost,
    });
    if (identity.ok) liveByKey.set(identity.key, issue);
  }
  const violations = [];
  const expectedRepo = options.issueRepo
    ? normalizeRepoIdentity(options.issueRepo, { defaultHost })
    : null;
  if (options.issueRepo && !expectedRepo) {
    violations.push({
      ref: null,
      code: 'invalid_issue_repo',
      message: 'configured issueRepo is invalid',
    });
  }
  const mapped = [];
  const scratch = [];
  const seenTrackers = new Map();
  const strict = options.strict === true;
  for (const ticket of tickets ?? []) {
    if (isScratchDraft(ticket)) {
      scratch.push(ticket);
      continue;
    }
    const ref = ticket.ref ?? ticket.id ?? ticket.title ?? null;
    const trackerId = text(ticket.tracker_id);
    const remote = text(ticket.remote);
    let hasViolation = false;
    const legacyCompleted = ['done', 'dropped'].includes(
      text(ticket.tracker_status ?? ticket.state ?? ticket.status).toLowerCase(),
    );
    const origin = text(ticket.origin);
    if (origin && !ADMISSION_ORIGINS.includes(origin)) {
      violations.push({
        ref,
        code: 'invalid_admission_origin',
        message: `formal ticket has unsupported admission origin ${JSON.stringify(origin)}`,
      });
      hasViolation = true;
    } else if (strict && !legacyCompleted) {
      if (!ADMISSION_ORIGINS.includes(origin)) {
        violations.push({
          ref,
          code: 'missing_admission_origin',
          message: 'formal ticket has no valid admission origin',
        });
        hasViolation = true;
      }
    }
    if (strict && !legacyCompleted) {
      const admittedAt = text(ticket.admitted_at);
      if (!admittedAt) {
        violations.push({
          ref,
          code: 'missing_admitted_at',
          message: 'formal ticket has no valid admitted_at timestamp',
        });
        hasViolation = true;
      } else if (!validIsoTimestamp(admittedAt)) {
        violations.push({
          ref,
          code: 'invalid_admitted_at',
          message: 'formal ticket has an invalid admitted_at timestamp',
        });
        hasViolation = true;
      }
      const hash = text(ticket.admitted_from_hash);
      if (!hash) {
        violations.push({
          ref,
          code: 'missing_admitted_from_hash',
          message: 'formal ticket has no valid admitted_from_hash',
        });
        hasViolation = true;
      } else if (!validSha256(hash)) {
        violations.push({
          ref,
          code: 'invalid_admitted_from_hash',
          message: 'formal ticket has an invalid admitted_from_hash',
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
        defaultHost,
      });
      if (!parsed) {
        violations.push({ ref, code: 'invalid_remote', message: 'remote is not an issue URL' });
        hasViolation = true;
      } else if (expectedRepo && parsed.key !== expectedRepo.key) {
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
      } else {
        const liveValidation = validateLiveIssue(live, {
          issueRepo: options.issueRepo ?? '',
          issueNumber: identity?.number ?? null,
          expectedType: ticket.type ?? null,
          typeLabels: options.typeLabels,
          defaultHost,
        });
        if (!liveValidation.ok) {
          violations.push({ ref, code: liveValidation.code, message: liveValidation.message });
          hasViolation = true;
        }
        if (strict && validSha256(ticket.admitted_from_hash)) {
          const recorded = parseSha256(ticket.admitted_from_hash).hex;
          const actual = computeIssueSourceHash(live);
          if (recorded !== actual) {
            violations.push({
              ref,
              code: 'admitted_from_hash_mismatch',
              message: 'admitted_from_hash does not match the live issue content',
            });
            hasViolation = true;
          }
        }
      }
    }
    if (!hasViolation) mapped.push(ticket);
  }
  return {
    ok: violations.length === 0,
    violations,
    mapped,
    checked: (tickets ?? []).length,
    scratch,
  };
}
