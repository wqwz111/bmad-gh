#!/usr/bin/env node

/**
 * Mirror GitHub issue state into BMad's ticket tree (BMad v7, GitHub ticketing store).
 *
 * Usage:
 *   node sync-github-status.mjs [--dry-run] [--accept-closed <n,n>] [--adopt-v2 <github-issue-map.json>]
 *   node sync-github-status.mjs --issue <n> [--event-repo <owner/repo>]
 *   node sync-github-status.mjs --workflow-plan [--event-path <file>]
 *   node sync-github-status.mjs --dispatch [--event-path <file>] [--dry-run]
 *
 * Run from the project root (the main checkout's folder holding `_bmad/`). Prints one JSON report on
 * stdout; progress goes to stderr. `changed_files` lists the ticket files it wrote: commit those and
 * nothing else.
 *
 * For every ticket that carries a `tracker_id`, reads its issue and writes `tracker_status` and
 * `assignee` back into the tree with `tickets.py mirror`, the same way Sofia's Tracker sync does:
 *   - open issue: its status label (`review` > `in-progress` > `backlog`)
 *   - closed as completed: `done`, only when a merged PR closed it (or `--accept-closed` names it)
 *   - closed as not planned or duplicate: `dropped`
 * Closed issues lose their status labels (Sofia's convention for done and dropped), and so does any
 * other closed issue: agents label issues that are not tickets too.
 *
 * `--issue` syncs one issue and nothing else: the `bmad-story-sync` GitHub Actions workflow runs it
 * when an issue closes. `--event-repo` names the repository the event came from; when the store keeps
 * its issues in another repository, the issue is not a ticket's and the run is skipped. `--workflow-plan`
 * resolves the code/issue boundary and validates a GitHub Actions event without calling GitHub;
 * `--dispatch` validates a repository_dispatch client payload, re-reads the live issue, and only syncs
 * a closed-completed ticket in the configured issue repository.
 *
 * Cross-repo issue calls use TICKET_ISSUE_TOKEN when present. In GitHub Actions, a missing issue token
 * fails closed before any GitHub call and GITHUB_TOKEN is never used for the external issue repository.
 * Code-repository PR queries and pushes use the checkout/code token (GH_TOKEN or GITHUB_TOKEN).
 *
 * `--adopt-v2` first links the issues recorded in a legacy v2 issue map to their tickets: map key
 * `N-M` is ticket ref `N.M`. It mirrors `tracker_id` and `remote`, then swaps the legacy `status:*`
 * labels for Sofia's.
 *
 * Never writes a plan's `status` (the build's) and never runs `tickets.py mark` (it refuses tracker
 * stores).
 */

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// --- Shared GitHub primitives -------------------------------------------

async function loadSharedGithubCore() {
  for (const specifier of [
    './github-core.mjs',
    '../../bmad-gh-github-ops/scripts/github-core.mjs',
  ]) {
    try {
      return await import(specifier);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error('github-core.mjs was not found beside the sync script or in the shared skill.');
}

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
    'intake-core.mjs was not found beside the sync script or in the shared autopilot skill.',
  );
}

// Shared parsing accepts `[HOST/]OWNER/REPO` consistently with Sofia's GitHub store.
const sharedGithub = await loadSharedGithubCore();
const { computeIssueSourceHash, isScratchDraft, normalizeRepoIdentity, parseIssueUrlIdentity } =
  await loadIntakeCore();
const {
  DEFAULT_STORY_TYPE_LABEL,
  DEFAULT_STATUS_LABELS,
  frontmatterStringField,
  parseRepo,
  sameRepo,
  statusLabelsOn,
  storeConfigFrom,
  trackerStatusForIssue,
  verifyMergedPrProof,
} = sharedGithub;

const PR_NOT_FOUND =
  /could not resolve to a pull ?request|pull ?request (?:#?\d+ )?(?:not found|could not be found)|no pull requests? (?:found|match)/i;

function syncError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function canonicalIssueUrl(issueRepo, number) {
  const repo = normalizeRepoIdentity(issueRepo);
  if (!repo) {
    throw syncError('invalid_repo', `Configured issue repo ${issueRepo} is invalid.`);
  }
  return `https://${repo.host}/${repo.owner}/${repo.name}/issues/${number}`;
}

function validateTicketRemote({ remote, issueRepo, number, label }) {
  if (!remote) {
    throw syncError(
      'remote_missing',
      `Ticket ${label} has no local remote field; cannot verify the issue repo ${issueRepo}.`,
    );
  }
  const parsed = parseIssueUrlIdentity(remote);
  if (!parsed) {
    throw syncError(
      'invalid_remote',
      `Ticket ${label} remote ${remote} is not a canonical GitHub issue URL.`,
    );
  }
  const expected = normalizeRepoIdentity(issueRepo);
  if (!expected) {
    throw syncError('invalid_repo', `Configured issue repo ${issueRepo} is invalid.`);
  }
  if (parsed.key !== expected.key) {
    throw syncError(
      'remote_repo_mismatch',
      `Ticket ${label} remote ${remote} does not match the configured issue repo ${issueRepo}.`,
    );
  }
  if (parsed.number !== number) {
    throw syncError(
      'tracker_remote_mismatch',
      `Ticket ${label} remote issue #${parsed.number} does not match tracker_id ${number}.`,
    );
  }
  return parsed;
}

const SECRET_ENV_NAMES = Object.freeze([
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'TICKET_ISSUE_TOKEN',
  'TICKET_BRIDGE_TOKEN',
  'TICKET_SYNC_DEPLOY_KEY',
  'AUTOPILOT_GITHUB_TOKEN',
]);

function secretValues() {
  return SECRET_ENV_NAMES.map((name) => process.env[name])
    .filter((value) => typeof value === 'string' && value.length >= 4)
    .sort((a, b) => b.length - a.length);
}

function redactSecrets(value) {
  let text = String(value ?? '');
  for (const secret of secretValues()) text = text.split(secret).join('[REDACTED]');
  return text;
}

function environmentWithoutSecrets(overrides = {}) {
  const env = { ...process.env };
  for (const name of SECRET_ENV_NAMES) delete env[name];
  delete env.GH_REPO;
  delete env.GH_HOST;
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined || value === null || value === '') delete env[name];
    else env[name] = value;
  }
  return env;
}

