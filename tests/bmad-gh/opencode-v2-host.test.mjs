import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseSkill } from '../../.opencode/plugins/bmad-gh.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO_ROOT, 'scripts/opencode-v2-regression.mjs');
const FIXTURE = join(REPO_ROOT, 'tests/fixtures/fake-opencode.mjs');
const WORKFLOW = join(REPO_ROOT, '.github/workflows/opencode-v2-regression.yml');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');
const BROKEN_SKILL_ID = 'a-broken-opencode-smoke';

function discoverSkillIds(root) {
  return readdirSync(root)
    .filter((entry) => {
      const file = join(root, entry, 'SKILL.md');
      return existsSync(file) && statSync(file).isFile();
    })
    .sort();
}

const EXPECTED_SKILLS = discoverSkillIds(SKILLS_ROOT);
const EXPECTED_COUNT = EXPECTED_SKILLS.length;

const tempDirs = [];

function tempDir(prefix = 'bmad-gh-opencode-host-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function writeExecutable(filePath, content) {
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

function makeFakeOpenCode(dir, exports = {}) {
  const bin = join(dir, 'opencode');
  const lines = ['#!/bin/sh'];
  for (const [key, value] of Object.entries(exports)) {
    lines.push(`export ${key}=${shellQuote(value)}`);
  }
  lines.push(`exec ${shellQuote(process.execPath)} ${shellQuote(FIXTURE)} "$@"`);
  writeExecutable(bin, `${lines.join('\n')}\n`);
  return bin;
}

function runGate({ opencodeBin, args = [], env = {}, timeout = 30000 } = {}) {
  const childEnv = { ...process.env };
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith('FAKE_OPENCODE_')) delete childEnv[key];
  }
  for (const key of [
    'OPENCODE_BIN',
    'OPENCODE_INSTALL_OUTCOME',
    'OPENCODE_V2_SKILLS_ARGS',
    'GITHUB_STEP_SUMMARY',
  ]) {
    delete childEnv[key];
  }
  Object.assign(childEnv, env);
  const cliArgs = opencodeBin ? ['--opencode', opencodeBin, ...args] : args;
  const result = spawnSync(process.execPath, [SCRIPT, ...cliArgs], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: childEnv,
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  return { ...result, report };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  return predicate();
}

function cleanupPidFile(pidFile) {
  if (!existsSync(pidFile)) return;
  try {
    const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
    for (const pid of [pids.descendant, pids.parent]) {
      if (isPidAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Best-effort cleanup for a failed RED assertion.
        }
      }
    }
  } catch {
    // Ignore unreadable cleanup metadata.
  }
}

function runFakeDirect(cwd, args) {
  return spawnSync(process.execPath, [FIXTURE, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 10000,
  });
}

function copyPlugin(root) {
  const target = join(root, '.opencode', 'plugins', 'bmad-gh.js');
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(REPO_ROOT, '.opencode', 'plugins', 'bmad-gh.js'), target);
  cpSync(join(REPO_ROOT, 'host-adapter-contract.mjs'), join(root, 'host-adapter-contract.mjs'));
  return target;
}

function writeSkill(root, id, body) {
  const dir = join(root, 'skills', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), body);
}

function skillSource(id, description = `Use when testing ${id}`) {
  return `---\nname: ${id}\ndescription: ${description}\n---\n\n# ${id}\n\nBody for ${id}.\n`;
}

async function loadRegressionModule() {
  return import('../../scripts/opencode-v2-regression.mjs');
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe('OpenCode v2 regression helpers', () => {
  it('parses host versions and strips frontmatter without touching the body', async () => {
    const { parseOpenCodeVersion, stripFrontmatter } = await loadRegressionModule();
    expect(parseOpenCodeVersion('opencode 2.0.32\n')).toEqual({
      major: 2,
      minor: 0,
      patch: 32,
      version: '2.0.32',
    });
    expect(parseOpenCodeVersion('v1.9.0')).toMatchObject({ major: 1, version: '1.9.0' });
    expect(parseOpenCodeVersion('unknown')).toBeNull();
    expect(stripFrontmatter('---\nname: demo\ndescription: Demo\n---\n\n# Body\n')).toBe(
      '\n# Body\n',
    );
    expect(stripFrontmatter('# Already plain\n')).toBe('# Already plain\n');
  });

  it('discovers every skills/*/SKILL.md entry dynamically', async () => {
    const { discoverSkillIds } = await loadRegressionModule();
    const ids = discoverSkillIds(SKILLS_ROOT);
    expect(ids).toEqual(EXPECTED_SKILLS);
    expect(ids).toContain('bmad-gh-autopilot');
    expect(ids).toContain('bmod-bmad-gh');
  });
});

describe('OpenCode v2 real install contract fixture', () => {
  it.each([
    ['file URL', 'file:/tmp/bmad-gh-0.1.0.tgz'],
    ['absolute local path', '/tmp/bmad-gh-0.1.0.tgz'],
    ['relative local path', './bmad-gh-0.1.0.tgz'],
    ['scoped file specifier', 'bmad-gh@file:/tmp/bmad-gh-0.1.0.tgz'],
  ])('rejects %s with the real OpenCode v2 error', (_name, spec) => {
    const result = runFakeDirect(tempDir(), ['plugin', 'add', spec]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'Plugin target must be an npm registry package or Git package specifier',
    );
  });

  it('accepts only a committed git+file repository', () => {
    const root = tempDir();
    const repo = join(root, 'package-repo');
    mkdirSync(repo, { recursive: true });
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({ name: 'bmad-gh', version: '0.1.0', type: 'module' }, null, 2),
    );
    const uncommitted = runFakeDirect(root, ['plugin', 'add', `git+${pathToFileURL(repo).href}`]);
    expect(uncommitted.status).not.toBe(0);
    expect(uncommitted.stderr).toContain('Git package has no committed HEAD');
  });
});

