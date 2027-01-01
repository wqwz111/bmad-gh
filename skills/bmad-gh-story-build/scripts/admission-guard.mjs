#!/usr/bin/env node

/**
 * Issue-first admission guard for manual Story Build/Open PR flows.
 * It delegates to the shared Intake controller so manual and automatic paths
 * enforce the same live-issue, repository and tracker assertions.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const skillDir = dirname(scriptDir);

function parseArgs(argv) {
  const options = {
    ticket: null,
    issue: null,
    projectRoot: process.cwd(),
    policy: null,
    help: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const value = argv[++index];
    if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
    if (arg === '--ticket') options.ticket = value;
    else if (arg === '--issue') options.issue = value;
    else if (arg === '--project-root') options.projectRoot = value;
    else if (arg === '--policy') options.policy = value;
    else throw new Error(`Unknown argument "${arg}".`);
  }
  return options;
}

function usage() {
  return 'Usage: node admission-guard.mjs --ticket REF [--project-root DIR] [--policy FILE]\n';
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  process.stdout.write(usage());
  process.exit(0);
}
if (!options.ticket && !options.issue) {
  process.stderr.write(usage());
  process.exit(1);
}

const projectRoot = resolve(options.projectRoot);
const installed = join(projectRoot, '.github/scripts/bmad-gh-autopilot.mjs');
const shared = resolve(skillDir, '../bmad-gh-autopilot/scripts/autopilot.mjs');
const controller = existsSync(installed) ? installed : shared;
if (!existsSync(controller)) {
  process.stdout.write(
    `${JSON.stringify({ ok: false, code: 'intake_controller_unavailable', message: 'shared Intake controller was not found' }, null, 2)}\n`,
  );
  process.exit(1);
}
const args = [
  controller,
  'assert-admitted',
  ...(options.ticket ? ['--ticket', String(options.ticket)] : []),
  ...(options.issue ? ['--issue', String(options.issue)] : []),
  '--project-root',
  projectRoot,
  ...(options.policy ? ['--policy', options.policy] : []),
];
const result = spawnSync(process.execPath, args, {
  cwd: projectRoot,
  encoding: 'utf-8',
  maxBuffer: 16 * 1024 * 1024,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exit(result.status ?? 1);
