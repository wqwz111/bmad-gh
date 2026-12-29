import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateVersionDeclarations,
  parseCliArgs,
  runReleaseCheck,
} from '../../scripts/release-check.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO_ROOT, 'scripts/release-check.mjs');
const REQUIRED_COMMAND_LINES = [
  'npm run check',
  'npm test',
  'uv run _bmad/scripts/resolve_config.py --project-root . --check',
  'autopilot --check',
];
const SECRET_SENTINEL = 'sentinel-secret-value-12345';
const tempDirs = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'bmad-gh-release-check-'));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root, relativePath, content, mode) {
  const path = join(root, relativePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, mode ? { mode } : undefined);
  if (mode) chmodSync(path, mode);
}

function json(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function gitEnv() {
  return {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
  };
}

function git(repo, args) {
  const result = spawnSync('git', args, {
    cwd: repo,
    env: gitEnv(),
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function commitAll(repo, message) {
  git(repo, ['add', '.']);
  git(repo, [
    '-c',
    'user.name=Release Check Test',
    '-c',
    'user.email=release-check@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '-m',
    message,
  ]);
}

function listFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) files.push(relative(root, path).split(/[\\/]/).join('/'));
    }
  };
  walk(root);
  return files.sort();
}

function snapshotRepo(repo) {
  return {
    head: git(repo, ['rev-parse', 'HEAD']),
    refs: git(repo, ['for-each-ref', '--format=%(refname) %(objectname)']),
    tags: git(repo, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/tags']),
    status: git(repo, ['status', '--porcelain=v1', '--untracked-files=all']),
    files: listFiles(repo).map((file) => ({
      file,
      sha256: createHash('sha256')
        .update(readFileSync(join(repo, file)))
        .digest('hex'),
    })),
  };
}

function writeFakeCommands(bin) {
  writeFile(
    bin,
    'npm',
    [
      '#!/bin/sh',
      'if [ -n "$BMAD_RELEASE_FAKE_LOG" ]; then printf "npm %s\\n" "$*" >> "$BMAD_RELEASE_FAKE_LOG"; fi',
      'if [ "$BMAD_RELEASE_FAIL_NPM" = "1" ]; then',
      '  printf "npm check failed: %s\\n" "$BMAD_RELEASE_SECRET" >&2',
      '  exit 1',
      'fi',
      'exit 0',
      '',
    ].join('\n'),
    0o755,
  );
  writeFile(
    bin,
    'uv',
    [
      '#!/bin/sh',
      'if [ -n "$BMAD_RELEASE_FAKE_LOG" ]; then printf "uv %s\\n" "$*" >> "$BMAD_RELEASE_FAKE_LOG"; fi',
      'if [ "$BMAD_RELEASE_FAIL_UV" = "1" ]; then',
      '  printf "uv validation failed: %s\\n" "$BMAD_RELEASE_SECRET" >&2',
      '  exit 1',
      'fi',
      'exit 0',
      '',
    ].join('\n'),
    0o755,
  );
  writeFile(
    bin,
    'gh',
    [
      '#!/bin/sh',
      'if [ -n "$BMAD_RELEASE_FAKE_LOG" ]; then printf "gh %s\\n" "$*" >> "$BMAD_RELEASE_FAKE_LOG"; fi',
      'exit 1',
      '',
    ].join('\n'),
    0o755,
  );
}

function createFixture({
  pluginVersion = '0.2.0',
  marketplaceVersion = '0.2.0',
  packageVersion = '0.2.0',
  lockVersion = '0.2.0',
  lockPackageVersion = '0.2.0',
  bmodVersion = '0.2.0',
  tag = '',
  dirty = false,
} = {}) {
  const root = tempDir();
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  const control = join(root, 'control');
  mkdirSync(repo, { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(control, { recursive: true });

  writeFakeCommands(bin);
  writeFile(repo, '.codex-plugin/plugin.json', json({ name: 'bmad-gh', version: pluginVersion }));
  writeFile(
    repo,
    '.agents/plugins/marketplace.json',
    json({
      name: 'bmad-gh',
      plugins: [{ name: 'bmad-gh', version: marketplaceVersion }],
    }),
  );
  writeFile(
    repo,
    'package.json',
    json({ name: 'bmad-gh', version: packageVersion, scripts: { check: 'fake', test: 'fake' } }),
  );
  writeFile(
    repo,
    'package-lock.json',
    json({
      name: 'bmad-gh',
      version: lockVersion,
      lockfileVersion: 3,
      packages: { '': { name: 'bmad-gh', version: lockPackageVersion } },
    }),
  );
  writeFile(
    repo,
    'skills/bmod-bmad-gh/bmod.toml',
    ['[bmod]', 'code = "bmad-gh"', `version = "${bmodVersion}"`, ''].join('\n'),
  );
  writeFile(
    repo,
    '.github/scripts/bmad-gh-autopilot.mjs',
    [
      "import { appendFileSync } from 'node:fs';",
      'if (process.env.BMAD_RELEASE_FAKE_LOG) {',
      "  appendFileSync(process.env.BMAD_RELEASE_FAKE_LOG, ['autopilot', ...process.argv.slice(2)].join(' ') + '\\n');",
      '}',
      "if (process.env.BMAD_RELEASE_FAIL_AUTOPILOT === '1') {",
      "  console.error('autopilot check failed: ' + (process.env.BMAD_RELEASE_SECRET || 'none'));",
      '  process.exit(1);',
      '}',
      '',
    ].join('\n'),
  );

  git(repo, ['init', '-b', 'main']);
  commitAll(repo, 'release check fixture');
  if (tag) git(repo, ['tag', tag]);
  if (dirty) writeFile(repo, 'dirty.txt', 'uncommitted change\n');

  const logPath = join(control, 'commands.log');
  return {
    root,
    repo,
    bin,
    logPath,
    env: {
      ...process.env,
      PATH: [bin, process.env.PATH ?? ''].join(delimiter),
      BMAD_RELEASE_FAKE_LOG: logPath,
      BMAD_RELEASE_SECRET: SECRET_SENTINEL,
    },
  };
}

function runReleaseCli(fixture, args = [], env = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: fixture.repo,
    env: { ...fixture.env, ...env },
    encoding: 'utf8',
    timeout: 20000,
  });
}

function readCommandLog(fixture) {
  return readFileSync(fixture.logPath, 'utf8').trim().split('\n');
}

function parseReport(result) {
  expect(result.stdout.trim(), result.stderr).not.toBe('');
  return JSON.parse(result.stdout);
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe('release check CLI', () => {
  it('wires the release:check npm script to scripts/release-check.mjs', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['release:check']).toBe('node scripts/release-check.mjs');
  });

  it('prints usage and exit codes for --help without running checks', () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--help'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 10000,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('Usage: node scripts/release-check.mjs');
    expect(result.stdout).toContain('--version <version>');
    expect(result.stdout).toContain('--verify-tag <tag>');
    expect(result.stdout).toContain('--timeout-ms <ms>');
    expect(result.stdout).toContain('RELEASE_CHECK_TIMEOUT_MS');
    expect(result.stdout).toContain('default: 300000');
    expect(result.stdout).toContain('Exit codes: 0 passed, 1 blocked');
  });

  it('passes a consistent repository using package.json as the default target and stays read-only', () => {
    const fixture = createFixture();
    const before = snapshotRepo(fixture.repo);

    const result = runReleaseCli(fixture);
    expect(result.status, result.stderr).toBe(0);
    const report = parseReport(result);

    expect(report).toMatchObject({
      ok: true,
      status: 'passed',
      target: { version: '0.2.0', tag: 'v0.2.0' },
      blockers: [],
      authorization: {
        push: 'maintainer',
        tag: 'maintainer',
        github_release: 'maintainer',
      },
      checks: {
        versions: { ok: true, expected: '0.2.0', mismatched_files: [] },
        worktree: { ok: true, clean: true, changes: [] },
        tag: { ok: true, name: 'v0.2.0', exists: false },
        required_commands: { ok: true },
      },
    });
    expect(report.checks.versions.declarations).toEqual([
      {
        file: '.codex-plugin/plugin.json',
        field: 'version',
        expected: '0.2.0',
        actual: '0.2.0',
        ok: true,
      },
      {
        file: '.agents/plugins/marketplace.json',
        field: 'plugins[0].version',
        expected: '0.2.0',
        actual: '0.2.0',
        ok: true,
      },
      {
        file: 'package.json',
        field: 'version',
        expected: '0.2.0',
        actual: '0.2.0',
        ok: true,
      },
      {
        file: 'package-lock.json',
        field: 'version',
        expected: '0.2.0',
        actual: '0.2.0',
        ok: true,
      },
      {
        file: 'package-lock.json',
        field: 'packages[""].version',
        expected: '0.2.0',
        actual: '0.2.0',
        ok: true,
      },
      {
        file: 'skills/bmod-bmad-gh/bmod.toml',
        field: 'bmod.version',
        expected: '0.2.0',
        actual: '0.2.0',
        ok: true,
      },
    ]);
    expect(report.checks.required_commands.runs).toHaveLength(4);
    expect(
      report.checks.required_commands.runs.every(
        (run) => run.status === 'passed' && run.exit_code === 0,
      ),
    ).toBe(true);
    expect(report.release_checklist.join('\n')).toContain('push');
    expect(report.release_checklist.join('\n')).toContain('tag');
    expect(report.release_checklist.join('\n')).toContain('GitHub Release');
    expect(readCommandLog(fixture)).toEqual(REQUIRED_COMMAND_LINES);
    expect(snapshotRepo(fixture.repo)).toEqual(before);
  });

  it('derives the default target version from package.json instead of a hard-coded value', () => {
    const fixture = createFixture({
      pluginVersion: '0.3.0',
      marketplaceVersion: '0.3.0',
      packageVersion: '0.3.0',
      lockVersion: '0.3.0',
      lockPackageVersion: '0.3.0',
      bmodVersion: '0.3.0',
    });

    const result = runReleaseCli(fixture);
    expect(result.status, result.stderr).toBe(0);
    expect(parseReport(result)).toMatchObject({
      ok: true,
      target: { version: '0.3.0', tag: 'v0.3.0' },
    });
  });

  it('blocks and lists the single file whose version declaration differs from the target', () => {
    const fixture = createFixture({ bmodVersion: '0.2.1' });

    const result = runReleaseCli(fixture, ['--version', '0.2.0']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.checks.versions.mismatched_files).toEqual(['skills/bmod-bmad-gh/bmod.toml']);
    expect(report.blockers.filter((blocker) => blocker.code === 'version_mismatch')).toEqual([
      expect.objectContaining({
        file: 'skills/bmod-bmad-gh/bmod.toml',
        expected: '0.2.0',
        actual: '0.2.1',
      }),
    ]);
  });

  it('reports every mismatched version declaration file and still runs all required commands', () => {
    const fixture = createFixture({
      pluginVersion: '0.1.0',
      lockPackageVersion: '0.1.5',
      bmodVersion: '0.2.1',
    });

    const result = runReleaseCli(fixture, ['--version', '0.2.0']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.status).toBe('blocked');
    expect(report.checks.versions.mismatched_files).toEqual([
      '.codex-plugin/plugin.json',
      'package-lock.json',
      'skills/bmod-bmad-gh/bmod.toml',
    ]);
    expect(
      report.checks.versions.declarations.find(
        (declaration) =>
          declaration.file === 'package-lock.json' && declaration.field === 'packages[""].version',
      ),
    ).toMatchObject({ expected: '0.2.0', actual: '0.1.5', ok: false });
    expect(
      report.blockers
        .filter((blocker) => blocker.code === 'version_mismatch')
        .map((blocker) => blocker.file),
    ).toEqual(['.codex-plugin/plugin.json', 'package-lock.json', 'skills/bmod-bmad-gh/bmod.toml']);
    expect(readCommandLog(fixture)).toEqual(REQUIRED_COMMAND_LINES);
  });

  it('aggregates dirty worktree, existing tag, and all required command failures without short-circuiting', () => {
    const fixture = createFixture({ tag: 'v0.2.0', dirty: true });

    const result = runReleaseCli(fixture, ['--version', '0.2.0'], {
      BMAD_RELEASE_FAIL_NPM: '1',
      BMAD_RELEASE_FAIL_UV: '1',
      BMAD_RELEASE_FAIL_AUTOPILOT: '1',
    });
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.status).toBe('blocked');

    const codes = report.blockers.map((blocker) => blocker.code);
    expect(codes.filter((code) => code === 'dirty_worktree')).toHaveLength(1);
    expect(codes.filter((code) => code === 'tag_exists')).toHaveLength(1);
    expect(codes.filter((code) => code === 'required_check_failed')).toHaveLength(4);
    expect(codes).not.toContain('version_mismatch');
    expect(report.checks.worktree).toMatchObject({ ok: false, clean: false });
    expect(report.checks.worktree.changes.some((entry) => entry.includes('dirty.txt'))).toBe(true);
    expect(report.checks.tag).toMatchObject({ ok: false, name: 'v0.2.0', exists: true });
    expect(report.checks.required_commands.ok).toBe(false);
    expect(
      report.checks.required_commands.runs.every(
        (run) => run.status === 'failed' && run.exit_code === 1 && run.error,
      ),
    ).toBe(true);
    expect(
      report.blockers
        .filter((blocker) => blocker.code === 'required_check_failed')
        .every((blocker) => blocker.command && blocker.exit_code === 1 && blocker.error),
    ).toBe(true);
    expect(result.stdout).not.toContain(SECRET_SENTINEL);
    expect(readCommandLog(fixture)).toEqual(REQUIRED_COMMAND_LINES);
  });

  it('verifies an existing SemVer tag that points at HEAD and stays read-only', () => {
    const fixture = createFixture({ tag: 'v0.2.0' });
    const before = snapshotRepo(fixture.repo);
    const head = git(fixture.repo, ['rev-parse', 'HEAD']);

    const result = runReleaseCli(fixture, ['--verify-tag', 'v0.2.0']);
    expect(result.status, result.stderr).toBe(0);
    const report = parseReport(result);

    expect(report).toMatchObject({
      ok: true,
      status: 'passed',
      target: { version: '0.2.0', tag: 'v0.2.0' },
      blockers: [],
      checks: {
        versions: { ok: true, expected: '0.2.0', mismatched_files: [] },
        worktree: { ok: true, clean: true, changes: [] },
        tag: {
          ok: true,
          name: 'v0.2.0',
          exists: true,
          target_commit: head,
          head_commit: head,
        },
        required_commands: { ok: true },
      },
    });
    expect(readCommandLog(fixture)).toEqual(REQUIRED_COMMAND_LINES);
    expect(snapshotRepo(fixture.repo)).toEqual(before);
  });

  it('verifies annotated tags by resolving them to their commit', () => {
    const fixture = createFixture();
    git(fixture.repo, [
      '-c',
      'user.name=Release Check Test',
      '-c',
      'user.email=release-check@example.invalid',
      'tag',
      '-a',
      'v0.2.0',
      '-m',
      'release 0.2.0',
    ]);
    const head = git(fixture.repo, ['rev-parse', 'HEAD']);

    const result = runReleaseCli(fixture, ['--verify-tag', 'v0.2.0']);
    expect(result.status, result.stderr).toBe(0);
    expect(parseReport(result).checks.tag).toMatchObject({
      ok: true,
      exists: true,
      target_commit: head,
      head_commit: head,
    });
  });

  it('blocks when an existing tag version differs from the package and version declarations', () => {
    const fixture = createFixture({ tag: 'v0.2.1' });

    const result = runReleaseCli(fixture, ['--verify-tag', 'v0.2.1']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.checks.versions.mismatched_files).toEqual([
      '.codex-plugin/plugin.json',
      '.agents/plugins/marketplace.json',
      'package.json',
      'package-lock.json',
      'skills/bmod-bmad-gh/bmod.toml',
    ]);
    expect(report.blockers.map((blocker) => blocker.code)).toContain('version_mismatch');
    expect(report.blockers.map((blocker) => blocker.code)).not.toContain('tag_exists');
    expect(readCommandLog(fixture)).toEqual(REQUIRED_COMMAND_LINES);
  });

  it('blocks when the existing tag points to a different commit than HEAD', () => {
    const fixture = createFixture({ tag: 'v0.2.0' });
    const taggedCommit = git(fixture.repo, ['rev-parse', 'HEAD']);
    writeFile(fixture.repo, 'later.txt', 'later commit\n');
    commitAll(fixture.repo, 'later commit');
    const head = git(fixture.repo, ['rev-parse', 'HEAD']);

    const result = runReleaseCli(fixture, ['--verify-tag', 'v0.2.0']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.checks.tag).toMatchObject({
      ok: false,
      name: 'v0.2.0',
      exists: true,
      target_commit: taggedCommit,
      head_commit: head,
    });
    expect(report.blockers).toContainEqual(
      expect.objectContaining({
        code: 'tag_target_mismatch',
        tag: 'v0.2.0',
        expected: head,
        actual: taggedCommit,
      }),
    );
  });

  it('blocks when --verify-tag names a missing tag', () => {
    const fixture = createFixture();

    const result = runReleaseCli(fixture, ['--verify-tag', 'v0.2.0']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.checks.tag).toMatchObject({ ok: false, name: 'v0.2.0', exists: false });
    expect(report.blockers).toContainEqual(
      expect.objectContaining({ code: 'tag_not_found', tag: 'v0.2.0' }),
    );
  });

  it('blocks when --verify-tag resolves to a non-commit object', () => {
    const fixture = createFixture();
    const blob = git(fixture.repo, ['rev-parse', 'HEAD:package.json']);
    git(fixture.repo, ['tag', 'v0.2.0', blob]);

    const result = runReleaseCli(fixture, ['--verify-tag', 'v0.2.0']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.checks.tag).toMatchObject({ ok: false, name: 'v0.2.0', exists: true });
    expect(report.blockers).toContainEqual(
      expect.objectContaining({ code: 'tag_target_invalid', tag: 'v0.2.0' }),
    );
  });

  it('blocks conflicting --version and --verify-tag values before running required checks', () => {
    const fixture = createFixture({ tag: 'v0.2.0' });

    const result = runReleaseCli(fixture, ['--version', '0.2.1', '--verify-tag', 'v0.2.0']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.blockers[0]).toMatchObject({ code: 'invalid_arguments' });
    expect(report.blockers[0].message).toContain('does not match');
  });

  it('reports a required check that never exits as a timed-out blocker', async () => {
    const fixture = createFixture();
    writeFile(fixture.bin, 'npm', '#!/bin/sh\nsleep 60\n', 0o755);

    const report = await runReleaseCheck({
      repoRoot: fixture.repo,
      targetVersion: '0.2.0',
      env: fixture.env,
      timeoutMs: 200,
    });

    expect(report.ok).toBe(false);
    const blocker = report.blockers.find(
      (candidate) => candidate.code === 'required_check_failed' && candidate.timed_out,
    );
    expect(blocker).toBeTruthy();
  });

  it('keeps the default per-command timeout at 300000ms and Git checks at 30000ms', async () => {
    const fixture = createFixture();
    const calls = [];

    const report = await runReleaseCheck({
      repoRoot: fixture.repo,
      env: fixture.env,
      runCommand: async (command, args, options = {}) => {
        calls.push({ command, args, timeoutMs: options.timeoutMs });
        if (command === 'git' && args[0] === 'rev-parse') {
          return { status: 1, signal: null, stdout: '', stderr: '', error: null };
        }
        return { status: 0, signal: null, stdout: '', stderr: '', error: null };
      },
    });

    expect(report.ok).toBe(true);
    expect(calls.slice(0, 4).map(({ timeoutMs }) => timeoutMs)).toEqual([
      300000, 300000, 300000, 300000,
    ]);
    expect(calls.slice(4).map(({ timeoutMs }) => timeoutMs)).toEqual([30000, 30000]);
  });

  it('honors --timeout-ms', () => {
    const fixture = createFixture();
    writeFile(fixture.bin, 'npm', '#!/bin/sh\nsleep 1\n', 0o755);

    const result = runReleaseCli(fixture, ['--version', '0.2.0', '--timeout-ms', '200']);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    const timedOut = report.blockers.filter(
      (blocker) => blocker.code === 'required_check_failed' && blocker.timed_out,
    );
    expect(timedOut.map((blocker) => blocker.command)).toEqual(['npm run check', 'npm test']);
  });

  it('prefers --timeout-ms over RELEASE_CHECK_TIMEOUT_MS', () => {
    const fixture = createFixture();
    writeFile(fixture.bin, 'npm', '#!/bin/sh\nsleep 0.2\nexit 0\n', 0o755);

    const result = runReleaseCli(fixture, ['--version', '0.2.0', '--timeout-ms', '2000'], {
      RELEASE_CHECK_TIMEOUT_MS: '20',
    });

    expect(result.status, result.stderr).toBe(0);
    expect(parseReport(result)).toMatchObject({ ok: true, blockers: [] });
  });

  it('honors RELEASE_CHECK_TIMEOUT_MS when no CLI timeout is provided', () => {
    const fixture = createFixture();
    writeFile(fixture.bin, 'npm', '#!/bin/sh\nsleep 1\n', 0o755);

    const result = runReleaseCli(fixture, ['--version', '0.2.0'], {
      RELEASE_CHECK_TIMEOUT_MS: '200',
    });
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    const timedOut = report.blockers.filter(
      (blocker) => blocker.code === 'required_check_failed' && blocker.timed_out,
    );
    expect(timedOut.map((blocker) => blocker.command)).toEqual(['npm run check', 'npm test']);
  });

  it('redacts GitHub PAT and bearer tokens from failing required command output', () => {
    const fixture = createFixture();
    const githubPat = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ12345678901234';
    const bearer = 'Bearer abcdefghijklmnopqrstuvwxyz012345';
    const script = `#!/bin/sh
printf 'failed with ${githubPat} and ${bearer}\\n' >&2
exit 1
`;
    writeFile(fixture.bin, 'npm', script, 0o755);

    const result = runReleaseCli(fixture, ['--version', '0.2.0']);
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('ghp_');
    expect(result.stdout).not.toContain('abcdefghijklmnopqrstuvwxyz012345');
  });

  it('emits git_repository_unavailable when run outside a Git repository', () => {
    const fixture = createFixture();
    const outside = tempDir();

    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: outside,
      env: fixture.env,
      encoding: 'utf8',
      timeout: 10000,
    });

    expect(result.status).toBe(1);
    expect(parseReport(result).blockers[0]).toMatchObject({ code: 'git_repository_unavailable' });
  });

  it.each([
    [['--unknown'], 'unknown arguments'],
    [['--version'], '--version requires a value'],
    [['--version', 'not-a-version'], 'invalid --version value'],
    [['--verify-tag'], '--verify-tag requires a value'],
    [['--verify-tag='], '--verify-tag requires a value'],
    [['--verify-tag', '0.2.0'], 'invalid --verify-tag value'],
    [['--verify-tag', 'v0.2'], 'invalid --verify-tag value'],
    [['--verify-tag', 'v01.2.3'], 'invalid --verify-tag value'],
    [['--verify-tag=vfoo'], 'invalid --verify-tag value'],
    [['--timeout-ms'], '--timeout-ms requires a value'],
    [['--timeout-ms='], '--timeout-ms requires a value'],
    [['--timeout-ms', '0'], '--timeout-ms must be a positive integer'],
    [['--timeout-ms', '-1'], '--timeout-ms must be a positive integer'],
    [['--timeout-ms', '1.5'], '--timeout-ms must be a positive integer'],
    [['--timeout-ms=abc'], '--timeout-ms must be a positive integer'],
    [['--timeout-ms', '2147483648'], 'supported timer range'],
  ])('emits a JSON error report for invalid arguments %j', (args, messagePart) => {
    const fixture = createFixture();
    const result = runReleaseCli(fixture, args);
    expect(result.status, result.stderr).toBe(1);
    const report = parseReport(result);
    expect(report.ok).toBe(false);
    expect(report.status).toBe('blocked');
    expect(Array.isArray(report.blockers)).toBe(true);
    expect(report.blockers[0]).toMatchObject({ code: 'invalid_arguments' });
    expect(report.blockers[0].message).toContain(messagePart);
  });

  it.each(['', 'abc', '0', '-1', '1.5', '2147483648'])(
    'rejects invalid RELEASE_CHECK_TIMEOUT_MS value %j',
    (value) => {
      const fixture = createFixture();
      const result = runReleaseCli(fixture, ['--version', '0.2.0'], {
        RELEASE_CHECK_TIMEOUT_MS: value,
      });
      expect(result.status, result.stderr).toBe(1);
      const report = parseReport(result);
      expect(report.ok).toBe(false);
      expect(report.blockers[0]).toMatchObject({ code: 'invalid_arguments' });
      expect(report.blockers[0].message).toContain('RELEASE_CHECK_TIMEOUT_MS');
      expect(report.blockers[0].message).toContain('positive integer');
    },
  );
});