describe('OpenCode v2 host regression gate', () => {
  it('registers every packaged skill through the real git+file and server API contract', () => {
    expect(BROKEN_SKILL_ID < EXPECTED_SKILLS[0]).toBe(true);
    expect(EXPECTED_SKILLS).not.toContain(BROKEN_SKILL_ID);
    const root = tempDir();
    const bin = makeFakeOpenCode(root);
    const reportPath = join(root, 'reports', 'opencode-v2.json');
    const summaryPath = join(root, 'summary.md');
    const result = runGate({
      opencodeBin: bin,
      args: ['--report', reportPath],
      env: { GITHUB_STEP_SUMMARY: summaryPath },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.report).toMatchObject({
      schemaVersion: 1,
      host: 'opencode-v2',
      status: 'passed',
      blocked: false,
      opencode: { version: '2.0.32' },
    });
    expect(result.report.checks['E01-REQ-01']).toEqual({
      status: 'passed',
      detail: `registered ${EXPECTED_COUNT}/${EXPECTED_COUNT} packaged skills`,
    });
    expect(result.report.checks['E01-REQ-02']).toEqual({
      status: 'passed',
      detail: `validated ${EXPECTED_COUNT} skill payloads`,
    });
    expect(result.report.checks['E01-REQ-03']).toEqual({
      status: 'passed',
      detail: `isolated ${BROKEN_SKILL_ID} and registered ${EXPECTED_COUNT} remaining skills`,
    });
    expect(result.report.checks['E01-REQ-06']).toEqual({
      status: 'passed',
      detail: 'OpenCode v2 host regression gate passed',
    });
    expect(result.report.positive.sourceSkillIds).toEqual(EXPECTED_SKILLS);
    expect(result.report.positive.packagedSkillIds).toEqual(EXPECTED_SKILLS);
    expect(result.report.positive.registeredSkillIds).toEqual(EXPECTED_SKILLS);
    expect(result.report.positive.hostBuiltinSkillIds).toEqual(['opencode', 'report']);
    expect(result.report.positive.install.spec).toMatch(/^git\+file:\/\//);
    expect(result.report.positive.install.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(result.report.negative.install.spec).toMatch(/^git\+file:\/\//);
    expect(result.report.negative.install.spec).not.toBe(result.report.positive.install.spec);
    expect(result.report.negative.install.revision).not.toBe(
      result.report.positive.install.revision,
    );
    expect(result.report.positive.isolation).toMatchObject({
      home: expect.any(String),
      config: expect.any(String),
      cache: expect.any(String),
      npm: expect.any(String),
    });
    expect(result.report.negative.isolation.home).not.toBe(result.report.positive.isolation.home);
    expect(result.report.positive.isolation.home).not.toBe(process.env.HOME);
    expect(result.report.positive.isolation.npm).toContain('npm');
    expect(result.report.positive.plugin).toMatchObject({
      id: 'bmad-gh',
      source: {
        type: 'package',
        target: result.report.positive.install.spec,
        version: result.report.positive.install.revision,
      },
      state: { status: 'active' },
    });
    expect(result.report.positive.api).toMatchObject({
      skillOperation: 'skill.list',
      pluginOperation: 'plugin.list',
      sessionMaterialized: true,
    });
    expect(result.report.negative.registeredSkillIds).toEqual(EXPECTED_SKILLS);
    expect(result.report.negative.hostBuiltinSkillIds).toEqual(['opencode', 'report']);
    expect(result.report.negative.diagnostics).toContain(
      `[bmad-gh] skipped skill ${BROKEN_SKILL_ID}: Missing description`,
    );
    expect(existsSync(reportPath)).toBe(true);
    expect(JSON.parse(readFileSync(reportPath, 'utf8'))).toEqual(result.report);
    const summary = readFileSync(summaryPath, 'utf8');
    expect(summary).toContain('## OpenCode v2 宿主回归');
    expect(summary).toContain('- 状态：`passed`');
    expect(summary).toContain('- E01-REQ-06：`passed`');
  }, 30000);

  it('derives folded block-scalar expected payloads through parseSkill', async () => {
    const { runOpenCodeV2Regression } = await loadRegressionModule();
    const root = tempDir();
    const repo = join(root, 'repo');
    copyPlugin(repo);
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify(
        {
          name: 'bmad-gh',
          version: '0.1.0',
          type: 'module',
          main: './.opencode/plugins/bmad-gh.js',
          files: ['.opencode', 'host-adapter-contract.mjs', 'skills'],
        },
        null,
        2,
      ),
    );
    writeSkill(
      repo,
      'folded-skill',
      [
        '---',
        'name: folded-skill',
        'description: >',
        '  First line',
        '  second line',
        '',
        '  third line',
        '    indented line',
        '---',
        '',
        '# Folded Skill',
        '',
        'Body.',
        '',
      ].join('\n'),
    );
    const skillFile = join(repo, 'skills', 'folded-skill', 'SKILL.md');
    expect(parseSkill(skillFile, 'folded-skill').description).toBe(
      'First line second line\nthird line\n  indented line\n',
    );

    const report = await runOpenCodeV2Regression({
      repoRoot: repo,
      opencodeBin: makeFakeOpenCode(root),
    });

    expect(report.status).toBe('passed');
    expect(report.checks['E01-REQ-02'].status).toBe('passed');
  }, 30000);

  it('accepts legacy and v2.6.7 skill URI host builtins together', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), {
        FAKE_OPENCODE_BUILTIN_SKILLS_MODE: 'mixed',
        FAKE_OPENCODE_VERSION: '2.6.7',
      }),
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.report).toMatchObject({
      status: 'passed',
      blocked: false,
      opencode: { version: '2.6.7' },
    });
    expect(result.report.positive.hostBuiltinSkillIds).toEqual(['browser', 'opencode', 'report']);
    expect(result.report.negative.hostBuiltinSkillIds).toEqual(['browser', 'opencode', 'report']);
    expect(result.report.positive.registeredSkillIds).toEqual(EXPECTED_SKILLS);
    expect(result.report.negative.registeredSkillIds).toEqual(EXPECTED_SKILLS);
  }, 30000);

  it('compares host payloads against source SKILL.md rather than the packed artifact', async () => {
    const { runOpenCodeV2Regression } = await loadRegressionModule();
    const root = tempDir();
    const repo = join(root, 'repo');
    copyPlugin(repo);
    writeSkill(repo, 'drift-skill', skillSource('drift-skill'));
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({
        name: 'bmad-gh',
        version: '0.1.0',
        type: 'module',
        main: './.opencode/plugins/bmad-gh.js',
        files: ['.opencode', 'host-adapter-contract.mjs', 'skills', 'drift.mjs'],
        scripts: {
          prepack: 'node drift.mjs prepack',
          postpack: 'node drift.mjs postpack',
        },
      }),
    );
    writeFileSync(
      join(repo, 'drift.mjs'),
      [
        "import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';",
        "const file = 'skills/drift-skill/SKILL.md';",
        "if (process.argv[2] === 'prepack') {",
        "  copyFileSync(file, '.drift-backup');",
        "  const source = readFileSync(file, 'utf8');",
        "  writeFileSync(file, source.replace('Body for drift-skill.', 'Drifted in package.'));",
        '} else {',
        "  copyFileSync('.drift-backup', file);",
        "  rmSync('.drift-backup');",
        '}',
        '',
      ].join('\n'),
    );

    const report = await runOpenCodeV2Regression({
      repoRoot: repo,
      opencodeBin: makeFakeOpenCode(root),
    });

    expect(report.status).toBe('failed');
    expect(report.checks['E01-REQ-02']).toMatchObject({ status: 'failed' });
    expect(report.checks['E01-REQ-02'].detail).toContain(
      'drift-skill: content does not match frontmatter-stripped body',
    );
    expect(readFileSync(join(repo, 'skills', 'drift-skill', 'SKILL.md'), 'utf8')).toContain(
      'Body for drift-skill.',
    );
  }, 30000);

  it('runs npm pack lifecycle scripts only in an isolated source snapshot', async () => {
    const { runOpenCodeV2Regression } = await loadRegressionModule();
    const root = tempDir();
    const repo = join(root, 'repo');
    copyPlugin(repo);
    writeSkill(repo, 'lifecycle-skill', skillSource('lifecycle-skill'));
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({
        name: 'bmad-gh',
        version: '0.1.0',
        type: 'module',
        main: './.opencode/plugins/bmad-gh.js',
        files: ['.opencode', 'host-adapter-contract.mjs', 'skills'],
        scripts: { prepack: 'node mutate.mjs' },
      }),
    );
    writeFileSync(
      join(repo, 'mutate.mjs'),
      "import { writeFileSync } from 'node:fs';\nwriteFileSync('mutated.txt', 'changed');\n",
    );

    const report = await runOpenCodeV2Regression({
      repoRoot: repo,
      opencodeBin: makeFakeOpenCode(root),
    });

    expect(report.status).toBe('passed');
    expect(existsSync(join(repo, 'mutated.txt'))).toBe(false);
  }, 30000);

  it('resolves installed packages through exports before main', async () => {
    const { runOpenCodeV2Regression } = await loadRegressionModule();
    const root = tempDir();
    const repo = join(root, 'repo');
    copyPlugin(repo);
    writeSkill(repo, 'exports-skill', skillSource('exports-skill'));
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({
        name: 'bmad-gh',
        version: '0.1.0',
        type: 'module',
        main: './does-not-exist.js',
        exports: { '.': './.opencode/plugins/bmad-gh.js' },
        files: ['.opencode', 'host-adapter-contract.mjs', 'skills'],
      }),
    );

    const report = await runOpenCodeV2Regression({
      repoRoot: repo,
      opencodeBin: makeFakeOpenCode(root),
    });

    expect(report.status).toBe('passed');
  }, 30000);

  it('waits for /api/plugin active before reading /api/skill', async () => {
    const { runOpenCodeV2Regression } = await loadRegressionModule();
    const root = tempDir();
    const report = await runOpenCodeV2Regression({
      repoRoot: REPO_ROOT,
      opencodeBin: makeFakeOpenCode(root, {
        FAKE_OPENCODE_ENFORCE_PLUGIN_FIRST: '1',
        FAKE_OPENCODE_PLUGIN_RESPONSE_DELAY_MS: '40',
      }),
      materializeTimeoutMs: 2000,
    });

    expect(report.status).toBe('passed');
  }, 30000);

  it('redacts authorization tokens from reports and summaries', () => {
    const root = tempDir();
    const summaryPath = join(root, 'summary.md');
    const result = runGate({
      opencodeBin: makeFakeOpenCode(root, { FAKE_OPENCODE_ECHO_SECRET: '1' }),
      env: { GITHUB_STEP_SUMMARY: summaryPath },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(JSON.stringify(result.report)).not.toContain('ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890');
    expect(readFileSync(summaryPath, 'utf8')).not.toContain(
      'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890',
    );
  }, 30000);

  it('sanitizes C1 control characters from report details', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), {
        FAKE_OPENCODE_EXTRA_SKILL: 'zz-\u009b-extra',
      }),
    });

    expect(result.status).toBe(1);
    expect(JSON.stringify(result.report)).not.toContain('\u009b');
    expect(result.report?.checks['E01-REQ-01'].detail).toContain('zz-?-extra');
  }, 30000);

  it.each([
    [
      'missing skill registration',
      { FAKE_OPENCODE_DROP_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-01',
      'missing skills: bmad-gh-story-review',
    ],
    [
      'unexpected plugin skill registration',
      { FAKE_OPENCODE_EXTRA_SKILL: 'zz-extra-opencode-smoke' },
      'E01-REQ-01',
      'unexpected skills: zz-extra-opencode-smoke',
    ],
    [
      'duplicate skill registration',
      { FAKE_OPENCODE_DUPLICATE_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-01',
      'host returned duplicate skill id: bmad-gh-story-review',
    ],
    [
      'incomplete skill payload',
      { FAKE_OPENCODE_CORRUPT_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-02',
      'bmad-gh-story-review: empty description',
    ],
    [
      'skill description drift',
      { FAKE_OPENCODE_WRONG_DESCRIPTION_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-02',
      'bmad-gh-story-review: description does not match source SKILL.md',
    ],
    [
      'non-absolute skill path',
      {
        FAKE_OPENCODE_BAD_PATH_SKILL: 'bmad-gh-story-review',
        FAKE_OPENCODE_BAD_PATH_KIND: 'relative',
      },
      'E01-REQ-02',
      'bmad-gh-story-review: path is not absolute',
    ],
    [
      'wrong skill path suffix',
      {
        FAKE_OPENCODE_BAD_PATH_SKILL: 'bmad-gh-story-review',
        FAKE_OPENCODE_BAD_PATH_KIND: 'wrong-suffix',
      },
      'E01-REQ-02',
      'bmad-gh-story-review: path does not point at skills/bmad-gh-story-review/SKILL.md',
    ],
    [
      'unreadable skill path',
      {
        FAKE_OPENCODE_BAD_PATH_SKILL: 'bmad-gh-story-review',
        FAKE_OPENCODE_BAD_PATH_KIND: 'missing',
      },
      'E01-REQ-02',
      'bmad-gh-story-review: registered path is not readable',
    ],
    [
      'skill content with frontmatter',
      { FAKE_OPENCODE_CORRUPT_CONTENT_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-02',
      'bmad-gh-story-review: content does not match frontmatter-stripped body',
    ],
    [
      'empty skill content',
      { FAKE_OPENCODE_EMPTY_CONTENT_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-02',
      'bmad-gh-story-review: empty content',
    ],
    [
      'registered path points at drifted file bytes',
      { FAKE_OPENCODE_FILE_DRIFT_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-02',
      'bmad-gh-story-review: registered file content differs from packaged skill',
    ],
    [
      'failed plugin installation',
      { FAKE_OPENCODE_FAIL_INSTALL: '1' },
      'E01-REQ-01',
      'opencode plugin add failed: fake install failed',
    ],
    [
      'failed plugin activation',
      { FAKE_OPENCODE_PLUGIN_FAIL: '1' },
      'E01-REQ-01',
      'bmad-gh plugin state failed: fake plugin failed to load',
    ],
    [
      'unsupported /api/skill OpenAPI contract',
      { FAKE_OPENCODE_API_UNSUPPORTED: '1' },
      'E01-REQ-01',
      'OpenCode /openapi.json lacks /api/skill skill.list',
    ],
    [
      'host-rejected skill',
      { FAKE_OPENCODE_REJECT_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-01',
      [
        'missing skills: bmad-gh-story-review',
        'plugin startup reported errors:',
        'skipped skill bmad-gh-story-review: host rejected skill',
      ],
    ],
    [
      'wrong plugin id',
      { FAKE_OPENCODE_WRONG_PLUGIN_ID: '1' },
      'E01-REQ-01',
      'bmad-gh plugin id mismatch',
    ],
    [
      'unexpected skill with a nested builtin path segment',
      { FAKE_OPENCODE_EXTRA_BUILTIN_SEGMENT_SKILL: '1' },
      'E01-REQ-01',
      'unexpected skills: zz-builtin-segment',
    ],
    [
      'forged skill URI whose authority mismatches the entry id',
      {
        FAKE_OPENCODE_FORGED_SKILL_URI_SKILL: 'zz-forged-skill-uri',
        FAKE_OPENCODE_FORGED_SKILL_URI_PATH: 'skill://mismatched-owner/SKILL.md',
      },
      'E01-REQ-01',
      'unexpected skills: zz-forged-skill-uri',
    ],
    [
      'forged skill URI with a non-canonical traversing path',
      {
        FAKE_OPENCODE_FORGED_SKILL_URI_SKILL: 'zz-forged-skill-uri',
        FAKE_OPENCODE_FORGED_SKILL_URI_PATH: 'skill://zz-forged-skill-uri/../SKILL.md',
      },
      'E01-REQ-01',
      'unexpected skills: zz-forged-skill-uri',
    ],
    [
      'forged skill URI with credentials and query',
      {
        FAKE_OPENCODE_FORGED_SKILL_URI_SKILL: 'zz-forged-skill-uri',
        FAKE_OPENCODE_FORGED_SKILL_URI_PATH: 'skill://user@zz-forged-skill-uri/SKILL.md?download=1',
      },
      'E01-REQ-01',
      'unexpected skills: zz-forged-skill-uri',
    ],
    [
      'registered skill path outside the isolated host root',
      { FAKE_OPENCODE_OUTSIDE_ROOT_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-02',
      'bmad-gh-story-review: registered path escapes isolated host root',
    ],
    [
      'unsupported /api/plugin OpenAPI contract',
      { FAKE_OPENCODE_API_UNSUPPORTED: 'plugin' },
      'E01-REQ-01',
      'OpenCode /openapi.json lacks /api/plugin plugin.list',
    ],
    [
      'unsupported /api/session OpenAPI contract',
      { FAKE_OPENCODE_API_UNSUPPORTED: 'session' },
      'E01-REQ-01',
      'OpenCode /openapi.json lacks /api/session session.create',
    ],
    [
      'session response without an id',
      { FAKE_OPENCODE_API_UNSUPPORTED: 'session-id' },
      'E01-REQ-01',
      'OpenCode POST /api/session returned no session id',
    ],
  ])(
    'fails with a nonzero exit on %s',
    (_name, exports, check, detail) => {
      const root = tempDir();
      const bin = makeFakeOpenCode(root, exports);
      const reportPath = join(root, 'report.json');
      const result = runGate({ opencodeBin: bin, args: ['--report', reportPath] });

      expect(result.status).toBe(1);
      expect(result.report?.status).toBe('failed');
      expect(result.report?.checks[check]).toMatchObject({ status: 'failed' });
      const expectedDetails = Array.isArray(detail) ? detail : [detail];
      for (const expectedDetail of expectedDetails) {
        expect(result.report?.checks[check].detail).toContain(expectedDetail);
      }
      expect(result.report?.checks['E01-REQ-06'].status).toBe('failed');
      expect(JSON.parse(readFileSync(reportPath, 'utf8'))).toEqual(result.report);
    },
    30000,
  );

  it.each([
    [
      'registers the broken skill in the negative phase',
      { FAKE_OPENCODE_NEGATIVE_REGISTER_BROKEN: '1' },
      'broken skill was registered: a-broken-opencode-smoke',
    ],
    [
      'drops a healthy skill in the negative phase',
      { FAKE_OPENCODE_NEGATIVE_DROP_SKILL: 'bmad-gh-story-review' },
      'missing healthy skills: bmad-gh-story-review',
    ],
    [
      'omits diagnostics in the negative phase',
      { FAKE_OPENCODE_NEGATIVE_NO_DIAGNOSTICS: '1' },
      'diagnostics did not include a-broken-opencode-smoke and error reason',
    ],
    [
      'registers an unexpected skill in the negative phase',
      { FAKE_OPENCODE_NEGATIVE_EXTRA_SKILL: 'zz-negative-extra' },
      'unexpected skills: zz-negative-extra',
    ],
  ])(
    'fails E01-REQ-03 when the fake host %s',
    (_name, exports, detail) => {
      const root = tempDir();
      const bin = makeFakeOpenCode(root, exports);
      const reportPath = join(root, 'report.json');
      const result = runGate({ opencodeBin: bin, args: ['--report', reportPath] });

      expect(result.status).toBe(1);
      expect(result.report?.status).toBe('failed');
      expect(result.report?.checks['E01-REQ-01'].status).toBe('passed');
      expect(result.report?.checks['E01-REQ-02'].status).toBe('passed');
      expect(result.report?.checks['E01-REQ-03']).toMatchObject({ status: 'failed' });
      expect(result.report?.checks['E01-REQ-03'].detail).toContain(detail);
      expect(result.report?.checks['E01-REQ-06'].status).toBe('failed');
      expect(JSON.parse(readFileSync(reportPath, 'utf8'))).toEqual(result.report);
    },
    30000,
  );

  it('blocks when only the negative phase server fails', () => {
    const root = tempDir();
    const bin = makeFakeOpenCode(root, { FAKE_OPENCODE_NEGATIVE_SERVE_FAIL: '1' });
    const reportPath = join(root, 'blocked-report.json');
    const result = runGate({ opencodeBin: bin, args: ['--report', reportPath] });

    expect(result.status).toBe(2);
    expect(result.report?.status).toBe('blocked');
    expect(result.report?.blocked).toBe(true);
    expect(result.report?.checks['E01-REQ-01'].status).toBe('passed');
    expect(result.report?.checks['E01-REQ-02'].status).toBe('passed');
    expect(result.report?.checks['E01-REQ-03'].status).toBe('blocked');
    expect(result.report?.checks['E01-REQ-06'].status).toBe('blocked');
    expect(result.report?.blockedReason).toContain('fake negative OpenCode server failed to start');
    expect(JSON.parse(readFileSync(reportPath, 'utf8'))).toEqual(result.report);
  }, 30000);

  it('blocks without using a preinstalled host when workflow installation fails', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir()),
      env: { OPENCODE_INSTALL_OUTCOME: 'failure' },
    });

    expect(result.status).toBe(2);
    expect(result.report?.status).toBe('blocked');
    expect(result.report?.blockedReason).toContain('OpenCode v2 host installation failed');
    expect(result.report?.checks['E01-REQ-06'].status).toBe('blocked');
  }, 15000);

  it('appends failure diagnostics to an existing GitHub step summary', () => {
    const root = tempDir();
    const summaryPath = join(root, 'summary.md');
    writeFileSync(summaryPath, 'SENTINEL\n');
    const result = runGate({
      opencodeBin: makeFakeOpenCode(root, { FAKE_OPENCODE_DROP_SKILL: 'bmad-gh-story-review' }),
      env: { GITHUB_STEP_SUMMARY: summaryPath },
    });

    expect(result.status).toBe(1);
    const summary = readFileSync(summaryPath, 'utf8');
    expect(summary.startsWith('SENTINEL\n')).toBe(true);
    expect(summary).toContain('- 状态：`failed`');
    expect(summary).toContain('missing skills: bmad-gh-story-review');
  }, 30000);

  it('kills a hung version process group on timeout', async () => {
    const root = tempDir();
    const pidFile = join(root, 'pids.json');
    const bin = makeFakeOpenCode(root, {
      FAKE_OPENCODE_VERSION_HANG: '1',
      FAKE_OPENCODE_PID_FILE: pidFile,
    });
    try {
      const result = runGate({
        opencodeBin: bin,
        args: ['--timeout-ms', '400'],
        timeout: 8000,
      });
      expect(result.status).toBe(2);
      expect(existsSync(pidFile)).toBe(true);
      const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
      expect(
        await waitFor(() => !isPidAlive(pids.parent) && !isPidAlive(pids.descendant), 3000),
      ).toBe(true);
    } finally {
      cleanupPidFile(pidFile);
    }
  }, 15000);

  it('kills a hung OpenCode server process group on readiness timeout', async () => {
    const root = tempDir();
    const pidFile = join(root, 'pids.json');
    const bin = makeFakeOpenCode(root, {
      FAKE_OPENCODE_SERVE_HANG: '1',
      FAKE_OPENCODE_PID_FILE: pidFile,
    });
    try {
      const result = runGate({
        opencodeBin: bin,
        args: ['--timeout-ms', '2500'],
        timeout: 10000,
      });
      expect(result.status).toBe(2);
      expect(result.report?.status).toBe('blocked');
      expect(result.report?.blockedReason).toContain('OpenCode v2 server did not become ready');
      expect(existsSync(pidFile)).toBe(true);
      const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
      expect(
        await waitFor(() => !isPidAlive(pids.parent) && !isPidAlive(pids.descendant), 3000),
      ).toBe(true);
    } finally {
      cleanupPidFile(pidFile);
    }
  }, 15000);

  it('cleans up the server process group and temp root on SIGTERM', async () => {
    const root = tempDir();
    const isolatedTmp = join(root, 'tmp');
    mkdirSync(isolatedTmp, { recursive: true });
    const pidFile = join(root, 'pids.json');
    const bin = makeFakeOpenCode(root, {
      FAKE_OPENCODE_SERVE_HANG: '1',
      FAKE_OPENCODE_PID_FILE: pidFile,
    });
    const child = spawn(process.execPath, [SCRIPT, '--opencode', bin, '--timeout-ms', '30000'], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        TMPDIR: isolatedTmp,
        TMP: isolatedTmp,
        TEMP: isolatedTmp,
      },
      stdio: 'ignore',
    });
    try {
      expect(await waitFor(() => existsSync(pidFile), 10000)).toBe(true);
      const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
      child.kill('SIGTERM');
      const exit = await new Promise((resolveExit) => {
        const timer = setTimeout(() => resolveExit({ timeout: true }), 5000);
        child.once('exit', (code, signal) => {
          clearTimeout(timer);
          resolveExit({ code, signal });
        });
      });
      expect(exit.timeout).toBeUndefined();
      expect(
        await waitFor(() => !isPidAlive(pids.parent) && !isPidAlive(pids.descendant), 3000),
      ).toBe(true);
      expect(
        readdirSync(isolatedTmp).filter((entry) => entry.startsWith('bmad-gh-opencode-v2-')),
      ).toEqual([]);
    } finally {
      cleanupPidFile(pidFile);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }, 20000);

  it('waits for session materialization before reading host plugins and skills', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), { FAKE_OPENCODE_MATERIALIZE_DELAY_MS: '120' }),
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.report?.status).toBe('passed');
    expect(result.report?.positive.api.sessionMaterialized).toBe(true);
  }, 30000);

  it('blocks with a nonzero exit when the real host is missing or not v2', () => {
    const root = tempDir();
    const missing = join(root, 'missing-opencode');
    const missingSummary = join(root, 'missing-summary.md');
    const missingReport = join(root, 'missing-report.json');
    const missingResult = runGate({
      opencodeBin: missing,
      args: ['--report', missingReport],
      env: { GITHUB_STEP_SUMMARY: missingSummary },
    });

    expect(missingResult.status).toBe(2);
    expect(missingResult.report).toMatchObject({ status: 'blocked', blocked: true });
    expect(missingResult.report.blockedReason).toContain('OpenCode v2 executable not found');
    expect(missingResult.report.checks['E01-REQ-06'].status).toBe('blocked');
    expect(readFileSync(missingSummary, 'utf8')).toContain('- 状态：`blocked`');
    expect(JSON.parse(readFileSync(missingReport, 'utf8'))).toMatchObject({
      status: 'blocked',
      blocked: true,
      checks: { 'E01-REQ-06': { status: 'blocked' } },
    });

    const oldBin = makeFakeOpenCode(tempDir(), { FAKE_OPENCODE_VERSION: '1.9.9' });
    const oldResult = runGate({ opencodeBin: oldBin });
    expect(oldResult.status).toBe(2);
    expect(oldResult.report).toMatchObject({
      status: 'blocked',
      blocked: true,
      blockedReason: 'OpenCode v2 required, found 1.9.9',
    });

    const v3Bin = makeFakeOpenCode(tempDir(), { FAKE_OPENCODE_VERSION: '3.0.0' });
    const v3Result = runGate({ opencodeBin: v3Bin });
    expect(v3Result.status).toBe(2);
    expect(v3Result.report).toMatchObject({
      status: 'blocked',
      blocked: true,
      blockedReason: 'OpenCode v2 required, found 3.0.0',
    });
  }, 15000);

  it('blocks when the OpenCode v2 server cannot start', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), { FAKE_OPENCODE_SERVE_FAIL: '1' }),
    });
    expect(result.status).toBe(2);
    expect(result.report).toMatchObject({ status: 'blocked', blocked: true });
    expect(result.report.blockedReason).toContain('OpenCode v2 server failed to start');
    expect(result.report.checks['E01-REQ-06'].status).toBe('blocked');
  }, 15000);

  it('prints usage and exits zero for --help', () => {
    const result = runGate({ args: ['--help'] });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: node scripts/opencode-v2-regression.mjs');
    expect(result.stdout).toContain('Exit codes: 0 passed, 1 failed, 2 blocked');
  }, 10000);

  it.each([
    ['unknown argument', ['--unknown-flag']],
    ['missing report value', ['--report']],
  ])(
    'exits nonzero for invalid CLI arguments: %s',
    (_name, args) => {
      const result = runGate({ args });
      expect(result.status).toBe(1);
      expect(result.report).toMatchObject({ status: 'failed' });
      expect(result.report?.checks['E01-REQ-06'].status).toBe('failed');
    },
    10000,
  );
});

