#!/usr/bin/env node

/**
 * Pure Intake state reducer and trusted comment-event parser.
 *
 * Comments are readable data, not an immutable ledger. The reducer therefore
 * sorts events deterministically, binds machine markers to source commands,
 * and fails closed when lease ownership or source evidence is ambiguous.
 */

import {
  INTAKE_MARKER_PREFIX,
  issueIdentity,
  issueLabelNames,
  issueTypeFromLabels,
  LEGACY_AUTOPILOT_MARKER_PREFIX,
  validateLiveIssue,
} from './intake-core.mjs';

const FEEDBACK_PROPOSAL_PREFIX = '<!-- bmad-gh-feedback:proposal ';
const FEEDBACK_ACCEPT_PREFIX = '<!-- bmad-gh-feedback:accept ';
const FEEDBACK_FEEDBACK_PREFIX = '<!-- bmad-gh-feedback:feedback ';
const KNOWN_AUTOMATION_LOGINS = new Set(['github-actions', 'github-actions[bot]']);
const COMMAND_RE =
  /^\/bmad\s+(status|run|pause|resume|retry|drop|accept|accept-feedback|admit|reject|clarify|model)(?:\s+(\S+))?\s*$/;
const MAX_MARKER_CHARS = 64_000;
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function normalizeLogin(login) {
  return String(login ?? '')
    .trim()
    .toLowerCase();
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function containsUnsafeKey(value) {
  if (Array.isArray(value)) return value.some(containsUnsafeKey);
  if (!isObject(value)) return false;
  for (const [key, item] of Object.entries(value)) {
    if (UNSAFE_KEYS.has(key) || containsUnsafeKey(item)) return true;
  }
  return false;
}

function parseFirstLineCommand(body) {
  if (typeof body !== 'string') return null;
  const firstLine = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return null;
  const match = COMMAND_RE.exec(firstLine);
  if (!match) return null;
  if (match[1] === 'model' && !match[2]) return null;
  return { command: match[1], ...(match[2] ? { argument: match[2] } : {}) };
}

function commandAuthorized(association, commandUsers) {
  const value = String(association ?? '').toUpperCase();
  if (commandUsers === 'any') return Boolean(value);
  if (commandUsers === 'collaborators') {
    return ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(value);
  }
  return ['OWNER', 'MEMBER'].includes(value);
}

function readBalancedJson(body, start) {
  if (body[start] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < body.length; index++) {
    const char = body[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) {
        const close = body.indexOf('-->', index + 1);
        if (close < 0) return null;
        const tail = body.slice(index + 1, close).trim();
        if (tail) return null;
        return { end: close + 3, text: body.slice(start, index + 1) };
      }
    }
  }
  return null;
}