describe('release check pure helpers', () => {
  it('evaluates every declaration and de-duplicates mismatched files in order', () => {
    const result = evaluateVersionDeclarations(
      [
        { file: 'a.json', field: 'version', actual: '0.2.0' },
        { file: 'b.json', field: 'version', actual: '0.1.0' },
        { file: 'b.json', field: 'packages[""].version', actual: '0.1.1' },
      ],
      '0.2.0',
    );
    expect(result).toMatchObject({
      ok: false,
      expected: '0.2.0',
      mismatched_files: ['b.json'],
    });
    expect(result.declarations.every((declaration) => declaration.expected === '0.2.0')).toBe(true);
  });

  it('parses help, version, and invalid CLI arguments', () => {
    expect(parseCliArgs([])).toEqual({});
    expect(parseCliArgs(['--help'])).toEqual({ help: true });
    expect(parseCliArgs(['--version', '0.2.0'])).toEqual({ version: '0.2.0' });
    expect(parseCliArgs(['--version=0.2.0'])).toEqual({ version: '0.2.0' });
    expect(parseCliArgs(['--verify-tag', 'v0.2.0'])).toEqual({ verifyTag: 'v0.2.0' });
    expect(parseCliArgs(['--verify-tag=v0.2.0-rc.1'])).toEqual({ verifyTag: 'v0.2.0-rc.1' });
    expect(parseCliArgs(['--timeout-ms', '900000'])).toEqual({ timeoutMs: 900000 });
    expect(parseCliArgs(['--timeout-ms=900000'])).toEqual({ timeoutMs: 900000 });
    expect(parseCliArgs(['--version=0.2.0', '--timeout-ms', '900000'])).toEqual({
      version: '0.2.0',
      timeoutMs: 900000,
    });
    expect(() => parseCliArgs(['--version'])).toThrow('--version requires a value');
    expect(() => parseCliArgs(['--version', 'v0.2.0'])).toThrow('invalid --version value');
    expect(() => parseCliArgs(['--verify-tag'])).toThrow('--verify-tag requires a value');
    expect(() => parseCliArgs(['--verify-tag', '0.2.0'])).toThrow('invalid --verify-tag value');
    expect(() => parseCliArgs(['--timeout-ms'])).toThrow('--timeout-ms requires a value');
    expect(() => parseCliArgs(['--timeout-ms', '0'])).toThrow(
      '--timeout-ms must be a positive integer',
    );
    expect(() => parseCliArgs(['--timeout-ms=abc'])).toThrow(
      '--timeout-ms must be a positive integer',
    );
    expect(() => parseCliArgs(['--bogus'])).toThrow('unknown arguments');
  });
});
