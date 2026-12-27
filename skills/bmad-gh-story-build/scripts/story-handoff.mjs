#!/usr/bin/env node

/**
 * Explicit Story Build handoff contract for external orchestrators.
 *
 * The contract is per invocation: ownership/stop_after are command arguments, never a marker file
 * or environment switch. The script writes nothing and reports the actual Git branch/head.
 */

import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CliError, runGit } from '../../bmad-gh-github-ops/scripts/github-core.mjs';

const SIDE_EFFECTS = [
  { id: 'claim-issue', stage: 'claim' },
  { id: 'prepare-worktree', stage: 'worktree' },
  { id: 'build', stage: 'build' },
  { id: 'push-branch', stage: 'publish' },
  { id: 'open-pr', stage: 'publish' },
  { id: 'mark-issue-review', stage: 'publish' },
  { id: 'ci-check', stage: 'post-pr' },
  { id: 'merge-pr', stage: 'post-pr' },
  { id: 'sync-status', stage: 'post-pr' },
];
const STOP_COUNTS = { claim: 1, worktree: 2, build: 3 };
const DEFAULT_COMPLETE_COUNT = 6;
const OWNERSHIPS = ['bmad-gh', 'caller'];
const USAGE = `Usage:
  node story-handoff.mjs --ticket REF [--issue N] [--ownership bmad-gh|caller]
       [--stop-after claim|worktree|build] [--completed id,id] [--branch NAME]
       [--head SHA] [--worktree PATH] [--pr N]

No arguments change behavior to a persisted switch. The default is ownership=bmad-gh and the normal
Story Build flow. ownership=caller defaults to stop_after=build when omitted.`;