function scanTrustedMarkers(body) {
  const markers = [];
  if (typeof body !== 'string' || !body) return markers;
  let cursor = 0;
  while (cursor < body.length) {
    const start = body.indexOf('<!-- ', cursor);
    if (start < 0) break;
    let prefix = null;
    let kind = null;
    let after = -1;
    if (body.startsWith(INTAKE_MARKER_PREFIX, start)) {
      prefix = 'intake';
      after = start + INTAKE_MARKER_PREFIX.length;
    } else if (body.startsWith(LEGACY_AUTOPILOT_MARKER_PREFIX, start)) {
      prefix = 'autopilot';
      after = start + LEGACY_AUTOPILOT_MARKER_PREFIX.length;
    } else if (body.startsWith(FEEDBACK_PROPOSAL_PREFIX, start)) {
      prefix = 'feedback';
      kind = 'proposal';
      after = start + FEEDBACK_PROPOSAL_PREFIX.length;
    } else if (body.startsWith(FEEDBACK_ACCEPT_PREFIX, start)) {
      prefix = 'feedback';
      kind = 'accept';
      after = start + FEEDBACK_ACCEPT_PREFIX.length;
    } else if (body.startsWith(FEEDBACK_FEEDBACK_PREFIX, start)) {
      prefix = 'feedback';
      kind = 'feedback';
      after = start + FEEDBACK_FEEDBACK_PREFIX.length;
    } else {
      cursor = start + 5;
      continue;
    }
    if (!kind) {
      let cursorKind = after;
      while (cursorKind < body.length && /[a-z-]/.test(body[cursorKind])) cursorKind++;
      kind = body.slice(after, cursorKind);
      after = cursorKind;
      while (after < body.length && /\s/.test(body[after])) after++;
    }
    const parsed = readBalancedJson(body, after);
    if (!kind || !parsed) {
      markers.push({ prefix, kind: kind || null, invalid: 'malformed_marker' });
      cursor = Math.max(after + 1, start + 5);
      continue;
    }
    let data = null;
    try {
      data = JSON.parse(parsed.text);
    } catch {
      markers.push({ prefix, kind, invalid: 'marker_json_invalid' });
      cursor = parsed.end;
      continue;
    }
    if (!isObject(data) || containsUnsafeKey(data) || parsed.text.length > MAX_MARKER_CHARS) {
      markers.push({ prefix, kind, invalid: 'marker_shape_invalid' });
      cursor = parsed.end;
      continue;
    }
    markers.push({ prefix, kind, data });
    cursor = parsed.end;
  }
  return markers;
}

function commentTimestamp(comment) {
  const value = new Date(comment?.createdAt ?? comment?.created_at ?? 0).getTime();
  return Number.isFinite(value) ? value : 0;
}

function compareEvents(left, right) {
  return (
    left.timestamp - right.timestamp ||
    left.commentIdNumber - right.commentIdNumber ||
    String(left.kind).localeCompare(String(right.kind)) ||
    left.order - right.order
  );
}

export function parseIntakeMarkers(comments = [], options = {}) {
  const commandUsers = options.commandUsers ?? 'maintainers';
  const trustedLogins = new Set(
    [...KNOWN_AUTOMATION_LOGINS, options.viewerLogin, ...(options.trustedLogins ?? [])]
      .filter(Boolean)
      .map(normalizeLogin),
  );
  const commentsById = new Map();
  for (const comment of comments ?? []) {
    if (comment?.id !== undefined && comment?.id !== null) {
      commentsById.set(String(comment.id), comment);
    }
  }
  const events = [];
  const invalid = [];
  let legacy = false;
  let order = 0;
  for (const comment of comments ?? []) {
    const login = normalizeLogin(
      comment?.author?.login ?? comment?.author_login ?? comment?.authorLogin,
    );
    if (!login || !trustedLogins.has(login)) continue;
    for (const found of scanTrustedMarkers(comment.body)) {
      if (found.invalid) {
        invalid.push({
          comment_id: comment.id ?? null,
          prefix: found.prefix,
          kind: found.kind,
          reason: found.invalid,
        });
        continue;
      }
      const kind =
        found.prefix === 'feedback' && found.kind === 'accept' ? 'feedback-accept' : found.kind;
      const data = found.data;
      const sourceCommentId = data.comment_id ?? data.source_comment_id ?? null;
      const binding = { approved: 'run', retry: 'retry', model: 'model' }[kind];
      if (
        (binding || kind === 'command' || (kind === 'accepted' && sourceCommentId)) &&
        sourceCommentId
      ) {
        const original = sourceCommentId ? commentsById.get(String(sourceCommentId)) : null;
        if (!original) {
          invalid.push({
            comment_id: comment.id ?? null,
            kind,
            reason: 'source_comment_missing',
          });
          continue;
        }
        const command = parseFirstLineCommand(original.body);
        const association = original.authorAssociation ?? original.author_association ?? 'NONE';
        if (!command) {
          invalid.push({ comment_id: comment.id ?? null, kind, reason: 'source_command_invalid' });
          continue;
        }
        if (!commandAuthorized(association, commandUsers)) {
          invalid.push({
            comment_id: comment.id ?? null,
            kind,
            reason: 'unauthorized_source_command',
          });
          continue;
        }
        if (
          ((binding || kind === 'accepted') && command.command !== (binding ?? 'accept')) ||
          (kind === 'command' && command.command !== data.command)
        ) {
          invalid.push({ comment_id: comment.id ?? null, kind, reason: 'source_command_mismatch' });
          continue;
        }
      }
      const prefixLegacy = found.prefix !== 'intake';
      if (prefixLegacy) legacy = true;
      events.push({
        kind,
        data: { ...data },
        prefix: found.prefix,
        legacy: prefixLegacy,
        commentId: comment.id ?? null,
        commentIdNumber: Number(comment.id) || 0,
        timestamp: commentTimestamp(comment),
        createdAt:
          comment.createdAt ??
          comment.created_at ??
          (commentTimestamp(comment) ? new Date(commentTimestamp(comment)).toISOString() : null),
        author: login,
        sourceCommentId: sourceCommentId ? String(sourceCommentId) : null,
        order: order++,
      });
    }
  }
  events.sort(compareEvents);
  const byKind = {};
  for (const event of events) {
    const list = byKind[event.kind] ?? [];
    list.push(event);
    byKind[event.kind] = list;
  }
  return { events, byKind, invalid, legacy };
}

