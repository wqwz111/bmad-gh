#!/usr/bin/env node

/**
 * Resolve the code and issue repositories once for manual bmad-gh skills.
 *
 * The helper delegates to the shared github-core resolver so workspace inheritance,
 * project overrides, host normalization and fail-closed validation stay identical
 * across Story Init, Story Build, Story Open PR, Story Sync and PR Check.
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CliError,
  findProjectRoot,
  readStoreConfig,
  resolveRepositoryBoundary,
} from '../../bmad-gh-github-ops/scripts/github-core.mjs';

const USAGE = 'Usage: node resolve-repo.mjs [--project-root DIR] [--allow-unconfigured]';

function parseArgs(argv) {
  const options = { projectRoot: null, allowUnconfigured: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--allow-unconfigured') {
      options.allowUnconfigured = true;
      continue;
    }
    if (arg !== '--project-root') {
      throw new CliError('unknown_argument', `Unknown argument ${JSON.stringify(arg)}.`);
    }
    const value = argv[++index];
    if (!value || value.startsWith('--')) {
      throw new CliError('missing_value', '--project-root requires a directory.');
    }
    options.projectRoot = resolve(value);
  }
  return options;
}

export function resolveRepoContext(argv = process.argv.slice(2), { cwd = process.cwd() } = {}) {
  const options = parseArgs(argv);
  if (options.help) {
    return {
      exitCode: 0,
      report: { schema_version: 1, ok: true, action: 'resolve-repo', usage: USAGE },
    };
  }
  const projectRoot = options.projectRoot ?? findProjectRoot(cwd);
  const config = readStoreConfig(projectRoot);
  const boundary = resolveRepositoryBoundary(projectRoot, config, {
    cwd: projectRoot,
    allowUnconfiguredStore: options.allowUnconfigured,
  });
  return {
    exitCode: 0,
    report: {
      schema_version: 1,
      ok: true,
      action: 'resolve-repo',
      store: config.store,
      needs_store_setup: config.store !== 'github',
      code_repo: boundary.codeRepo,
      code_host: boundary.code.host || '',
      default_branch: boundary.defaultBranch,
      issue_repo: boundary.issueRepo,
      issue_repo_qualified: boundary.issueRepoQualified,
      same_repo: boundary.sameRepo,
      issue_prefix: boundary.issuePrefix,
      closing_reference_supported: boundary.closingReferenceSupported,
      repo_flag: boundary.repoFlag,
      status_labels: config.statusLabels,
    },
  };
}

function main(argv = process.argv.slice(2)) {
  try {
    const result = resolveRepoContext(argv);
    if (result.report.usage) process.stdout.write(`${result.report.usage}\n`);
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
          action: 'resolve-repo',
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
  process.exitCode = main();
}