function codeRepositoryToken() {
  return String(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
}

function isGitHubEnterpriseServerHost(host) {
  const value = String(host || '')
    .trim()
    .toLowerCase();
  return Boolean(value) && value !== 'github.com' && !value.endsWith('.ghe.com');
}

function ghAuthEnvironment(token, host) {
  const value = String(token || '').trim();
  const targetHost = String(host || '')
    .trim()
    .toLowerCase();
  if (!value) return environmentWithoutSecrets();
  if (isGitHubEnterpriseServerHost(targetHost)) {
    return environmentWithoutSecrets({
      GH_ENTERPRISE_TOKEN: value,
      GH_HOST: targetHost,
    });
  }
  return environmentWithoutSecrets({ GH_TOKEN: value });
}

function codeGitHubEnv(host = '') {
  return ghAuthEnvironment(codeRepositoryToken(), host);
}

function issueGitHubEnv(sameRepo, host = '') {
  if (sameRepo) return codeGitHubEnv(host);
  const issueToken = String(process.env.TICKET_ISSUE_TOKEN || '').trim();
  if (issueToken) return ghAuthEnvironment(issueToken, host);
  if (String(process.env.GITHUB_ACTIONS || '').toLowerCase() === 'true') {
    throw syncError(
      'issue_token_missing',
      'TICKET_ISSUE_TOKEN is required when the ticket store uses an external issue repository in GitHub Actions.',
    );
  }
  // Manual local runs may use the repository-scoped gh login. Never forward the
  // code-repository GITHUB_TOKEN/GH_TOKEN to the external issue repository.
  return environmentWithoutSecrets();
}

function qualifiedEventRepo(repo, defaultHost = 'github.com') {
  const parsed = parseRepo(repo);
  if (!parsed) return '';
  const host = String(parsed.host || defaultHost || 'github.com').toLowerCase();
  return `${host}/${parsed.owner}/${parsed.name}`;
}

function eventRepoMatchesResolved(requested, resolved, defaultHost = 'github.com') {
  const host = String(defaultHost || 'github.com').toLowerCase();
  const requestedQualified = qualifiedEventRepo(requested, host);
  const resolvedQualified = qualifiedEventRepo(resolved, host);
  if (!requestedQualified || !resolvedQualified) return false;
  return sharedGithub.sameResolvedRepo(requestedQualified, resolvedQualified, {
    defaultHost: host,
  });
}

function workflowCheckoutFromEnv() {
  const repoText = String(process.env.GITHUB_REPOSITORY || '').trim();
  if (!repoText) return null;
  const parsed = parseRepo(repoText);
  if (!parsed) return null;
  let host = parsed.host;
  if (!host) {
    try {
      const hostname = new URL(String(process.env.GITHUB_SERVER_URL || '')).hostname.toLowerCase();
      if (hostname && hostname !== 'github.com') host = hostname;
    } catch {
      host = '';
    }
  }
  const defaultBranch = String(process.env.DEFAULT_BRANCH || '').trim() || 'main';
  return {
    repo: `${host ? `${host}/` : ''}${parsed.owner}/${parsed.name}`,
    host,
    owner: parsed.owner,
    name: parsed.name,
    defaultBranch,
  };
}

function readGitHubEvent(eventPath) {
  const path = String(eventPath || process.env.GITHUB_EVENT_PATH || '').trim();
  if (!path) return {};
  return parseJson(readFileSync(path, 'utf-8'), 'GitHub event payload');
}

function parseRepositoryDispatchPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, reason: 'invalid_dispatch_payload' };
  }
  const keys = Object.keys(payload).sort();
  if (keys.length !== 4 || keys.join(',') !== 'event_repo,issue,kind,state_reason') {
    return { ok: false, reason: 'invalid_dispatch_payload' };
  }
  if (payload.kind !== 'story-sync') {
    return { ok: false, reason: 'invalid_dispatch_kind' };
  }
  if (payload.state_reason !== 'completed') {
    return { ok: false, reason: 'dispatch_not_completed' };
  }
  if (!Number.isInteger(payload.issue) || payload.issue <= 0) {
    return { ok: false, reason: 'invalid_dispatch_issue' };
  }
  if (typeof payload.event_repo !== 'string' || !parseRepo(payload.event_repo)) {
    return { ok: false, reason: 'invalid_dispatch_event_repo' };
  }
  return {
    ok: true,
    kind: 'story-sync',
    eventRepo: payload.event_repo.trim(),
    issue: payload.issue,
    stateReason: 'completed',
  };
}

function buildWorkflowEventPlan({
  eventName,
  event = {},
  boundary,
  repository = '',
  defaultHost = '',
} = {}) {
  const host = String(defaultHost || boundary?.code?.host || 'github.com').toLowerCase();
  const base = {
    event: String(eventName || ''),
    mode: 'full',
    same_repo: Boolean(boundary?.sameRepo),
    issue_repo: boundary?.issueRepo ?? '',
    code_repo: boundary?.codeRepo ?? '',
    issue: null,
    event_repo: null,
    skip: false,
    skip_reason: null,
  };
  if (eventName === 'issues') {
    const issue = event?.issue?.number;
    if (!Number.isInteger(issue) || issue <= 0) {
      return { ...base, skip: true, skip_reason: 'invalid_issue_event' };
    }
    const stateReason = String(event?.issue?.state_reason ?? '').toLowerCase();
    if (stateReason !== 'completed') {
      return { ...base, skip: true, skip_reason: 'issue_not_completed' };
    }
    if (!repository || !eventRepoMatchesResolved(repository, boundary.issueRepo, host)) {
      return { ...base, skip: true, skip_reason: 'event_repo_mismatch' };
    }
    return { ...base, mode: 'issue', issue, event_repo: repository };
  }
  if (eventName === 'workflow_dispatch') {
    const raw = event?.inputs?.issue;
    if (raw === undefined || raw === null || String(raw).trim() === '') return base;
    const value = String(raw).trim();
    if (!/^\d+$/.test(value) || Number(value) <= 0) {
      throw syncError(
        'invalid_workflow_issue',
        `workflow_dispatch issue must be a positive integer, got ${JSON.stringify(value)}.`,
      );
    }
    return { ...base, mode: 'issue', issue: Number(value) };
  }
  if (eventName === 'repository_dispatch') {
    const parsed = parseRepositoryDispatchPayload(event?.client_payload);
    if (!parsed.ok) return { ...base, skip: true, skip_reason: parsed.reason };
    if (!eventRepoMatchesResolved(parsed.eventRepo, boundary.issueRepo, host)) {
      return { ...base, skip: true, skip_reason: 'event_repo_mismatch' };
    }
    return {
      ...base,
      mode: 'dispatch',
      issue: parsed.issue,
      event_repo: parsed.eventRepo,
    };
  }
  if (eventName === 'schedule') {
    if (boundary.sameRepo)
      return { ...base, skip: true, skip_reason: 'same_repo_schedule_disabled' };
    return base;
  }
  return { ...base, skip: true, skip_reason: 'unsupported_event' };
}

function normalizeMergeProof(value) {
  if (value === null || value === undefined) {
    return { ok: false, pr: null, reason: null };
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return { ok: true, pr: String(value), reason: null };
  }
  if (value?.ok === true && value.pr !== null && value.pr !== undefined) {
    return { ok: true, pr: String(value.pr), reason: null };
  }
  if (value?.ok === false) {
    return { ok: false, pr: null, reason: value.reason ?? null };
  }
  return { ok: false, pr: null, reason: 'invalid_merge_proof' };
}

// --- Ticket tree --------------------------------------------------------

const CONTAINER_RE = /^(program|initiative|epic)-[^/]+$/;

function isContainer(dir) {
  const name = basename(dir);
  return CONTAINER_RE.test(name) && existsSync(join(dir, `${name}.md`));
}

function childInitiatives(dir) {
  const tickets = join(dir, 'tickets');
  if (!existsSync(tickets)) return [];
  return readdirSync(tickets)
    .filter((name) => name.startsWith('initiative-'))
    .map((name) => join(tickets, name))
    .filter((child) => statSync(child).isDirectory() && isContainer(child))
    .sort();
}

/**
 * Every folder `tickets.py` reads leaf tickets from: top-level initiatives and standalone epics,
 * the initiatives under a program or parent initiative, and `backlog/`.
 */
function listContainers(outputFolder) {
  if (!existsSync(outputFolder)) return [];
  const out = [];
  const visit = (dir) => {
    const children = childInitiatives(dir);
    if (children.length > 0) {
      for (const child of children) visit(child);
    } else if (!basename(dir).startsWith('program-')) {
      out.push(dir);
    }
  };
  for (const name of readdirSync(outputFolder).sort()) {
    const dir = join(outputFolder, name);
    if (statSync(dir).isDirectory() && isContainer(dir)) visit(dir);
  }
  const backlog = join(outputFolder, 'backlog');
  if (existsSync(backlog) && statSync(backlog).isDirectory()) out.push(backlog);
  return out;
}

