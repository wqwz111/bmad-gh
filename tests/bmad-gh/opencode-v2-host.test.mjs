import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseSkill } from '../../.opencode/plugins/bmad-gh.js';
import {
  discoverSkillIds,
  extractJson,
  normalizeManifest,
  parseOpenCodeVersion,
  parseProbeArgs,
  runOpenCodeV2Regression,
  stripFrontmatter,
} from '../../scripts/opencode-v2-regression.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO_ROOT, 'scripts/opencode-v2-regression.mjs');
const FIXTURE = join(REPO_ROOT, 'tests/fixtures/fake-opencode.mjs');
const WORKFLOW = join(REPO_ROOT, '.github/workflows/opencode-v2-regression.yml');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');
const BROKEN_SKILL_ID = 'a-broken-opencode-smoke';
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

function writeExecutable(path, content) {
  writeFileSync(path, content, { mode: 0o755 });
  chmodSync(path, 0o755);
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

function runGate({ opencodeBin, args = [], env = {} } = {}) {
  const childEnv = { ...process.env };
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith('FAKE_OPENCODE_')) delete childEnv[key];
  }
  for (const key of ['OPENCODE_BIN', 'OPENCODE_V2_SKILLS_ARGS', 'GITHUB_STEP_SUMMARY']) {
    delete childEnv[key];
  }
  Object.assign(childEnv, env);
  const cliArgs = opencodeBin ? ['--opencode', opencodeBin, ...args] : args;
  const result = spawnSync(process.execPath, [SCRIPT, ...cliArgs], {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
    env: childEnv,
    timeout: 30000,
  });
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  return { ...result, report };
}

function copyPlugin(root) {
  const target = join(root, '.opencode', 'plugins', 'bmad-gh.js');
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(REPO_ROOT, '.opencode', 'plugins', 'bmad-gh.js'), target);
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

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe('OpenCode v2 regression report helpers', () => {
  it('parses host versions and strips frontmatter without touching the body', () => {
    expect(parseOpenCodeVersion('opencode 2.3.4\n')).toEqual({
      major: 2,
      minor: 3,
      patch: 4,
      version: '2.3.4',
    });
    expect(parseOpenCodeVersion('v1.9.0')).toMatchObject({ major: 1, version: '1.9.0' });
    expect(parseOpenCodeVersion('unknown')).toBeNull();
    expect(stripFrontmatter('---\nname: demo\ndescription: Demo\n---\n\n# Body\n')).toBe(
      '\n# Body\n',
    );
    expect(stripFrontmatter('# Already plain\n')).toBe('# Already plain\n');
  });

  it('extracts outer JSON payloads from noisy command output', () => {
    const payload = 'npm notice\n{"version":1,"skills":[{"id":"alpha"}]}\n';
    expect(extractJson(payload)).toEqual({ version: 1, skills: [{ id: 'alpha' }] });
    expect(extractJson('no json here')).toBeUndefined();
  });

  it('normalizes list and object skill manifests', () => {
    expect(normalizeManifest([{ id: 'alpha' }])).toEqual([{ id: 'alpha' }]);
    expect(normalizeManifest({ skills: [{ id: 'alpha' }] })).toEqual([{ id: 'alpha' }]);
    expect(normalizeManifest({ data: { entries: [{ id: 'beta' }] } })).toEqual([{ id: 'beta' }]);
    expect(normalizeManifest({ skills: { alpha: { description: 'Alpha' } } })).toEqual([
      { id: 'alpha', description: 'Alpha' },
    ]);
    expect(normalizeManifest({ unrelated: true })).toBeNull();
  });

  it('parses probe args into candidate command lists', () => {
    expect(parseProbeArgs('["skill","list","--json"]')).toEqual([['skill', 'list', '--json']]);
    expect(parseProbeArgs('skill list --json')).toEqual([['skill', 'list', '--json']]);
    expect(parseProbeArgs('  ')).toBeNull();
    expect(() => parseProbeArgs('["skill", 1]')).toThrow(/JSON string array/);
    expect(() => parseProbeArgs('["skill",')).toThrow(/invalid probe args JSON/);
  });
});