describe('OpenCode v2 plugin failure isolation', () => {
  it('resolves parseSkill paths absolutely even when given a relative path', () => {
    const absolute = join(SKILLS_ROOT, EXPECTED_SKILLS[0], 'SKILL.md');
    const parsed = parseSkill(relative(process.cwd(), absolute), EXPECTED_SKILLS[0]);
    expect(isAbsolute(parsed.path)).toBe(true);
    expect(parsed.path).toBe(absolute);
  });

  it('logs a malformed skill id and keeps registering the remaining skills', async () => {
    const root = tempDir();
    const pluginPath = copyPlugin(root);
    writeSkill(root, 'alpha', skillSource('alpha'));
    writeSkill(root, 'broken', '---\nname: broken\n---\n\nNo description.\n');
    writeSkill(root, 'beta', skillSource('beta'));
    const plugin = (await import(pathToFileURL(pluginPath).href)).default;
    const entries = [];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await plugin.setup({
        skill: {
          transform: async (callback) => {
            callback({ add: (entry) => entries.push(entry) });
          },
        },
      });
      expect(entries.map(({ id }) => id).sort()).toEqual(['alpha', 'beta']);
      for (const entry of entries) {
        expect(isAbsolute(entry.path)).toBe(true);
        expect(entry.description.length).toBeGreaterThan(0);
        expect(entry.content).not.toMatch(/^---/);
      }
      expect(error).toHaveBeenCalledOnce();
      const message = error.mock.calls[0].map(String).join(' ');
      expect(message).toContain('[bmad-gh] skipped skill broken:');
      expect(message).toContain('Missing description');
    } finally {
      error.mockRestore();
    }
  });

  it('logs a host-rejected skill id and continues registering other skills', async () => {
    const root = tempDir();
    const pluginPath = copyPlugin(root);
    writeSkill(root, 'alpha', skillSource('alpha'));
    writeSkill(root, 'beta', skillSource('beta'));
    const plugin = (await import(pathToFileURL(pluginPath).href)).default;
    const entries = [];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await plugin.setup({
        skill: {
          transform: async (callback) => {
            callback({
              add: (entry) => {
                if (entry.id === 'alpha') throw new Error('host rejected entry');
                entries.push(entry);
              },
            });
          },
        },
      });
      expect(entries.map(({ id }) => id)).toEqual(['beta']);
      expect(error).toHaveBeenCalledOnce();
      const message = error.mock.calls[0].map(String).join(' ');
      expect(message).toContain('[bmad-gh] skipped skill alpha:');
      expect(message).toContain('host rejected entry');
    } finally {
      error.mockRestore();
    }
  });

  it('isolates unreadable skill entries and sanitizes control characters', async () => {
    const root = tempDir();
    const pluginPath = copyPlugin(root);
    writeSkill(root, 'alpha', skillSource('alpha'));
    const badId = 'broken\n\u001b[31m';
    const badDir = join(root, 'skills', badId);
    mkdirSync(badDir, { recursive: true });
    symlinkSync('SKILL.md', join(badDir, 'SKILL.md'));
    writeSkill(root, 'beta', skillSource('beta'));
    const plugin = (await import(pathToFileURL(pluginPath).href)).default;
    const entries = [];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await plugin.setup({
        skill: {
          transform: async (callback) => {
            callback({ add: (entry) => entries.push(entry) });
          },
        },
      });
      expect(entries.map(({ id }) => id).sort()).toEqual(['alpha', 'beta']);
      expect(error).toHaveBeenCalledOnce();
      const message = error.mock.calls[0].map(String).join('\n');
      expect(message).toContain('[bmad-gh] skipped skill broken');
      expect(message).not.toContain('\u001b');
      expect(message.split('\n')).toHaveLength(1);
    } finally {
      error.mockRestore();
    }
  });
});