function parseOptions(argv) {
  const booleans = new Set(['--help', '-h']);
  const values = new Set([
    '--ownership',
    '--stop-after',
    '--completed',
    '--ticket',
    '--issue',
    '--pr',
    '--branch',
    '--head',
    '--worktree',
  ]);
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (booleans.has(arg)) {
      options.help = true;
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

function positiveInt(raw, flag) {
  const text = String(raw ?? '').trim();
  const number = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(number) || number <= 0) {
    throw new CliError('invalid_number', `${flag} takes a positive integer.`);
  }
  return number;
}

function branchMatchesTicket(branch, ticket) {
  if (!branch || !String(branch).startsWith('story/')) return false;
  const suffix = String(branch).slice('story/'.length);
  const ref = String(ticket).replace(/\.md$/, '');
  if (suffix === ref) return true;
  if (/^\d+(?:\.\d+[a-z]?)?$/i.test(ref) && suffix.startsWith(`${ref}-`)) return true;
  const legacyRef = ref.match(/^(\d+)\.(\d+[a-z]?)$/i);
  if (!legacyRef) return false;
  return suffix.startsWith(`${legacyRef[1]}-${legacyRef[2]}-`);
}

function gitState(cwd) {
  try {
    const root = runGit(['rev-parse', '--show-toplevel'], { cwd }).trim();
    const branch = runGit(['branch', '--show-current'], { cwd: root }).trim();
    const head = runGit(['rev-parse', 'HEAD'], { cwd: root }).trim().toLowerCase();
    return { root, branch, head };
  } catch {
    throw new CliError('not_git_repo', `No Git checkout found at ${resolve(cwd)}.`);
  }
}

function completedPrefix(options, maxCompleted) {
  if (options['--completed'] === undefined) {
    return SIDE_EFFECTS.slice(0, maxCompleted).map((effect) => effect.id);
  }
  const requested = String(options['--completed'])
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const expectedPrefix = SIDE_EFFECTS.slice(0, requested.length).map((effect) => effect.id);
  if (
    requested.length === 0 ||
    requested.length > maxCompleted ||
    requested.some((id, index) => id !== expectedPrefix[index])
  ) {
    throw new CliError(
      'invalid_completed',
      '--completed must be a truthful prefix of the executed side effects up to stop_after.',
      {
        details: {
          requested,
          allowed: SIDE_EFFECTS.slice(0, maxCompleted).map((effect) => effect.id),
        },
      },
    );
  }
  return requested;
}

export async function runStoryHandoff(argv, { cwd = process.cwd() } = {}) {
  try {
    const options = parseOptions(argv);
    if (options.help) {
      return {
        exitCode: 0,
        report: { schema_version: 1, ok: true, action: 'story-handoff', usage: USAGE },
      };
    }
    const ticketRef = String(options['--ticket'] ?? '').trim();
    if (!ticketRef) {
      throw new CliError('ticket_required', '--ticket REF is required for the handoff contract.');
    }
    const hasControlCharacter = Array.from(ticketRef).some((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code < 0x20 || code === 0x7f;
    });
    if (hasControlCharacter || Array.from(ticketRef).length > 160) {
      throw new CliError(
        'invalid_ticket',
        '--ticket must be a single-line reference up to 160 characters.',
      );
    }
    const ownership = options['--ownership'] ?? 'bmad-gh';
    if (!OWNERSHIPS.includes(ownership)) {
      throw new CliError('invalid_ownership', `ownership must be one of ${OWNERSHIPS.join(', ')}.`);
    }
    let stopAfter = options['--stop-after'] ?? null;
    if (stopAfter !== null && !Object.hasOwn(STOP_COUNTS, stopAfter)) {
      throw new CliError('invalid_stop_after', 'stop_after must be claim, worktree, or build.');
    }
    if (ownership === 'caller' && stopAfter === null) stopAfter = 'build';
    const maxCompleted = stopAfter ? STOP_COUNTS[stopAfter] : DEFAULT_COMPLETE_COUNT;
    const completedIds = completedPrefix(options, maxCompleted);
    const completedSet = new Set(completedIds);
    const prepareWorktreeCompleted = completedSet.has('prepare-worktree');

    const worktreeOption = options['--worktree'] ? resolve(options['--worktree']) : null;
    const worktreeReady = worktreeOption
      ? existsSync(worktreeOption) && statSync(worktreeOption).isDirectory()
      : prepareWorktreeCompleted;
    if (worktreeOption && !worktreeReady && maxCompleted > STOP_COUNTS.claim) {
      throw new CliError('worktree_missing', `Worktree ${worktreeOption} does not exist.`);
    }
    const gitCwd = worktreeOption && worktreeReady ? worktreeOption : resolve(cwd);
    const git = gitState(gitCwd);
    if (
      worktreeOption &&
      worktreeReady &&
      realpathSync(worktreeOption) !== realpathSync(git.root)
    ) {
      throw new CliError(
        'worktree_not_root',
        `Worktree path ${worktreeOption} is not the Git worktree root ${git.root}.`,
      );
    }
    let head = git.head;
    if (options['--head'] !== undefined) {
      const expectedHead = String(options['--head']).trim().toLowerCase();
      if (!/^[0-9a-f]{40}$/.test(expectedHead)) {
        throw new CliError('invalid_head', '--head requires a full 40-character commit SHA.');
      }
      if (expectedHead !== git.head) {
        throw new CliError(
          'head_mismatch',
          `Git HEAD ${git.head} does not match expected ${expectedHead}.`,
          { details: { expected: expectedHead, actual: git.head } },
        );
      }
      head = expectedHead;
    }

    const branch = options['--branch'] ?? git.branch;
    let branchSource = 'actual';
    if (options['--branch'] !== undefined && options['--branch'] !== git.branch) {
      if (maxCompleted <= STOP_COUNTS.claim) {
        branchSource = 'planned';
      } else {
        throw new CliError(
          'branch_mismatch',
          `Current branch ${git.branch || '(detached)'} does not match ${options['--branch']}.`,
        );
      }
    }
    if (maxCompleted > STOP_COUNTS.claim && (!branch || !branchMatchesTicket(branch, ticketRef))) {
      throw new CliError(
        'ticket_branch_mismatch',
        `Branch ${branch || '(detached)'} does not match ticket ${ticketRef} or the story/<ticket_key> convention.`,
      );
    }

    const executed = [];
    const unexecuted = [];
    for (const [index, effect] of SIDE_EFFECTS.entries()) {
      if (completedSet.has(effect.id)) {
        executed.push({ ...effect, owner: 'bmad-gh' });
        continue;
      }
      let owner;
      if (index < DEFAULT_COMPLETE_COUNT) {
        owner = ownership === 'caller' ? 'caller' : 'bmad-gh';
      } else {
        owner = ownership === 'caller' ? 'caller' : 'maintainer-or-autopilot';
      }
      unexecuted.push({ ...effect, owner });
    }
    const callerActions = unexecuted
      .filter((effect) => effect.owner === 'caller')
      .map((effect) => effect.id);
    const reportedWorktree = worktreeOption
      ? worktreeReady
        ? git.root
        : worktreeOption
      : prepareWorktreeCompleted
        ? git.root
        : null;
    const partial = completedIds.length < maxCompleted;
    const status = partial
      ? 'partial'
      : stopAfter
        ? ownership === 'caller'
          ? 'handoff'
          : 'paused'
        : 'complete';
    const nextOwner =
      partial || stopAfter
        ? ownership === 'caller'
          ? 'caller'
          : 'bmad-gh'
        : 'maintainer-or-autopilot';
    const ticket = { ref: ticketRef };
    if (options['--issue'] !== undefined) ticket.issue = positiveInt(options['--issue'], '--issue');
    if (options['--pr'] !== undefined) ticket.pr = positiveInt(options['--pr'], '--pr');

    return {
      exitCode: 0,
      report: {
        schema_version: 1,
        kind: 'story-build-handoff',
        ok: true,
        status,
        ownership,
        stop_after: stopAfter,
        ticket,
        worktree: reportedWorktree,
        worktree_ready: worktreeReady,
        branch: branch || null,
        branch_source: branchSource,
        head,
        side_effects: { executed, unexecuted },
        caller_actions: callerActions,
        next_owner: nextOwner,
      },
    };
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
        action: 'story-handoff',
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
  const result = await runStoryHandoff(argv, { cwd: process.cwd() });
  if (result.report?.usage) process.stdout.write(`${result.report.usage}\n`);
  else process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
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