describe('OpenCode v2 host regression gate', () => {
  it('registers every packaged skill with a complete payload and isolates the broken skill', () => {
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
      opencode: { version: '2.0.0' },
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
    expect(result.report.negative.registeredSkillIds).toEqual(EXPECTED_SKILLS);
    expect(result.report.negative.diagnostics).toContain(
      `[bmad-gh] skipped skill ${BROKEN_SKILL_ID}: Missing description`,
    );
    expect(existsSync(reportPath)).toBe(true);
    expect(JSON.parse(readFileSync(reportPath, 'utf-8'))).toEqual(result.report);
    const summary = readFileSync(summaryPath, 'utf-8');
    expect(summary).toContain('## OpenCode v2 宿主回归');
    expect(summary).toContain('- 状态：`passed`');
    expect(summary).toContain('- E01-REQ-06：`passed`');
  }, 30000);

  it('derives folded block-scalar expected payloads through parseSkill', () => {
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
          files: ['.opencode', 'skills'],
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

    const report = runOpenCodeV2Regression({
      repoRoot: repo,
      opencodeBin: makeFakeOpenCode(root),
    });

    expect(report.status).toBe('passed');
    expect(report.checks['E01-REQ-02'].status).toBe('passed');
  }, 30000);

  it('compares host payloads against source SKILL.md rather than the packed artifact', () => {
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
        files: ['.opencode', 'skills', 'drift.mjs'],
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

    const report = runOpenCodeV2Regression({
      repoRoot: repo,
      opencodeBin: makeFakeOpenCode(root),
    });

    expect(report.status).toBe('failed');
    expect(report.checks['E01-REQ-02']).toMatchObject({ status: 'failed' });
    expect(report.checks['E01-REQ-02'].detail).toContain(
      'drift-skill: content does not match frontmatter-stripped body',
    );
    expect(readFileSync(join(repo, 'skills', 'drift-skill', 'SKILL.md'), 'utf-8')).toContain(
      'Body for drift-skill.',
    );
  }, 30000);

  it.each([
    [
      'missing skill registration',
      { FAKE_OPENCODE_DROP_SKILL: 'bmad-gh-story-review' },
      'E01-REQ-01',
      'missing skills: bmad-gh-story-review',
    ],
    [
      'unexpected skill registration',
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
      'unsupported host manifest probe',
      { FAKE_OPENCODE_PROBE: 'unsupported' },
      'E01-REQ-01',
      'could not read OpenCode v2 skill manifest',
    ],
    [
      'failed plugin installation',
      { FAKE_OPENCODE_FAIL_INSTALL: '1' },
      'E01-REQ-01',
      'fake install failed',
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
  ])('fails with a nonzero exit on %s', (_name, exports, check, detail) => {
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
    expect(JSON.parse(readFileSync(reportPath, 'utf-8'))).toEqual(result.report);
  }, 30000);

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
  ])('fails E01-REQ-03 when the fake host %s', (_name, exports, detail) => {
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
    expect(JSON.parse(readFileSync(reportPath, 'utf-8'))).toEqual(result.report);
  }, 30000);

  it('ignores an earlier noisy JSON array when selecting the skill manifest', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), { FAKE_OPENCODE_NOISY_PROBE: '1' }),
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.report?.status).toBe('passed');
  }, 30000);

  it('prefers the later manifest over same-sized id-bearing noise', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), {
        FAKE_OPENCODE_NOISY_PROBE: 'manifest-sized',
      }),
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.report?.status).toBe('passed');
  }, 30000);

  it('recovers plugin installation through the fallback spec syntaxes', () => {
    const result = runGate({
      opencodeBin: makeFakeOpenCode(tempDir(), { FAKE_OPENCODE_FAIL_FILE_PREFIX: '1' }),
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.report?.status).toBe('passed');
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
    expect(readFileSync(missingSummary, 'utf-8')).toContain('- 状态：`blocked`');
    expect(JSON.parse(readFileSync(missingReport, 'utf-8'))).toMatchObject({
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

  it('accepts a single probe command override from --probe-args and the environment', () => {
    const viaCli = runGate({
      opencodeBin: makeFakeOpenCode(tempDir()),
      args: ['--probe-args', '["skill","list","--json"]'],
    });
    expect(viaCli.status, viaCli.stderr).toBe(0);
    expect(viaCli.report?.status).toBe('passed');

    const viaEnv = runGate({
      opencodeBin: makeFakeOpenCode(tempDir()),
      env: { OPENCODE_V2_SKILLS_ARGS: 'skill list --json' },
    });
    expect(viaEnv.status, viaEnv.stderr).toBe(0);
    expect(viaEnv.report?.status).toBe('passed');
  }, 30000);

  it('prints usage and exits zero for --help', () => {
    const result = runGate({ args: ['--help'] });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: node scripts/opencode-v2-regression.mjs');
    expect(result.stdout).toContain('Exit codes: 0 passed, 1 failed, 2 blocked');
  }, 10000);

  it.each([
    ['unknown argument', ['--unknown-flag']],
    ['missing report value', ['--report']],
  ])('exits nonzero for invalid CLI arguments: %s', (_name, args) => {
    const result = runGate({ args });
    expect(result.status).toBe(1);
    expect(result.report).toMatchObject({ status: 'failed' });
    expect(result.report?.checks['E01-REQ-06'].status).toBe('failed');
  }, 10000);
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
    writeSkill(root, 'beta', skillSource('beta'));
    writeSkill(root, 'broken', '---\nname: broken\n---\n\n# Broken\n');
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
      expect(message).toContain(`[bmad-gh] skipped skill broken:`);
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
      expect(message).toContain(`[bmad-gh] skipped skill alpha:`);
      expect(message).toContain('host rejected entry');
    } finally {
      error.mockRestore();
    }
  });
});

