#!/usr/bin/env node

/**
 * Safe one-way content sync: local bmad-gh ticket title/body -> GitHub Issue.
 *
 * The target title/body always come from `tickets.py body`. The sync stops when the remote
 * changed since the last recorded baseline, when both sides changed, or when no safe baseline
 * exists. Status labels and assignees are never touched.
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CliError,
  canonicalRepo,
  contentSnapshot,
  findProjectRoot,
  frontmatterStringField,
  normalizeText,
  parseJson,
  readStoreConfig,
  remoteMatchesRepo,
  repoKey,
  resolveOutputFolder,
  resolveRepositoryBoundary,
  runGh,
  runTickets,
  sanitizeCiLink,
} from '../../bmad-gh-github-ops/scripts/github-core.mjs';

const ISSUE_FIELDS = 'number,title,body,state,url';
const ISSUE_NOT_FOUND =
  /could not resolve to an issue|issue (?:#?\d+ )?(?:not found|could not be found)|no issues? match/i;
const USAGE = `Usage:
  node sync-issue-content.mjs [--dry-run] [--check] [--container DIR] [--ticket REF]
       [--project-root DIR] [--state-file FILE] [--allow-external-update]

Default mode applies safe updates. --dry-run previews without writing. --check never writes and
exits 1 when updates or conflicts remain. Conflicts: remote_edited, both_changed, baseline_missing.`;

export function defaultStatePath(outputFolder) {
  return join(outputFolder, '.bmad-gh', 'issue-content-state.json');
}

function snapshotOf(value) {
  const title = normalizeText(value?.title);
  const body = normalizeText(value?.body);
  return contentSnapshot(title, body);
}

/**
 * Plan one issue without side effects.
 *
 * A baseline is the last successfully synchronized content hash. Without one, identical content
 * is safe (the baseline can be recorded), while different content is a fail-closed conflict.
 */
export function planIssueContentSync({
  local,
  remote,
  baseline = null,
  externalSource = false,
  allowExternalUpdate = false,
}) {
  const localSnapshot = snapshotOf(local);
  const remoteSnapshot = snapshotOf(remote);
  const baselineSnapshot =
    baseline?.content_sha256 && baseline?.title_sha256 && baseline?.body_sha256 ? baseline : null;
  const changes = {
    title: normalizeText(local?.title) !== normalizeText(remote?.title),
    body: normalizeText(local?.body) !== normalizeText(remote?.body),
  };
  const base = {
    local: localSnapshot,
    remote: remoteSnapshot,
    baseline: baselineSnapshot,
    changes,
    baseline_needs_update:
      !baselineSnapshot || baselineSnapshot.content_sha256 !== localSnapshot.content_sha256,
  };
  if (externalSource && !allowExternalUpdate) {
    return {
      ...base,
      action: 'conflict',
      conflict: {
        code: 'external_feedback_source_isolated',
        message:
          'Accepted external feedback keeps the original GitHub issue as a source record; explicit --allow-external-update is required to write local ticket content back.',
      },
    };
  }
  if (localSnapshot.content_sha256 === remoteSnapshot.content_sha256) {
    return {
      ...base,
      action: 'noop',
      conflict: null,
      changes: { title: false, body: false },
    };
  }
  if (!baselineSnapshot) {
    return {
      ...base,
      action: 'conflict',
      conflict: {
        code: 'baseline_missing',
        message:
          'No sync baseline exists for this issue and local/remote content differs; reconcile manually before syncing.',
      },
    };
  }
  const localChanged = localSnapshot.content_sha256 !== baselineSnapshot.content_sha256;
  const remoteChanged = remoteSnapshot.content_sha256 !== baselineSnapshot.content_sha256;
  if (!localChanged || !remoteChanged) {
    if (!localChanged) {
      return {
        ...base,
        action: 'conflict',
        conflict: {
          code: 'remote_edited',
          message: 'Remote issue content changed after the last sync; refusing to overwrite it.',
        },
      };
    }
    if (!remoteChanged) {
      return {
        ...base,
        action: 'update',
        conflict: null,
        baseline_needs_update: true,
      };
    }
  }
  return {
    ...base,
    action: 'conflict',
    conflict: {
      code: 'both_changed',
      message: 'Local and remote issue content both changed after the last sync.',
    },
  };
}