/** Where `tickets.py` keeps a folder's leaf files: `tickets/` in a container, the folder itself in the backlog. */
function ticketsDir(dir) {
  const isContainerDir =
    existsSync(join(dir, `${basename(dir)}.md`)) || existsSync(join(dir, 'tickets'));
  return isContainerDir ? join(dir, 'tickets') : dir;
}

/**
 * A ticket's leaf file. `epic` is the folder name `tickets.py status` reports for the ticket: an epic
 * of `container`, or `container` itself.
 */
function ticketFileDir(container, epic) {
  const home = epic && epic !== basename(container) ? join(ticketsDir(container), epic) : container;
  return ticketsDir(home);
}

function ticketFilePath(container, epic, file) {
  return join(ticketFileDir(container, epic), file);
}

function displayPath(root, file) {
  const rel = relative(root, file);
  return rel.startsWith('..') ? file : rel;
}

/**
 * Glob patterns for a ticket's story branch: `story/<ref>-<slug>` (and the legacy v2
 * `story/<N>-<M>-<slug>`), or `story/<file stem>` for a ticket that is named by its file. A ref can
 * repeat across initiatives, so a match is a candidate, not proof: check the branch's PR merged.
 */
function branchPatterns(ticket) {
  const stem = ticket.file ? ticket.file.replace(/\.md$/, '') : null;
  const namedByFile =
    basename(ticket.container) === 'backlog' || !ticket.ref || ticket.ref === ticket.file;
  if (namedByFile) return stem ? [`story/${stem}`] : [];
  const v2 = String(ticket.ref).match(/^(\d+)\.(\d+[a-z]?)$/i);
  return [`story/${ticket.ref}-*`, ...(v2 ? [`story/${v2[1]}-${v2[2]}-*`] : [])];
}

// --- GitHub state -> tracker_status --------------------------------------

function trackerStatusFor(issue, statusLabels = DEFAULT_STATUS_LABELS) {
  return trackerStatusForIssue(issue, statusLabels);
}

/**
 * Decide every write for one sync, without doing any.
 *
 * @param tickets rows from `tickets.py status`, each with its `container` folder added
 * @param issues Map of issue number -> `gh issue` JSON (number, state, stateReason, labels, assignees)
 * @param options.mergedPrFor (issueNumber) => PR number or null; called only for new closes
 * @param options.accepted issue numbers the user accepted as done without a merged PR
 * @param options.only when set, the only issue numbers to sync; every ticket still counts for epics
 */
function planSync(tickets, issues, { statusLabels, mergedPrFor, accepted = new Set(), only }) {
  const mirror = new Map(); // container -> mirror items
  const labelRemovals = []; // { number, labels }
  const synced = [];
  const needsDecision = [];
  const missing = [];
  const finalState = new Map(); // ticket -> state after this sync

  for (const t of tickets) {
    finalState.set(t, t.state);
    const id = String(t.tracker_id ?? '').trim();
    if (!/^\d+$/.test(id) || (only && !only.has(Number(id)))) continue;
    const issue = issues.get(Number(id));
    if (!issue) {
      missing.push({ ref: t.ref, title: t.title, tracker_id: id });
      continue;
    }

    const next = trackerStatusFor(issue, statusLabels);
    const acceptedFeedback = t.accepted_feedback === true;
    if (acceptedFeedback) {
      if (String(issue.state ?? '').toUpperCase() === 'OPEN') {
        if (['done', 'dropped'].includes(String(t.tracker_status ?? '').toLowerCase())) {
          needsDecision.push({
            ref: t.ref,
            title: t.title,
            tracker_id: id,
            reason: 'external_feedback_reopen_conflict',
          });
        }
        // Accepted external issues keep the local tree as the source of truth. Remote label,
        // assignee, reopen and content changes never flow back into local state.
        continue;
      }
      if (['dropped'].includes(next)) {
        needsDecision.push({
          ref: t.ref,
          title: t.title,
          tracker_id: id,
          reason: 'external_feedback_not_planned_close',
        });
        continue;
      }
    }
    let pr = null;
    if (next === 'done' && t.tracker_status !== 'done') {
      if (accepted.has(Number(id))) {
        pr = 'manual-close';
      } else {
        const proof = normalizeMergeProof(mergedPrFor(Number(id)));
        if (!proof.ok) {
          needsDecision.push({
            ref: t.ref,
            title: t.title,
            tracker_id: id,
            ...(proof.reason
              ? { reason: proof.reason }
              : acceptedFeedback
                ? { reason: 'external_feedback_unmerged_close' }
                : {}),
          });
          continue;
        }
        pr = proof.pr;
      }
      if (!pr) {
        needsDecision.push({
          ref: t.ref,
          title: t.title,
          tracker_id: id,
          ...(acceptedFeedback ? { reason: 'external_feedback_unmerged_close' } : {}),
        });
        continue;
      }
    }

    const item = { tracker_id: id };
    if (next && next !== t.tracker_status) item.tracker_status = next;
    const assignee = issue.assignees?.[0]?.login ?? '';
    if (assignee !== (t.assignee ?? '')) item.assignee = assignee;
    if (Object.keys(item).length > 1) {
      if (!mirror.has(t.container)) mirror.set(t.container, []);
      mirror.get(t.container).push(item);
    }
    if (item.tracker_status) {
      synced.push({
        ref: t.ref,
        title: t.title,
        tracker_id: id,
        from: t.tracker_status || '',
        to: item.tracker_status,
        ...(pr ? { pr: String(pr) } : {}),
      });
      finalState.set(t, item.tracker_status);
    }

    if (issue.state === 'CLOSED' && next && ['done', 'dropped'].includes(next)) {
      const stale = statusLabelsOn(issue, statusLabels);
      if (stale.length > 0) labelRemovals.push({ number: Number(id), labels: stale });
    }
  }

  // Closed issues that are not tickets: agents label those too, and nothing else clears the label.
  const owned = new Set(tickets.map((t) => Number(t.tracker_id)).filter((n) => n > 0));
  for (const issue of issues.values()) {
    if (issue.state !== 'CLOSED' || owned.has(issue.number)) continue;
    const stale = statusLabelsOn(issue, statusLabels);
    if (stale.length > 0) labelRemovals.push({ number: issue.number, labels: stale });
  }

  // Epics that this sync finished: every ticket done or dropped, at least one just finished.
  // `epic` is the ticket's folder: the backlog and an initiative's own tickets are not an epic.
  const byEpic = new Map();
  for (const t of tickets) {
    if (!/^epic-/.test(t.epic ?? '')) continue;
    const key = `${t.container}\u0000${t.epic}`;
    if (!byEpic.has(key)) byEpic.set(key, []);
    byEpic.get(key).push(t);
  }
  const justClosed = new Set(
    synced.filter((s) => ['done', 'dropped'].includes(s.to)).map((s) => s.tracker_id),
  );
  const epicsComplete = [];
  for (const [key, members] of byEpic) {
    const finished = members.every((t) => ['done', 'dropped'].includes(finalState.get(t)));
    const touched = members.some((t) => justClosed.has(String(t.tracker_id ?? '')));
    if (finished && touched) {
      const [container, epic] = key.split('\u0000');
      epicsComplete.push({ container: basename(container), epic });
    }
  }

  const doneTickets = tickets
    .filter((t) => finalState.get(t) === 'done')
    .map((t) => ({
      container: basename(t.container),
      ref: t.ref,
      title: t.title,
      branches: branchPatterns(t),
    }));
  return { mirror, labelRemovals, synced, needsDecision, missing, epicsComplete, doneTickets };
}

// --- Adopting legacy v2 issues ------------------------------------------

/** A legacy v2 issue-map key (`1-2`, `2-6a`) as the BMad v7 ticket ref `N.M`. */
function v2KeyToRef(key) {
  const match = String(key).match(/^(\d+)-(\d+[a-z]?)$/i);
  return match ? `${match[1]}.${match[2]}` : null;
}