describe('OpenCode v2 CI gate configuration', () => {
  it('runs the real host regression and blocks merges on non-passing results', () => {
    const workflow = readFileSync(WORKFLOW, 'utf-8');
    expect(workflow).toContain('push:');
    expect(workflow).toContain('pull_request:');
    expect(workflow.match(/branches:\s*\['\*\*'\]/g)).toHaveLength(2);
    expect(workflow).toMatch(/permissions:\n\s+contents: read/);
    expect(workflow).not.toMatch(/permissions:\n\s+(?:contents|issues|pull-requests): write/);
    expect(workflow).toContain('npm install --global "@opencode/cli@');
    expect(workflow).toContain(
      'node scripts/opencode-v2-regression.mjs --report opencode-v2-report.json',
    );
    expect(workflow).not.toContain('fake-opencode');
    expect(workflow).not.toContain('FAKE_OPENCODE');
    const uploadMarker = workflow.indexOf('name: Upload OpenCode v2 regression report');
    expect(uploadMarker).toBeGreaterThan(-1);
    const uploadStep = workflow.slice(uploadMarker);
    expect(uploadStep).toContain('if: always()');
    expect(uploadStep).toContain('actions/upload-artifact@');

    const uses = [
      ...workflow.matchAll(/^\s*-?\s*uses:\s*([^@\s]+)@(\S+)(?:\s+#\s*(\S.*))?$/gm),
    ].map(([, action, ref, comment]) => ({ action, ref, comment }));
    expect(uses.length).toBeGreaterThan(0);
    for (const { action, ref, comment } of uses) {
      expect(ref, action).toMatch(/^[0-9a-f]{40}$/);
      expect(comment, action).toMatch(/^v\d/);
    }

    const start = workflow.indexOf('node scripts/opencode-v2-regression.mjs');
    const stepStart = workflow.lastIndexOf('\n      - ', start);
    const nextStep = workflow.indexOf('\n      - ', start);
    const gateStep = workflow.slice(stepStart, nextStep === -1 ? undefined : nextStep);
    expect(gateStep).not.toContain('continue-on-error');
  });

  it('wires the regression command and Biome coverage into package metadata', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf-8'));
    expect(pkg.scripts['test:opencode-v2']).toBe('node scripts/opencode-v2-regression.mjs');
    const biome = JSON.parse(readFileSync(join(REPO_ROOT, 'biome.json'), 'utf-8'));
    expect(biome.files.includes).toContain('scripts/**/*.mjs');
  });
});
