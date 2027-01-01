#!/usr/bin/env node

/**
 * Shared explicit acceptance gate for external GitHub feedback proposals.
 *
 * This module only performs non-semantic hard-boundary checks. It never calls a model,
 * classifies, deduplicates, summarizes, infers ownership or falls back to rule results.
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  feedbackMarkerSourceMatches,
  feedbackSourceHash,
  normalizeSourceRepo,
  remoteMatchesSourceRepo,
  sameSourceRepo,
  sourceRefFor,
} from './feedback-core.mjs';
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

async function loadIntakeCore() {
  for (const specifier of [
    './intake-core.mjs',
    '../../bmad-gh-autopilot/scripts/intake-core.mjs',
  ]) {
    try {
      return await import(specifier);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
    'intake-core.mjs was not found beside feedback-acceptance.mjs or in the Autopilot skill.',
  );
}

const intakeCore = await loadIntakeCore();

export const FEEDBACK_ACCEPTANCE_RESULT_SCHEMA = 'bmad-gh-feedback-acceptance-result/v1';
export const FEEDBACK_ACCEPT_MARKER_PREFIX = '<!-- bmad-gh-intake:accept ';
export const LEGACY_FEEDBACK_ACCEPT_MARKER_PREFIX = '<!-- bmad-gh-feedback:accept ';
export const FEEDBACK_DUPLICATE_RESOLUTION_MARKER_PREFIX =
  '<!-- bmad-gh-feedback:duplicate-resolution ';
export const FEEDBACK_ACCEPTANCE_FRONTMATTER_KEY = 'feedback_accepted';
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
const DEFAULT_TYPE_LABELS = Object.freeze({
  story: ['story', 'type:story'],
  spike: ['spike', 'type:spike'],
  bug: ['bug', 'type:bug'],
  epic: ['epic', 'type:epic'],
});
const RISK_LABELS = Object.freeze(['risk:low', 'risk:medium', 'risk:high']);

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

function issueLabelNames(issue) {
  return (issue?.labels ?? [])
    .map((label) => String(typeof label === 'string' ? label : (label?.name ?? '')).trim())
    .filter(Boolean);
}

function frontmatterField(text, key) {
  const normalized = String(text ?? '').replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(normalized);
  if (!match) return '';
  const line = match[1].split(/\r?\n/).find((entry) => entry.startsWith(`${key}:`));
  if (!line) return '';
  const raw = line.slice(key.length + 1).trim();
  if (!raw) return '';
  if (raw.startsWith('"')) {
    try {
      return String(JSON.parse(raw));
    } catch {
      return '';
    }
  }
  if (raw.startsWith("'")) return raw.replace(/^'|'$/g, '').replaceAll("''", "'");
  return raw.replace(/\s+#.*$/, '').trim();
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
    const extracted =
      extractJsonMarker(comment?.body, FEEDBACK_ACCEPT_MARKER_PREFIX) ??
      extractJsonMarker(comment?.body, LEGACY_FEEDBACK_ACCEPT_MARKER_PREFIX);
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
    const raw = extracted.data;
    const sourceRefText = typeof raw.source_ref === 'string' ? raw.source_ref.trim() : '';
    let parsedSourceRef = null;
    if (sourceRefText) {
      const separator = sourceRefText.lastIndexOf('#');
      const refRepo = separator > 0 ? normalizeSourceRepo(sourceRefText.slice(0, separator)) : null;
      const refIssue =
        separator > 0 ? normalizeIssueNumber(sourceRefText.slice(separator + 1)) : null;
      if (!refRepo || !refIssue) {
        ignored.push({
          comment_id: comment?.id ?? null,
          marker_author: comment?.author?.login ?? null,
          reason: 'invalid_marker',
        });
        continue;
      }
      parsedSourceRef = { repo: refRepo, issue: refIssue };
    }
    const sourceIssue = normalizeIssueNumber(raw.source_issue ?? parsedSourceRef?.issue);
    const markerSourceRepo =
      normalizeSourceRepo(raw.source_repo) ?? normalizeSourceRepo(parsedSourceRef?.repo);
    const hasSourceRepo =
      raw.source_repo !== undefined &&
      raw.source_repo !== null &&
      String(raw.source_repo).trim() !== '';
    const hasSourceRef =
      raw.source_ref !== undefined &&
      raw.source_ref !== null &&
      String(raw.source_ref).trim() !== '';
    const sourceIdentityInvalid =
      !sourceIssue ||
      (hasSourceRepo && !normalizeSourceRepo(raw.source_repo)) ||
      (hasSourceRef && !parsedSourceRef) ||
      (parsedSourceRef &&
        (parsedSourceRef.issue !== sourceIssue ||
          (markerSourceRepo && !sameSourceRepo(markerSourceRepo, parsedSourceRef.repo))));
    if (sourceIdentityInvalid) {
      ignored.push({
        comment_id: comment?.id ?? null,
        marker_author: comment?.author?.login ?? null,
        reason: 'source_repo_mismatch',
      });
      continue;
    }
    if (!FEEDBACK_ACCEPTANCE_TYPES.includes(raw.requested_type)) {
      ignored.push({
        comment_id: comment?.id ?? null,
        marker_author: comment?.author?.login ?? null,
        reason: 'invalid_marker',
      });
      continue;
    }
    const expectedRepo = normalizeSourceRepo(
      options.issueRepo ?? options.sourceRepo ?? options.issue?.source_repo,
    );
    const remote = options.remote ?? options.issue?.url ?? null;
    const hasRawRemote =
      raw.remote !== undefined && raw.remote !== null && String(raw.remote).trim() !== '';
    let mismatch = false;
    if (markerSourceRepo) {
      if (expectedRepo && !sameSourceRepo(markerSourceRepo, expectedRepo)) mismatch = true;
      if (hasRawRemote && !remoteMatchesSourceRepo(raw.remote, markerSourceRepo, sourceIssue)) {
        mismatch = true;
      }
      if (remote && !remoteMatchesSourceRepo(remote, markerSourceRepo, sourceIssue)) {
        mismatch = true;
      }
    } else if (expectedRepo) {
      mismatch = !remote || !remoteMatchesSourceRepo(remote, expectedRepo, sourceIssue);
      if (hasRawRemote && !remoteMatchesSourceRepo(raw.remote, expectedRepo, sourceIssue)) {
        mismatch = true;
      }
    }
    if (mismatch) {
      ignored.push({
        comment_id: comment?.id ?? null,
        marker_author: comment?.author?.login ?? null,
        reason: 'source_repo_mismatch',
      });
      continue;
    }
    accepted.push({
      ...raw,
      source_issue: sourceIssue,
      ...(markerSourceRepo
        ? {
            source_repo: markerSourceRepo,
            source_ref: sourceRefFor(markerSourceRepo, sourceIssue),
          }
        : {}),
      comment_id: comment?.id ?? null,
    });
  }
  return { accepted, ignored };
}

function feedbackMarkers(comments, options) {
  const markers = [];
  for (const comment of comments ?? []) {
    if (!trustedAcceptanceComment(comment, options)) continue;
    for (const prefix of [
      '<!-- bmad-gh-intake:feedback ',
      '<!-- bmad-gh-autopilot:feedback ',
      '<!-- bmad-gh-feedback:feedback ',
    ]) {
      const extracted = extractJsonMarker(comment.body, prefix);
      if (extracted?.data && isObject(extracted.data)) {
        markers.push(extracted.data);
        break;
      }
    }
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
  if (staleReasons.includes('source_repo_changed')) return 'source_repo_mismatch';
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

function addUniqueLabel(list, value) {
  const label = String(value ?? '').trim();
  if (!label) return;
  if (!list.some((item) => item.toLowerCase() === label.toLowerCase())) list.push(label);
}

function removeUniqueLabel(list, value) {
  const label = String(value ?? '').trim();
  if (!label) return;
  if (!list.some((item) => item.toLowerCase() === label.toLowerCase())) list.push(label);
}

/**
 * Compute the non-semantic label transition for an accepted feedback issue.
 * It keeps human labels, removes the pre-acceptance feedback status family and stale
 * type/risk/hitl/status labels, then writes only the labels derived from the accepted proposal.
 */