describe('OpenCode v2 CI gate configuration', () => {
  it('runs the real host regression and blocks merges on non-passing results', () => {
    const workflow = readFileSync(WORKFLOW, 'utf8');
    expect(workflow).toContain('push:');
    expect(workflow).toContain('pull_request:');
    expect(workflow.match(/branches:\s*\['\*\*'\]/g)).toHaveLength(2);
    expect(workflow).toMatch(/permissions:\n\s+contents: read/);
    expect(workflow).not.toMatch(/permissions:\n\s+(?:contents|issues|pull-requests): write/);
    expect(workflow).toMatch(
      /uses: actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+persist-credentials: false/,
    );
    expect(workflow).toMatch(
      /- name: Install OpenCode v2\.0\.32 host\n\s+id: install_opencode\n\s+continue-on-error: true/,
    );
    expect(workflow).toMatch(
      /OPENCODE_V2_VERSION:\s+\$\{\{\s*vars\.OPENCODE_V2_VERSION\s*\|\|\s*'2\.0\.32'\s*\}\}/,
    );
    expect(workflow).toMatch(/npm install --global "@opencode\/cli@\$\{OPENCODE_V2_VERSION\}"/);
    expect(workflow).toContain(
      'node scripts/host-compat-gate.mjs --report host-compat-report.json',
    );
    expect(workflow).not.toContain('skill list --json');
    expect(workflow).not.toContain('debug skills');
    expect(workflow).not.toContain('fake-opencode');
    expect(workflow).not.toContain('FAKE_OPENCODE');
    expect(workflow).not.toContain('OPENCODE_V2_SKILLS_ARGS');
    const uploadMarker = workflow.indexOf('name: Upload host compatibility gate report');
    expect(uploadMarker).toBeGreaterThan(-1);
    const uploadStep = workflow.slice(uploadMarker);
    expect(uploadStep).toContain('if: always()');
    expect(uploadStep).toContain('actions/upload-artifact@');
    expect(uploadStep).toContain('host-compat-report.json');

    const uses = [
      ...workflow.matchAll(/^\s*-?\s*uses:\s*([^@\s]+)@(\S+)(?:\s+#\s*(\S.*))?$/gm),
    ].map(([, action, ref, comment]) => ({ action, ref, comment }));
    expect(uses.length).toBeGreaterThan(0);
    for (const { action, ref, comment } of uses) {
      expect(ref, action).toMatch(/^[0-9a-f]{40}$/);
      expect(comment, action).toMatch(/^v\d/);
    }

    const start = workflow.indexOf('node scripts/host-compat-gate.mjs');
    const stepStart = workflow.lastIndexOf('\n      - ', start);
    const nextStep = workflow.indexOf('\n      - ', start);
    const gateStep = workflow.slice(stepStart, nextStep === -1 ? undefined : nextStep);
    expect(gateStep).not.toContain('continue-on-error');
    expect(gateStep).toMatch(
      /OPENCODE_INSTALL_OUTCOME:\s+\$\{\{\s*steps\.install_opencode\.outcome\s*\}\}/,
    );
  });

  it('wires the regression command and Biome coverage into package metadata', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['test:host-adapter']).toBe('node scripts/host-adapter-contract.mjs');
    expect(pkg.scripts['test:host-compat']).toBe('node scripts/host-compat-gate.mjs');
    expect(pkg.scripts['test:opencode-v2']).toBe('node scripts/opencode-v2-regression.mjs');
    const biome = JSON.parse(readFileSync(join(REPO_ROOT, 'biome.json'), 'utf8'));
    expect(biome.files.includes).toContain('host-adapter-contract.mjs');
    expect(biome.files.includes).toContain('scripts/**/*.mjs');
  });
});