function parseOptions(argv) {
  const booleans = new Set(['--dry-run', '--check', '--help', '-h', '--allow-external-update']);
  const values = new Set(['--ticket', '--container', '--project-root', '--state-file']);
  const options = { dryRun: false, check: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (booleans.has(arg)) {
      if (arg === '--help' || arg === '-h') options.help = true;
      else if (arg === '--dry-run') options.dryRun = true;
      else if (arg === '--allow-external-update') options.allowExternalUpdate = true;
      else options.check = true;
      continue;
    }
    if (!values.has(arg)) {
      throw new CliError('unknown_argument', `Unknown argument ${JSON.stringify(arg)}.`);
    }
    if (options[arg] !== undefined) {
      throw new CliError('duplicate_argument', `${arg} was provided more than once.`);
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) {
      throw new CliError('missing_value', `${arg} requires a value.`);
    }
    options[arg] = value;
  }
  return options;
}

function loadState(path) {
  if (!existsSync(path)) return { schema_version: 1, issues: {} };
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new CliError('invalid_state_file', `State file must be a regular file: ${path}.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf-8'));
  } catch (error) {
    throw new CliError(
      'invalid_state_file',
      `State file ${path} is not valid JSON: ${error.message}`,
    );
  }
  if (
    parsed?.schema_version !== 1 ||
    typeof parsed.issues !== 'object' ||
    Array.isArray(parsed.issues)
  ) {
    throw new CliError('invalid_state_file', `State file ${path} has an unsupported structure.`);
  }
  return parsed;
}

function writeState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) {
    throw new CliError('invalid_state_file', `Refusing to replace symlinked state file: ${path}.`);
  }
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
  const data = `${JSON.stringify(state, null, 2)}\n`;
  try {
    writeFileSync(temp, data, { encoding: 'utf-8', mode: 0o600 });
    renameSync(temp, path);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

function issueNumber(value) {
  const text = String(value ?? '').trim();
  const number = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(number) || number <= 0) {
    throw new CliError('invalid_issue_number', `Invalid tracker_id ${JSON.stringify(value)}.`);
  }
  return number;
}

function bodyForTarget(projectRoot, { container, row, ticket }) {
  if (ticket) {
    const args = ['body'];
    if (row?.story_file) args.push(row.story_file);
    else {
      if (container) args.push(container);
      args.push(row?.ref ?? ticket);
    }
    return runTickets(projectRoot, args);
  }
  const dir = row?.epic === 'backlog' ? 'backlog' : container;
  return runTickets(projectRoot, dir ? ['body', dir, row.ref] : ['body', row.ref]);
}

function remoteIssue(projectRoot, repo, number) {
  const out = runGh(['issue', 'view', String(number), '-R', repo, '--json', ISSUE_FIELDS], {
    cwd: projectRoot,
    notFound: ISSUE_NOT_FOUND,
  });
  return out ? parseJson(out, 'gh issue view') : null;
}

export async function runContentSync(argv, { cwd = process.cwd() } = {}) {
  const options = parseOptions(argv);
  if (options.help) {
    return {
      exitCode: 0,
      report: { schema_version: 1, ok: true, action: 'sync-issue-content', usage: USAGE },
    };
  }
  const projectRoot = options['--project-root']
    ? resolve(options['--project-root'])
    : findProjectRoot(cwd);
  const config = readStoreConfig(projectRoot);
  if (config.store !== 'github') {
    throw new CliError(
      'unsupported_store',
      `BMad ticketing store is ${JSON.stringify(config.store)}, expected "github".`,
    );
  }
  const boundary = resolveRepositoryBoundary(projectRoot, config, { cwd: projectRoot });
  const issueRepo = boundary.issueRepo;
  const outputFolder = resolveOutputFolder(projectRoot);
  const stateFile = options['--state-file']
    ? isAbsolute(options['--state-file'])
      ? options['--state-file']
      : resolve(projectRoot, options['--state-file'])
    : defaultStatePath(outputFolder);
  const state = loadState(stateFile);
  const containerOption = options['--container'] ?? null;
  const ticketOption = options['--ticket'] ?? null;

  const targets = [];
  let statusFolder = null;
  if (ticketOption) {
    const args = ['find'];
    if (containerOption) args.push(containerOption);
    args.push(ticketOption);
    const row = runTickets(projectRoot, args);
    if (!row.story_file) {
      throw new CliError('ticket_file_missing', `Ticket ${ticketOption} has no leaf file.`);
    }
    targets.push({ row, ticket: ticketOption });
  } else {
    const statusArgs = ['status'];
    if (containerOption) statusArgs.push(containerOption);
    const status = runTickets(projectRoot, statusArgs);
    if (!Array.isArray(status.tickets)) {
      if (Array.isArray(status.initiatives)) {
        throw new CliError(
          'parent_container_unsupported',
          'Content sync requires a leaf initiative, epic, backlog, or --ticket; parent containers are not flattened.',
        );
      }
      throw new CliError('tickets_missing', 'tickets.py status did not return a tickets list.');
    }
    statusFolder = containerOption ?? status.folder ?? null;
    if (!statusFolder && !containerOption) {
      throw new CliError('container_unresolved', 'Could not resolve an active ticket container.');
    }
    for (const row of status.tickets ?? []) targets.push({ row, ticket: null });
  }

  const items = [];
  const skipped = [];
  const updates = [];
  const conflicts = [];
  const errors = [];
  const stateUpdates = new Map();
  const updateTargets = new Map();
  const seenIssueKeys = new Map();
  const syncedAt = new Date().toISOString();

  for (const target of targets) {
    const { row, ticket } = target;
    const ref = row.ref ?? (ticket ? ticket : row.file);
    if (!row.tracker_id) {
      if (ticket) {
        throw new CliError(
          'ticket_not_admitted',
          `Ticket ${ticket} has no live Issue mapping; formal tickets must be admitted issue-first before syncing content.`,
        );
      }
      const item = {
        ref,
        tracker_id: '',
        action: 'skipped',
        reason: 'unadmitted',
        executed: false,
        changes: { title: false, body: false },
        conflict: null,
      };
      items.push(item);
      skipped.push(item);
      continue;
    }
    const number = issueNumber(row.tracker_id);
    const key = `${repoKey(issueRepo)}#${number}`;
    if (seenIssueKeys.has(key)) {
      throw new CliError(
        'duplicate_tracker_id',
        `Tickets ${seenIssueKeys.get(key)} and ${ref} both map to ${key}.`,
        { details: { first: seenIssueKeys.get(key), second: ref, key } },
      );
    }
    seenIssueKeys.set(key, ref);
    const content = bodyForTarget(projectRoot, {
      container: statusFolder ?? containerOption,
      row,
      ticket,
    });
    target.content = content;
    let externalSource = false;
    try {
      const leafText = readFileSync(content.file, 'utf-8');
      externalSource =
        /^feedback_accepted:\s*true\s*$/m.test(leafText) ||
        leafText.includes('bmad-gh-feedback:accept ');
    } catch {
      externalSource = false;
    }
    let remoteField = '';
    try {
      remoteField = frontmatterStringField(readFileSync(content.file, 'utf-8'), 'remote');
    } catch (error) {
      throw new CliError(
        'ticket_file_unreadable',
        `Could not read ticket file ${content.file}: ${error.message}`,
      );
    }
    if (remoteField && !remoteMatchesRepo(remoteField, issueRepo, number)) {
      throw new CliError(
        'remote_repo_mismatch',
        `Ticket ${ref} remote ${remoteField} does not match the configured issue repo ${issueRepo}.`,
        { details: { ref, remote: remoteField, repo: issueRepo } },
      );
    }
    if (!remoteField) {
      throw new CliError(
        'remote_missing',
        `Ticket ${ref} has no local remote field; cannot verify the live GitHub Issue in ${issueRepo}.`,
        { details: { ref, repo: issueRepo } },
      );
    }
    const remote = remoteIssue(projectRoot, issueRepo, number);
    if (!remote) {
      const error = {
        ref,
        tracker_id: String(number),
        action: 'error',
        executed: false,
        changes: { title: false, body: false },
        conflict: null,
        error: {
          code: 'issue_not_found',
          message: `Issue #${number} was not found in ${issueRepo}.`,
        },
      };
      items.push(error);
      errors.push(error);
      continue;
    }
    const baseline = state.issues[key] ?? null;
    const plan = planIssueContentSync({
      local: content,
      remote,
      baseline,
      externalSource,
      allowExternalUpdate: options.allowExternalUpdate === true,
    });
    const item = {
      ref,
      tracker_id: String(number),
      url: sanitizeCiLink(remote.url),
      ...plan,
      executed: false,
    };
    items.push(item);
    if (plan.action === 'conflict') conflicts.push(item);
    if (plan.action === 'update') {
      updates.push(item);
      updateTargets.set(item, target);
    }
    if (plan.baseline_needs_update) {
      stateUpdates.set(key, {
        ...plan.local,
        synced_at: syncedAt,
      });
    }
  }

  let applied = 0;
  if (!options.dryRun && !options.check && conflicts.length === 0 && errors.length === 0) {
    for (const item of updates) {
      const fresh = remoteIssue(projectRoot, issueRepo, Number(item.tracker_id));
      if (!fresh || snapshotOf(fresh).content_sha256 !== item.remote.content_sha256) {
        item.action = 'conflict';
        item.conflict = {
          code: 'remote_changed',
          message: 'Remote issue content changed before write; remaining updates were not written.',
        };
        conflicts.push(item);
        break;
      }
      const content = updateTargets.get(item).content;
      runGh(
        [
          'issue',
          'edit',
          item.tracker_id,
          '-R',
          issueRepo,
          '--title',
          content.title,
          '--body-file',
          '-',
        ],
        { cwd: projectRoot, input: content.body },
      );
      item.executed = true;
      applied += 1;
      const key = `${repoKey(issueRepo)}#${item.tracker_id}`;
      const baseline = stateUpdates.get(key);
      if (baseline) {
        state.issues[key] = baseline;
        writeState(stateFile, state);
      }
    }
    if (conflicts.length === 0) {
      let stateChanged = false;
      for (const [key, value] of stateUpdates) {
        if (JSON.stringify(state.issues[key] ?? null) !== JSON.stringify(value)) {
          state.issues[key] = value;
          stateChanged = true;
        }
      }
      if (stateChanged) writeState(stateFile, state);
    }
  }

  const pendingUpdates = updates.filter((item) => item.action === 'update').length;
  const ok =
    errors.length === 0 && conflicts.length === 0 && !(options.check && pendingUpdates > 0);
  let exitCode = 0;
  if (options.check) exitCode = ok ? 0 : 1;
  else if (!options.dryRun && (errors.length > 0 || conflicts.length > 0)) exitCode = 1;
  return {
    exitCode,
    report: {
      schema_version: 1,
      ok,
      action: 'sync-issue-content',
      dry_run: options.dryRun,
      check: options.check,
      repo: issueRepo,
      issue_repo: issueRepo,
      code_repo: boundary.codeRepo,
      same_repo: boundary.sameRepo,
      scope: { container: statusFolder ?? containerOption, ticket: ticketOption },
      state_file: stateFile,
      summary: {
        total: items.length,
        would_update: pendingUpdates,
        updated: applied,
        noop: items.filter((item) => item.action === 'noop').length,
        conflicts: conflicts.length,
        skipped: skipped.length,
        errors: errors.length,
      },
      items,
    },
  };
}

async function main(argv = process.argv.slice(2)) {
  try {
    const result = await runContentSync(argv, { cwd: process.cwd() });
    if (result.report?.usage) process.stdout.write(`${result.report.usage}\n`);
    else process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
    return result.exitCode;
  } catch (error) {
    const cliError =
      error instanceof CliError
        ? error
        : new CliError('unexpected_error', error?.message ?? String(error), { exitCode: 1 });
    process.stdout.write(
      `${JSON.stringify(
        {
          schema_version: 1,
          ok: false,
          action: 'sync-issue-content',
          error: {
            code: cliError.code,
            message: cliError.message,
            details: cliError.details ?? {},
          },
        },
        null,
        2,
      )}\n`,
    );
    return cliError.exitCode;
  }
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

export { canonicalRepo, contentSnapshot };