export function feedbackAcceptanceLabels({
  policy,
  requestedType,
  risk = '',
  hitl = false,
  issue,
  storeStatusLabels = {},
}) {
  const feedback = policy?.external_feedback ?? {};
  const typeLabels = {
    ...DEFAULT_TYPE_LABELS,
    ...(isObject(policy?.intake?.type_labels) ? policy.intake.type_labels : {}),
  };
  const desiredType = String(typeLabels[requestedType]?.[0] ?? requestedType).trim();
  const existing = new Set(issueLabelNames(issue).map((label) => label.toLowerCase()));
  const addLabels = [];
  const removeLabels = [];
  const desiredStatus = String(storeStatusLabels?.backlog ?? 'backlog').trim() || 'backlog';

  addUniqueLabel(addLabels, desiredType);
  addUniqueLabel(addLabels, desiredStatus);
  if (risk) addUniqueLabel(addLabels, `risk:${risk}`);
  if (hitl) addUniqueLabel(addLabels, 'hitl');

  const desiredLower = new Set(addLabels.map((label) => label.toLowerCase()));
  const remove = (label) => {
    const value = String(label ?? '').trim();
    if (!value || desiredLower.has(value.toLowerCase())) return;
    if (existing.has(value.toLowerCase())) removeUniqueLabel(removeLabels, value);
  };
  for (const label of Object.values(feedback.status_labels ?? {})) remove(label);
  for (const aliases of Object.values(typeLabels)) {
    for (const alias of Array.isArray(aliases) ? aliases : []) remove(alias);
  }
  remove('triage');
  for (const label of RISK_LABELS) remove(label);
  remove('hitl');
  for (const [state, label] of Object.entries(storeStatusLabels ?? {})) {
    if (state === 'backlog') continue;
    remove(label);
  }
  for (const fallback of ['backlog', 'in-progress', 'review']) {
    if (fallback !== desiredStatus.toLowerCase()) remove(fallback);
  }

  return {
    addLabels: addLabels.filter((label) => !existing.has(label.toLowerCase())),
    removeLabels,
    expectedLabels: addLabels,
  };
}