function directCommandEvents(comments, commandUsers) {
  const events = [];
  let order = 0;
  for (const comment of comments ?? []) {
    const command = parseFirstLineCommand(comment?.body);
    if (!command) continue;
    const association = comment.authorAssociation ?? comment.author_association ?? 'NONE';
    if (!commandAuthorized(association, commandUsers)) continue;
    events.push({
      kind: 'command',
      data: {
        version: 1,
        command: command.command,
        ...(command.argument ? { argument: command.argument } : {}),
        comment_id: comment.id ?? null,
        direct: true,
      },
      prefix: 'command',
      legacy: false,
      commentId: comment.id ?? null,
      commentIdNumber: Number(comment.id) || 0,
      timestamp: commentTimestamp(comment),
      createdAt: comment.createdAt ?? null,
      author: normalizeLogin(comment?.author?.login),
      sourceCommentId: comment.id !== undefined ? String(comment.id) : null,
      order: order++,
    });
  }
  events.sort(compareEvents);
  return events;
}

function normalizedPolicyControl(policy) {
  return {
    maxAttempts: policy?.consume?.max_attempts ?? 3,
    commandUsers:
      policy?.intake?.control?.command_users ?? policy?.consume?.command_users ?? 'maintainers',
    humanGateLabels:
      policy?.intake?.control?.human_gate_labels ??
      (policy?.consume?.exclude_labels ?? []).filter((label) =>
        ['needs-human'].includes(String(label).toLowerCase()),
      ),
    excludeLabels: policy?.consume?.exclude_labels ?? [],
    leaseTtlMinutes:
      policy?.intake?.control?.lease_ttl_minutes ?? policy?.consume?.lease_ttl_minutes ?? 180,
    contentDrift: policy?.intake?.content_drift ?? 'hold',
    statusLabels: policy?.status_labels ?? {
      backlog: 'backlog',
      'in-progress': 'in-progress',
      review: 'review',
    },
  };
}

function ensureNoDuplicateDirectCommands(events) {
  const markerSources = new Set(
    events
      .filter((event) => event.kind === 'command' && !event.data.direct && event.sourceCommentId)
      .map((event) => event.sourceCommentId),
  );
  return events.filter(
    (event) =>
      !(event.kind === 'command' && event.data.direct && markerSources.has(event.sourceCommentId)),
  );
}

