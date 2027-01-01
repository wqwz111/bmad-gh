#!/usr/bin/env node

/**
 * Minimal reusable issue/PR actions with one JSON contract.
 *
 * Actions: find-issue, ensure-issue-ref, update-status, pr-checks, comment.
 * Writes always support --dry-run and reuse the exact plan used by the write path.
 * Repository inputs are assertions, never arbitrary overrides.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPrChecksReport,
  CliError,
  canonicalRepo,
  evaluateCheckRollup,
  failedCiChecks,
  findProjectRoot,
  formatIssueReference,
  frontmatterStringField,
  normalizeText,
  parseJson,
  parsePullRequestUrl,
  parseRepo,
  readStoreConfig,
  repoReference,
  resolveCheckoutRepo,
  resolveRepositoryBoundary,
  runGh,
  runGit,
  runTickets,
  sameResolvedRepo,
  sanitizeCiLink,
  sanitizeCommentBody,
  sha256Text,
  statusLabelsOn,
  ticketRefCandidates,
  trackerStatusForIssue,
  validateRequestedRepo,
} from './github-core.mjs';

async function loadIntakeCore() {
  for (const specifier of [
    '../../bmad-gh-autopilot/scripts/intake-core.mjs',
    '../../../.github/scripts/intake-core.mjs',
  ]) {
    try {
      return await import(specifier);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
    'intake-core.mjs was not found in the shared autopilot skill or installed scripts.',
  );
}

const { isScratchDraft, normalizeRepoIdentity, parseIssueUrlIdentity } =
  await loadIntakeCore();

const ISSUE_FIELDS = 'number,title,state,stateReason,labels,assignees,url,updatedAt';
const PR_FIELDS =
  'number,url,state,isCrossRepository,headRepository,headRepositoryOwner,headRefName,headRefOid,baseRefName,statusCheckRollup,title,updatedAt,isDraft';
const ISSUE_NOT_FOUND =
  /could not resolve to an issue|issue (?:#?\d+ )?(?:not found|could not be found)|no issues? match/i;
const PR_NOT_FOUND =
  /could not resolve to a pull ?request|pull ?request (?:#?\d+ )?(?:not found|could not be found)|no pull requests? (?:found|match)/i;
const STATUS_ACTIONS = ['backlog', 'in-progress', 'review'];

const USAGE = `Usage:
  node github-ops.mjs find-issue (--issue N | --ticket REF) [--dir DIR] [--repo OWNER/REPO]
  node github-ops.mjs ensure-issue-ref (--issue N | --ticket REF) [--dir DIR] [--repo OWNER/REPO]
  node github-ops.mjs update-status (--issue N | --ticket REF) --to backlog|in-progress|review
       [--from STATE] [--assignee @me] [--repo OWNER/REPO] [--dry-run]
  node github-ops.mjs pr-checks (--pr N | --branch NAME) [--expected-head SHA]
       [--wait-seconds 0..60] [--poll-ms 10..5000] [--repo OWNER/REPO]
  node github-ops.mjs comment (--issue N | --pr N) (--body TEXT | --body-file FILE)
       [--expected-head SHA] [--repo OWNER/REPO] [--dry-run]

Common options: --project-root DIR. --repo is validated against the configured issue store repo
for issue actions and the checkout repository for PR actions; it never overrides them.
Exit codes: 0 = valid report, 2 = usage/validation/precondition, 1 = external command failure.`;

function parseOptions(argv, { booleans = [], values = [], allowDashValues = [] } = {}) {
  const boolSet = new Set(booleans);
  const valueSet = new Set(values);
  const dashAllowed = new Set(allowDashValues);
  const options = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (boolSet.has(arg)) {
      if (options[arg] !== undefined) {
        throw new CliError('duplicate_argument', `${arg} was provided more than once.`);
      }
      options[arg] = true;
      continue;
    }
    if (!valueSet.has(arg)) {
      throw new CliError('unknown_argument', `Unknown argument ${JSON.stringify(arg)}.`);
    }
    if (options[arg] !== undefined) {
      throw new CliError('duplicate_argument', `${arg} was provided more than once.`);
    }
    const value = argv[++i];
    if (value === undefined || (value.startsWith('--') && !dashAllowed.has(arg))) {
      throw new CliError('missing_value', `${arg} requires a value.`);
    }
    options[arg] = value;
  }
  return options;
}

function positiveInt(raw, flag) {
  const text = String(raw ?? '').trim();
  const number = Number(text);
  if (!/^[1-9]\d*$/.test(text) || !Number.isInteger(number) || number <= 0) {
    throw new CliError(
      'invalid_number',
      `${flag} takes a positive integer, not ${JSON.stringify(raw)}.`,
    );
  }
  return number;
}

function validateTicketRemote({ remote, issueRepo, number, ticket, required, requiredMessage }) {
  if (!remote) {
    if (required) {
      throw new CliError(
        'remote_missing',
        requiredMessage ??
          `Ticket ${ticket} has no local remote field; cannot verify the GitHub issue reference.`,
        { details: { ticket } },
      );
    }
    return;
  }
  const parsed = parseIssueUrlIdentity(remote);
  if (!parsed) {
    throw new CliError(
      'invalid_remote',
      `Ticket ${ticket} remote ${remote} is not a canonical GitHub issue URL.`,
      { details: { ticket, remote } },
    );
  }
  const expected = normalizeRepoIdentity(issueRepo);
  if (!expected) {
    throw new CliError('invalid_repo', `Configured issue repo ${issueRepo} is invalid.`, {
      details: { repo: issueRepo },
    });
  }
  if (parsed.key !== expected.key) {
    throw new CliError(
      'remote_repo_mismatch',
      `Ticket ${ticket} remote ${remote} does not match the configured issue repo ${issueRepo}.`,
      { details: { ticket, remote, repo: issueRepo } },
    );
  }
  if (parsed.number !== number) {
    throw new CliError(
      'tracker_remote_mismatch',
      `Ticket ${ticket} remote ${remote} does not match tracker_id ${number}.`,
      { details: { ticket, remote, tracker_id: number } },
    );
  }
}

function nonNegativeInt(raw, flag, max) {
  const text = String(raw ?? '').trim();
  const number = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(number) || number < 0 || number > max) {
    throw new CliError('invalid_number', `${flag} takes an integer from 0 to ${max}.`);
  }
  return number;
}

function fullSha(raw, flag) {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(text)) {
    throw new CliError('invalid_head', `${flag} requires a full 40-character commit SHA.`);
  }
  return text;
}

function normalizeIssue(issue) {
  return {
    ...issue,
    labels: (issue?.labels ?? []).map((label) =>
      typeof label === 'string' ? { name: label } : label,
    ),
    assignees: (issue?.assignees ?? []).map((assignee) =>
      typeof assignee === 'string' ? { login: assignee } : assignee,
    ),
  };
}

function normalizePr(pr) {
  return {
    ...pr,
    headRepositoryOwner:
      typeof pr?.headRepositoryOwner === 'string'
        ? { login: pr.headRepositoryOwner }
        : pr?.headRepositoryOwner,
    statusCheckRollup: Array.isArray(pr?.statusCheckRollup) ? pr.statusCheckRollup : [],
  };
}

function fetchIssue(repo, number, { cwd } = {}) {
  const out = runGh(['issue', 'view', String(number), '-R', repo, '--json', ISSUE_FIELDS], {
    cwd,
    notFound: ISSUE_NOT_FOUND,
  });
  return out ? normalizeIssue(parseJson(out, 'gh issue view')) : null;
}

function fetchPr(repo, target, { cwd, timeoutMs = 15_000 } = {}) {
  const out = runGh(['pr', 'view', String(target), '-R', repo, '--json', PR_FIELDS], {
    cwd,
    timeoutMs,
    notFound: PR_NOT_FOUND,
  });
  return out ? normalizePr(parseJson(out, 'gh pr view')) : null;
}

function fetchPrCheckContexts(repo, number, { cwd, timeoutMs = 15_000 } = {}) {
  const target = parseRepo(repo);
  if (!target || !Number.isInteger(Number(number)) || Number(number) <= 0) return [];
  const query =
    'query($owner: String!, $repo: String!, $number: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $number) { statusCheckRollup { contexts(first: 100) { nodes { __typename ... on CheckRun { name conclusion detailsUrl title summary text } ... on StatusContext { context state targetUrl description } } } } } } }';
  const args = ['api', 'graphql'];
  if (target.host) args.push('--hostname', target.host);
  args.push(
    '-f',
    `owner=${target.owner}`,
    '-f',
    `repo=${target.name}`,
    '-F',
    `number=${Number(number)}`,
    '-f',
    `query=${query}`,
  );
  try {
    const parsed = parseJson(runGh(args, { cwd, timeoutMs }), 'gh api graphql');
    const nodes = parsed?.data?.repository?.pullRequest?.statusCheckRollup?.contexts?.nodes;
    return Array.isArray(nodes) ? nodes : [];
  } catch {
    // The rollup itself remains authoritative if supplementary summary lookup is unavailable.
    return [];
  }
}

function issueSnapshot(issue) {
  return {
    state: String(issue?.state ?? '').toUpperCase(),
    labels: (issue?.labels ?? []).map((label) => String(label?.name ?? label).toLowerCase()).sort(),
    assignees: (issue?.assignees ?? [])
      .map((assignee) => String(assignee?.login ?? assignee).toLowerCase())
      .sort(),
  };
}

function issueContext({ projectRootOption, cwd, requestedRepo }) {
  const projectRoot = projectRootOption ? resolve(projectRootOption) : findProjectRoot(cwd);
  const config = readStoreConfig(projectRoot);
  const boundary = resolveRepositoryBoundary(projectRoot, config, {
    cwd: projectRoot,
  });
  const issueRepo = validateRequestedRepo(requestedRepo, boundary.issueRepo);
  return {
    projectRoot,
    config,
    boundary: { ...boundary, issueRepo },
    issueRepo,
    codeRepo: boundary.codeRepo,
    sameRepo: boundary.sameRepo,
  };
}

function ticketOrIssueNumber({
  options,
  projectRoot,
  issueRepo,
  codeRepo,
  sameRepo: sameRepository = issueRepo === codeRepo,
  requireRemote = false,
}) {
  const ticket = options['--ticket'];
  const rawIssue = options['--issue'];
  if ((ticket && rawIssue) || (!ticket && !rawIssue)) {
    throw new CliError('invalid_arguments', 'Provide exactly one of --ticket or --issue.');
  }
  if (!ticket) return { number: positiveInt(rawIssue, '--issue'), ticket: null };
  const args = ['find'];
  if (options['--dir']) args.push(options['--dir']);
  args.push(ticket);
  const row = runTickets(projectRoot, args, { allowNoMatch: true });
  if (!row) {
    throw new CliError('ticket_not_found', `Ticket ${ticket} was not found.`, {
      details: { ticket },
    });
  }
  if (!row.tracker_id) {
    throw new CliError('ticket_not_published', `Ticket ${ticket} has no tracker_id yet.`);
  }
  const number = positiveInt(row.tracker_id, 'ticket tracker_id');
  let remote = '';
  if (row.story_file) {
    try {
      remote = frontmatterStringField(readFileSync(row.story_file, 'utf-8'), 'remote');
    } catch (error) {
      throw new CliError(
        'ticket_file_unreadable',
        `Could not read ticket file ${row.story_file}: ${error.message}`,
      );
    }
  }
  validateTicketRemote({
    remote,
    issueRepo,
    number,
    ticket,
    required: requireRemote || !sameRepository,
  });
  return {
    number,
    ticket: {
      ref: row.ref ?? ticket,
      tracker_id: String(row.tracker_id),
      ...(remote ? { remote } : {}),
    },
  };
}

function issueSummary(issue, repo) {
  return {
    number: Number(issue.number),
    title: String(issue.title ?? ''),
    state: String(issue.state ?? '').toUpperCase(),
    state_reason: issue.stateReason ?? null,
    url: sanitizeCiLink(issue.url),
    repo: canonicalRepo(repo),
    labels: (issue.labels ?? []).map((label) => String(label?.name ?? label)),
    assignees: (issue.assignees ?? []).map((assignee) => String(assignee?.login ?? assignee)),
    updated_at: issue.updatedAt ?? null,
  };
}

async function actionFindIssue(argv, state) {
  const options = parseOptions(argv, {
    values: ['--issue', '--ticket', '--dir', '--project-root', '--repo'],
  });
  state.dryRun = false;
  const ctx = issueContext({
    projectRootOption: options['--project-root'],
    cwd: state.cwd,
    requestedRepo: options['--repo'],
  });
  const resolved = ticketOrIssueNumber({
    options,
    projectRoot: ctx.projectRoot,
    issueRepo: ctx.issueRepo,
    codeRepo: ctx.codeRepo,
    sameRepo: ctx.sameRepo,
  });
  const issue = fetchIssue(ctx.issueRepo, resolved.number, { cwd: state.cwd });
  return {
    exitCode: 0,
    report: {
      schema_version: 1,
      ok: true,
      action: 'find-issue',
      dry_run: false,
      repo: ctx.issueRepo,
      issue_repo: ctx.issueRepo,
      code_repo: ctx.codeRepo,
      same_repo: ctx.sameRepo,
      found: Boolean(issue),
      issue_number: resolved.number,
      ...(resolved.ticket ? { ticket: resolved.ticket } : {}),
      ...(issue ? { issue: issueSummary(issue, ctx.issueRepo) } : {}),
    },
  };
}

async function actionEnsureIssueRef(argv, state) {
  const options = parseOptions(argv, {
    values: ['--issue', '--ticket', '--dir', '--project-root', '--repo'],
  });
  state.dryRun = false;
  const ctx = issueContext({
    projectRootOption: options['--project-root'],
    cwd: state.cwd,
    requestedRepo: options['--repo'],
  });
  const resolved = ticketOrIssueNumber({
    options,
    projectRoot: ctx.projectRoot,
    issueRepo: ctx.issueRepo,
    codeRepo: ctx.codeRepo,
    sameRepo: ctx.sameRepo,
    requireRemote: true,
  });
  const issue = fetchIssue(ctx.issueRepo, resolved.number, { cwd: state.cwd });
  if (!issue) {
    throw new CliError(
      'issue_not_found',
      `Issue #${resolved.number} was not found in ${ctx.issueRepo}.`,
      {
        details: { repo: ctx.issueRepo, issue: resolved.number },
      },
    );
  }
  return {
    exitCode: 0,
    report: {
      schema_version: 1,
      ok: true,
      action: 'ensure-issue-ref',
      dry_run: false,
      repo: ctx.issueRepo,
      issue_repo: ctx.issueRepo,
      code_repo: ctx.codeRepo,
      same_repo: ctx.sameRepo,
      issue_number: resolved.number,
      ticket: resolved.ticket,
      issue: {
        number: Number(issue.number),
        url: sanitizeCiLink(issue.url),
        state: String(issue.state ?? '').toUpperCase(),
      },
      verified: {
        repo: true,
        issue_exists: true,
        remote_matches: resolved.ticket ? true : null,
      },
    },
  };
}

async function actionUpdateStatus(argv, state) {
  const options = parseOptions(argv, {
    booleans: ['--dry-run'],
    values: [
      '--issue',
      '--ticket',
      '--dir',
      '--project-root',
      '--repo',
      '--to',
      '--from',
      '--assignee',
    ],
  });
  state.dryRun = Boolean(options['--dry-run']);
  const dryRun = state.dryRun;
  const to = options['--to'];
  const from = options['--from'];
  if (!STATUS_ACTIONS.includes(to)) {
    throw new CliError('invalid_status', `--to must be one of ${STATUS_ACTIONS.join(', ')}.`);
  }
  if (from && !STATUS_ACTIONS.includes(from)) {
    throw new CliError('invalid_status', `--from must be one of ${STATUS_ACTIONS.join(', ')}.`);
  }
  if (options['--assignee'] && options['--assignee'] !== '@me') {
    throw new CliError('invalid_assignee', '--assignee only accepts @me.');
  }
  const ctx = issueContext({
    projectRootOption: options['--project-root'],
    cwd: state.cwd,
    requestedRepo: options['--repo'],
  });
  const resolved = ticketOrIssueNumber({
    options,
    projectRoot: ctx.projectRoot,
    issueRepo: ctx.issueRepo,
    codeRepo: ctx.codeRepo,
    sameRepo: ctx.sameRepo,
  });
  const issue = fetchIssue(ctx.issueRepo, resolved.number, { cwd: state.cwd });
  if (!issue) {
    throw new CliError(
      'issue_not_found',
      `Issue #${resolved.number} was not found in ${ctx.issueRepo}.`,
    );
  }
  if (String(issue.state).toUpperCase() !== 'OPEN') {
    throw new CliError(
      'issue_closed',
      `Issue #${resolved.number} is closed; update-status does not reopen issues.`,
    );
  }
  const current = trackerStatusForIssue(issue, ctx.config.statusLabels);
  if (from && current !== from) {
    throw new CliError(
      'status_mismatch',
      `Issue #${resolved.number} is ${current}, expected ${from}.`,
      { details: { expected: from, actual: current } },
    );
  }

  const targetLabel = ctx.config.statusLabels[to];
  const labels = issue.labels.map((label) => String(label.name));
  const hasCase = (name, wanted) => name.toLowerCase() === wanted.toLowerCase();
  const addLabels = labels.some((name) => hasCase(name, targetLabel)) ? [] : [targetLabel];
  const removeLabels = statusLabelsOn(issue, ctx.config.statusLabels).filter(
    (name) => !hasCase(name, targetLabel),
  );
  let addAssignee = false;
  if (options['--assignee'] === '@me') {
    const issueTarget = parseRepo(ctx.issueRepo);
    const viewer = String(
      runGh(
        [
          'api',
          'user',
          ...(issueTarget?.host ? ['--hostname', issueTarget.host] : []),
          '--jq',
          '.login',
        ],
        { cwd: state.cwd },
      ),
    ).trim();
    if (!viewer) {
      throw new CliError(
        'viewer_unavailable',
        'Could not resolve the current GitHub login for @me.',
      );
    }
    addAssignee = !issue.assignees.some(
      (assignee) => String(assignee.login).toLowerCase() === viewer.toLowerCase(),
    );
  }
  const plan = {
    add_labels: addLabels,
    remove_labels: removeLabels,
    add_assignee: addAssignee ? '@me' : null,
  };
  const changed = addLabels.length > 0 || removeLabels.length > 0 || addAssignee;
  const baseReport = {
    schema_version: 1,
    ok: true,
    action: 'update-status',
    dry_run: dryRun,
    executed: false,
    changed,
    repo: ctx.issueRepo,
    issue_repo: ctx.issueRepo,
    code_repo: ctx.codeRepo,
    same_repo: ctx.sameRepo,
    issue: {
      number: Number(issue.number),
      url: sanitizeCiLink(issue.url),
      state: String(issue.state).toUpperCase(),
    },
    from: current,
    to,
    plan,
    changed_title: false,
    changed_body: false,
  };
  if (dryRun || !changed) {
    return { exitCode: 0, report: baseReport };
  }

  const before = issueSnapshot(issue);
  const fresh = fetchIssue(ctx.issueRepo, resolved.number, { cwd: state.cwd });
  if (!fresh || JSON.stringify(issueSnapshot(fresh)) !== JSON.stringify(before)) {
    throw new CliError(
      'remote_changed',
      `Issue #${resolved.number} changed while planning the status update; re-run with --dry-run.`,
    );
  }
  const args = ['issue', 'edit', String(resolved.number), '-R', ctx.issueRepo];
  for (const label of addLabels) args.push('--add-label', label);
  for (const label of removeLabels) args.push('--remove-label', label);
  if (addAssignee) args.push('--add-assignee', '@me');
  runGh(args, { cwd: state.cwd });
  return { exitCode: 0, report: { ...baseReport, executed: true } };
}

async function sleep(ms) {
  await new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function validatePr({ pr, checkout, branch, expectedHead }) {
  if (String(pr?.state ?? '').toUpperCase() !== 'OPEN') {
    throw new CliError('pr_not_open', `PR #${pr?.number} is ${pr?.state ?? 'not open'}.`);
  }
  const headOwner = pr?.headRepositoryOwner?.login ?? pr?.headRepositoryOwner?.name ?? '';
  if (pr?.isCrossRepository !== false) {
    throw new CliError(
      'pr_repo_mismatch',
      `PR #${pr?.number} does not belong to ${checkout.repo}.`,
    );
  }
  const checkoutHost = checkout.host || 'github.com';
  if (pr?.url) {
    const parsedUrl = parsePullRequestUrl(pr.url);
    if (
      !parsedUrl ||
      parsedUrl.host.toLowerCase() !== checkoutHost.toLowerCase() ||
      parsedUrl.owner.toLowerCase() !== checkout.owner.toLowerCase() ||
      parsedUrl.name.toLowerCase() !== checkout.name.toLowerCase()
    ) {
      throw new CliError(
        'pr_repo_mismatch',
        `PR #${pr?.number} URL ${pr.url} does not belong to ${checkout.repo}.`,
      );
    }
  }
  const headRepository = pr?.headRepository?.nameWithOwner;
  if (headRepository) {
    if (!sameResolvedRepo(headRepository, checkout.repo, { defaultHost: checkoutHost })) {
      throw new CliError(
        'pr_repo_mismatch',
        `PR #${pr?.number} head repository ${headRepository} does not match ${checkout.repo}.`,
      );
    }
  } else if (String(headOwner).toLowerCase() !== checkout.owner.toLowerCase()) {
    throw new CliError(
      'pr_repo_mismatch',
      `PR #${pr?.number} does not belong to ${checkout.repo}.`,
    );
  }
  if (branch && pr?.headRefName !== branch) {
    throw new CliError(
      'pr_branch_mismatch',
      `PR #${pr?.number} head branch ${pr?.headRefName} does not match ${branch}.`,
    );
  }
  if (String(pr?.headRefOid ?? '').toLowerCase() !== expectedHead) {
    throw new CliError(
      'pr_head_mismatch',
      `PR #${pr?.number} head ${pr?.headRefOid} does not match expected ${expectedHead}.`,
      { details: { expected: expectedHead, actual: pr?.headRefOid ?? null } },
    );
  }
}

function gitContext(cwd) {
  try {
    const root = runGit(['rev-parse', '--show-toplevel'], { cwd }).trim();
    const branch = runGit(['branch', '--show-current'], { cwd: root }).trim();
    const head = runGit(['rev-parse', 'HEAD'], { cwd: root }).trim().toLowerCase();
    return { root, branch, head };
  } catch {
    throw new CliError('not_git_repo', `No Git checkout found at ${resolve(cwd)}.`);
  }
}

function prRepositoryBoundary({ gitCwd, checkout, projectRootOption }) {
  let projectRoot = projectRootOption ? resolve(projectRootOption) : null;
  if (!projectRoot) {
    try {
      projectRoot = findProjectRoot(gitCwd);
    } catch {
      projectRoot = null;
    }
  }
  if (projectRoot) {
    const config = readStoreConfig(projectRoot);
    if (config.store === 'github') {
      const boundary = resolveRepositoryBoundary(projectRoot, config, {
        checkout,
        cwd: gitCwd,
      });
      return { projectRoot, config, ...boundary };
    }
  }
  const codeRepo = repoReference(checkout.repo);
  return {
    projectRoot,
    config: null,
    codeRepo,
    issueRepo: codeRepo,
    issueRepoQualified: codeRepo,
    sameRepo: true,
    issuePrefix: '',
    defaultBranch: checkout.defaultBranch || 'main',
  };
}

function resolveBranchIssueReference({ projectRoot, branch, boundary, cwd }) {
  if (!projectRoot || !boundary || !branch?.startsWith('story/')) return null;
  const enforceIssueFirst = boundary.config?.store === 'github';
  for (const candidate of ticketRefCandidates(branch)) {
    const row = runTickets(projectRoot, ['find', candidate], { cwd, allowNoMatch: true });
    if (!row) continue;
    const fileStem = String(row.file ?? '').replace(/\.md$/i, '');
    if (row.ref !== candidate && fileStem !== candidate) continue;
    let leafText = '';
    if (row.story_file) {
      try {
        leafText = readFileSync(row.story_file, 'utf-8');
      } catch (error) {
        throw new CliError(
          'ticket_file_unreadable',
          `Could not read ticket file ${row.story_file}: ${error.message}`,
        );
      }
    }
    const ticketView = {
      ...row,
      remote: leafText ? frontmatterStringField(leafText, 'remote') : (row.remote ?? ''),
    };
    if (leafText) {
      for (const key of ['status', 'origin', 'scratch', 'draft', 'planning', 'formal']) {
        const value = frontmatterStringField(leafText, key);
        if (value) ticketView[key] = value;
      }
    }
    if (enforceIssueFirst && isScratchDraft(ticketView)) continue;
    if (!row?.tracker_id) {
      if (enforceIssueFirst) {
        throw new CliError(
          'ticket_not_published',
          `Ticket ${row?.ref ?? candidate} has no tracker_id; formal tickets need a live GitHub Issue before PR checks.`,
          { details: { ticket: row?.ref ?? candidate } },
        );
      }
      continue;
    }
    const number = positiveInt(row.tracker_id, 'tracker_id');
    const remote = ticketView.remote;
    validateTicketRemote({
      remote,
      issueRepo: boundary.issueRepo,
      number,
      ticket: row.ref ?? candidate,
      required: enforceIssueFirst || !boundary.sameRepo,
    });
    return {
      ref: row.ref ?? candidate,
      number,
      issue_ref: formatIssueReference(number, { issueRepo: boundary.issueRepo }),
    };
  }
  return null;
}

async function actionPrChecks(argv, state) {
  const options = parseOptions(argv, {
    values: [
      '--pr',
      '--branch',
      '--expected-head',
      '--repo',
      '--wait-seconds',
      '--poll-ms',
      '--project-root',
    ],
  });
  state.dryRun = false;
  const prNumber = options['--pr'] ? positiveInt(options['--pr'], '--pr') : null;
  const branch = options['--branch'] ? String(options['--branch']).trim() : null;
  if (!prNumber && !branch) {
    throw new CliError('invalid_arguments', 'Provide --pr or --branch.');
  }
  if (options['--branch'] !== undefined && !branch) {
    throw new CliError('invalid_arguments', '--branch requires a non-empty branch name.');
  }
  const waitSeconds =
    options['--wait-seconds'] === undefined
      ? 0
      : nonNegativeInt(options['--wait-seconds'], '--wait-seconds', 60);
  const pollMs =
    options['--poll-ms'] === undefined
      ? 5000
      : nonNegativeInt(options['--poll-ms'], '--poll-ms', 5000);
  if (pollMs < 10) {
    throw new CliError('invalid_number', '--poll-ms must be between 10 and 5000.');
  }
  const gitCwd = options['--project-root'] ? resolve(options['--project-root']) : state.cwd;
  const checkout = resolveCheckoutRepo({ cwd: gitCwd, timeoutMs: 15_000 });
  const boundary = prRepositoryBoundary({
    gitCwd,
    checkout,
    projectRootOption: options['--project-root'],
  });
  const repo = validateRequestedRepo(options['--repo'], boundary.codeRepo);
  const prCheckout = { ...checkout, repo };
  const local = gitContext(gitCwd);
  let expectedHead;
  if (options['--expected-head'] !== undefined) {
    expectedHead = fullSha(options['--expected-head'], '--expected-head');
  } else {
    if (branch && local.branch !== branch) {
      throw new CliError(
        'expected_head_required',
        `Current branch is ${local.branch || '(detached)'}, not ${branch}; pass --expected-head.`,
      );
    }
    expectedHead = local.head;
  }
  const target = prNumber ?? branch;
  const fetchCurrent = () => {
    const pr = fetchPr(repo, target, { cwd: local.root, timeoutMs: 15_000 });
    if (!pr) throw new CliError('pr_not_found', `PR ${target} was not found in ${repo}.`);
    validatePr({ pr, checkout: prCheckout, branch, expectedHead });
    return pr;
  };
  let pr = fetchCurrent();
  let status = evaluateCheckRollup(pr.statusCheckRollup);
  let waitedSeconds = 0;
  if (status === 'pending' && waitSeconds > 0) {
    const started = Date.now();
    const deadline = started + waitSeconds * 1000;
    while (status === 'pending' && Date.now() < deadline) {
      const remaining = deadline - Date.now();
      await sleep(Math.min(pollMs, Math.max(10, remaining)));
      pr = fetchCurrent();
      status = evaluateCheckRollup(pr.statusCheckRollup);
    }
    waitedSeconds = Number(((Date.now() - started) / 1000).toFixed(3));
    if (status === 'pending') status = 'timeout';
  }
  const checkContexts =
    status === 'failed' && failedCiChecks(pr.statusCheckRollup).some((check) => !check.summary)
      ? fetchPrCheckContexts(repo, pr.number, { cwd: local.root })
      : [];
  const report = buildPrChecksReport({
    pr,
    repo,
    status,
    waitedSeconds,
    checkContexts,
  });
  const issueReference = resolveBranchIssueReference({
    projectRoot: boundary.projectRoot,
    branch: branch ?? report.branch,
    boundary,
    cwd: local.root,
  });
  return {
    exitCode: 0,
    report: {
      ...report,
      code_repo: boundary.codeRepo,
      issue_repo: boundary.issueRepo,
      same_repo: boundary.sameRepo,
      ...(issueReference
        ? {
            issue_ref: issueReference.issue_ref,
            ticket_ref: issueReference.ref,
            issue_number: issueReference.number,
          }
        : {}),
    },
  };
}

function readCommentBody(options, state) {
  const body = options['--body'];
  const bodyFile = options['--body-file'];
  if ((body !== undefined) === (bodyFile !== undefined)) {
    throw new CliError('invalid_arguments', 'Provide exactly one of --body or --body-file.');
  }
  if (body !== undefined) return body;
  if (bodyFile === '-') return readFileSync(0, 'utf-8');
  return readFileSync(resolve(state.cwd, bodyFile), 'utf-8');
}

async function actionComment(argv, state) {
  const options = parseOptions(argv, {
    booleans: ['--dry-run'],
    values: [
      '--issue',
      '--pr',
      '--body',
      '--body-file',
      '--expected-head',
      '--repo',
      '--project-root',
    ],
    allowDashValues: ['--body'],
  });
  state.dryRun = Boolean(options['--dry-run']);
  const dryRun = state.dryRun;
  const issueRaw = options['--issue'];
  const prRaw = options['--pr'];
  if ((issueRaw !== undefined) === (prRaw !== undefined)) {
    throw new CliError('invalid_arguments', 'Provide exactly one of --issue or --pr.');
  }
  const rawBody = readCommentBody(options, state);
  const sanitized = sanitizeCommentBody(rawBody);
  const body = sanitized.body;

  if (issueRaw !== undefined) {
    if (options['--expected-head'] !== undefined) {
      throw new CliError('invalid_arguments', '--expected-head applies only to PR comments.');
    }
    const number = positiveInt(issueRaw, '--issue');
    const ctx = issueContext({
      projectRootOption: options['--project-root'],
      cwd: state.cwd,
      requestedRepo: options['--repo'],
    });
    const issue = fetchIssue(ctx.issueRepo, number, { cwd: state.cwd });
    if (!issue) {
      throw new CliError('issue_not_found', `Issue #${number} was not found in ${ctx.issueRepo}.`);
    }
    const plan = {
      target_type: 'issue',
      repo: ctx.issueRepo,
      issue_repo: ctx.issueRepo,
      code_repo: ctx.codeRepo,
      same_repo: ctx.sameRepo,
      number,
      target_url: sanitizeCiLink(issue.url),
      expected_head: null,
      body_length: Array.from(body).length,
      body_sha256: sha256Text(body),
      truncated: sanitized.truncated,
    };
    const report = {
      schema_version: 1,
      ok: true,
      action: 'comment',
      dry_run: dryRun,
      executed: false,
      plan,
      repo: ctx.issueRepo,
      issue_repo: ctx.issueRepo,
      code_repo: ctx.codeRepo,
      same_repo: ctx.sameRepo,
    };
    if (dryRun) return { exitCode: 0, report };
    const fresh = fetchIssue(ctx.issueRepo, number, { cwd: state.cwd });
    if (!fresh || String(fresh.updatedAt ?? '') !== String(issue.updatedAt ?? '')) {
      throw new CliError('remote_changed', `Issue #${number} changed while planning the comment.`);
    }
    const url = String(
      runGh(['issue', 'comment', String(number), '-R', ctx.issueRepo, '--body-file', '-'], {
        cwd: state.cwd,
        input: body,
      }),
    ).trim();
    return {
      exitCode: 0,
      report: { ...report, executed: true, comment_url: sanitizeCiLink(url) },
    };
  }

  if (options['--expected-head'] === undefined) {
    throw new CliError('expected_head_required', 'PR comments require --expected-head <sha>.');
  }
  const expectedHead = fullSha(options['--expected-head'], '--expected-head');
  const number = positiveInt(prRaw, '--pr');
  const gitCwd = options['--project-root'] ? resolve(options['--project-root']) : state.cwd;
  const checkout = resolveCheckoutRepo({ cwd: gitCwd });
  const boundary = prRepositoryBoundary({
    gitCwd,
    checkout,
    projectRootOption: options['--project-root'],
  });
  const repo = validateRequestedRepo(options['--repo'], boundary.codeRepo);
  const prCheckout = { ...checkout, repo };
  const local = gitContext(gitCwd);
  const fetchCurrent = () => {
    const pr = fetchPr(repo, number, { cwd: local.root });
    if (!pr) throw new CliError('pr_not_found', `PR #${number} was not found in ${repo}.`);
    validatePr({ pr, checkout: prCheckout, branch: null, expectedHead });
    return pr;
  };
  const pr = fetchCurrent();
  const plan = {
    target_type: 'pr',
    repo,
    code_repo: boundary.codeRepo,
    issue_repo: boundary.issueRepo,
    same_repo: boundary.sameRepo,
    number,
    target_url: sanitizeCiLink(pr.url),
    expected_head: expectedHead,
    body_length: Array.from(body).length,
    body_sha256: sha256Text(body),
    truncated: sanitized.truncated,
  };
  const report = {
    schema_version: 1,
    ok: true,
    action: 'comment',
    dry_run: dryRun,
    executed: false,
    plan,
    repo,
    code_repo: boundary.codeRepo,
    issue_repo: boundary.issueRepo,
    same_repo: boundary.sameRepo,
  };
  if (dryRun) return { exitCode: 0, report };
  fetchCurrent();
  const url = String(
    runGh(['pr', 'comment', String(number), '-R', repo, '--body-file', '-'], {
      cwd: local.root,
      input: body,
    }),
  ).trim();
  return {
    exitCode: 0,
    report: { ...report, executed: true, comment_url: sanitizeCiLink(url) },
  };
}

const ACTIONS = {
  'find-issue': actionFindIssue,
  'ensure-issue-ref': actionEnsureIssueRef,
  'update-status': actionUpdateStatus,
  'pr-checks': actionPrChecks,
  comment: actionComment,
};

export async function runGithubOps(argv, { cwd = process.cwd(), actionHint = null } = {}) {
  const action = argv[0] ?? null;
  const state = { cwd, dryRun: false };
  if (!action || action === '--help' || action === '-h' || action === 'help') {
    return {
      exitCode: 0,
      report: { schema_version: 1, ok: true, action: 'help', usage: USAGE },
    };
  }
  try {
    if (!Object.hasOwn(ACTIONS, action)) {
      throw new CliError('unknown_action', `Unknown action ${JSON.stringify(action)}.`);
    }
    return await ACTIONS[action](argv.slice(1), state);
  } catch (error) {
    const cliError =
      error instanceof CliError
        ? error
        : new CliError('unexpected_error', error?.message ?? String(error), { exitCode: 1 });
    return {
      exitCode: cliError.exitCode,
      report: {
        schema_version: 1,
        ok: false,
        action: actionHint ?? action,
        dry_run: Boolean(state.dryRun),
        error: {
          code: cliError.code,
          message: cliError.message,
          details: cliError.details ?? {},
        },
      },
    };
  }
}

async function main(argv = process.argv.slice(2)) {
  const result = await runGithubOps(argv, { cwd: process.cwd() });
  if (result.report?.action === 'help' && result.report.usage) {
    process.stdout.write(`${result.report.usage}\n`);
  } else {
    process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
  }
  return result.exitCode;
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

export { normalizeText, parseRepo };
