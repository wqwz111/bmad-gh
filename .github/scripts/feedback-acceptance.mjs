#!/usr/bin/env node

/**
 * Shared explicit acceptance gate for external GitHub feedback proposals.
 *
 * This module only performs non-semantic hard-boundary checks. It never calls a model,
 * classifies, deduplicates, summarizes, infers ownership or falls back to rule results.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { feedbackLabelsOn, feedbackSourceHash } from './feedback-core.mjs';
import {
  collectReadonlyProposalReferences,
  computeFeedbackSourceHash,
  computeProposalDedupeKey,
  evaluateProposalFreshness,
  FEEDBACK_PROPOSAL_ROLE,
  FEEDBACK_PROPOSAL_SCHEMA_VERSION,
  FEEDBACK_PROPOSAL_VERSION,
  filterFeedbackSourceComments,
  hashFeedbackPolicy,
  parseFeedbackProposalMarkers,
  validateFeedbackProposal,
  validateProposalReferences,
} from './feedback-proposal.mjs';

export const FEEDBACK_ACCEPTANCE_RESULT_SCHEMA = 'bmad-gh-feedback-acceptance-result/v1';
export const FEEDBACK_ACCEPT_MARKER_PREFIX = '<!-- bmad-gh-feedback:accept ';
export const FEEDBACK_DUPLICATE_RESOLUTION_MARKER_PREFIX =
  '<!-- bmad-gh-feedback:duplicate-resolution ';
export const FEEDBACK_ACCEPTANCE_TYPES = Object.freeze(['story', 'spike', 'bug']);
export const FEEDBACK_ACCEPTANCE_DEFAULT_AUTHOR_ASSOCIATIONS = Object.freeze(['OWNER', 'MEMBER']);
export const FEEDBACK_HIGH_CONFIDENCE_DUPLICATE_THRESHOLD = 0.8;

const KNOWN_BOT_LOGINS = new Set(['github-actions', 'github-actions[bot]']);
const EXTERNAL_ASSOCIATIONS = new Set([
  'NONE',
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'MANNEQUIN',
]);
const KNOWN_ASSOCIATIONS = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'MANNEQUIN',
  'NONE',
]);
const LOCK_DIR_NAME = '.bmad-feedback-acceptance.lock';
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeLogin(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function normalizeAssociation(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

function normalizeIssueNumber(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value.trim())) return null;
  const number = Number(value.trim());
  return Number.isSafeInteger(number) ? number : null;
}

function sleepSync(ms) {
  Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
}

export function acceptanceAuthorAssociations(policy) {
  const configured = policy?.external_feedback?.acceptance?.author_associations;
  const list =
    Array.isArray(configured) && configured.length > 0
      ? configured
      : FEEDBACK_ACCEPTANCE_DEFAULT_AUTHOR_ASSOCIATIONS;
  return list.map(normalizeAssociation).filter((item) => item && !EXTERNAL_ASSOCIATIONS.has(item));
}

export function isAcceptanceAuthorized(association, policy) {
  const normalized = normalizeAssociation(association);
  if (!normalized || EXTERNAL_ASSOCIATIONS.has(normalized)) return false;
  return acceptanceAuthorAssociations(policy).includes(normalized);
}

function trustedAcceptanceComment(comment, options = {}) {
  const login = normalizeLogin(
    comment?.author?.login ?? comment?.author_login ?? comment?.authorLogin,
  );
  if (login && KNOWN_BOT_LOGINS.has(login)) return true;
  if (login && normalizeLogin(options.viewerLogin) === login) return true;
  if (login && (options.trustedLogins ?? []).some((item) => normalizeLogin(item) === login)) {
    return true;
  }
  return isAcceptanceAuthorized(
    comment?.authorAssociation ?? comment?.author_association ?? 'NONE',
    options.policy,
  );
}

function extractJsonMarker(body, prefix) {
  const text = String(body ?? '');
  const index = text.indexOf(prefix);
  if (index < 0) return null;
  const start = index + prefix.length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let cursor = start; cursor < text.length; cursor++) {
    const char = text[cursor];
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
        end = cursor;
        break;
      }
    }
  }
  if (end < 0) return { malformed: true };
  let close = end + 1;
  while (close < text.length && /\s/.test(text[close])) close++;
  if (!text.startsWith('-->', close)) return { malformed: true };
  try {
    return { data: JSON.parse(text.slice(start, end + 1)) };
  } catch {
    return { malformed: true };
  }
}

function firstLine(body) {
  return String(body ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
}

export function parseAcceptanceCommand(body) {
  const line = firstLine(body);
  if (!line) return null;
  const match = /^\/bmad\s+accept-feedback(?:\s+(\S+))?\s*$/.exec(line);
  if (!match) return null;
  return { command: 'accept-feedback', argument: match[1] ?? null };
}

export function parseFeedbackAcceptanceMarkers(comments = [], options = {}) {
  const accepted = [];
  const ignored = [];
  for (const comment of Array.isArray(comments) ? comments : []) {
    const extracted = extractJsonMarker(comment?.body, FEEDBACK_ACCEPT_MARKER_PREFIX);
    if (!extracted) continue;
    if (!trustedAcceptanceComment(comment, options)) {
      ignored.push({
        comment_id: comment?.id ?? null,
        marker_author: comment?.author?.login ?? null,
        reason: 'untrusted_author',
      });
      continue;
    }
    if (extracted.malformed || !isObject(extracted.data)) {
      ignored.push({
        comment_id: comment?.id ?? null,
        marker_author: comment?.author?.login ?? null,
        reason: 'malformed_marker',
      });
      continue;
    }
    if (
      !normalizeIssueNumber(extracted.data.source_issue) ||
      !FEEDBACK_ACCEPTANCE_TYPES.includes(extracted.data.requested_type)
    ) {
      ignored.push({
        comment_id: comment?.id ?? null,
        marker_author: comment?.author?.login ?? null,
        reason: 'invalid_marker',
      });
      continue;
    }
    accepted.push({ ...extracted.data, comment_id: comment?.id ?? null });
  }
  return { accepted, ignored };
}

function feedbackMarkers(comments, options) {
  const markers = [];
  for (const comment of comments ?? []) {
    if (!trustedAcceptanceComment(comment, options)) continue;
    const extracted = extractJsonMarker(comment.body, '<!-- bmad-gh-autopilot:feedback ');
    if (extracted?.data && isObject(extracted.data)) markers.push(extracted.data);
  }
  return markers;
}

function acceptanceSourceComments(comments, options) {
  return filterFeedbackSourceComments(comments, {
    viewerLogin: options.viewerLogin,
    trustedLogins: options.trustedLogins,
    trustedAssociations: acceptanceAuthorAssociations(options.policy),
  }).filter((comment) => {
    if (!trustedAcceptanceComment(comment, options)) return true;
    const command = parseAcceptanceCommand(comment.body);
    if (command) return false;
    if (String(comment.body ?? '').includes(FEEDBACK_DUPLICATE_RESOLUTION_MARKER_PREFIX))
      return false;
    return true;
  });
}

function duplicateResolutionsFromComments(comments, options) {
  const resolutions = [];
  for (const comment of comments ?? []) {
    if (!trustedAcceptanceComment(comment, options)) continue;
    const extracted = extractJsonMarker(comment.body, FEEDBACK_DUPLICATE_RESOLUTION_MARKER_PREFIX);
    if (!extracted?.data || !isObject(extracted.data)) continue;
    const item = extracted.data;
    if (
      !normalizeIssueNumber(item.issue) ||
      !['issue', 'ticket'].includes(item.kind) ||
      typeof item.ref !== 'string' ||
      !item.ref.trim() ||
      !['independent', 'duplicate'].includes(item.decision)
    ) {
      continue;
    }
    resolutions.push({
      issue: normalizeIssueNumber(item.issue),
      kind: item.kind,
      ref: item.ref.trim(),
      decision: item.decision,
      actor: item.actor ?? comment?.author?.login ?? null,
      comment_id: comment?.id ?? null,
    });
  }
  return resolutions;
}

function resolutionKey(item) {
  return `${String(item.kind).toLowerCase()}:${String(item.ref).trim().toLowerCase()}`;
}

function sourceMetadata(options) {
  const issue = options.issue;
  const number = normalizeIssueNumber(issue?.number);
  const markers = feedbackMarkers(options.comments, options);
  const intakeMarker =
    [...markers].reverse().find((marker) => Number(marker.issue) === number) ?? null;
  let association = normalizeAssociation(
    issue?.authorAssociation ?? issue?.author_association ?? intakeMarker?.author_association,
  );
  if (!association && typeof options.github?.issueAuthorAssociation === 'function') {
    try {
      association = normalizeAssociation(options.github.issueAuthorAssociation(number));
    } catch {
      association = '';
    }
  }
  const login = String(
    issue?.author?.login ?? issue?.author_login ?? intakeMarker?.author_login ?? '',
  ).trim();
  let permission = String(
    issue?.authorPermission ?? issue?.author_permission ?? intakeMarker?.author_permission ?? '',
  )
    .trim()
    .toLowerCase();
  if (!permission && login && typeof options.github?.issueAuthorPermission === 'function') {
    try {
      permission = String(options.github.issueAuthorPermission(login)).trim().toLowerCase();
    } catch {
      permission = '';
    }
  }
  if (!number || !login || !KNOWN_ASSOCIATIONS.has(association)) {
    return { ok: false, reason: 'source_metadata_unavailable' };
  }
  return {
    ok: true,
    issue: number,
    author_login: login,
    author_association: association,
    author_permission: permission || null,
  };
}

function modelContext(policy) {
  const feedback = policy?.external_feedback;
  const profileName = feedback?.analysis?.model_profile;
  const profile = profileName ? policy?.models?.profiles?.[profileName] : null;
  const role = feedback?.analysis?.model_role ?? FEEDBACK_PROPOSAL_ROLE;
  if (!profileName || !isObject(profile) || !profile.model || !role) {
    return {
      ok: false,
      reason: 'model_not_configured',
      message: 'external feedback analysis model profile and role must be configured',
    };
  }
  return { ok: true, modelProfile: profileName, modelRole: role, profile };
}

function staleReason(staleReasons = []) {
  if (staleReasons.includes('source_changed')) return 'source_hash_mismatch';
  if (staleReasons.includes('policy_changed')) return 'policy_hash_mismatch';
  if (staleReasons.some((item) => item.startsWith('model_'))) return 'model_identity_mismatch';
  if (staleReasons.some((item) => item.includes('version'))) return 'proposal_version_mismatch';
  if (staleReasons.includes('issue_changed')) return 'proposal_issue_mismatch';
  return 'proposal_expired';
}

function issueReferences(github) {
  if (typeof github?.listIssues !== 'function') return [];
  try {
    return (github.listIssues() ?? []).map((issue) => ({
      number: issue.number,
      title: issue.title,
      body: issue.body,
    }));
  } catch {
    return [];
  }
}

function bulletLines(items, { numbered = false } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return ['- 无'];
  return list.map((item, index) => {
    const text = String(item ?? '')
      .replace(/\r\n?/g, '\n')
      .trim();
    const continuation = text.replace(/\n/g, '\n  ');
    return numbered ? `${index + 1}. ${continuation}` : `- ${continuation}`;
  });
}

export function materializeFeedbackTicket({ proposal, requestedType, issue }) {
  if (!FEEDBACK_ACCEPTANCE_TYPES.includes(requestedType)) {
    return { ok: false, reason: 'invalid_requested_type' };
  }
  if (requestedType === 'bug' && !isObject(proposal?.bug)) {
    return { ok: false, reason: 'proposal_invalid', message: 'bug proposal requires bug fields' };
  }
  const title = String(proposal.summary ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) return { ok: false, reason: 'proposal_invalid', message: 'summary is required' };
  const lines = [String(proposal.summary).trim()];
  if (requestedType === 'bug') {
    const bug = proposal.bug;
    lines.push(
      '',
      '### 缺陷信息',
      '',
      '#### 复现步骤',
      ...bulletLines(bug.reproduction_steps, { numbered: true }),
      '',
      `- **预期行为：** ${String(bug.expected_behavior).trim()}`,
      `- **实际行为：** ${String(bug.actual_behavior).trim()}`,
      `- **环境 / 版本：** ${String(bug.environment).trim()}`,
      `- **日志摘要：** ${String(bug.log_summary).trim()}`,
      `- **严重程度提示：** ${String(bug.severity_hint).trim()}`,
      '',
      '### 范围',
      ...bulletLines(proposal.scope),
      '',
      '### 非目标',
      ...bulletLines(proposal.non_goals),
    );
  } else if (requestedType === 'spike') {
    lines.push(
      '',
      '### 问题',
      String(proposal.summary).trim(),
      '',
      '### 时间盒与范围',
      ...bulletLines(proposal.scope),
      '',
      '### 决策产出',
      ...bulletLines(proposal.acceptance_criteria),
      '',
      '### 非目标',
      ...bulletLines(proposal.non_goals),
    );
  } else {
    lines.push(
      '',
      '### 范围',
      ...bulletLines(proposal.scope),
      '',
      '### 非目标',
      ...bulletLines(proposal.non_goals),
    );
  }
  lines.push(
    '',
    '### 风险与人工闸门',
    `- **风险等级：** ${proposal.risk?.level ?? 'unknown'}`,
    `- **风险理由：** ${proposal.risk?.reason ?? ''}`,
    `- **人工闸门（hitl）：** ${proposal.hitl ? '是' : '否'}`,
  );
  const verifyLines = [];
  if (requestedType === 'bug') {
    verifyLines.push('### 回归验收', ...bulletLines(proposal.bug.regression_acceptance));
    verifyLines.push('', '### 验收条件', ...bulletLines(proposal.acceptance_criteria));
  } else if (requestedType === 'spike') {
    verifyLines.push('### 决策产出与验收', ...bulletLines(proposal.acceptance_criteria));
  } else {
    verifyLines.push('### EARS 验收条件', ...bulletLines(proposal.acceptance_criteria));
  }
  const sourceUrl = String(issue?.url ?? '').trim();
  const notes = [
    sourceUrl ? `GitHub issue: ${sourceUrl}` : `GitHub issue #${issue?.number}`,
    `feedback-acceptance:source=${issue?.number}`,
  ];
  return {
    ok: true,
    value: {
      type: requestedType,
      title,
      description: lines.join('\n'),
      verify: verifyLines.join('\n'),
      notes,
      hitl: Boolean(proposal.hitl),
      risk: proposal.risk?.level ?? '',
      refine: true,
    },
  };
}

function serializeMarkerJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
}

function renderAuditComment({ commandMarker, acceptedMarker, audit }) {
  const markers = [];
  if (commandMarker) {
    markers.push(`<!-- bmad-gh-autopilot:command ${serializeMarkerJson(commandMarker)} -->`);
  }
  markers.push(`<!-- bmad-gh-autopilot:feedback ${serializeMarkerJson(acceptedMarker)} -->`);
  markers.push(`${FEEDBACK_ACCEPT_MARKER_PREFIX}${serializeMarkerJson(audit)} -->`);
  return [
    ...markers,
    '',
    '### 外部反馈已接纳',
    '',
    `维护者已将外部反馈接纳为 \`${audit.requested_type}\` 工单 \`${audit.ticket_ref}\`，并写入独立 \`backlog\`。`,
    '',
    `- 提案哈希：\`${audit.proposal_hash}\``,
    `- 模型标识：\`${audit.model_profile} / ${audit.model_role}\``,
    `- 提案版本：${audit.proposal_version}（schema ${audit.schema_version}）`,
    `- 执行者：\`${audit.actor}\`（${audit.author_association}）`,
  ].join('\n');
}

function acceptedFeedbackMarker(comments, options, issueNumber) {
  const markers = feedbackMarkers(comments, options);
  return markers.find(
    (marker) =>
      Number(marker.issue) === Number(issueNumber) &&
      marker.external !== false &&
      marker.accepted === true,
  );
}

function rowsForBacklog(bmad, backlogPath) {
  const view = bmad.status(backlogPath);
  return Array.isArray(view?.tickets) ? view.tickets : [];
}

function sameStagedTicket(row, requestedType, title) {
  return (
    !String(row?.tracker_id ?? '').trim() &&
    row?.type === requestedType &&
    String(row?.title ?? '').trim() === title
  );
}

function setLeafRefined(filePath, refined) {
  if (!filePath || !existsSync(filePath)) throw new Error('ticket leaf file is missing');
  const original = readFileSync(filePath, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(original);
  if (!match) throw new Error('ticket leaf file has no frontmatter');
  let frontmatter = match[1];
  const line = `refined: ${refined ? 'true' : 'false'}`;
  if (/^refined:.*$/m.test(frontmatter)) {
    frontmatter = frontmatter.replace(/^refined:.*$/m, line);
  } else {
    frontmatter = `${frontmatter}\n${line}`;
  }
  const updated = original.replace(match[0], `---\n${frontmatter}\n---`);
  const temp = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temp, updated);
  renameSync(temp, filePath);
}

function finalizeLeaf(filePath, audit) {
  const original = readFileSync(filePath, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(original);
  if (!match) throw new Error('ticket leaf file has no frontmatter');
  let frontmatter = match[1];
  const refinedLine = 'refined: true';
  if (/^refined:.*$/m.test(frontmatter)) {
    frontmatter = frontmatter.replace(/^refined:.*$/m, refinedLine);
  } else {
    frontmatter = `${frontmatter}\n${refinedLine}`;
  }
  let text = original.replace(match[0], `---\n${frontmatter}\n---`);
  const note = `- bmad-gh-feedback:accept ${JSON.stringify(audit)}`;
  text = text.replace(/^- bmad-gh-feedback:accept .*$/gm, '').replace(/\n{3,}/g, '\n\n');
  text = text.includes('\n## Notes')
    ? `${text.replace(/\s*$/, '')}\n${note}\n`
    : `${text.replace(/\s*$/, '')}\n\n## Notes\n\n${note}\n`;
  const temp = `${filePath}.${process.pid}.final.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, filePath);
}

export function withStoreLock(storePath, fn, options = {}) {
  const timeoutMs =
    Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 30000;
  const physicalStore =
    basename(storePath).toLowerCase() === 'backlog' ? dirname(storePath) : storePath;
  const lockDir = join(physicalStore, LOCK_DIR_NAME);
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  while (!acquired) {
    try {
      mkdirSync(lockDir);
      acquired = true;
      try {
        writeFileSync(
          join(lockDir, 'owner.json'),
          JSON.stringify({ pid: process.pid, acquired_at: new Date().toISOString() }),
        );
      } catch {
        // The empty lock directory already provides exclusion.
      }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(lockDir).mtimeMs > Math.max(timeoutMs * 2, 60000)) {
          rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        // Another process released the lock between EEXIST and stat.
        continue;
      }
      if (Date.now() >= deadline) {
        const timeout = new Error('timed out waiting for feedback acceptance store lock');
        timeout.code = 'store_lock_timeout';
        throw timeout;
      }
      sleepSync(25);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lockDir, { recursive: true, force: true });
  }
}

function resultBase() {
  return {
    schema_version: 1,
    schema: FEEDBACK_ACCEPTANCE_RESULT_SCHEMA,
    ok: false,
    status: 'rejected',
    reason: null,
    message: null,
    errors: [],
    audit: null,
    ticket: null,
    changed_files: [],
    no_side_effects: true,
  };
}

function reject(base, reason, message, extra = {}) {
  return {
    ...base,
    ...extra,
    ok: false,
    status: extra.status ?? 'rejected',
    reason,
    message: message ?? null,
    no_side_effects: extra.no_side_effects !== false,
  };
}

export function acceptFeedbackProposal(options = {}) {
  const base = resultBase();
  const requestedType = String(options.requestedType ?? '')
    .trim()
    .toLowerCase();
  if (!FEEDBACK_ACCEPTANCE_TYPES.includes(requestedType)) {
    return reject(base, 'invalid_requested_type', 'requested type must be story, spike or bug');
  }
  const policy = options.policy;
  const feedbackPolicy = policy?.external_feedback;
  if (!feedbackPolicy?.enabled) {
    return reject(base, 'external_feedback_disabled', 'external feedback is disabled');
  }
  const comments = Array.isArray(options.comments)
    ? options.comments
    : Array.isArray(options.issue?.comments)
      ? options.issue.comments
      : [];
  const commandComment = comments.find(
    (comment) => String(comment?.id ?? '') === String(options.commandCommentId ?? ''),
  );
  if (!commandComment) {
    return reject(
      base,
      'command_comment_unavailable',
      'acceptance source command comment is missing',
    );
  }
  const parsedCommand = parseAcceptanceCommand(commandComment.body);
  if (!parsedCommand || parsedCommand.argument !== requestedType) {
    return reject(base, 'command_type_mismatch', 'source command must confirm the requested type');
  }
  const actor = String(commandComment.author?.login ?? '').trim();
  const association = normalizeAssociation(commandComment.authorAssociation ?? 'NONE');
  if (!actor || !isAcceptanceAuthorized(association, policy)) {
    return reject(base, 'unauthorized', 'command author is not in the acceptance allowlist', {
      details: { actor: actor || null, author_association: association || null },
    });
  }
  const source = sourceMetadata({ issue: options.issue, comments, github: options.github, policy });
  if (!source.ok) return reject(base, source.reason, 'source issue author metadata is unavailable');
  if (String(options.issue?.state ?? 'OPEN').toUpperCase() !== 'OPEN') {
    return reject(base, 'issue_not_open', 'external feedback issue must be open');
  }
  const models = modelContext(policy);
  if (!models.ok) return reject(base, models.reason, models.message);

  const trustOptions = {
    viewerLogin: options.viewerLogin ?? null,
    trustedLogins: options.trustedLogins ?? [],
    trustedAssociations: acceptanceAuthorAssociations(policy),
    commandUsers: 'maintainers',
    policy,
  };
  const sourceComments = acceptanceSourceComments(comments, trustOptions);
  const sourceHash = feedbackSourceHash(options.issue, sourceComments);
  const policyHash = hashFeedbackPolicy(feedbackPolicy);
  const parsed = parseFeedbackProposalMarkers(comments, trustOptions);

  const sameIssueEntries = [];
  let otherIssueValid = false;
  for (const entry of parsed.entries) {
    const issueNumber = normalizeIssueNumber(entry.proposal?.issue);
    if (!entry.valid) {
      if (!issueNumber || issueNumber === source.issue || parsed.entries.length === 1) {
        return reject(
          base,
          entry.integrity === 'ok' ? 'proposal_invalid' : 'manual_edit_conflict',
          'trusted proposal marker failed schema, hash or visible-body verification',
          { errors: entry.errors ?? [] },
        );
      }
      continue;
    }
    if (issueNumber === source.issue) {
      sameIssueEntries.push(entry);
    } else if (entry.valid) {
      otherIssueValid = true;
    }
  }
  if (sameIssueEntries.length === 0) {
    return reject(
      base,
      otherIssueValid ? 'proposal_issue_mismatch' : 'proposal_missing',
      'no valid trusted proposal exists for this issue',
    );
  }

  const fresh = [];
  let lastStale = null;
  for (const entry of sameIssueEntries) {
    const proposal = entry.proposal;
    if (proposal.status !== 'proposed') {
      lastStale = { reason: 'proposal_not_ready', stale_reasons: ['status_not_proposed'] };
      continue;
    }
    const freshness = evaluateProposalFreshness(proposal, {
      issue: source.issue,
      sourceHash,
      policyHash,
      proposalVersion: FEEDBACK_PROPOSAL_VERSION,
      schemaVersion: FEEDBACK_PROPOSAL_SCHEMA_VERSION,
      modelProfile: models.modelProfile,
      modelRole: models.modelRole,
    });
    if (freshness.fresh) fresh.push(proposal);
    else {
      lastStale = {
        reason: staleReason(freshness.stale_reasons),
        stale_reasons: freshness.stale_reasons,
      };
    }
  }
  if (fresh.length === 0) {
    const stale = lastStale ?? { reason: 'proposal_expired', stale_reasons: [] };
    return reject(
      base,
      stale.reason,
      'model proposal is missing, expired or bound to different context',
      {
        details: { stale_reasons: stale.stale_reasons },
      },
    );
  }
  const uniqueFresh = new Map(fresh.map((proposal) => [proposal.proposal_hash, proposal]));
  if (uniqueFresh.size !== 1) {
    return reject(
      base,
      'proposal_ambiguous',
      'multiple fresh proposals exist; maintainer must resolve ambiguity',
    );
  }
  const proposal = [...uniqueFresh.values()][0];
  if (!FEEDBACK_ACCEPTANCE_TYPES.includes(proposal.classification)) {
    return reject(
      base,
      'proposal_not_actionable',
      'proposal classification is not an actionable leaf type',
    );
  }
  if (proposal.classification !== requestedType) {
    return reject(
      base,
      'proposal_type_mismatch',
      `requested ${requestedType} does not match proposal classification ${proposal.classification}`,
    );
  }
  const validation = validateFeedbackProposal(proposal, { requireHash: true });
  if (!validation.ok) {
    return reject(base, 'proposal_invalid', 'proposal failed acceptance schema verification', {
      errors: validation.errors,
    });
  }
  if (proposal.target?.kind !== 'backlog' || proposal.target?.ref !== null) {
    return reject(
      base,
      'target_invalid',
      'Story 8.1 acceptance only materializes independent backlog tickets',
    );
  }

  const references = collectReadonlyProposalReferences({
    projectRoot: options.projectRoot,
    outputFolder: options.outputFolder,
  });
  const referenceCheck = validateProposalReferences(proposal, {
    issues: issueReferences(options.github),
    tickets: references.tickets,
    covers: references.covers,
  });
  if (!referenceCheck.ok) {
    return reject(base, 'reference_invalid', 'proposal references are invalid or ambiguous', {
      errors: referenceCheck.errors,
    });
  }

  const rawResolutions =
    options.duplicateResolutions ?? options.duplicateResolution ?? options.resolutions ?? [];
  const resolutionList = Array.isArray(rawResolutions) ? rawResolutions : [rawResolutions];
  const explicitResolutions = resolutionList
    .filter(
      (item) => isObject(item) && (item.issue === undefined || Number(item.issue) === source.issue),
    )
    .map((item) => ({
      issue: source.issue,
      kind: item.kind,
      ref: String(item.ref ?? '').trim(),
      decision: item.decision,
      actor: item.actor ?? actor,
      comment_id: item.comment_id ?? null,
    }));
  const resolutions = [
    ...duplicateResolutionsFromComments(comments, trustOptions),
    ...explicitResolutions,
  ];
  const highConfidence = (proposal.duplicate_candidates ?? []).filter(
    (item) => Number(item.confidence) >= FEEDBACK_HIGH_CONFIDENCE_DUPLICATE_THRESHOLD,
  );
  const appliedResolutions = [];
  for (const candidate of highConfidence) {
    const resolution = [...resolutions]
      .reverse()
      .find(
        (item) =>
          Number(item.issue) === source.issue && resolutionKey(item) === resolutionKey(candidate),
      );
    if (!resolution) {
      return reject(
        base,
        'unresolved_duplicate_candidate',
        'high-confidence duplicate candidate requires explicit maintainer resolution',
        { details: { candidate } },
      );
    }
    if (resolution.decision !== 'independent') {
      return reject(
        base,
        'duplicate_candidate_not_independent',
        'high-confidence duplicate resolved as duplicate; do not create a new ticket',
        { details: { candidate, resolution } },
      );
    }
    appliedResolutions.push(resolution);
  }

  const materialized = materializeFeedbackTicket({
    proposal,
    requestedType,
    issue: options.issue,
  });
  if (!materialized.ok) {
    return reject(
      base,
      materialized.reason,
      materialized.message ?? 'ticket materialization failed',
    );
  }
  const now = options.now ?? new Date().toISOString();
  const dryRun = options.dryRun === true || options.mode === 'observe';
  if (dryRun) {
    return {
      ...base,
      ok: true,
      status: 'dry_run',
      reason: 'read_only_mode',
      ticket: { type: requestedType, title: materialized.value.title, refined: false },
      no_side_effects: true,
    };
  }
  const backlogPath = options.backlogPath ?? join(options.outputFolder ?? '', 'backlog');
  if (!backlogPath || !existsSync(backlogPath)) {
    return reject(base, 'backlog_unavailable', 'independent backlog ticket folder is unavailable');
  }
  if (
    !options.bmad ||
    typeof options.bmad.add !== 'function' ||
    typeof options.bmad.mirror !== 'function' ||
    typeof options.bmad.status !== 'function'
  ) {
    return reject(base, 'bmad_adapter_unavailable', 'tickets.py adapter is unavailable');
  }
  if (
    !options.github ||
    typeof options.github.editIssue !== 'function' ||
    typeof options.github.comment !== 'function'
  ) {
    return reject(base, 'github_adapter_unavailable', 'GitHub adapter is unavailable');
  }

  let outcome;
  try {
    outcome = withStoreLock(
      backlogPath,
      () => {
        const rows = rowsForBacklog(options.bmad, backlogPath);
        const mapped = rows.filter((row) => String(row?.tracker_id ?? '') === String(source.issue));
        if (mapped.length > 1) {
          return reject(
            base,
            'duplicate_ticket_mapping',
            'more than one ticket maps to this source issue',
          );
        }
        let existing = mapped[0] ?? null;
        const acceptanceMarkers = parseFeedbackAcceptanceMarkers(comments, trustOptions);
        const alreadyAccepted =
          Boolean(acceptedFeedbackMarker(comments, trustOptions, source.issue)) ||
          acceptanceMarkers.accepted.some((marker) => Number(marker.source_issue) === source.issue);
        if (existing?.refined && alreadyAccepted) {
          return {
            ...base,
            ok: true,
            status: 'noop',
            reason: 'already_materialized',
            ticket: {
              ref: existing.ref,
              id: existing.id ?? null,
              file: existing.file ?? null,
              type: existing.type ?? requestedType,
              title: existing.title ?? materialized.value.title,
              refined: true,
            },
            no_side_effects: true,
          };
        }
        if (!existing) {
          const staged = rows.filter((row) =>
            sameStagedTicket(row, requestedType, materialized.value.title),
          );
          if (staged.length > 1) {
            return reject(
              base,
              'ambiguous_staged_ticket',
              'more than one staged ticket matches this proposal',
            );
          }
          existing = staged[0] ?? null;
        }
        const changedFiles = [];
        const ticketsToml = join(backlogPath, 'tickets.toml');
        if (!existing) {
          try {
            const added = options.bmad.add(backlogPath, materialized.value);
            const ticketRef = String(added?.ref ?? added?.id ?? '');
            if (!ticketRef) {
              return reject(
                base,
                'ticket_add_failed',
                'tickets.py add returned no ticket reference',
              );
            }
            existing = {
              ...added?.entry,
              id: added.id,
              ref: ticketRef,
              file: added.entry?.file ?? null,
              type: requestedType,
              title: materialized.value.title,
            };
          } catch (error) {
            return reject(base, 'ticket_add_failed', String(error?.message ?? error), {
              status: 'failed',
            });
          }
          if (existsSync(ticketsToml)) changedFiles.push(ticketsToml);
        }
        let mirrorResult;
        try {
          mirrorResult = options.bmad.mirror(backlogPath, [
            {
              ref: existing.ref,
              tracker_id: String(source.issue),
              remote: String(options.issue.url ?? ''),
              tracker_status: 'backlog',
              assignee: '',
            },
          ]);
        } catch (error) {
          return reject(base, 'mirror_failed', String(error?.message ?? error), {
            status: 'failed',
          });
        }
        const mirrored = (mirrorResult?.mirrored ?? []).find(
          (item) => String(item.ref) === String(existing.ref),
        );
        const leafFile = mirrored?.file ?? existing.file ?? null;
        if (!leafFile) {
          return reject(base, 'mirror_failed', 'tickets.py mirror returned no leaf file', {
            status: 'failed',
          });
        }
        const leafPath = join(backlogPath, leafFile);
        if (existsSync(leafPath)) changedFiles.push(leafPath);
        const audit = {
          actor,
          author_association: association,
          source: 'github',
          source_issue: source.issue,
          accepted_at: now,
          proposal_hash: proposal.proposal_hash,
          proposal_version: proposal.proposal_version,
          schema_version: proposal.schema_version,
          model_profile: proposal.model_profile,
          model_role: proposal.model_role,
          requested_type: requestedType,
          target: 'backlog',
          ticket_ref: String(existing.ref),
          ticket_id: existing.id ?? null,
          command_comment_id: commandComment.id ?? null,
          source_hash: proposal.source_hash,
          proposal_dedupe_key: computeProposalDedupeKey(proposal),
          duplicate_resolutions: appliedResolutions,
        };
        const typeLabel = policy.intake?.type_labels?.[requestedType]?.[0] ?? requestedType;
        const backlogLabel = options.storeStatusLabels?.backlog ?? 'backlog';
        const feedbackLabels = feedbackLabelsOn(options.issue, feedbackPolicy.status_labels);
        try {
          options.github.editIssue(source.issue, {
            addLabels: [typeLabel, backlogLabel],
            removeLabels: feedbackLabels,
          });
        } catch (error) {
          return reject(base, 'github_label_failed', String(error?.message ?? error), {
            status: 'failed',
          });
        }
        try {
          finalizeLeaf(leafPath, audit);
        } catch (error) {
          try {
            setLeafRefined(leafPath, false);
          } catch {
            // Best-effort rollback.
          }
          return reject(base, 'refine_failed', String(error?.message ?? error), {
            status: 'failed',
          });
        }
        if (!alreadyAccepted) {
          try {
            options.github.comment(
              source.issue,
              renderAuditComment({
                commandMarker: {
                  comment_id: commandComment.id,
                  command: 'accept-feedback',
                  argument: requestedType,
                  processed_at: now,
                },
                acceptedMarker: {
                  version: 1,
                  issue: source.issue,
                  external: true,
                  accepted: true,
                  source_hash: proposal.source_hash,
                  accepted_at: now,
                  proposal_hash: proposal.proposal_hash,
                  ticket_ref: String(existing.ref),
                },
                audit,
              }),
            );
          } catch (error) {
            try {
              setLeafRefined(leafPath, false);
            } catch {
              // Best-effort rollback.
            }
            return reject(base, 'audit_comment_failed', String(error?.message ?? error), {
              status: 'failed',
            });
          }
        }
        return {
          ...base,
          ok: true,
          status: 'accepted',
          reason: null,
          audit,
          ticket: {
            ref: String(existing.ref),
            id: existing.id ?? null,
            file: leafFile,
            type: requestedType,
            title: materialized.value.title,
            refined: true,
          },
          changed_files: [...new Set(changedFiles)],
          no_side_effects: false,
        };
      },
      { timeoutMs: options.lockTimeoutMs },
    );
  } catch (error) {
    if (error?.code === 'store_lock_timeout') {
      return reject(base, 'store_lock_timeout', error.message, { status: 'failed' });
    }
    throw error;
  }
  return outcome;
}

export { computeFeedbackSourceHash };