function markerMatchesSource(event, issueRepo) {
  const data = event.data ?? {};
  if (data.issue !== undefined && Number(data.issue) !== Number(event.issueNumber)) return false;
  if (issueRepo && data.source_repo) {
    const identity = issueIdentity(
      {
        number: event.issueNumber,
        url: `https://github.com/${data.source_repo}/issues/${event.issueNumber}`,
      },
      { issueRepo },
    );
    if (!identity.ok) return false;
  }
  if (issueRepo && data.remote) {
    const parsed = issueIdentity({ number: event.issueNumber, url: data.remote }, { issueRepo });
    if (!parsed.ok) return false;
  }
  return true;
}

export function reduceIntakeState(options = {}) {
  const issue = options.issue ?? null;
  const comments = options.comments ?? issue?.comments ?? [];
  const policy = options.policy ?? {};
  const control = normalizedPolicyControl(policy);
  const nowMs = new Date(options.now ?? Date.now()).getTime();
  const issueRepo = options.issueRepo ?? issue?.source_repo ?? '';
  const parsed =
    options.markers ??
    parseIntakeMarkers(comments, {
      commandUsers: control.commandUsers,
      viewerLogin: options.viewerLogin,
      trustedLogins: options.trustedLogins,
    });
  const direct = directCommandEvents(comments, control.commandUsers);
  const rawEvents = [...parsed.events, ...direct]
    .map((event) => ({ ...event, issueNumber: issue?.number ?? options.issueNumber }))
    .sort(compareEvents);
  const events = ensureNoDuplicateDirectCommands(rawEvents);
  const invalid = [...(parsed.invalid ?? [])];
  const issueNumber = Number(issue?.number ?? options.issueNumber ?? 0);
  const liveValidation = issue
    ? validateLiveIssue(issue, {
        issueRepo,
        issueNumber,
        typeLabels: policy?.intake?.type_labels,
        allowRetiredLabels: true,
      })
    : { ok: false, code: 'live_issue_missing', message: 'live issue is unavailable' };
  const labels = issueLabelNames(issue);
  const labelSet = new Set(labels.map((label) => label.toLowerCase()));
  const legacyLabels = labels.filter((label) => label.toLowerCase().startsWith('autopilot:'));
  const typeInfo = issueTypeFromLabels(labels, policy?.intake?.type_labels);
  const policyEvents = [];
  const acceptedEvents = [];
  const retryEvents = [];
  const failureEvents = [];
  const runEvents = [];
  const leases = [];
  const approvalEvents = [];
  let paused = legacyLabels.some((label) => label.toLowerCase() === 'autopilot:paused');
  let contentDriftHold = false;
  let closeConflict = false;
  let droppedByEvent = false;
  let retryAuthorized = false;
  let accepted = false;
  let approved = Boolean(options.approved);
  let admitAuthorized = false;
  let admittedType = null;
  let decision = null;
  let latestPauseAt = paused ? -1 : 0;
  let latestResumeAt = 0;
  for (const event of events) {
    if (!markerMatchesSource(event, issueRepo)) {
      invalid.push({
        comment_id: event.commentId,
        kind: event.kind,
        reason: 'source_issue_mismatch',
      });
      continue;
    }
    if (event.kind === 'command') {
      const command = event.data?.command;
      if (command === 'pause') {
        latestPauseAt = Math.max(latestPauseAt, event.timestamp);
        paused = true;
      } else if (command === 'resume') {
        latestResumeAt = Math.max(latestResumeAt, event.timestamp);
        paused = latestPauseAt > latestResumeAt;
      } else if (command === 'drop') {
        droppedByEvent = true;
      } else if (command === 'retry') {
        retryEvents.push(event);
      } else if (command === 'accept') {
        acceptedEvents.push(event);
      }
    } else if (event.kind === 'pause') {
      latestPauseAt = Math.max(latestPauseAt, event.timestamp);
      paused = true;
    } else if (event.kind === 'resume') {
      latestResumeAt = Math.max(latestResumeAt, event.timestamp);
      paused = latestPauseAt > latestResumeAt;
    } else if (event.kind === 'retry') {
      retryEvents.push(event);
    } else if (event.kind === 'approved') {
      approvalEvents.push(event);
    } else if (
      event.kind === 'accepted' ||
      event.kind === 'accept' ||
      event.kind === 'feedback-accept' ||
      (event.kind === 'feedback' && event.data?.accepted === true)
    ) {
      acceptedEvents.push(event);
    } else if (event.kind === 'run') {
      runEvents.push(event);
      if (String(event.data?.status ?? '').toLowerCase() === 'failed') failureEvents.push(event);
    } else if (event.kind === 'lease') {
      leases.push(event);
    } else if (event.kind === 'failure') {
      failureEvents.push(event);
    } else if (event.kind === 'content-drift') {
      contentDriftHold = control.contentDrift === 'hold' || event.data?.hold === true;
      policyEvents.push(event);
    } else if (event.kind === 'close-conflict') {
      closeConflict = true;
      policyEvents.push(event);
    } else if (event.kind === 'admit') {
      admitAuthorized = true;
      admittedType = event.data?.type ?? null;
      policyEvents.push(event);
    } else if (event.kind === 'decision') {
      decision = event.data?.decision ?? null;
      if (decision === 'clarify') closeConflict = true;
      if (decision === 'admit') {
        admitAuthorized = true;
        admittedType = event.data?.type ?? admittedType;
      }
      policyEvents.push(event);
    } else if (event.kind === 'audit') {
      if (event.data?.kind === 'unmerged-close') closeConflict = true;
      if (
        (event.data?.kind === 'issue-edit' &&
          ['pause', 'hold'].includes(String(event.data?.action ?? '').toLowerCase())) ||
        ['external-feedback-change', 'external-feedback-reopen'].includes(event.data?.kind)
      ) {
        contentDriftHold = true;
      }
      policyEvents.push(event);
    } else if (event.kind === 'proposal' || event.kind === 'triage') {
      policyEvents.push(event);
    }
  }
  if (latestResumeAt > 0 && latestResumeAt > latestPauseAt) paused = false;
  const latestRetryTimestamp = retryEvents.length
    ? Math.max(...retryEvents.map((event) => event.timestamp))
    : 0;
  const normalizedRuns = runEvents
    .map((event) => {
      const data = event.data ?? {};
      const timestamps = [data.finished_at, data.started_at, data.at, event.createdAt]
        .map((value) => new Date(value ?? 0).getTime())
        .filter(Number.isFinite);
      return {
        event,
        data,
        status: String(data.status ?? '').toLowerCase(),
        timestamp: timestamps.length ? Math.max(...timestamps) : event.timestamp,
        runId: String(data.run_id ?? ''),
      };
    })
    .sort(
      (left, right) =>
        left.timestamp - right.timestamp ||
        left.event.commentIdNumber - right.event.commentIdNumber,
    );
  const latestFailure =
    normalizedRuns.filter((run) => run.status === 'failed').at(-1) ?? failureEvents.at(-1) ?? null;
  const failureTimestamp = latestFailure
    ? (latestFailure.timestamp ??
      new Date(
        latestFailure.data?.finished_at ??
          latestFailure.data?.started_at ??
          latestFailure.createdAt ??
          0,
      ).getTime())
    : 0;
  const latestFailureData = latestFailure?.data ?? {};
  const latestSuccessTimestamp =
    normalizedRuns.filter((run) => run.status === 'succeeded').at(-1)?.timestamp ?? 0;
  const failureIsCurrent = failureTimestamp > 0 && failureTimestamp >= latestSuccessTimestamp;
  retryAuthorized = latestRetryTimestamp > 0 && latestRetryTimestamp > failureTimestamp;
  const terminalFailed = Boolean(
    latestFailure &&
      !retryAuthorized &&
      (latestFailureData.retrying === false ||
        String(latestFailureData.retrying ?? '').toLowerCase() === 'false' ||
        latestFailureData.will_retry === false ||
        String(latestFailureData.will_retry ?? '').toLowerCase() === 'false' ||
        latestFailureData.terminal === true ||
        latestFailureData.recovery_failed === true ||
        latestFailure.event?.kind === 'failure' ||
        latestFailure.kind === 'failure'),
  );
  const terminalRunIds = new Set(
    normalizedRuns
      .filter((run) => ['failed', 'succeeded'].includes(run.status))
      .map((run) => run.runId)
      .filter(Boolean),
  );
  const activeByRun = new Map();
  for (const event of leases) {
    const data = event.data ?? {};
    if (!['claimed', 'running'].includes(String(data.status ?? '').toLowerCase())) continue;
    if (terminalRunIds.has(String(data.run_id ?? ''))) continue;
    const expires = new Date(data.expires_at ?? 0).getTime();
    if (!Number.isFinite(expires) || expires <= nowMs) continue;
    const runId = String(data.run_id ?? '');
    if (!runId) continue;
    const previous = activeByRun.get(runId);
    if (!previous || event.timestamp >= previous.timestamp)
      activeByRun.set(runId, { ...event, expires });
  }
  const activeLeases = [...activeByRun.values()].sort((a, b) => a.timestamp - b.timestamp);
  const leaseConflict = activeLeases.length > 1;
  const activeLease = leaseConflict ? null : (activeLeases[0] ?? null);
  const latestAcceptedTimestamp = acceptedEvents.length
    ? Math.max(...acceptedEvents.map((event) => event.timestamp))
    : 0;
  accepted = accepted || latestAcceptedTimestamp > 0;
  const latestApprovalTimestamp = approvalEvents.length
    ? Math.max(...approvalEvents.map((event) => event.timestamp))
    : 0;
  const latestRunTimestamp = normalizedRuns.at(-1)?.timestamp ?? 0;
  approved =
    approved || (latestApprovalTimestamp > 0 && latestApprovalTimestamp > latestRunTimestamp);
  const humanGateLabels = new Set(
    control.humanGateLabels.map((label) => String(label).toLowerCase()),
  );
  const needsHuman = labels.some((label) => humanGateLabels.has(label.toLowerCase()));
  const excludedLabels = new Set(control.excludeLabels.map((label) => String(label).toLowerCase()));
  const excludedByPolicy = labels.some((label) => excludedLabels.has(label.toLowerCase()));
  const hitl = labelSet.has('hitl') || options.ticket?.hitl === true;
  const hitlUnapproved = hitl && !approved;
  const externalFeedback =
    options.externalFeedback === true ||
    labels.some((label) => label.toLowerCase().startsWith('feedback:')) ||
    parsed.events.some((event) => event.data?.external === true);
  const externalAccepted =
    accepted ||
    options.ticket?.feedback_accepted === true ||
    options.ticket?.origin === 'external_feedback';
  const unacceptedExternalFeedback = externalFeedback && !externalAccepted;
  const proposalValid = options.proposalValid === true;
  const attemptNumbers = [
    ...leases.map((event) => Number(event.data?.attempt) || 0),
    ...normalizedRuns.map((run) => Number(run.data?.attempt) || 0),
  ];
  let attempt = attemptNumbers.length ? Math.max(...attemptNumbers) : 0;
  if (retryAuthorized) attempt = 0;
  const issueState = String(issue?.state ?? 'OPEN').toUpperCase();
  const stateReason = String(issue?.stateReason ?? issue?.state_reason ?? '').toUpperCase();
  const prMerged = options.pr?.merged === true || Boolean(options.pr?.mergedAt);
  const prOpen = ['OPEN', 'OPENED'].includes(String(options.pr?.state ?? '').toUpperCase());
  const completedByClose =
    issueState === 'CLOSED' && stateReason === 'COMPLETED' && (prMerged || accepted);
  const closedUnproven =
    issueState === 'CLOSED' && stateReason === 'COMPLETED' && !completedByClose;
  const droppedByClose = issueState === 'CLOSED' && stateReason === 'NOT_PLANNED';
  if (closedUnproven) closeConflict = true;
  const ticketAdmitted = Boolean(options.ticket?.tracker_id && options.admitted !== false);
  let lifecycle = 'Observed';
  if (!liveValidation.ok) lifecycle = 'Unavailable';
  else if (droppedByEvent || droppedByClose) lifecycle = 'Dropped';
  else if (completedByClose || prMerged) lifecycle = 'Completed';
  else if (unacceptedExternalFeedback) lifecycle = 'Quarantined';
  else if (ticketAdmitted) {
    if (prOpen) lifecycle = 'InReview';
    else if (activeLease) {
      lifecycle =
        String(activeLease.data?.status ?? '').toLowerCase() === 'running'
          ? 'InProgress'
          : 'Claimed';
    } else if (failureIsCurrent && !retryAuthorized) lifecycle = 'Failed';
    else if (!paused && !needsHuman && !hitlUnapproved && !leaseConflict) lifecycle = 'Queued';
    else lifecycle = 'Admitted';
  } else if (typeInfo.conflict) lifecycle = 'AwaitingDecision';
  else if (typeInfo.type || proposalValid || externalAccepted) lifecycle = 'Classified';
  else lifecycle = 'Observed';
  const dependencyBlocked = Boolean(
    options.dependencyBlocked || options.ticket?.blocked_at || options.ticket?.blocked_reason,
  );
  const scheduleWait = Boolean(options.scheduleWait || options.schedule?.consume_allowed === false);
  const maxAttempts = control.maxAttempts;
  const failClosedReasons = [];
  if (!liveValidation.ok) failClosedReasons.push(liveValidation.code ?? 'live_issue_missing');
  if (leaseConflict) failClosedReasons.push('lease_conflict');
  for (const item of invalid) {
    if (
      [
        'malformed_marker',
        'source_comment_missing',
        'source_command_invalid',
        'source_command_mismatch',
        'unauthorized_source_command',
        'marker_json_invalid',
        'marker_shape_invalid',
        'source_issue_mismatch',
      ].includes(item.reason)
    ) {
      failClosedReasons.push(item.reason);
    }
  }
  const failClosed = failClosedReasons.length > 0;
  const queueEligible =
    liveValidation.ok &&
    issueState === 'OPEN' &&
    ticketAdmitted &&
    !unacceptedExternalFeedback &&
    !paused &&
    !needsHuman &&
    !excludedByPolicy &&
    !hitlUnapproved &&
    !dependencyBlocked &&
    !scheduleWait &&
    !contentDriftHold &&
    !closeConflict &&
    !failClosed &&
    !activeLease &&
    !['Completed', 'Dropped', 'Failed', 'InReview', 'Quarantined', 'Unavailable'].includes(
      lifecycle,
    );
  return {
    issue: issueNumber || null,
    lifecycle: retryAuthorized && lifecycle === 'Failed' ? 'Queued' : lifecycle,
    type: typeInfo.type,
    typeConflict: typeInfo.conflict,
    paused,
    failed: failureIsCurrent && !retryAuthorized,
    terminalFailed,
    needsHuman,
    excludedByPolicy,
    hitlUnapproved,
    dependencyBlocked,
    scheduleWait,
    contentDriftHold,
    closeConflict,
    unacceptedExternalFeedback,
    proposalValid,
    approved,
    accepted,
    retryAuthorized,
    admitAuthorized,
    admittedType,
    decision,
    attempt,
    maxAttempts,
    activeLease,
    activeLeases,
    leaseConflict,
    failClosed,
    failClosedReasons: [...new Set(failClosedReasons)],
    queueEligible,
    legacy: { markers: parsed.legacy, labels: legacyLabels },
    events,
    invalidEvents: invalid,
    sourceValidation: liveValidation,
  };
}