const V2_STATUS_TO_STATE = {
  'status:backlog': 'backlog',
  'status:ready': 'backlog',
  'status:in-progress': 'in-progress',
  'status:review': 'review',
  'status:done': null,
};

/**
 * Mirror items linking each legacy v2 issue to its ticket. A ref no ticket has is `unmatched` and is never
 * sent: `tickets.py mirror` would fall back to a ticket whose title holds the ref ("Upgrade to TLS
 * 1.2"). Keys that are not valid refs are `invalid`.
 *
 * @param knownRefs the refs `tickets.py status` lists for the initiative the stories migrated into
 */
function planAdoption(issueMap, knownRefs) {
  const items = [];
  const unmatched = [];
  const invalid = [];
  for (const [key, entry] of Object.entries(issueMap)) {
    const ref = v2KeyToRef(key);
    const number = entry?.number;
    if (!ref || !Number.isInteger(number) || number <= 0) {
      invalid.push(key);
      continue;
    }
    if (!knownRefs.has(ref)) {
      unmatched.push({ ref, tracker_id: String(number) });
      continue;
    }
    items.push({ ref, tracker_id: String(number), ...(entry.url ? { remote: entry.url } : {}) });
  }
  return { items, unmatched, invalid };
}

/** The label edit that moves one legacy v2 issue onto Sofia's labels, or null when there is nothing to do. */
function planV2Labels(issue, { statusLabels = DEFAULT_STATUS_LABELS, storyTypeLabel } = {}) {
  const names = (issue.labels ?? []).map((l) => l.name);
  const lower = new Set(names.map((n) => n.toLowerCase()));
  const remove = names.filter((n) => Object.hasOwn(V2_STATUS_TO_STATE, n.toLowerCase()));
  const add = [];
  const type = storyTypeLabel ?? DEFAULT_STORY_TYPE_LABEL;
  if (!lower.has(type.toLowerCase())) add.push(type);
  const hasSofiaStatus = Object.values(statusLabels).some((n) => lower.has(n.toLowerCase()));
  if (issue.state !== 'CLOSED' && (remove.length > 0 || !hasSofiaStatus)) {
    const state = remove.map((n) => V2_STATUS_TO_STATE[n.toLowerCase()]).find(Boolean) ?? 'backlog';
    const target = statusLabels[state];
    if (!lower.has(target.toLowerCase())) add.push(target);
  }
  return add.length || remove.length ? { number: issue.number, add, remove } : null;
}

// --- Processes ------------------------------------------------------------

let DRY_RUN = false;

const BOOLEAN_FLAGS = new Set(['--dry-run', '--workflow-plan', '--dispatch']);
const VALUE_FLAGS = new Set([
  '--issue',
  '--event-repo',
  '--accept-closed',
  '--adopt-v2',
  '--event-path',
]);

function log(message) {
  process.stderr.write(`${redactSecrets(message)}\n`);
}

function positiveInt(raw, flag) {
  const text = String(raw).trim();
  const n = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(n) || n <= 0)
    throw new Error(`${flag} takes an issue number, not "${raw}"`);
  return n;
}

function parseCliArgs(argv) {
  const options = {
    dryRun: false,
    issue: null,
    eventRepo: null,
    acceptClosed: [],
    adoptV2: null,
    workflowPlan: false,
    dispatch: false,
    eventPath: null,
  };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (BOOLEAN_FLAGS.has(arg)) {
      if (seen.has(arg)) throw new Error(`${arg} was provided more than once.`);
      seen.add(arg);
      if (arg === '--dry-run') options.dryRun = true;
      else if (arg === '--workflow-plan') options.workflowPlan = true;
      else options.dispatch = true;
      continue;
    }
    if (!VALUE_FLAGS.has(arg)) throw new Error(`Unknown argument "${arg}".`);
    if (seen.has(arg)) throw new Error(`${arg} was provided more than once.`);
    seen.add(arg);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
    switch (arg) {
      case '--issue':
        options.issue = positiveInt(value, arg);
        break;
      case '--event-repo':
        if (!value.trim()) throw new Error(`${arg} requires a repository.`);
        options.eventRepo = value;
        break;
      case '--accept-closed':
        options.acceptClosed = value.split(',').map((item) => positiveInt(item, arg));
        break;
      case '--adopt-v2':
        if (!value.trim()) throw new Error(`${arg} requires a map path.`);
        options.adoptV2 = value;
        break;
      case '--event-path':
        if (!value.trim()) throw new Error(`${arg} requires a path.`);
        options.eventPath = value;
        break;
    }
  }
  if (options.workflowPlan && options.dispatch) {
    throw new Error('--workflow-plan cannot be combined with --dispatch');
  }
  const hasSyncSelection =
    options.issue !== null ||
    options.eventRepo !== null ||
    options.acceptClosed.length > 0 ||
    options.adoptV2 !== null;
  if ((options.workflowPlan || options.dispatch) && hasSyncSelection) {
    throw new Error(
      `${options.workflowPlan ? '--workflow-plan' : '--dispatch'} cannot be combined with sync selection flags`,
    );
  }
  return options;
}

