#!/usr/bin/env node

/**
 * Manual story PR CI entry. It binds pr-checks to the current story/<ticket_key> worktree,
 * passes the real local HEAD, and forwards the shared five-state report unchanged.
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CliError, runGit } from '../../bmad-gh-github-ops/scripts/github-core.mjs';
import { runGithubOps } from '../../bmad-gh-github-ops/scripts/github-ops.mjs';

const VALUE_FLAGS = new Set([
  '--pr',
  '--wait-seconds',
  '--poll-ms',
  '--expected-head',
  '--repo',
  '--project-root',
]);

function parseArgs(argv) {
  const options = { passthrough: [], projectRoot: null, expectedHead: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (!VALUE_FLAGS.has(arg)) {
      throw new CliError('unknown_argument', `Unknown argument ${JSON.stringify(arg)}.`);
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) {
      throw new CliError('missing_value', `${arg} requires a value.`);
    }
    options.passthrough.push(arg, value);
    if (arg === '--project-root') options.projectRoot = value;
    if (arg === '--expected-head') options.expectedHead = value;
  }
  return options;
}

function currentStoryBranch(cwd) {
  try {
    const root = runGit(['rev-parse', '--show-toplevel'], { cwd }).trim();
    const branch = runGit(['branch', '--show-current'], { cwd: root }).trim();
    const head = runGit(['rev-parse', 'HEAD'], { cwd: root }).trim().toLowerCase();
    return { root, branch, head };
  } catch {
    throw new CliError('not_git_repo', `No Git checkout found at ${resolve(cwd)}.`);
  }
}

export async function runStoryPrCheck(argv, { cwd = process.cwd() } = {}) {
  let options;
  try {
    options = parseArgs(argv);
    if (options.help) {
      return {
        exitCode: 0,
        report: {
          schema_version: 1,
          ok: true,
          action: 'story-pr-check',
          usage:
            'Usage: node pr-check.mjs [--wait-seconds 0..60] [--pr N] [--expected-head SHA] [--repo OWNER/REPO]',
        },
      };
    }
    const gitCwd = options.projectRoot ? resolve(options.projectRoot) : cwd;
    const local = currentStoryBranch(gitCwd);
    if (!local.branch.startsWith('story/')) {
      throw new CliError(
        'story_branch_required',
        `Story PR check runs from a story/<ticket_key> branch; current branch is ${local.branch || '(detached)'}.`,
      );
    }
    if (
      options.expectedHead !== null &&
      String(options.expectedHead).trim().toLowerCase() !== local.head
    ) {
      throw new CliError(
        'local_head_mismatch',
        `--expected-head ${options.expectedHead} does not match the current worktree HEAD ${local.head}.`,
      );
    }
    const passthrough = [...options.passthrough];
    if (!passthrough.includes('--expected-head')) {
      passthrough.push('--expected-head', local.head);
    }
    passthrough.push('--branch', local.branch);
    return await runGithubOps(['pr-checks', ...passthrough], { cwd: local.root });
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
        action: 'story-pr-check',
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
  const result = await runStoryPrCheck(argv, { cwd: process.cwd() });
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