export async function claimIntakeLease(options = {}) {
  const github = options.github;
  const issueNumber = Number(options.issueNumber);
  if (!github || !Number.isSafeInteger(issueNumber) || issueNumber <= 0) {
    return { claimed: false, reason: 'invalid_claim_request', failClosed: true };
  }
  const now = options.now ?? new Date().toISOString();
  const nowMs = new Date(now).getTime();
  const ttl =
    options.leaseTtlMinutes ??
    options.policy?.intake?.control?.lease_ttl_minutes ??
    options.policy?.consume?.lease_ttl_minutes ??
    180;
  const runId = String(options.runId ?? '').trim();
  if (!runId) return { claimed: false, reason: 'run_id_required', failClosed: true };
  let fresh;
  try {
    fresh = await github.issue(issueNumber, { refresh: true });
  } catch {
    return { claimed: false, reason: 'issue_reread_failed', failClosed: true };
  }
  if (!fresh) return { claimed: false, reason: 'issue_unavailable', failClosed: true };
  const before = reduceIntakeState({
    issue: fresh,
    policy: options.policy,
    now,
    issueRepo: options.issueRepo,
    ticket: options.ticket,
    proposalValid: options.proposalValid,
    viewerLogin: options.viewerLogin,
    trustedLogins: options.trustedLogins,
  });
  if (before.leaseConflict)
    return { claimed: false, reason: 'lease_conflict', failClosed: true, state: before };
  if (before.failClosed) {
    return {
      claimed: false,
      reason: before.failClosedReasons[0] ?? 'fail_closed',
      failClosed: true,
      state: before,
    };
  }
  if (before.paused) return { claimed: false, reason: 'paused', state: before };
  if (before.needsHuman) return { claimed: false, reason: 'needs_human', state: before };
  if (before.hitlUnapproved) return { claimed: false, reason: 'hitl', state: before };
  if (before.activeLease) return { claimed: false, reason: 'active_lease', state: before };
  if (String(fresh.state ?? '').toUpperCase() !== 'OPEN') {
    return { claimed: false, reason: 'issue_closed', state: before };
  }
  const lease = {
    version: 1,
    issue: issueNumber,
    ...(options.issueRepo ? { source_repo: options.issueRepo } : {}),
    run_id: runId,
    status: 'claimed',
    attempt: Number(options.attempt) || before.attempt + 1,
    created_at: now,
    expires_at: new Date(nowMs + ttl * 60_000).toISOString(),
    ttl_minutes: ttl,
    policy_hash: options.policyHash ?? null,
  };
  const body = [
    `${INTAKE_MARKER_PREFIX}lease ${JSON.stringify(lease)} -->`,
    '### 已领取 Intake 处理租约',
    '',
    `运行 ${runId} 已领取此工单的处理租约，将在写入后重新读取远程状态并复核唯一活跃租约。`,
  ].join('\n');
  try {
    await github.comment(issueNumber, body);
  } catch {
    return { claimed: false, reason: 'lease_comment_failed', failClosed: true, state: before };
  }
  let reread;
  try {
    reread = await github.issue(issueNumber, { refresh: true });
  } catch {
    return { claimed: false, reason: 'issue_reread_failed', failClosed: true, state: before };
  }
  const after = reduceIntakeState({
    issue: reread,
    policy: options.policy,
    now,
    issueRepo: options.issueRepo,
    ticket: options.ticket,
    proposalValid: options.proposalValid,
    viewerLogin: options.viewerLogin,
    trustedLogins: options.trustedLogins,
  });
  if (after.leaseConflict || after.failClosed) {
    return {
      claimed: false,
      reason: after.leaseConflict ? 'lease_conflict' : 'post_claim_validation_failed',
      failClosed: true,
      state: after,
    };
  }
  const own = after.activeLeases.find((item) => String(item.data?.run_id ?? '') === runId);
  if (!own || String(after.activeLease?.data?.run_id ?? '') !== runId) {
    return { claimed: false, reason: 'lease_conflict', failClosed: true, state: after };
  }
  return { claimed: true, reason: 'claimed', lease: own, state: after };
}

export { commandAuthorized, parseFirstLineCommand as parseIntakeCommand };