function run(cmd, args, { input, ignoreError = false, notFound = null, env: providedEnv } = {}) {
  try {
    const env = providedEnv ?? environmentWithoutSecrets();
    return execFileSync(cmd, args, {
      encoding: 'utf-8',
      input,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      // The default (1 MiB) is less than `gh issue list` prints for a few thousand issues.
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (err) {
    if (err.code === 'ENOENT') {
      const hint = cmd === 'uv' ? 'https://docs.astral.sh/uv/' : 'https://cli.github.com/';
      throw new Error(`\`${cmd}\` is not installed. Install it from ${hint}`);
    }
    if (ignoreError) return null;
    const detail = redactSecrets(err.stderr || err.message);
    if (notFound?.test(detail)) return null;
    throw new Error(`${cmd} ${args.join(' ')} failed:\n${detail}`);
  }
}

function createFileTransaction(root) {
  const snapshots = new Map();
  const dirSnapshots = new Map();
  const written = new Set();
  const snapshot = (path) => {
    if (snapshots.has(path)) return;
    snapshots.set(
      path,
      existsSync(path) ? { bytes: readFileSync(path), mode: statSync(path).mode & 0o777 } : null,
    );
  };
  const snapshotDir = (dir) => {
    if (dirSnapshots.has(dir)) return;
    try {
      dirSnapshots.set(dir, new Set(readdirSync(dir)));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      dirSnapshots.set(dir, new Set());
    }
  };
  return {
    snapshotContainer(container, rows, items) {
      const targets = rows ?? [];
      const byRef = new Map(targets.filter((r) => r.file).map((r) => [String(r.ref), r]));
      const byTracker = new Map(
        targets.filter((r) => r.file).map((r) => [String(r.tracker_id ?? '').trim(), r]),
      );
      const paths = new Set();
      for (const item of items ?? []) {
        const row =
          item.ref !== undefined
            ? byRef.get(String(item.ref))
            : byTracker.get(String(item.tracker_id ?? '').trim());
        if (!row) continue;
        const path = ticketFilePath(container, row.epic, row.file);
        snapshot(path);
        paths.add(path);
      }
      const dirs = new Set();
      for (const row of targets) {
        if (!row.file) {
          const dir = ticketFileDir(container, row.epic);
          snapshotDir(dir);
          dirs.add(dir);
        }
      }
      return { paths: [...paths], dirs: [...dirs] };
    },
    markChanged(paths, dirs) {
      for (const path of paths ?? []) {
        const before = snapshots.get(path);
        let now;
        try {
          const stat = lstatSync(path);
          if (stat.isSymbolicLink() || !stat.isFile()) {
            written.add(path);
            continue;
          }
          now = { bytes: readFileSync(path), mode: stat.mode & 0o777 };
        } catch (err) {
          if (err.code !== 'ENOENT' || before !== null) written.add(path);
          continue;
        }
        if (before == null || !now.bytes.equals(before.bytes) || now.mode !== before.mode) {
          written.add(path);
        }
      }
      for (const dir of dirs ?? []) {
        const before = dirSnapshots.get(dir);
        if (!before) continue;
        let now;
        try {
          now = new Set(readdirSync(dir));
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
          now = new Set();
        }
        for (const name of now) {
          if (!before.has(name) && name.endsWith('.md')) {
            const path = join(dir, name);
            if (!snapshots.has(path)) snapshots.set(path, null);
            written.add(path);
          }
        }
      }
    },
    markWritten(files) {
      for (const file of files) {
        if (!snapshots.has(file)) snapshots.set(file, null);
        written.add(file);
      }
    },
    rollback() {
      const restored_files = [];
      const removed_files = [];
      const unrestored_files = [];
      const errors = [];
      for (const path of written) {
        const before = snapshots.get(path);
        try {
          let stat = null;
          try {
            stat = lstatSync(path);
          } catch (err) {
            if (err.code !== 'ENOENT') throw err;
          }
          if (stat?.isSymbolicLink()) {
            throw new Error('refusing to restore symlinked ticket path');
          }
          if (before === null) {
            if (!stat) continue;
            unlinkSync(path);
            removed_files.push(displayPath(root, path));
            continue;
          }
          writeFileSync(path, before.bytes);
          chmodSync(path, before.mode);
          restored_files.push(displayPath(root, path));
        } catch (err) {
          const file = displayPath(root, path);
          errors.push(`${file}: ${err.message}`);
          unrestored_files.push(file);
        }
      }
      return {
        restored_files: restored_files.sort(),
        removed_files: removed_files.sort(),
        unrestored_files: unrestored_files.sort(),
        errors,
      };
    },
  };
}

function mirrorWithTransaction(bmad, tx, container, rows, items) {
  const { paths, dirs } = tx.snapshotContainer(container, rows, items);
  let files;
  try {
    files = bmad.mirror(container, rows, items);
  } catch (err) {
    tx.markChanged(paths, dirs);
    throw err;
  }
  tx.markWritten(files);
  return files;
}

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${what} returned invalid JSON: ${err.message}`);
  }
}

/**
 * Prints the `[tickets]` table the way BMad reads it. A project can sit in a workspace: a parent
 * folder with its own `_bmad/` that several repositories share. BMad then reads the workspace's
 * `ticketing-store-config.toml` first and the project's over it, key by key. BMad's own
 * `find_bmad_roots` names the folders, so this never guesses where a workspace is.
 */
function createBmad(root) {
  const resolver = join(root, '_bmad/scripts/resolve_config.py');
  const tickets = join(root, '_bmad/method/scripts/tickets.py');
  for (const [path, what] of [
    [resolver, 'BMad config resolver'],
    [tickets, 'BMad Method tickets.py'],
  ]) {
    if (!existsSync(path)) {
      throw new Error(
        `${what} not found at ${path}.\n` +
          '  bmad-gh requires BMad v7 (v7.2.1 or later) with the Method module. Run `npx bmad-method`, then `bmad setup`. This plugin supports BMad v7 only and is not compatible with BMad v6.',
      );
    }
  }
  const call = (args, input) => {
    const out = run('uv', ['run', tickets, '--project-root', root, ...args], { input });
    return parseJson(out, `tickets.py ${args[0]}`);
  };
  return {
    outputFolder() {
      const out = run('uv', [
        'run',
        resolver,
        '--project-root',
        root,
        '--key',
        'core.output_folder',
      ]);
      const value =
        parseJson(out, 'resolve_config.py')['core.output_folder'] || '{project-root}/_bmad-output';
      const path = String(value).replaceAll('{project-root}', root);
      return isAbsolute(path) ? path : join(root, path);
    },
    /** The store config, parsed by Python's `tomllib` (uv provisions Python, as for BMad). */
    storeConfig() {
      return sharedGithub.readStoreConfig(root, { env: environmentWithoutSecrets() });
    },
    /** `tickets.py status`: one folder's tickets, or the active initiative's with no folder. */
    status(container) {
      return call(['status', ...(container ? [container] : [])]);
    },
    /**
     * `tickets.py mirror` on one folder. Returns the leaf files it wrote; `rows` are that folder's
     * `status` tickets, which say where each ticket's file is.
     */
    mirror(container, rows, items) {
      const result = call(['mirror', container], JSON.stringify(items));
      const epicOf = new Map(rows.map((t) => [t.ref, t.epic]));
      const files = [];
      for (const m of result.mirrored ?? []) {
        const path = ticketFilePath(container, epicOf.get(m.ref), m.file);
        if (existsSync(path)) files.push(path);
        else
          log(
            `Warning: ticket ${m.ref} was mirrored, but ${path} does not exist; commit it by hand.`,
          );
      }
      return files;
    },
  };
}

function createGitHub({ issueRepo, codeRepo, defaultBranch = 'main' }) {
  const issueParsed = parseRepo(issueRepo);
  const codeParsed = parseRepo(codeRepo);
  if (!issueParsed || !codeParsed) {
    throw syncError(
      'invalid_repo',
      `Invalid repository boundary: issue=${issueRepo}, code=${codeRepo}.`,
    );
  }
  const same = sharedGithub.sameResolvedRepo(issueRepo, codeRepo);
  const codeHost = String(codeParsed.host || 'github.com').toLowerCase();
  const issueHost = String(issueParsed.host || 'github.com').toLowerCase();
  const crossHost = codeHost !== issueHost;
  const issueRepoArgs =
    !same || (issueParsed.host && issueParsed.host.toLowerCase() !== 'github.com')
      ? ['-R', issueRepo]
      : [];
  const codeRepoArgs =
    !same || (codeParsed.host && codeParsed.host.toLowerCase() !== 'github.com')
      ? ['-R', codeRepo]
      : [];
  const ghIssue = (args, opts) =>
    run('gh', args, { ...opts, env: issueGitHubEnv(same, issueHost) });
  const ghCode = (args, opts) => run('gh', args, { ...opts, env: codeGitHubEnv(codeHost) });
  const fields = 'number,title,body,state,stateReason,labels,assignees,url';
  const prFields =
    'number,url,state,isCrossRepository,headRepository,headRepositoryOwner,headRefName,headRefOid,baseRefName,mergedAt,body,closingIssuesReferences';
  let listed = null;
  let mergedPrList = null;
  const listMergedPrs = () =>
    (mergedPrList ??= parseJson(
      ghCode([
        'pr',
        'list',
        ...codeRepoArgs,
        '--state',
        'merged',
        '--limit',
        '5000',
        '--json',
        prFields,
      ]),
      'gh pr list',
    ));
  return {
    /** The repository's issues by number (the newest 5000), fetched once. */
    issues() {
      listed ??= new Map(
        parseJson(
          ghIssue([
            'issue',
            'list',
            ...issueRepoArgs,
            '--state',
            'all',
            '--limit',
            '5000',
            '--json',
            fields,
          ]),
          'gh issue list',
        ).map((i) => [i.number, i]),
      );
      return listed;
    },
    /** One issue, from the list when it was fetched; null when the issue does not exist. */
    issue(number) {
      if (listed?.has(number)) return listed.get(number);
      const out = ghIssue(['issue', 'view', String(number), ...issueRepoArgs, '--json', fields], {
        notFound:
          /could not resolve to an issue|issue (?:#?\d+ )?(?:not found|could not be found)|no issues? match/i,
      });
      return out ? parseJson(out, 'gh issue view') : null;
    },
    mergedPrFor(number) {
      if (crossHost) return { ok: false, reason: 'cross_host_closing_unsupported' };
      // The issue timeline, not search: the search index lags freshly merged PRs.
      // `-f` for the names: `-F` would send an all-digit name ("2048") as a number.
      const queryCloser = (issueQuery) => {
        const timelineOut = ghIssue([
          'api',
          'graphql',
          ...(issueParsed.host ? ['--hostname', issueParsed.host] : []),
          '-f',
          `owner=${issueParsed.owner}`,
          '-f',
          `repo=${issueParsed.name}`,
          '-F',
          `num=${Number(number)}`,
          '-f',
          `query=${issueQuery}`,
        ]);
        return parseJson(timelineOut, 'gh api graphql')?.data?.repository?.issue?.timelineItems
          ?.nodes?.[0]?.closer;
      };
      const issueQuery =
        'query($owner: String!, $repo: String!, $num: Int!) { repository(owner: $owner, name: $repo) { issue(number: $num) { timelineItems(itemTypes: [CLOSED_EVENT], last: 1) { nodes { ... on ClosedEvent { closer { __typename ... on PullRequest { number state merged baseRefName headRefName headRefOid } } } } } } } }';

      if (!same) {
        let issueClose = null;
        try {
          const closer = queryCloser(issueQuery);
          if (closer?.__typename === 'PullRequest') {
            const candidate = Number(closer.number);
            if (Number.isInteger(candidate) && candidate > 0) {
              issueClose = { number: candidate };
              for (const key of ['state', 'merged', 'baseRefName', 'headRefName', 'headRefOid']) {
                if (closer[key] !== undefined && closer[key] !== null) {
                  issueClose[key] = closer[key];
                }
              }
            }
          }
        } catch {
          // An issue-only token may not resolve a PR node in a private code repository.
          // Fall through to code-repository closing references below.
        }
        if (issueClose) {
          const prOut = ghCode(
            ['pr', 'view', String(issueClose.number), ...codeRepoArgs, '--json', prFields],
            { notFound: PR_NOT_FOUND },
          );
          if (!prOut) return { ok: false, reason: 'pr_not_found' };
          return verifyMergedPrProof({
            issueNumber: Number(number),
            issueRepo,
            codeRepo,
            defaultBranch,
            issueClose,
            pullRequest: parseJson(prOut, 'gh pr view'),
            issueCloseIsMinimal: true,
          });
        }
        const candidates = listMergedPrs().filter((pullRequest) =>
          sharedGithub
            .parseClosingReferences(pullRequest?.body, { issueRepo, codeRepo })
            .matches.includes(Number(number)),
        );
        const proofs = [];
        let firstFailure = null;
        for (const pullRequest of candidates) {
          const proof = verifyMergedPrProof({
            issueNumber: Number(number),
            issueRepo,
            codeRepo,
            defaultBranch,
            issueClose: { number: Number(pullRequest.number) },
            pullRequest,
            issueCloseIsMinimal: true,
          });
          if (proof.ok) proofs.push(proof);
          else firstFailure ??= proof;
        }
        if (proofs.length === 1) return proofs[0];
        if (proofs.length > 1) return { ok: false, reason: 'ambiguous_merged_prs' };
        return firstFailure;
      }

      const closer = queryCloser(issueQuery);
      if (closer?.__typename !== 'PullRequest') return null;
      const issueClose = {
        number: Number(closer.number),
        state: closer.state,
        merged: closer.merged,
        baseRefName: closer.baseRefName,
        headRefName: closer.headRefName,
        headRefOid: closer.headRefOid,
      };
      if (
        String(issueClose.state ?? '').toUpperCase() !== 'MERGED' ||
        (issueClose.merged !== undefined && issueClose.merged !== true)
      ) {
        return { ok: false, reason: 'closer_not_merged' };
      }
      const prOut = ghCode(
        ['pr', 'view', String(issueClose.number), ...codeRepoArgs, '--json', prFields],
        { notFound: PR_NOT_FOUND },
      );
      if (!prOut) return { ok: false, reason: 'pr_not_found' };
      return verifyMergedPrProof({
        issueNumber: Number(number),
        issueRepo,
        codeRepo,
        defaultBranch,
        issueClose,
        pullRequest: parseJson(prOut, 'gh pr view'),
      });
    },
    ensureLabels(names) {
      const existing = new Set(
        parseJson(
          ghIssue(['label', 'list', ...issueRepoArgs, '--limit', '1000', '--json', 'name']),
          'gh label list',
        ).map((l) => l.name.toLowerCase()),
      );
      for (const name of names) {
        // Never --force: it recolours a label the repo already has.
        if (!existing.has(name.toLowerCase()))
          ghIssue(['label', 'create', name, ...issueRepoArgs], { ignoreError: true });
      }
    },
    editLabels(number, { add = [], remove = [] }) {
      const args = ['issue', 'edit', String(number), ...issueRepoArgs];
      for (const l of add) args.push('--add-label', l);
      for (const l of remove) args.push('--remove-label', l);
      ghIssue(args);
    },
  };
}

/**
 * Link the issues from a legacy v2 issue map to the active initiative's BMad v7 tickets and move
 * their labels. A dry run plans the same links and label moves from the tree and writes nothing.
 *
 * @returns the active initiative's folder, the mirror items, the label edits, and the files written
 */
function adopt(bmad, github, config, mapPath, containers, report, tx, setPhase, boundary) {
  setPhase('read_tickets');
  const issueMap = parseJson(readFileSync(mapPath, 'utf-8'), mapPath);
  const active = bmad.status();
  if (!Array.isArray(active.tickets)) {
    throw new Error(
      `The active initiative (${active.folder}) holds initiatives, not tickets.\n` +
        '  Set core.active_initiative to the initiative the legacy stories were adopted into.',
    );
  }
  const folders = containers.filter((c) => basename(c) === active.folder);
  if (folders.length !== 1) {
    throw new Error(
      `Cannot tell which folder the active initiative "${active.folder}" is: ` +
        `${folders.length} ticket folders have that name.`,
    );
  }
  const [folder] = folders;

  const refs = new Set(active.tickets.map((t) => t.ref));
  const { items, unmatched, invalid } = planAdoption(issueMap, refs);
  report.adopted = {
    map: mapPath,
    initiative: active.folder,
    linked: items.map(({ ref, tracker_id }) => ({ ref, tracker_id })),
    unmatched,
    invalid,
    labels_moved: 0,
  };
  const adoption = { folder, items, edits: [], files: [] };
  if (items.length === 0) return adoption;

  setPhase('github');
  github.issues();
  for (const item of items) {
    const number = Number(item.tracker_id);
    const issue = github.issue(number);
    if (!issue) {
      throw syncError(
        'issue_not_found',
        `Issue #${item.tracker_id} was not found in ${boundary.issueRepo}.`,
      );
    }
    const candidate = item.remote || issue.url || '';
    item.remote = candidate
      ? validateTicketRemote({
          remote: candidate,
          issueRepo: boundary.issueRepo,
          number,
          label: `#${item.tracker_id}`,
        }).url
      : canonicalIssueUrl(boundary.issueRepo, number);
    item.origin = 'legacy_backfill';
    item.admitted_at = new Date().toISOString();
    item.admitted_from_hash = `sha256:${computeIssueSourceHash(issue)}`;
    const edit = planV2Labels(issue, config);
    if (edit) adoption.edits.push(edit);
  }
  const { edits } = adoption;
  report.adopted.labels_moved = edits.length;
  if (DRY_RUN) {
    log(`[dry-run] tickets.py mirror (${items.length} legacy v2 issues by ref)`);
    for (const e of edits)
      log(`[dry-run] #${e.number}: +${e.add.join(',')} -${e.remove.join(',')}`);
  } else {
    setPhase('write_files');
    adoption.files = mirrorWithTransaction(bmad, tx, folder, active.tickets, items);
    if (edits.length > 0) {
      setPhase('labels');
      github.ensureLabels([...new Set(edits.flatMap((e) => e.add))]);
      for (const e of edits) github.editLabels(e.number, e);
    }
  }
  return adoption;
}