function directoryIsSafe(path) {
  try {
    const stat = lstatSync(path);
    return stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function containerFileTitle(folderPath) {
  const file = join(folderPath, `${basename(folderPath)}.md`);
  if (!existsSync(file)) return null;
  try {
    const text = readFileSync(file, 'utf8');
    return {
      file,
      type: frontmatterField(text, 'type').toLowerCase(),
      title: frontmatterField(text, 'title'),
      trackerId: frontmatterField(text, 'tracker_id'),
      remote: frontmatterField(text, 'remote'),
    };
  } catch {
    return null;
  }
}

function discoverEpicTarget(outputFolder, targetRef) {
  if (!outputFolder || !existsSync(outputFolder)) {
    return { ok: false, reason: 'target_invalid', message: 'ticket output folder is unavailable' };
  }
  const root = String(outputFolder);
  const wanted = String(targetRef ?? '')
    .trim()
    .toLowerCase();
  const matches = [];
  const visit = (dir, depth) => {
    if (depth > 5 || !directoryIsSafe(dir)) return;
    let entries = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries.sort()) {
      if (entry === '.git' || entry === 'node_modules' || entry === 'backlog') continue;
      const child = join(dir, entry);
      if (!directoryIsSafe(child)) continue;
      if (entry.startsWith('epic-')) {
        const meta = containerFileTitle(child);
        if (meta?.type === 'epic') {
          const aliases = new Set([entry.toLowerCase(), meta.trackerId.toLowerCase()]);
          if (meta.title) aliases.add(meta.title.toLowerCase());
          if (aliases.has(wanted)) {
            const initiative = findInitiativeContainer(child, root);
            let declaredCovers = [];
            try {
              const text = readFileSync(meta.file, 'utf8');
              declaredCovers = [
                ...new Set(
                  [...text.matchAll(/\b(?:CAP-\d+|E\d+-REQ-\d+)\b/g)].map((match) => match[0]),
                ),
              ];
            } catch {
              declaredCovers = [];
            }
            matches.push({
              folderPath: child,
              ref: entry,
              title: meta.title || entry,
              trackerId: meta.trackerId,
              remote: meta.remote || '',
              initiativeTitle: initiative?.title ?? '',
              initiativeFolder: initiative?.folder ?? '',
              declaredCovers,
            });
          }
        }
      }
      visit(child, depth + 1);
    }
  };
  visit(root, 0);
  if (matches.length === 0) {
    return {
      ok: false,
      reason: 'target_invalid',
      message: 'target epic was not found in the local ticket tree',
    };
  }
  if (matches.length > 1) {
    return { ok: false, reason: 'target_invalid', message: 'target epic reference is ambiguous' };
  }
  const [target] = matches;
  if (!/^[1-9]\d*$/.test(String(target.trackerId ?? '').trim())) {
    return {
      ok: false,
      reason: 'target_epic_unmapped',
      message: 'target epic must already carry a GitHub tracker_id',
    };
  }
  if (!String(target.initiativeTitle ?? '').trim()) {
    return {
      ok: false,
      reason: 'milestone_unavailable',
      message: 'target epic initiative milestone title is unavailable',
    };
  }
  return { ok: true, ...target };
}

function findInitiativeContainer(epicFolder, outputRoot) {
  let current = dirname(epicFolder);
  while (true) {
    if (basename(current).startsWith('initiative-')) {
      const meta = containerFileTitle(current);
      if (meta?.type === 'initiative' && meta.title) {
        return { folder: current, title: meta.title };
      }
    }
    if (current === outputRoot || dirname(current) === current) return null;
    current = dirname(current);
  }
}

function planAcceptanceDependencies({ referenceCheck, references, sourceRepo = null }) {
  const ticketsByTracker = new Map();
  for (const ticket of references.tickets) {
    const trackerId = String(ticket.tracker_id ?? '').trim();
    if (!/^[1-9]\d*$/.test(trackerId)) continue;
    if (
      sourceRepo &&
      (!ticket.remote || !remoteMatchesSourceRepo(ticket.remote, sourceRepo, trackerId))
    ) {
      continue;
    }
    ticketsByTracker.set(trackerId, ticket);
  }
  const after = [];
  const blockedBy = [];
  for (const dependency of referenceCheck.resolved.dependencies ?? []) {
    if (dependency.kind === 'issue') {
      const number = String(dependency.number);
      if (!blockedBy.includes(number)) blockedBy.push(number);
      const local = ticketsByTracker.get(number);
      if (local && !after.includes(number)) after.push(number);
      continue;
    }
    const ticket = references.tickets.find((item) => item.ref === dependency.ref_normalized);
    const trackerId = String(ticket?.tracker_id ?? '').trim();
    if (!ticket || !/^[1-9]\d*$/.test(trackerId)) {
      return {
        ok: false,
        reason: 'dependency_unmapped',
        message: `dependency ticket ${dependency.ref} has no GitHub tracker_id to mirror blocked-by`,
      };
    }
    if (
      sourceRepo &&
      (!ticket.remote || !remoteMatchesSourceRepo(ticket.remote, sourceRepo, trackerId))
    ) {
      return {
        ok: false,
        reason: 'dependency_repo_mismatch',
        message: `dependency ticket ${dependency.ref} is not mapped to the configured issue repository`,
      };
    }
    if (!blockedBy.includes(trackerId)) blockedBy.push(trackerId);
    if (!after.includes(trackerId)) after.push(trackerId);
  }
  return {
    ok: true,
    after,
    blockedBy: blockedBy.sort((a, b) => Number(a) - Number(b)),
  };
}

function feedbackAuditMarkers(comments, options = {}) {
  const result = [];
  for (const comment of comments ?? []) {
    if (!trustedAcceptanceComment(comment, options)) continue;
    for (const prefix of ['<!-- bmad-gh-intake:audit ', '<!-- bmad-gh-autopilot:audit ']) {
      const extracted = extractJsonMarker(comment.body, prefix);
      if (extracted?.data && isObject(extracted.data)) {
        result.push({
          ...extracted.data,
          comment_created_at: comment?.createdAt ?? comment?.created_at ?? null,
        });
        break;
      }
    }
  }
  return result;
}

export function feedbackReopenedAt({ comments = [], github, issueNumber, options = {} }) {
  let latest = 0;
  if (typeof github?.issueReopenedAt === 'function') {
    try {
      const value = github.issueReopenedAt(Number(issueNumber));
      const timestamp = new Date(value ?? 0).getTime();
      if (Number.isFinite(timestamp)) latest = Math.max(latest, timestamp);
    } catch {
      // A missing timeline lookup is not evidence of a reopen.
    }
  }
  for (const marker of feedbackAuditMarkers(comments, options)) {
    if (String(marker.kind ?? '').toLowerCase() !== 'reopened') continue;
    const timestamp = new Date(marker.at ?? marker.comment_created_at ?? 0).getTime();
    if (Number.isFinite(timestamp)) latest = Math.max(latest, timestamp);
  }
  return latest;
}

export function evaluateAcceptedFeedbackChange({
  issue,
  comments = issue?.comments,
  options = {},
}) {
  const list = Array.isArray(comments) ? comments : [];
  const issueRepo = normalizeSourceRepo(
    options.issueRepo ?? options.sourceRepo ?? issue?.source_repo,
  );
  const parsed = parseFeedbackAcceptanceMarkers(list, {
    ...options,
    issueRepo,
    issue,
  });
  if (parsed.ignored.some((item) => item.reason === 'source_repo_mismatch')) {
    return {
      accepted: false,
      changed: false,
      repository_mismatch: true,
      reason: 'source_repo_mismatch',
      expected_source_hash: null,
      current_source_hash: null,
      ticket_ref: null,
      requested_type: null,
      source_repo: issueRepo || null,
    };
  }
  const number = normalizeIssueNumber(issue?.number);
  let markers = parsed.accepted.filter((marker) => Number(marker.source_issue) === number);
  if (markers.length === 0) {
    const acceptedFeedback = feedbackMarkers(list, options).filter(
      (marker) =>
        Number(marker.issue) === number && marker.external !== false && marker.accepted === true,
    );
    if (
      acceptedFeedback.length > 0 &&
      issueRepo &&
      acceptedFeedback.every(
        (marker) =>
          !feedbackMarkerSourceMatches(marker, {
            issue,
            issueNumber: number,
            issueRepo,
          }),
      )
    ) {
      return {
        accepted: false,
        changed: false,
        repository_mismatch: true,
        reason: 'source_repo_mismatch',
        expected_source_hash: null,
        current_source_hash: null,
        ticket_ref: null,
        requested_type: null,
        source_repo: issueRepo,
      };
    }
    markers = acceptedFeedback.filter(
      (marker) =>
        !issueRepo ||
        feedbackMarkerSourceMatches(marker, { issue, issueNumber: number, issueRepo }),
    );
  }
  if (markers.length === 0) {
    return {
      accepted: false,
      changed: false,
      expected_source_hash: null,
      current_source_hash: null,
      ticket_ref: null,
      requested_type: null,
    };
  }
  const marker = markers.at(-1);
  const expectedSource = marker.source_hash ?? marker.accepted_source_hash ?? null;
  const sourceRefSeparator = String(marker.source_ref ?? '').lastIndexOf('#');
  const markerSourceRepo = normalizeSourceRepo(
    marker.source_repo ??
      (sourceRefSeparator > 0 ? marker.source_ref.slice(0, sourceRefSeparator) : null),
  );
  const sourceHash = feedbackSourceHash(
    issue,
    acceptanceSourceComments(list, options),
    markerSourceRepo ? { sourceRepo: markerSourceRepo } : {},
  );
  const expected = String(expectedSource ?? '').trim() || null;
  return {
    accepted: true,
    changed: /^[a-f0-9]{64}$/.test(String(expected ?? '')) ? sourceHash !== expected : false,
    expected_source_hash: expected,
    current_source_hash: sourceHash,
    ticket_ref: marker.ticket_ref ?? null,
    requested_type: marker.requested_type ?? null,
    accepted_at: marker.accepted_at ?? null,
    source_repo: markerSourceRepo ?? issueRepo ?? null,
  };
}

/** OKR-8 runtime metrics shared by manual acceptance and Autopilot reports. */
export function buildOkr8Metrics({ acceptance = {}, externalFeedback = {}, lifecycle = [] } = {}) {
  const accepted = Array.isArray(acceptance.accepted) ? acceptance.accepted : [];
  const rejected = Array.isArray(acceptance.rejected) ? acceptance.rejected : [];
  const dryRun = Array.isArray(acceptance.dry_run) ? acceptance.dry_run : [];
  return {
    shared_contract: FEEDBACK_ACCEPTANCE_RESULT_SCHEMA,
    acceptance_processed: Number(acceptance.processed ?? 0),
    acceptance_accepted: accepted.filter(
      (item) => item.status === 'accepted' || item.status === 'noop',
    ).length,
    acceptance_noop: accepted.filter((item) => item.status === 'noop').length,
    acceptance_rejected: rejected.length,
    acceptance_dry_run: dryRun.length,
    unaccepted_isolated: Array.isArray(externalFeedback.isolated)
      ? externalFeedback.isolated.length
      : 0,
    closed_unaccepted: Array.isArray(externalFeedback.closed_unaccepted)
      ? externalFeedback.closed_unaccepted.length
      : 0,
    external_change_conflicts: (Array.isArray(lifecycle) ? lifecycle : []).filter((item) =>
      [
        'external_feedback_change_conflict',
        'external_feedback_reopen_conflict',
        'external_feedback_close_conflict',
      ].includes(item?.type),
    ).length,
  };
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

export function materializeFeedbackTicket({ proposal, requestedType, issue, sourceRepo = null }) {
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
    ...(sourceRepo ? [`feedback-acceptance:source_repo=${sourceRepo}`] : []),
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
    markers.push(`<!-- bmad-gh-intake:command ${serializeMarkerJson(commandMarker)} -->`);
  }
  markers.push(`<!-- bmad-gh-intake:feedback ${serializeMarkerJson(acceptedMarker)} -->`);
  markers.push(`${FEEDBACK_ACCEPT_MARKER_PREFIX}${serializeMarkerJson(audit)} -->`);
  return [
    ...markers,
    '',
    '### 外部反馈已接纳',
    '',
    `维护者已将外部反馈接纳为 \`${audit.requested_type}\` 工单 \`${audit.ticket_ref}\`，并写入${
      audit.target === 'epic' ? `现有 epic \`${audit.target_ref}\`` : '独立 `backlog`'
    }。`,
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
      marker.accepted === true &&
      feedbackMarkerSourceMatches(marker, {
        issue: options?.issue,
        issueNumber,
        issueRepo: options?.issueRepo ?? options?.sourceRepo,
      }),
  );
}

function rowsForBacklog(bmad, backlogPath) {
  const view = bmad.status(backlogPath);
  return Array.isArray(view?.tickets) ? view.tickets : [];
}

function ticketRemoteFromRow(targetTicketsDir, row) {
  const direct = String(row?.remote ?? '').trim();
  if (direct) return direct;
  const file = String(row?.file ?? '').trim();
  if (!file) return '';
  const leafPath = join(targetTicketsDir, file);
  if (!existsSync(leafPath)) return '';
  try {
    return frontmatterField(readFileSync(leafPath, 'utf-8'), 'remote').trim();
  } catch {
    return '';
  }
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
  const markerLines = [
    `feedback_accepted: true`,
    `feedback_source_issue: "${String(audit.source_issue)}"`,
    ...(audit.source_repo ? [`feedback_source_repo: "${String(audit.source_repo)}"`] : []),
    ...(audit.origin ? [`origin: ${JSON.stringify(String(audit.origin))}`] : []),
    ...(audit.admitted_at ? [`admitted_at: ${JSON.stringify(String(audit.admitted_at))}`] : []),
    ...(audit.admitted_from_hash
      ? [`admitted_from_hash: ${JSON.stringify(String(audit.admitted_from_hash))}`]
      : []),
    ...(audit.issue_repo ? [`issue_repo: ${JSON.stringify(String(audit.issue_repo))}`] : []),
  ];
  for (const line of markerLines) {
    const key = line.slice(0, line.indexOf(':'));
    frontmatter = /^${key}:.*$/m.test(frontmatter)
      ? frontmatter.replace(new RegExp(`^${key}:.*$`, 'm'), line)
      : `${frontmatter}\n${line}`;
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
  const sourceRepo = normalizeSourceRepo(
    options.issueRepo ??
      options.sourceRepo ??
      options.source_repo ??
      options.issue?.source_repo ??
      options.issue?.repository,
  );
  base.source_repo = sourceRepo || null;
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
  if (
    sourceRepo &&
    (!options.issue?.url || !remoteMatchesSourceRepo(options.issue.url, sourceRepo, source.issue))
  ) {
    return reject(
      base,
      'source_repo_mismatch',
      'source issue remote does not match the configured issue repository',
    );
  }
  const models = modelContext(policy);
  if (!models.ok) return reject(base, models.reason, models.message);

  const trustOptions = {
    viewerLogin: options.viewerLogin ?? null,
    trustedLogins: options.trustedLogins ?? [],
    trustedAssociations: acceptanceAuthorAssociations(policy),
    commandUsers: 'maintainers',
    policy,
    issue: options.issue,
    issueRepo: sourceRepo,
    remote: options.issue?.url ?? null,
  };
  if (
    sourceRepo &&
    feedbackMarkers(comments, trustOptions).some(
      (marker) =>
        !feedbackMarkerSourceMatches(marker, {
          issue: options.issue,
          issueNumber: source.issue,
          issueRepo: sourceRepo,
        }),
    )
  ) {
    return reject(
      base,
      'source_repo_mismatch',
      'existing feedback marker does not belong to the configured issue repository',
    );
  }
  if (
    parseFeedbackAcceptanceMarkers(comments, trustOptions).ignored.some(
      (item) => item.reason === 'source_repo_mismatch',
    )
  ) {
    return reject(
      base,
      'source_repo_mismatch',
      'existing acceptance marker does not belong to the configured issue repository',
    );
  }
  const sourceComments = acceptanceSourceComments(comments, trustOptions);
  const legacySourceHash = feedbackSourceHash(options.issue, sourceComments);
  const qualifiedSourceHash = sourceRepo
    ? feedbackSourceHash(options.issue, sourceComments, { sourceRepo })
    : legacySourceHash;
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

  const reopenedAt = feedbackReopenedAt({
    comments,
    github: options.github,
    issueNumber: source.issue,
    options: trustOptions,
  });
  if (reopenedAt > 0) {
    const newestProposal = Math.max(
      ...sameIssueEntries.map((entry) => new Date(entry.comment_created_at ?? 0).getTime()),
    );
    if (!Number.isFinite(newestProposal) || newestProposal <= reopenedAt) {
      return reject(
        base,
        'proposal_requires_reanalysis',
        'external feedback was reopened; configured model must generate a new proposal before acceptance',
      );
    }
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
      sourceRepo: proposal.source_repo ? (sourceRepo ?? proposal.source_repo) : undefined,
      sourceHash: proposal.source_repo ? qualifiedSourceHash : legacySourceHash,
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
  const proposalSourceRepo = normalizeSourceRepo(proposal.source_repo);
  const effectiveSourceRepo = sourceRepo ?? proposalSourceRepo;
  const acceptedSourceHash = effectiveSourceRepo ? qualifiedSourceHash : legacySourceHash;
  if (sourceRepo && proposalSourceRepo && !sameSourceRepo(sourceRepo, proposalSourceRepo)) {
    return reject(
      base,
      'source_repo_mismatch',
      'proposal source repository does not match the configured issue repository',
    );
  }
  if (
    effectiveSourceRepo &&
    options.issue?.url &&
    !remoteMatchesSourceRepo(options.issue.url, effectiveSourceRepo, source.issue)
  ) {
    return reject(
      base,
      'source_repo_mismatch',
      'source issue remote does not match the proposal repository',
    );
  }
  if (
    effectiveSourceRepo &&
    proposal.remote &&
    !remoteMatchesSourceRepo(proposal.remote, effectiveSourceRepo, source.issue)
  ) {
    return reject(
      base,
      'source_repo_mismatch',
      'proposal remote does not match the configured issue repository',
    );
  }
  const targetKind = proposal.target?.kind;
  const targetRef = proposal.target?.ref ?? null;
  if (
    !['backlog', 'epic'].includes(targetKind) ||
    (targetKind === 'backlog' && targetRef !== null) ||
    (targetKind === 'epic' && !String(targetRef ?? '').trim())
  ) {
    return reject(
      base,
      'target_invalid',
      'proposal target must be independent backlog or an existing epic',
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
  const trackerMappings = references.tickets.filter(
    (ticket) => String(ticket.tracker_id ?? '').trim() === String(source.issue),
  );
  const sourceMappings = trackerMappings.filter(
    (ticket) =>
      !effectiveSourceRepo ||
      (ticket.remote && remoteMatchesSourceRepo(ticket.remote, effectiveSourceRepo, source.issue)),
  );
  if (
    effectiveSourceRepo &&
    trackerMappings.some(
      (ticket) =>
        !ticket.remote ||
        !remoteMatchesSourceRepo(ticket.remote, effectiveSourceRepo, source.issue),
    )
  ) {
    return reject(
      base,
      'source_repo_mismatch',
      'a local ticket with the same tracker_id is mapped to another issue repository',
    );
  }
  if (sourceMappings.length > 1) {
    return reject(
      base,
      'duplicate_ticket_mapping',
      'more than one local ticket maps to this source issue',
    );
  }
  const targetResolution =
    targetKind === 'epic'
      ? discoverEpicTarget(options.outputFolder, targetRef)
      : {
          ok: true,
          kind: 'backlog',
          folderPath: options.backlogPath ?? join(options.outputFolder ?? '', 'backlog'),
          ref: 'backlog',
          title: 'backlog',
          trackerId: null,
          initiativeTitle: null,
        };
  if (!targetResolution.ok) {
    return reject(base, targetResolution.reason, targetResolution.message);
  }
  if (
    targetKind === 'epic' &&
    effectiveSourceRepo &&
    (!targetResolution.remote ||
      !remoteMatchesSourceRepo(
        targetResolution.remote,
        effectiveSourceRepo,
        targetResolution.trackerId,
      ))
  ) {
    return reject(
      base,
      'target_epic_repo_mismatch',
      'target epic remote does not match the configured issue repository',
    );
  }
  if (targetKind === 'epic' && targetResolution.declaredCovers.length > 0) {
    const invalidCovers = proposal.target.covers.filter(
      (cover) => !targetResolution.declaredCovers.includes(cover),
    );
    if (invalidCovers.length > 0) {
      return reject(
        base,
        'reference_invalid',
        'target covers are not declared by the target epic',
        {
          errors: invalidCovers.map((cover) => ({
            field: 'target.covers',
            code: 'target_cover_not_found',
            cover,
          })),
        },
      );
    }
  }
  const dependencies = planAcceptanceDependencies({
    referenceCheck,
    references,
    sourceRepo: effectiveSourceRepo,
  });
  if (!dependencies.ok) {
    return reject(base, dependencies.reason, dependencies.message);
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
    sourceRepo: effectiveSourceRepo,
  });
  if (!materialized.ok) {
    return reject(
      base,
      materialized.reason,
      materialized.message ?? 'ticket materialization failed',
    );
  }
  const ticketValue = {
    ...materialized.value,
    ...(targetKind === 'epic' ? { covers: [...proposal.target.covers] } : {}),
    ...(dependencies.after.length > 0 ? { after: dependencies.after } : {}),
  };
  const assignee = String(
    options.issue?.assignees?.[0]?.login ?? options.issue?.assignees?.[0] ?? '',
  ).trim();
  const now = options.now ?? new Date().toISOString();
  const liveCheck = intakeCore.validateLiveIssue(options.issue, {
    issueRepo: effectiveSourceRepo ?? sourceRepo ?? '',
    issueNumber: source.issue,
    allowRetiredLabels: true,
  });
  if (!liveCheck.ok) {
    return reject(
      base,
      'live_issue_unavailable',
      `live GitHub issue validation failed: ${liveCheck.message ?? liveCheck.code}`,
    );
  }
  const admission = intakeCore.admissionMetadata({
    liveIssue: options.issue,
    issueRepo: effectiveSourceRepo ?? sourceRepo ?? liveCheck.identity.repo,
    source: 'external_feedback',
    admittedAt: now,
    proposalHash: proposal.proposal_hash,
  });
  if (!admission.ok) {
    return reject(base, admission.code, admission.message);
  }
  const dryRun = options.dryRun === true || options.mode === 'observe';
  if (dryRun) {
    return {
      ...base,
      ok: true,
      status: 'dry_run',
      reason: 'read_only_mode',
      ticket: {
        type: requestedType,
        title: ticketValue.title,
        refined: false,
        target: targetKind,
        target_ref: targetRef,
      },
      no_side_effects: true,
    };
  }
  const targetPath = targetResolution.folderPath;
  if (!targetPath || !existsSync(targetPath)) {
    return reject(
      base,
      targetKind === 'epic' ? 'target_epic_unavailable' : 'backlog_unavailable',
      targetKind === 'epic'
        ? 'existing epic ticket folder is unavailable'
        : 'independent backlog ticket folder is unavailable',
    );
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
      targetPath,
      () => {
        const rows = rowsForBacklog(options.bmad, targetPath);
        const targetTicketsDir = targetKind === 'epic' ? join(targetPath, 'tickets') : targetPath;
        const candidateRows = rows.filter(
          (row) => String(row?.tracker_id ?? '') === String(source.issue),
        );
        const mapped = candidateRows.filter((row) => {
          if (!effectiveSourceRepo) return true;
          const remote = ticketRemoteFromRow(targetTicketsDir, row);
          return remote && remoteMatchesSourceRepo(remote, effectiveSourceRepo, source.issue);
        });
        if (
          effectiveSourceRepo &&
          candidateRows.some((row) => {
            const remote = ticketRemoteFromRow(targetTicketsDir, row);
            return !remote || !remoteMatchesSourceRepo(remote, effectiveSourceRepo, source.issue);
          })
        ) {
          return reject(
            base,
            'source_repo_mismatch',
            'a local ticket with the same tracker_id is mapped to another issue repository',
          );
        }
        if (mapped.length > 1) {
          return reject(
            base,
            'duplicate_ticket_mapping',
            'more than one ticket maps to this source issue',
          );
        }
        if (mapped.length === 0 && sourceMappings.length > 0) {
          return reject(
            base,
            'duplicate_ticket_mapping',
            'source issue is already mapped to a ticket in another container',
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
              title: existing.title ?? ticketValue.title,
              target: targetKind,
              target_ref: targetRef,
              refined: true,
            },
            no_side_effects: true,
          };
        }
        if (!existing) {
          const staged = rows.filter((row) =>
            sameStagedTicket(row, requestedType, ticketValue.title),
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
        const ticketsToml = join(targetTicketsDir, 'tickets.toml');
        if (!existing) {
          try {
            const added = options.bmad.add(targetPath, ticketValue, {
              admittedIssue: admission,
            });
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
              title: ticketValue.title,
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
          mirrorResult = options.bmad.mirror(targetPath, [
            {
              ref: existing.ref,
              tracker_id: String(source.issue),
              remote: String(options.issue.url ?? ''),
              tracker_status: 'backlog',
              assignee,
              ...(dependencies.after.length > 0 ? { after: dependencies.after } : {}),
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
        const leafPath = join(targetTicketsDir, leafFile);
        if (existsSync(leafPath)) changedFiles.push(leafPath);
        const audit = {
          actor,
          author_association: association,
          source: 'github',
          source_issue: source.issue,
          source_repo: effectiveSourceRepo ?? null,
          issue_repo: admission.issue_repo,
          origin: 'external_feedback',
          admitted_at: admission.admitted_at,
          admitted_from_hash: admission.admitted_from_hash,
          source_ref: sourceRefFor(effectiveSourceRepo, source.issue),
          remote: String(options.issue?.url ?? '') || null,
          accepted_at: now,
          proposal_hash: proposal.proposal_hash,
          proposal_version: proposal.proposal_version,
          schema_version: proposal.schema_version,
          model_profile: proposal.model_profile,
          model_role: proposal.model_role,
          requested_type: requestedType,
          target: targetKind,
          target_ref: targetRef,
          parent: targetKind === 'epic' ? String(targetResolution.trackerId) : null,
          covers: targetKind === 'epic' ? [...proposal.target.covers] : [],
          after: [...dependencies.after],
          blocked_by: [...dependencies.blockedBy],
          milestone: targetResolution.initiativeTitle ?? null,
          assignee,
          ticket_ref: String(existing.ref),
          ticket_id: existing.id ?? null,
          command_comment_id: commandComment.id ?? null,
          source_hash: acceptedSourceHash,
          proposal_dedupe_key: computeProposalDedupeKey(proposal),
          duplicate_resolutions: appliedResolutions,
        };
        const labelTransition = feedbackAcceptanceLabels({
          policy,
          requestedType,
          risk: proposal.risk?.level ?? '',
          hitl: proposal.hitl === true,
          issue: options.issue,
          storeStatusLabels: options.storeStatusLabels,
        });
        try {
          options.github.editIssue(source.issue, {
            addLabels: labelTransition.addLabels,
            removeLabels: labelTransition.removeLabels,
            ...(targetKind === 'epic'
              ? {
                  parent: Number(targetResolution.trackerId),
                  milestone: targetResolution.initiativeTitle,
                }
              : {}),
            ...(dependencies.blockedBy.length > 0
              ? { addBlockedBy: dependencies.blockedBy.map(Number) }
              : {}),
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
                  source_hash: acceptedSourceHash,
                  accepted_at: now,
                  proposal_hash: proposal.proposal_hash,
                  ticket_ref: String(existing.ref),
                  ...(effectiveSourceRepo
                    ? {
                        source_repo: effectiveSourceRepo,
                        source_ref: sourceRefFor(effectiveSourceRepo, source.issue),
                      }
                    : {}),
                  ...(options.issue?.url ? { remote: String(options.issue.url) } : {}),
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
            title: ticketValue.title,
            target: targetKind,
            target_ref: targetRef,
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