/** An issue as it reads after a label edit, without fetching it again. */
function withLabelEdit(issue, { add = [], remove = [] }) {
  const removed = new Set(remove.map((n) => n.toLowerCase()));
  const kept = (issue.labels ?? []).filter((l) => !removed.has(l.name.toLowerCase()));
  return { ...issue, labels: [...kept, ...add.map((name) => ({ name }))] };
}

function main() {
  const options = parseCliArgs(process.argv.slice(2));
  DRY_RUN = options.dryRun;
  const root = process.cwd();
  const mapPath = options.adoptV2;
  if (options.issue && mapPath) throw new Error('--issue cannot be combined with --adopt-v2');

  const workflowCheckout = workflowCheckoutFromEnv();
  const resolveBoundary = (config) =>
    sharedGithub.resolveRepositoryBoundary(root, config, {
      cwd: root,
      ...(workflowCheckout ? { checkout: workflowCheckout } : {}),
    });

  if (options.workflowPlan) {
    try {
      const bmad = createBmad(root);
      const config = bmad.storeConfig();
      if (config.store !== 'github') {
        throw syncError(
          'unsupported_store',
          `BMad's ticketing store is "${config.store}", not "github".`,
        );
      }
      const boundary = resolveBoundary(config);
      const event = readGitHubEvent(options.eventPath);
      const plan = buildWorkflowEventPlan({
        eventName: String(process.env.GITHUB_EVENT_NAME || '').trim(),
        event,
        boundary,
        repository: process.env.GITHUB_REPOSITORY || '',
        defaultHost: workflowCheckout?.host || boundary.code?.host || '',
      });
      process.stdout.write(`${JSON.stringify({ ok: true, ...plan }, null, 2)}\n`);
    } catch (error) {
      const message = redactSecrets(error instanceof Error ? error.message : String(error));
      const failure = {
        ok: false,
        status: 'failed',
        ...(error?.code ? { code: error.code } : {}),
        error: { message },
      };
      log(`Error (workflow-plan): ${message}`);
      process.stdout.write(`${JSON.stringify(failure, null, 2)}\n`);
      process.exitCode = 1;
    }
    return;
  }

  let single = options.issue;
  let eventRepo = options.eventRepo;
  let dispatchMode = false;
  let dispatchError = null;
  let dispatchPayload = null;
  if (options.dispatch) {
    try {
      const event = readGitHubEvent(options.eventPath);
      const parsed = parseRepositoryDispatchPayload(event?.client_payload);
      if (!parsed.ok) dispatchError = parsed.reason;
      else dispatchPayload = parsed;
    } catch {
      dispatchError = 'invalid_dispatch_event';
    }
  }

  const bmad = createBmad(root);
  const config = bmad.storeConfig();
  const report = { dry_run: DRY_RUN, store: config.store };
  const emptyPlan = { synced: [], needs_decision: [], missing_issues: [], changed_files: [] };
  let boundary = null;
  const boundaryFields = () =>
    boundary
      ? {
          issue_repo: boundary.issueRepo,
          code_repo: boundary.codeRepo,
          same_repo: boundary.sameRepo,
        }
      : {};
  const skip = (reason, code = null) => {
    process.stdout.write(
      `${JSON.stringify(
        {
          ...report,
          ...emptyPlan,
          ...(single ? { issue: single } : {}),
          ...boundaryFields(),
          ...(code ? { skip: true, skip_reason: code } : {}),
          skipped: reason,
        },
        null,
        2,
      )}\n`,
    );
  };
  const failConfig = (error) => {
    const rollback = {
      restored_files: [],
      removed_files: [],
      unrestored_files: [],
      errors: [],
    };
    const failure = {
      ...report,
      ...(single ? { issue: single } : {}),
      status: 'failed',
      retryable: false,
      error: {
        phase: 'config',
        ...(error?.code ? { code: error.code } : {}),
        message: error instanceof Error ? error.message : String(error),
        rollback,
      },
      ...emptyPlan,
    };
    log(`Error (config): ${failure.error.message}`);
    process.stdout.write(`${JSON.stringify(failure, null, 2)}\n`);
    process.exitCode = 1;
  };
  if (config.store !== 'github') {
    const reason = `BMad's ticketing store is "${config.store}", not "github".`;
    if (single) return skip(`${reason} Nothing to sync.`);
    throw new Error(
      `${reason}\n  bmad-gh builds on Sofia's GitHub store: run Story Init (\`bmad-gh-story-init\`) to set it up.`,
    );
  }
  if (!options.dispatch && single && eventRepo) {
    const eventParsed = parseRepo(eventRepo);
    if (!eventParsed) {
      failConfig(
        syncError('invalid_event_repo', `Invalid --event-repo ${JSON.stringify(eventRepo)}.`),
      );
      return;
    }
    const configParsed = parseRepo(config.repo);
    if (configParsed?.host) {
      if (
        !sharedGithub.repoMatchesResolved(eventRepo, config.repo, {
          defaultHost: configParsed.host,
        })
      ) {
        return skip(
          `The ticket store's issues are in ${config.repo}, so issue #${single} of ${eventRepo} is not a ticket's.`,
        );
      }
    } else if (configParsed && !configParsed.host && !eventParsed.host) {
      if (
        configParsed.owner.toLowerCase() !== eventParsed.owner.toLowerCase() ||
        configParsed.name.toLowerCase() !== eventParsed.name.toLowerCase()
      ) {
        return skip(
          `The ticket store's issues are in ${config.repo}, so issue #${single} of ${eventRepo} is not a ticket's.`,
        );
      }
    }
  }

  try {
    boundary = resolveBoundary(config);
  } catch (error) {
    failConfig(error);
    return;
  }
  Object.assign(report, boundaryFields());

  if (options.dispatch) {
    if (dispatchError) {
      const messages = {
        invalid_dispatch_payload:
          'repository_dispatch payload must contain exactly kind, event_repo, issue, and state_reason.',
        invalid_dispatch_kind: 'repository_dispatch kind must be story-sync.',
        dispatch_not_completed: 'repository_dispatch state_reason must be completed.',
        invalid_dispatch_issue: 'repository_dispatch issue must be a positive integer.',
        invalid_dispatch_event_repo: 'repository_dispatch event_repo is invalid.',
        invalid_dispatch_event: 'repository_dispatch event payload could not be read.',
      };
      return skip(
        messages[dispatchError] ?? 'repository_dispatch payload was rejected.',
        dispatchError,
      );
    }
    const eventHost = boundary.code?.host || 'github.com';
    if (!eventRepoMatchesResolved(dispatchPayload.eventRepo, boundary.issueRepo, eventHost)) {
      return skip(
        `The ticket store's issues are in ${boundary.issueRepo}, so issue #${dispatchPayload.issue} of ${dispatchPayload.eventRepo} is not a ticket's.`,
        'event_repo_mismatch',
      );
    }
    single = dispatchPayload.issue;
    eventRepo = dispatchPayload.eventRepo;
    dispatchMode = true;
  } else if (single && eventRepo) {
    const eventHost = boundary.code?.host || 'github.com';
    if (!eventRepoMatchesResolved(eventRepo, boundary.issueRepo, eventHost)) {
      return skip(
        `The ticket store's issues are in ${boundary.issueRepo}, so issue #${single} of ${eventRepo} is not a ticket's.`,
      );
    }
  }

  const github = createGitHub({
    issueRepo: boundary.issueRepo,
    codeRepo: boundary.codeRepo,
    defaultBranch: boundary.defaultBranch,
  });
  const accepted = new Set(options.acceptClosed);
  const tx = createFileTransaction(root);
  let phase = 'read_tickets';
  let plan = null;
  let adoption = null;
  const setPhase = (next) => {
    phase = next;
  };

  try {
    setPhase('read_tickets');
    const outputFolder = bmad.outputFolder();
    const containers = listContainers(outputFolder);
    if (mapPath) {
      adoption = adopt(
        bmad,
        github,
        config,
        resolve(mapPath),
        containers,
        report,
        tx,
        setPhase,
        boundary,
      );
    }
    const files = new Set(adoption?.files);

    setPhase('read_tickets');
    const rows = new Map(containers.map((c) => [c, bmad.status(c).tickets ?? []]));
    const tickets = [...rows].flatMap(([container, list]) =>
      list.map((t) => ({ ...t, container })),
    );
    for (const ticket of tickets) {
      if (!ticket.file) continue;
      try {
        const leaf = ticketFilePath(ticket.container, ticket.epic, ticket.file);
        if (!existsSync(leaf)) continue;
        const text = readFileSync(leaf, 'utf-8');
        const remote = frontmatterStringField(text, 'remote');
        if (remote) ticket.remote = remote;
        for (const key of ['origin', 'scratch', 'draft', 'planning', 'formal']) {
          const value = frontmatterStringField(text, key);
          if (value) ticket[key] = value;
        }
        if (
          /^feedback_accepted:\s*true\s*$/m.test(text) ||
          text.includes('bmad-gh-feedback:accept ')
        ) {
          ticket.accepted_feedback = true;
        }
      } catch {
        // A missing or unreadable leaf keeps the existing non-external sync semantics.
      }
    }
    // In a dry-run adoption the tree has no tracker_id yet: show what the real run would read.
    if (DRY_RUN && adoption) {
      const byRef = new Map(adoption.items.map((i) => [i.ref, i]));
      for (const t of tickets) {
        if (t.container === adoption.folder && byRef.has(t.ref)) {
          const item = byRef.get(t.ref);
          t.tracker_id = item.tracker_id;
          if (item.remote) t.remote = item.remote;
        }
      }
    }

    const targetId = single === null || single === undefined ? null : Number(single);
    for (const ticket of tickets) {
      if (isScratchDraft(ticket)) continue;
      const id = String(ticket.tracker_id ?? '').trim();
      const number = /^[1-9]\d*$/.test(id) ? Number(id) : null;
      if (targetId !== null && number !== targetId) continue;
      if (number === null) {
        if (mapPath) continue;
        throw syncError(
          'issue_first_required',
          `Ticket ${ticket.ref} is a formal ticket without a live GitHub Issue tracker_id; admit the issue before syncing.`,
        );
      }
      validateTicketRemote({
        remote: ticket.remote ?? '',
        issueRepo: boundary.issueRepo,
        number,
        label: ticket.ref,
      });
    }

    if (dispatchMode && !tickets.some((ticket) => Number(ticket.tracker_id) === single)) {
      return skip(
        `Issue #${single} is not a tracked ticket in this project; repository_dispatch cannot authorize a write.`,
        'issue_not_a_ticket',
      );
    }

    // A full sync lists every issue: that also shows the closed ones that are not tickets.
    setPhase('github');
    const issues = single ? new Map() : github.issues();
    const wanted = single
      ? [single]
      : tickets.map((t) => Number(t.tracker_id)).filter((n) => n > 0);
    for (const n of wanted) {
      const issue = issues.get(n) ?? github.issue(n);
      if (issue) issues.set(n, issue);
    }
    // The issues were read before the adoption's label moves: read them as they are (or would be) now.
    for (const edit of adoption?.edits ?? []) {
      if (issues.has(edit.number))
        issues.set(edit.number, withLabelEdit(issues.get(edit.number), edit));
    }

    if (dispatchMode) {
      const issue = issues.get(single);
      if (!issue) {
        return skip(
          `Issue #${single} was not found in ${boundary.issueRepo}; repository_dispatch cannot authorize a write.`,
          'issue_not_found',
        );
      }
      const state = String(issue.state ?? '').toUpperCase();
      const stateReason = String(issue.stateReason ?? '').toUpperCase();
      if (state !== 'CLOSED' || stateReason !== 'COMPLETED') {
        return skip(
          `Issue #${single} is not closed as completed; repository_dispatch payload is not an authorization.`,
          'dispatch_not_completed',
        );
      }
    }

    setPhase('github');
    plan = planSync(tickets, issues, {
      statusLabels: config.statusLabels,
      mergedPrFor: (n) => {
        setPhase('github');
        return github.mergedPrFor(n);
      },
      accepted,
      only: single ? new Set([single]) : undefined,
    });

    for (const [container, items] of plan.mirror) {
      if (DRY_RUN) {
        log(`[dry-run] tickets.py mirror ${basename(container)}: ${JSON.stringify(items)}`);
      } else {
        setPhase('write_files');
        const written = mirrorWithTransaction(bmad, tx, container, rows.get(container), items);
        for (const file of written) files.add(file);
      }
    }
    for (const { number, labels } of plan.labelRemovals) {
      if (DRY_RUN) log(`[dry-run] #${number}: -${labels.join(',')}`);
      else {
        setPhase('labels');
        github.editLabels(number, { remove: labels });
      }
    }

    Object.assign(report, {
      ...(single ? { issue: single } : {}),
      output_folder: outputFolder,
      containers: containers.map((c) => basename(c)),
      synced: plan.synced,
      needs_decision: plan.needsDecision,
      missing_issues: plan.missing,
      labels_cleaned: plan.labelRemovals.map((r) => r.number),
      epics_complete: plan.epicsComplete,
      done_tickets: plan.doneTickets,
      // Relative to the project root, so `git add` takes them as they are.
      changed_files: [...files].map((f) => displayPath(root, f)),
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : String(err));
    let rollback;
    try {
      rollback = tx.rollback();
    } catch (rollbackErr) {
      rollback = {
        restored_files: [],
        removed_files: [],
        unrestored_files: [],
        errors: [rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)],
      };
    }
    const retryable =
      (rollback.unrestored_files ?? []).length === 0 && (rollback.errors ?? []).length === 0;
    const failure = {
      ...report,
      ...(single ? { issue: single } : {}),
      status: 'failed',
      retryable,
      error: {
        phase,
        ...(err?.code ? { code: err.code } : {}),
        message,
        rollback,
      },
      synced: plan?.synced ?? [],
      needs_decision: plan?.needsDecision ?? [],
      missing_issues: plan?.missing ?? [],
      changed_files: rollback.unrestored_files ?? [],
    };
    log(`Error (${phase}): ${message}`);
    if (rollback.errors.length > 0) log(`Rollback errors: ${rollback.errors.join('; ')}`);
    process.stdout.write(`${JSON.stringify(failure, null, 2)}\n`);
    process.exitCode = 1;
  }
}

// Only run when executed directly (not when imported by tests)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`Error: ${redactSecrets(err.message)}\n`);
    process.exit(1);
  }
}

export {
  branchPatterns,
  buildWorkflowEventPlan,
  DEFAULT_STATUS_LABELS,
  listContainers,
  parseRepo,
  parseRepositoryDispatchPayload,
  planAdoption,
  planSync,
  planV2Labels,
  sameRepo,
  statusLabelsOn,
  storeConfigFrom,
  ticketFilePath,
  trackerStatusFor,
  v2KeyToRef,
  withLabelEdit,
};
