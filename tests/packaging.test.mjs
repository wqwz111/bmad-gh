import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import plugin, { loadSkills, parseSkill } from '../.opencode/plugins/bmad-gh.js';
import rootPlugin from '../index.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');
const RECORD = 'bmod-bmad-gh';
const EXPECTED_SKILLS = [
  'bmod-bmad-gh',
  'bmad-gh-autopilot',
  'bmad-gh-feedback-intake',
  'bmad-gh-github-ops',
  'bmad-gh-story-build',
  'bmad-gh-story-context',
  'bmad-gh-story-init',
  'bmad-gh-story-open-pr',
  'bmad-gh-story-pr-check',
  'bmad-gh-story-review',
  'bmad-gh-story-setup-ci',
  'bmad-gh-story-setup-autopilot',
  'bmad-gh-story-sync-content',
  'bmad-gh-story-sync',
];
const LEGACY_HOST = ['cl', 'aude'].join('');
const LEGACY_MARKET = ['.', 'cl', 'aude-plugin'].join('');
const LEGACY_PLUGIN_ROOT = ['CL', 'AUDE_', 'PLUGIN_ROOT'].join('');
const LEGACY_SLASH_RE =
  /(?:^|[\s`"'(])\/story-(?:init|build|open-pr|review|sync|setup-ci|context)\b/m;
const ORIGINAL_PROJECT = ['bmad', 'github'].join('-');
const REFERENCE_OWNER = ['choucri', 'fahed'].join('');
const REFERENCE_URL = `https://github.com/${REFERENCE_OWNER}/agent-plugins`;
const PLUGIN_REPO_PLACEHOLDER = ['OWNER', 'bmad-gh'].join('/');

function readText(path) {
  return readFileSync(path, 'utf-8');
}

function wcLineCount(text) {
  return (text.match(/\n/g) ?? []).length;
}

function readJson(path) {
  return JSON.parse(readText(path));
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true })
    .map((rel) => join(dir, rel))
    .filter((path) => statSync(path).isFile());
}

function repositoryDocumentationFiles() {
  const outputRoot = join(REPO_ROOT, '_bmad-output');
  const initiativeDocs = existsSync(outputRoot)
    ? readdirSync(outputRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('initiative-'))
        .flatMap((entry) =>
          filesUnder(join(outputRoot, entry.name)).filter((file) => file.endsWith('.md')),
        )
    : [];
  return [
    join(REPO_ROOT, 'README.md'),
    join(REPO_ROOT, 'AGENTS.md'),
    join(REPO_ROOT, 'CONTRIBUTING.md'),
    ...filesUnder(join(REPO_ROOT, 'docs')).filter((file) => file.endsWith('.md')),
    ...filesUnder(join(REPO_ROOT, 'skills')).filter((file) => file.endsWith('.md')),
    ...initiativeDocs,
  ];
}

function githubHeadingAnchors(content) {
  const anchors = new Set();
  const seen = new Map();
  const lines = content.split(/\r?\n/);
  let cursor = 0;
  if (lines[0] === '---') {
    const frontmatterEnd = lines.indexOf('---', 1);
    if (frontmatterEnd > 0) cursor = frontmatterEnd + 1;
  }
  let fence = null;
  for (const line of lines.slice(cursor)) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) fence = { character: marker[0], length: marker.length };
      else if (marker[0] === fence.character && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = line.match(/^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (!heading) continue;
    const base = heading[1]
      .replace(/<[^>]*>/g, '')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/`/g, '')
      .replace(/[*~]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replace(/ /g, '-');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

function productionFiles() {
  const excludedRoots = new Set([
    '.git',
    'node_modules',
    '_bmad',
    '_bmad-output',
    'tests',
    'LICENSE',
    'package-lock.json',
  ]);
  return readdirSync(REPO_ROOT, { recursive: true })
    .map((rel) => join(REPO_ROOT, rel))
    .filter((path) => statSync(path).isFile())
    .filter((path) => !excludedRoots.has(relative(REPO_ROOT, path).split(/[\\/]/)[0]));
}

function tomlTable(content, table) {
  const parts = content.split(/^\[/m);
  return table === '' ? parts[0] : (parts.find((part) => part.startsWith(`${table}]`)) ?? '');
}

function tomlString(content, table, key) {
  return tomlTable(content, table).match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];
}

function parseTomlSource(source) {
  const script = 'import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))';
  const result = spawnSync('python3', ['-c', script], {
    input: source,
    encoding: 'utf-8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'tomllib rejected input');
  return JSON.parse(result.stdout);
}

function fakeEditor(seed = []) {
  const entries = new Map(seed.map((entry) => [entry.id, entry]));
  return {
    entries,
    list: () => [...entries.values()],
    get: (id) => entries.get(id),
    add: (entry) => entries.set(entry.id, entry),
  };
}

describe('Codex plugin packaging', () => {
  const pluginJson = readJson(join(REPO_ROOT, '.codex-plugin/plugin.json'));
  const marketplace = readJson(join(REPO_ROOT, '.agents/plugins/marketplace.json'));
  const pkg = readJson(join(REPO_ROOT, 'package.json'));
  const lock = readJson(join(REPO_ROOT, 'package-lock.json'));
  const bmod = readText(join(SKILLS_ROOT, RECORD, 'bmod.toml'));

  it('declares the Codex compatibility manifest and complete interface metadata', () => {
    expect(pluginJson.name).toBe('bmad-gh');
    expect(pluginJson.version).toBe('0.3.0');
    expect(pluginJson.skills).toBe('./skills/');
    expect(pluginJson.description).toMatch(/BMad v7/i);
    expect(pluginJson.homepage).toBe('https://github.com/wqwz111/bmad-gh');
    expect(pluginJson.repository).toBe('https://github.com/wqwz111/bmad-gh');
    expect(pluginJson.license).toBe('MIT');
    for (const keyword of ['bmad', 'github', 'codex', 'opencode', 'worktrees']) {
      expect(pluginJson.keywords).toContain(keyword);
    }

    const { interface: ui } = pluginJson;
    expect(ui.displayName).toBe('bmad-gh');
    expect(ui.shortDescription.length).toBeGreaterThan(0);
    expect(ui.shortDescription.length).toBeLessThanOrEqual(30);
    expect(ui.longDescription.length).toBeGreaterThan(0);
    expect(ui.longDescription.length).toBeLessThanOrEqual(4000);
    expect(ui.developerName.length).toBeGreaterThan(0);
    expect(ui.category).toBe('Developer Tools');
    expect(ui.capabilities.length).toBeGreaterThan(0);
    expect(ui.websiteURL).toBe('https://github.com/wqwz111/bmad-gh');
    const prompts = Array.isArray(ui.defaultPrompt) ? ui.defaultPrompt : [ui.defaultPrompt];
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.length).toBeLessThanOrEqual(3);
    for (const prompt of prompts) {
      expect(prompt.length).toBeGreaterThan(0);
      expect(prompt.length).toBeLessThanOrEqual(128);
    }
  });

  it('registers the root plugin in the bmad-gh local marketplace', () => {
    expect(marketplace.name).toBe('bmad-gh');
    expect(marketplace.interface.displayName.length).toBeGreaterThan(0);
    expect(marketplace.plugins).toHaveLength(1);
    const [entry] = marketplace.plugins;
    expect(entry.name).toBe('bmad-gh');
    expect(entry.version).toBe('0.3.0');
    expect(entry.source).toEqual({ source: 'local', path: './' });
    expect(entry.policy).toEqual({
      installation: 'AVAILABLE',
      authentication: 'ON_INSTALL',
    });
    expect(entry.category).toBe('Developer Tools');
  });

  it('keeps names and versions aligned across Codex, npm and BMad manifests', () => {
    const manifestEntry = marketplace.plugins[0];
    expect(pluginJson.name).toBe('bmad-gh');
    expect(marketplace.name).toBe('bmad-gh');
    expect(manifestEntry.name).toBe('bmad-gh');
    expect(pkg.name).toBe('bmad-gh');
    expect(tomlString(bmod, 'bmod', 'code')).toBe('bmad-gh');
    expect(pluginJson.version).toBe('0.3.0');
    expect(manifestEntry.version).toBe('0.3.0');
    expect(pkg.version).toBe('0.3.0');
    expect(lock.version).toBe('0.3.0');
    expect(lock.packages[''].version).toBe('0.3.0');
    expect(tomlString(bmod, 'bmod', 'version')).toBe('0.3.0');
  });
});

describe('OpenCode package packaging', () => {
  const pkg = readJson(join(REPO_ROOT, 'package.json'));
  const lock = readJson(join(REPO_ROOT, 'package-lock.json'));
  const skillsDir = join(REPO_ROOT, 'skills');

  it('exposes the plugin through package main and exports with the expected metadata', () => {
    expect(pkg.name).toBe('bmad-gh');
    expect(pkg.version).toBe('0.3.0');
    expect(pkg.type).toBe('module');
    expect(pkg.main).toBe('./.opencode/plugins/bmad-gh.js');
    expect(pkg.exports).toEqual({ '.': './.opencode/plugins/bmad-gh.js' });
    expect(pkg.homepage).toBe('https://github.com/wqwz111/bmad-gh#readme');
    expect(pkg.license).toBe('MIT');
    expect(pkg.repository).toEqual({
      type: 'git',
      url: 'git+https://github.com/wqwz111/bmad-gh.git',
    });
    expect(pkg.engines.node).toBe('>=22.0.0');
    expect(pkg.engines.opencode).toBe('>=2.0.0');
    expect(lock.packages[''].engines.opencode).toBe('>=2.0.0');
    expect(pkg.keywords).toEqual(
      expect.arrayContaining(['bmad', 'codex', 'opencode', 'github', 'worktrees']),
    );
    expect(pkg.files).toEqual(
      expect.arrayContaining([
        '.agents',
        '.codex-plugin',
        '.opencode',
        'host-adapter-contract.mjs',
        'skills',
        'index.js',
      ]),
    );
    expect(pkg.scripts.check).toBeTruthy();
    expect(pkg.scripts.test).toBeTruthy();
    expect(rootPlugin).toBe(plugin);
  });

  it('registers every bundled skill through the OpenCode 2 setup transform', async () => {
    const editor = fakeEditor();
    expect(Object.keys(plugin).sort()).toEqual(['id', 'setup']);
    expect(plugin.id).toBe('bmad-gh');
    expect(typeof plugin.setup).toBe('function');
    await plugin.setup({
      skill: { transform: async (callback) => callback(editor) },
    });

    expect(
      editor
        .list()
        .map((entry) => entry.id)
        .sort(),
    ).toEqual([...EXPECTED_SKILLS].sort());
    for (const id of EXPECTED_SKILLS) {
      const entry = editor.get(id);
      expect(entry, id).toBeTruthy();
      expect(entry.id).toBe(id);
      expect(entry.name).toBe(id);
      expect(entry.path).toBe(join(skillsDir, id, 'SKILL.md'));
      expect(entry.description.length).toBeGreaterThan(0);
      expect(entry.content).not.toMatch(/^---/);
      expect(entry.content.trim().length).toBeGreaterThan(0);
      if (id !== RECORD) expect(entry.content).toMatch(/# /);
    }
    expect(editor.get('bmad-gh-story-init').description).toContain("BMad's");
    expect(editor.get(RECORD).description).toBe('Required bmod metadata. Never invoke this skill.');
  });

  it('waits for an asynchronous OpenCode 2 transform before setup resolves', async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const editor = fakeEditor();
    let setupResolved = false;
    const setup = plugin
      .setup({
        skill: {
          transform: async (callback) => {
            await gate;
            callback(editor);
          },
        },
      })
      .then(() => {
        setupResolved = true;
      });

    await Promise.resolve();
    expect(setupResolved).toBe(false);
    expect(editor.list()).toEqual([]);

    release();
    await setup;
    expect(setupResolved).toBe(true);
    expect(
      editor
        .list()
        .map(({ id }) => id)
        .sort(),
    ).toEqual([...EXPECTED_SKILLS].sort());
  });

  it('resolves every bundled skill when imported from another working directory', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'bmad-gh-cwd-'));
    try {
      const pluginUrl = pathToFileURL(join(REPO_ROOT, '.opencode/plugins/bmad-gh.js')).href;
      const source = `
        import plugin from ${JSON.stringify(pluginUrl)};
        const entries = [];
        const editor = { add(entry) { entries.push({ id: entry.id, path: entry.path }); } };
        await plugin.setup({ skill: { transform: async (callback) => callback(editor) } });
        process.stdout.write(JSON.stringify(entries));
      `;
      const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
        cwd,
        encoding: 'utf-8',
      });
      expect(result.status, result.stderr).toBe(0);
      const entries = JSON.parse(result.stdout);
      expect(entries.map(({ id }) => id).sort()).toEqual([...EXPECTED_SKILLS].sort());
      for (const entry of entries) {
        expect(entry.path).toBe(join(skillsDir, entry.id, 'SKILL.md'));
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('parses single-quoted and double-quoted escaped YAML descriptions', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-gh-yaml-'));
    try {
      const single = join(root, 'single');
      const double = join(root, 'double');
      mkdirSync(single);
      mkdirSync(double);
      writeFileSync(
        join(single, 'SKILL.md'),
        [
          '---',
          'name: single',
          "description: 'Use when O''Brien asks: \"help\"'",
          '---',
          '',
          '# Single',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(double, 'SKILL.md'),
        [
          '---',
          'name: double',
          'description: "Use when \\"quoted\\" and a\\nsecond line\\twith \\u0062mad"',
          '---',
          '',
          '# Double',
          '',
        ].join('\n'),
      );

      const loaded = loadSkills(root);
      expect(loaded.map(({ id }) => id)).toEqual(['double', 'single']);
      expect(loaded.find(({ id }) => id === 'single').description).toBe(
        'Use when O\'Brien asks: "help"',
      );
      expect(loaded.find(({ id }) => id === 'double').description).toBe(
        'Use when "quoted" and a\nsecond line\twith bmad',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('parses block scalars, inline comments, BOMs and body delimiter lines', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-gh-yaml-more-'));
    try {
      const write = (id, lines) => {
        mkdirSync(join(root, id));
        writeFileSync(join(root, id, 'SKILL.md'), lines.join('\n'));
      };
      write('folded', [
        '---',
        'name: folded',
        'description: >-',
        '  Use when the user',
        '  needs folded text.',
        '---',
        '',
        '# Folded',
        '',
        '---',
        '',
        'Body after a delimiter.',
      ]);
      write('literal', [
        '---',
        'name: literal',
        'description: |',
        '  Use when lines',
        '  stay separate.',
        '---',
        '',
        '# Literal',
      ]);
      write('paragraph', [
        '---',
        'name: paragraph',
        'description: >-',
        '  First paragraph.',
        '',
        '  Second paragraph.',
        '---',
        '',
        '# Paragraph',
      ]);
      write('indented', [
        '---',
        'name: indented',
        'description: >-',
        '  First line.',
        '    indented line.',
        '  Last line.',
        '---',
        '',
        '# Indented',
      ]);
      write('comment', [
        '---',
        'name: comment',
        "description: 'Use when #1 works' # trailing comment",
        '---',
        '',
        '# Comment',
      ]);
      write('bom', [
        '\uFEFF---',
        'name: bom',
        'description: "Use when \\"quoted\\" # kept" # trailing comment',
        '---',
        '',
        '# BOM',
      ]);

      const loaded = loadSkills(root);
      expect(loaded.map(({ id }) => id)).toEqual([
        'bom',
        'comment',
        'folded',
        'indented',
        'literal',
        'paragraph',
      ]);
      expect(loaded.find(({ id }) => id === 'folded').description).toBe(
        'Use when the user needs folded text.',
      );
      expect(loaded.find(({ id }) => id === 'folded').content).toContain('\n---\n');
      expect(loaded.find(({ id }) => id === 'literal').description).toBe(
        'Use when lines\nstay separate.\n',
      );
      expect(loaded.find(({ id }) => id === 'paragraph').description).toBe(
        'First paragraph.\nSecond paragraph.',
      );
      expect(loaded.find(({ id }) => id === 'indented').description).toBe(
        'First line.\n  indented line.\nLast line.',
      );
      expect(loaded.find(({ id }) => id === 'comment').description).toBe('Use when #1 works');
      expect(loaded.find(({ id }) => id === 'bom').description).toBe('Use when "quoted" # kept');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects malformed frontmatter and missing descriptions', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-gh-yaml-bad-'));
    try {
      mkdirSync(join(root, 'no-frontmatter'));
      writeFileSync(join(root, 'no-frontmatter', 'SKILL.md'), '# No frontmatter\n');
      mkdirSync(join(root, 'no-description'));
      writeFileSync(
        join(root, 'no-description', 'SKILL.md'),
        '---\nname: no-description\n---\n\n# Body\n',
      );
      mkdirSync(join(root, 'unterminated'));
      writeFileSync(
        join(root, 'unterminated', 'SKILL.md'),
        "---\nname: unterminated\ndescription: 'missing quote\n---\n\n# Body\n",
      );

      expect(() => parseSkill(join(root, 'no-frontmatter', 'SKILL.md'), 'no-frontmatter')).toThrow(
        /frontmatter/i,
      );
      expect(() => parseSkill(join(root, 'no-description', 'SKILL.md'), 'no-description')).toThrow(
        /description/i,
      );
      expect(() => parseSkill(join(root, 'unterminated', 'SKILL.md'), 'unterminated')).toThrow(
        /unterminated/i,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps registering other skills when one skill is rejected by the host', async () => {
    const editor = fakeEditor();
    const add = editor.add;
    editor.add = (entry) => {
      if (entry.id === 'bmad-gh-story-review') throw new Error('rejected');
      add(entry);
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await plugin.setup({ skill: { transform: async (callback) => callback(editor) } });
      expect(editor.entries.size).toBe(EXPECTED_SKILLS.length - 1);
      expect(editor.get('bmad-gh-story-review')).toBeUndefined();
      expect(editor.get('bmad-gh-story-build')).toBeTruthy();
      expect(error).toHaveBeenCalledOnce();
    } finally {
      error.mockRestore();
    }
  });

  it('ships every skill and plugin manifest in the npm package', () => {
    const result = spawnSync('npm', ['pack', '--dry-run', '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    expect(result.status, result.stderr).toBe(0);
    const parsed = JSON.parse(result.stdout);
    const { files } = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    const packaged = new Set(files.map((file) => file.path));

    for (const id of EXPECTED_SKILLS) {
      expect(packaged.has(`skills/${id}/SKILL.md`), id).toBe(true);
      expect(packaged.has(`skills/${id}/bmod.toml`), id).toBe(true);
    }
    expect(packaged.has('.codex-plugin/plugin.json')).toBe(true);
    expect(packaged.has('.agents/plugins/marketplace.json')).toBe(true);
    expect(packaged.has('.opencode/plugins/bmad-gh.js')).toBe(true);
    expect(packaged.has('host-adapter-contract.mjs')).toBe(true);
    expect(packaged.has('index.js')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-sync/scripts/sync-github-status.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-sync/assets/bmad-story-sync.yml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-github-ops/scripts/github-core.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-github-ops/scripts/github-ops.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs')).toBe(
      true,
    );
    expect(packaged.has('skills/bmad-gh-story-pr-check/scripts/pr-check.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-build/scripts/story-handoff.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/scripts/autopilot.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/assets/gh-intake.toml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/scripts/intake-core.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/scripts/intake-reducer.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/scripts/intake-migrate.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/scripts/triage-pipeline.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/references/autonomy-model.md')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs')).toBe(
      true,
    );
    expect(packaged.has('skills/bmad-gh-story-context/references/bmad-scenarios.md')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-context/references/rules-template.toml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs')).toBe(true);
    expect(packaged.has('skills/bmod-bmad-gh/help/routing.toml')).toBe(true);
    expect(packaged.has('package.json')).toBe(true);
    expect(packaged.has('README.md')).toBe(true);
    expect(packaged.has('LICENSE')).toBe(true);
    expect(packaged.has('tests/fixtures/reference-host-adapter.mjs')).toBe(false);
    for (const file of packaged) {
      expect(file).not.toMatch(/^(tests|_bmad|_bmad-output|\.github)\//);
      expect(file).not.toContain('reference-host-adapter');
      if (file.endsWith('/SKILL.md')) {
        expect(file).toMatch(/^skills\/[^/]+\/SKILL\.md$/);
      }
    }
  });

  it('keeps the reference host adapter test-only and driven by the public contract', () => {
    const fixture = join(REPO_ROOT, 'tests/fixtures/reference-host-adapter.mjs');
    expect(existsSync(fixture)).toBe(true);
    const source = readText(fixture);
    expect(source).toContain("from '../../host-adapter-contract.mjs'");
    expect(source).toContain('registerSkills');
    expect(source).not.toMatch(/SKILL\.md|readFileSync|copyFile|cpSync/);
    expect(pkg.files).not.toContain('tests');
  });
});

describe('repository hygiene and host boundaries', () => {
  it('contains no legacy host plugin markers or invocation syntax', () => {
    expect(existsSync(join(REPO_ROOT, LEGACY_MARKET))).toBe(false);
    for (const file of productionFiles()) {
      const content = readText(file);
      const rel = relative(REPO_ROOT, file);
      expect(content.toLowerCase(), rel).not.toContain(LEGACY_HOST);
      expect(content, rel).not.toContain(LEGACY_MARKET);
      expect(content, rel).not.toContain(LEGACY_PLUGIN_ROOT);
      expect(content, rel).not.toMatch(LEGACY_SLASH_RE);
    }
  });

  it('keeps the original project reference confined to README and LICENSE', () => {
    const readmePath = join(REPO_ROOT, 'README.md');
    const readme = readText(readmePath);
    expect(readme.match(/^## .+$/gm)?.at(-1)).toBe('## 参考工程');
    expect(readme.split(REFERENCE_URL)).toHaveLength(2);
    const referenceSection = readme.split('## 参考工程')[1] ?? '';
    expect(referenceSection).toContain(REFERENCE_URL);
    const beforeReference = readme.split('## 参考工程')[0];
    expect(beforeReference).not.toContain(ORIGINAL_PROJECT);
    expect(beforeReference).not.toContain(REFERENCE_OWNER);

    for (const file of productionFiles()) {
      const rel = relative(REPO_ROOT, file);
      if (file === readmePath) continue;
      const content = readText(file);
      expect(content, rel).not.toContain(ORIGINAL_PROJECT);
      expect(content, rel).not.toContain(REFERENCE_OWNER);
    }
  });

  it('contains no stale 1.0.0 version references outside dependencies', () => {
    for (const file of productionFiles()) {
      expect(readText(file), relative(REPO_ROOT, file)).not.toContain('1.0.0');
    }
  });

  it('uses the canonical repository owner for every plugin self-reference', () => {
    const readme = readText(join(REPO_ROOT, 'README.md'));
    expect(readme).not.toMatch(/\bOWNER\b/);
    for (const file of productionFiles()) {
      expect(readText(file), relative(REPO_ROOT, file)).not.toContain(PLUGIN_REPO_PLACEHOLDER);
    }
  });

  it('preserves generic OWNER/REPO examples for arbitrary target repositories', () => {
    const examples = [
      ['docs/reference/configuration.md', '`Closes <owner>/<repo>#N`'],
      ['skills/bmad-gh-story-context/SKILL.md', '(`OWNER/REPO`)'],
      ['skills/bmad-gh-story-init/SKILL.md', '`OWNER/REPO`'],
      ['skills/bmad-gh-story-sync/scripts/sync-github-status.mjs', '[HOST/]OWNER/REPO'],
    ];
    for (const [path, token] of examples) {
      expect(readText(join(REPO_ROOT, path)), path).toContain(token);
    }
  });

  it('states BMad v7-only support and makes no BMad v6 compatibility claim', () => {
    const readme = readText(join(REPO_ROOT, 'README.md'));
    expect(readme).toMatch(/仅支持\s*\*{0,2}BMAD\s*v7/i);
    expect(readme).toMatch(/不支持\s*\*{0,2}BMAD\s*v6/i);

    const positiveSupport = /\b(?:supports?|supporting|requires?)\s+(?:BMad|BMAD)\s+v6\b/i;
    const positiveCompat = /(?<!not )\bcompatible with\s+(?:BMad|BMAD)\s+v6\b/i;
    const oldRelease = /(?:BMad|BMAD) v6\.12|2\.x on (?:BMad|BMAD) v6/i;
    for (const file of productionFiles()) {
      const content = readText(file);
      const rel = relative(REPO_ROOT, file);
      expect(content, rel).not.toMatch(positiveSupport);
      expect(content, rel).not.toMatch(positiveCompat);
      expect(content, rel).not.toMatch(oldRelease);
    }
  });

  it('keeps every skill file unique across skills', () => {
    const owners = new Map();
    for (const id of EXPECTED_SKILLS) {
      for (const file of filesUnder(join(SKILLS_ROOT, id))) {
        const content = readText(file);
        const other = owners.get(content);
        expect(other, relative(REPO_ROOT, file)).toBeUndefined();
        owners.set(content, file);
      }
    }
  });

  it('documents installation, invocation, configuration, labels and development', () => {
    const readme = readText(join(REPO_ROOT, 'README.md'));
    const gettingStarted = readText(join(REPO_ROOT, 'docs/guides/getting-started.md'));
    const development = readText(join(REPO_ROOT, 'docs/development/development.md'));
    const configuration = readText(join(REPO_ROOT, 'docs/reference/configuration.md'));
    const autopilot = readText(join(REPO_ROOT, 'docs/reference/autopilot.md'));

    for (const token of [
      '## 快速开始',
      '### 首个验证命令',
      '## 调用方式',
      '## 13 个 skill 一览',
      '## 工作流程',
      '## 文档导航',
      '(docs/README.md)',
      '(docs/guides/getting-started.md)',
      '(docs/guides/ticket-tree.md)',
      '(docs/reference/autopilot.md)',
      '(docs/reference/configuration.md)',
      'story/<ticket_key>',
      'bmad-gh-story-init',
      'bmad-gh-story-build',
      'bmad-gh-story-open-pr',
      'bmad-gh-story-review',
      'bmad-gh-story-pr-check',
      'bmad-gh-story-sync-content',
      'bmad-gh-story-sync',
      'bmad-gh-github-ops',
      'bmad-gh-story-setup-ci',
      'bmad-gh-story-context',
      'bmad-gh-autopilot',
      'bmad-gh-feedback-intake',
      'bmad-gh-story-setup-autopilot',
      '默认启用',
      'enabled = false',
      '## 许可证',
      '## 参考工程',
      REFERENCE_URL,
    ]) {
      expect(readme, token).toContain(token);
    }
    for (const token of [
      '## 前置条件',
      '## 安装方式',
      '## 首个验证命令',
      '## 故障排查与边界',
      'codex plugin marketplace add wqwz111/bmad-gh',
      'codex plugin add bmad-gh@bmad-gh',
      'opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"',
      "npx skills add wqwz111/bmad-gh/skills --skill '*'",
      '### 从本地检出安装',
      'npx skills add "$OLDPWD/skills" --skill \'*\'',
      'bmad setup bmad-gh',
      'codex plugin list',
      'npm ci',
      'npm test',
      'gh` CLI](https://cli.github.com/) **2.94+**',
      'Node.js](https://nodejs.org/) v22+',
      '[`uv`](https://docs.astral.sh/uv/)',
      'BMAD v7.2.1+',
      '13 个成员 skill',
      '`package.json` 的 `main`/`exports`',
      'OpenCode 仅支持 v2',
      'BMAD 仅支持 v7',
      'Story Sync CI 需要 `contents: write`、`issues: write` 与 `pull-requests: read`',
      'Intake/Autopilot workflow 顶层权限为 `{}`',
    ]) {
      expect(gettingStarted, token).toContain(token);
    }
    for (const movedHeading of [
      '## 前置条件',
      '## 安装方式',
      '### Codex CLI',
      '### OpenCode v2',
      '### 作为 BMAD v7 模块安装',
      '### 默认集成：BMAD Autopilot',
      '## GitHub 布局',
      '### 标签',
      '## 状态生命周期',
      '## 并行 worktree 开发',
      '## 故障排查与边界',
      '## BMAD Autopilot',
      '## 配置',
      '### DeepSeek 峰谷时段规则',
      '### observe / assist / auto 差异',
      '### 支持的全部场景',
      '### 人工命令与权限',
      '### Sofia GitHub Issues store',
      '### 同步脚本参数',
    ]) {
      expect(readme, movedHeading).not.toContain(movedHeading);
    }
    for (const token of [
      '## 一仓一策',
      '## DeepSeek 峰谷时段规则',
      '## observe / assist / auto 差异',
      '## 支持的全部场景',
      '## 人工命令与权限',
      '## 安全边界',
      '## Autopilot 测试与排障',
      '/bmad status',
      '/bmad accept',
      '/bmad accept-feedback',
      'gh-intake.toml',
      'bmad-gh-autopilot.yml',
      'DEEPSEEK_API_KEY',
      'execution_timeout_minutes',
      'implement_timeout_minutes',
      'review_timeout_minutes',
      'autopilot-recovery/',
      'finished_at',
      'succeeded_at',
      'review=medium',
      'thorough',
      'deepseek-flash',
      'auto_merge',
      '[external_feedback]',
      'feedback:new',
      'feedback-core.mjs',
      'feedback-acceptance.mjs',
      'fail-closed',
    ]) {
      expect(autopilot, token).toContain(token);
    }
    for (const token of [
      '## 工作树目录',
      '## Sofia GitHub Issues store',
      '## 同步脚本参数',
      'modules.bmad-gh.worktree_root',
      'ticketing-store-config.toml',
      '--dry-run',
      '--issue',
      '--event-repo',
      '--accept-closed',
      '--adopt-v2',
      '`--adopt-v2 <path> --dry-run`',
      '与 `--issue` 同用时',
      '`Closes <owner>/<repo>#N`',
      'external_feedback',
      'max_body_chars',
      'max_comments',
      'max_per_run',
      'max_per_author_open',
      '[intake.external_feedback.acceptance]',
      '.github/ISSUE_TEMPLATE/',
    ]) {
      expect(configuration, token).toContain(token);
    }
    const opencodeInstall =
      'opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"';
    expect(readme.match(/^opencode plugin .+$/gm)).toEqual([opencodeInstall]);
    expect(gettingStarted.match(/^opencode plugin .+$/gm)).toEqual([opencodeInstall]);
    expect(development.match(/^opencode plugin .+$/gm)).toBeNull();
    const skillInstall = "npx skills add wqwz111/bmad-gh/skills --skill '*'";
    expect(readme).toContain(skillInstall);
    expect(gettingStarted).toContain(skillInstall);
    expect(development).not.toContain(skillInstall);
    for (const token of [
      'validate_manifests.py',
      'validate_skills.py',
      'npm run check',
      'npm test',
      'Extending',
      'Version',
      'skills/',
      '├── docs/',
      'getting-started.md',
      '├── _bmad/',
      '.codex-plugin/plugin.json',
      '.agents/plugins/marketplace.json',
      '.opencode/plugins/bmad-gh.js',
      'package-lock.json',
      '.github/workflows/bmad-story-sync.yml',
      '.github/scripts/bmad-story-sync.mjs',
    ]) {
      expect(development, token).toContain(token);
    }
  });

  it('keeps README quick start complete while long-form details live in the guides', () => {
    const readme = readText(join(REPO_ROOT, 'README.md'));
    const gettingStarted = readText(join(REPO_ROOT, 'docs/guides/getting-started.md'));
    const ticketTree = readText(join(REPO_ROOT, 'docs/guides/ticket-tree.md'));
    const index = readText(join(REPO_ROOT, 'docs/README.md'));
    const quickStart = readme.split(/^## 快速开始$/m)[1]?.split(/^## /m)[0] ?? '';

    expect(quickStart).not.toBe('');
    const installBlocks = [...quickStart.matchAll(/```bash\n([\s\S]*?)```/g)].map(
      (match) => match[1],
    );
    expect(installBlocks).toHaveLength(3);
    expect(installBlocks[0]).toContain('codex plugin marketplace add wqwz111/bmad-gh');
    expect(installBlocks[0]).toContain('codex plugin add bmad-gh@bmad-gh');
    expect(installBlocks[1]).toContain(
      'opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"',
    );
    expect(installBlocks[2]).toContain("npx skills add wqwz111/bmad-gh/skills --skill '*'");
    for (const token of [
      '### 首个验证命令',
      'origin',
      'gh` CLI](https://cli.github.com/) **2.94+**',
      'gh auth login',
      'Node.js](https://nodejs.org/) v22+',
      '[`uv`](https://docs.astral.sh/uv/)',
      'BMAD v7.2.1+',
      'Codex CLI',
      'OpenCode v2',
      'codex plugin marketplace add wqwz111/bmad-gh',
      'codex plugin add bmad-gh@bmad-gh',
      'opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"',
      "npx skills add wqwz111/bmad-gh/skills --skill '*'",
      'bmad setup bmad-gh',
      'codex plugin list',
      'npm ci',
      'npm test',
      '(docs/guides/getting-started.md)',
    ]) {
      expect(quickStart, token).toContain(token);
    }

    for (const tableHeader of [
      '| BMAD v7 概念 | GitHub 表示 |',
      '| 标签 | 类别 | 含义 |',
      '| 文件模式 | 标签 |',
      '| 工单状态 | GitHub 表示 |',
      '| 阶段 | Sofia（`bmad-agent-po`） |',
    ]) {
      expect(readme, tableHeader).not.toContain(tableHeader);
    }
    for (const guideHeading of [
      '## 前置条件',
      '## 安装方式',
      '### Codex CLI',
      '### OpenCode v2',
      '### 作为 BMAD v7 模块安装',
      '### 默认集成：BMAD Autopilot',
      '## 首个验证命令',
      '## 故障排查与边界',
    ]) {
      expect(gettingStarted, guideHeading).toContain(guideHeading);
    }
    for (const guideHeading of [
      '## GitHub 布局',
      '### 标签',
      '## 状态生命周期',
      '## 阶段职责',
      '## 并行 worktree 开发',
    ]) {
      expect(ticketTree, guideHeading).toContain(guideHeading);
    }
    expect(ticketTree).toContain('[GitHub 布局](#github-布局)');
    expect(ticketTree).not.toContain('README.md#github-布局');
    expect(index).toContain('[快速开始与安装](guides/getting-started.md)');
  });

  it('keeps README focused on the default issue-first workflow and Autopilot entry', () => {
    const readme = readText(join(REPO_ROOT, 'README.md'));
    const intro = readme.split(/^## 快速开始$/m)[0] ?? '';
    const workflow = readme.split(/^## 工作流程$/m)[1]?.split(/^## /m)[0] ?? '';

    expect(readme).not.toContain('## 项目定位');
    expect(intro).toContain('BMAD Autopilot');
    expect(intro).toContain('默认');
    expect(workflow).not.toBe('');
    const steps = [
      '### 1. 创建 Issue',
      '### 2. 分诊、提案与接纳',
      '### 3. 本地工单与构建',
      '### 4. PR、CI 与审核',
      '### 5. 合并与状态同步',
    ];
    let previous = -1;
    for (const step of steps) {
      const index = workflow.indexOf(step);
      expect(index, step).toBeGreaterThan(previous);
      previous = index;
    }
    for (const token of [
      'admit/materialize',
      '/bmad admit',
      'TEA',
      'story/<ticket_key>',
      'Closes #N',
      'auto_merge = false',
      'enabled = false',
      'Story Sync',
    ]) {
      expect(workflow, token).toContain(token);
    }
    expect(workflow).not.toContain('autopilot:');
    expect(readme).not.toMatch(/可选(?:的)?\s*\*{0,2}BMAD Autopilot|可选：安装 BMAD Autopilot/);
  });
});

describe('repository-native documentation', () => {
  const docs = [
    'AGENTS.md',
    'CONTRIBUTING.md',
    'docs/README.md',
    'docs/architecture.md',
    'docs/glossary.md',
    'docs/development/development.md',
    'docs/development/testing.md',
    'docs/development/review.md',
    'docs/reference/autopilot.md',
    'docs/reference/configuration.md',
    'docs/guides/bmad-scenarios.md',
    'docs/guides/getting-started.md',
    'docs/guides/ticket-tree.md',
  ];
  const agentPointers = {
    'docs/README.md': '文档总览',
    'CONTRIBUTING.md': '首次配置环境',
    'docs/development/development.md': '项目结构',
    'docs/development/testing.md': '运行测试',
    'docs/development/review.md': '提交评审',
    'docs/glossary.md': '领域名词',
    'docs/architecture.md': '宿主适配器',
    'docs/guides/bmad-scenarios.md': '需要选择 BMAD 路径',
    'docs/guides/ticket-tree.md': '本地工单树',
    'docs/reference/autopilot.md': 'Autopilot 策略',
    'docs/reference/configuration.md': 'worktree',
  };

  it('ships every Chinese repository guide without generic owner placeholders', () => {
    for (const name of docs) {
      const path = join(REPO_ROOT, name);
      expect(existsSync(path), name).toBe(true);
      const content = readText(path);
      expect(content, name).toMatch(/[\u4e00-\u9fff]/);
      expect(content, name).not.toMatch(/\bOWNER\b/);
    }
  });

  it('moves long-form guides out of the repository root into the docs directory', () => {
    expect(
      readdirSync(REPO_ROOT)
        .filter((name) => name.endsWith('.md'))
        .sort(),
    ).toEqual(['AGENTS.md', 'CONTRIBUTING.md', 'README.md']);
    for (const obsolete of [
      'ARCHITECTURE.md',
      'DEVELOPMENT.md',
      'GLOSSARY.md',
      'REVIEW.md',
      'TESTING.md',
    ]) {
      expect(existsSync(join(REPO_ROOT, obsolete)), obsolete).toBe(false);
    }
    for (const target of [
      'docs/architecture.md',
      'docs/glossary.md',
      'docs/development/development.md',
      'docs/development/testing.md',
      'docs/development/review.md',
      'docs/guides/getting-started.md',
      'docs/guides/ticket-tree.md',
    ]) {
      expect(existsSync(join(REPO_ROOT, target)), target).toBe(true);
    }
  });

  it('contains no stale references to retired root documentation paths', () => {
    const retired = /\b(?:ARCHITECTURE|DEVELOPMENT|GLOSSARY|REVIEW|TESTING)\.md\b/;
    for (const file of repositoryDocumentationFiles()) {
      expect(readText(file), relative(REPO_ROOT, file)).not.toMatch(retired);
    }
  });

  it('indexes every repository guide from docs/README.md', () => {
    const docsRoot = join(REPO_ROOT, 'docs');
    const index = readText(join(docsRoot, 'README.md'));
    for (const target of ['../README.md', '../AGENTS.md', '../CONTRIBUTING.md']) {
      expect(index, target).toContain(`](${target})`);
    }
    for (const file of filesUnder(docsRoot).filter(
      (file) => file.endsWith('.md') && file !== join(docsRoot, 'README.md'),
    )) {
      const target = relative(docsRoot, file).split(/[\\/]/).join('/');
      expect(index, target).toContain(`](${target})`);
    }
  });

  it('documents local ticket trees as the source of truth and GitHub Issues as the mirror', () => {
    const guide = readText(join(REPO_ROOT, 'docs/guides/ticket-tree.md'));
    for (const token of [
      '_bmad-output/initiative-*',
      '事实源',
      '镜像',
      'GitHub Issues',
      '_bmad-output/.archive/',
      'uv run _bmad/method/scripts/tickets.py --project-root . status',
      'uv run _bmad/method/scripts/tickets.py --project-root . trace',
      'node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run',
      'core.active_initiative',
      '全部子工单均已完成',
      'intake.content_drift',
      '标签同步/清理发生在 GitHub 侧',
      '## GitHub 布局',
      '### 标签',
      '`github_actions`',
      '`*.test.ts`、`*.test.js`、`__tests__/**` | `qa`',
      '## 状态生命周期',
      '只有已合并 PR 关闭 issue 才自动完成',
      '| `tracker_id`、`remote` | issue 编号与网页地址 |',
      '| `tracker_status`、`assignee` | issue 状态标签、打开/关闭状态与 assignee |',
      '## 阶段职责',
      '发布 milestone、epic issue、子 issue 和依赖关系',
      '## 并行 worktree 开发',
      'modules.bmad-gh.worktree_root',
      '[GitHub 布局](#github-布局)',
      'feedback:new',
      '未接纳',
    ]) {
      expect(guide, token).toContain(token);
    }
    expect(guide).not.toContain('README.md#github-布局');
    expect(guide).not.toContain('bmad-gh-story-sync --dry-run');
    expect(guide).not.toContain('Story Init/Autopilot');
  });

  it('publishes shared BMAD scenario guidance while keeping the human guide as an entry point', () => {
    const sharedPath = join(REPO_ROOT, 'skills/bmad-gh-story-context/references/bmad-scenarios.md');
    const humanPath = join(REPO_ROOT, 'docs/guides/bmad-scenarios.md');
    expect(existsSync(sharedPath)).toBe(true);
    const shared = readText(sharedPath);
    const human = readText(humanPath);

    for (const token of [
      '# BMAD 场景规范',
      '## 版本与执行入口',
      '## 场景判定',
      '### 配置与文档小改',
      '### 单次小改',
      '### 独立 ticket 闭环',
      '### Epic/Initiative',
      '### 受控无人值守与 Autopilot',
      '### 现有代码库',
      '### 澄清、对话与原型',
      '### PR 与代码评审',
      '### 团队治理与定制',
      'BMAD v7.3+ 的 `bmad-agent-dev`（`BUILD`/auto/`ORCHESTRATE`）与 `bmad-code-review`（`low|medium|high`，默认 `medium`）',
      'BMAD v7.2.1 的 `bmad-code-review` 只接受 `quick|thorough` 且默认 `thorough`',
      '`bmad-build`',
      '`bmad-build`（包括 v7.3 中的兼容别名）只接受 `none|quick|thorough|auto`，不要直接传 `medium`/`high`',
      '`quick`/`thorough`/`auto`',
      'review=medium',
      '本仓统一要求 `review=medium`（BMAD v7.3+）',
      '高风险、安全、迁移、权限、共享契约与治理改动也使用 `medium`',
      '完整评审使用合法兼容映射 `thorough`',
      'bmad-agent-dev',
      'bmad-agent-po',
      'bmad-gh-story-init',
      'bmad-gh-story-build',
      'bmad-gh-story-open-pr',
      'bmad-gh-story-review',
      'bmad-gh-story-sync',
      'bmad-retrospective',
      'bmad-project-context',
      'bmad-walkthrough',
      'bmad-deep-recon',
      'bmad-distill',
      'bmad-code-review',
      'bmad-tea-test-design',
      'bmad-tea-automate',
      'bmad-tea-test-review',
      'bmad-tea-trace',
      '{test_artifacts}',
      'CONFIRMED',
      'fail-closed',
      'waiver',
      'bmad-review',
      'lenses',
      'bmad-customize',
      'bmad-toolsmith',
      'ORCHESTRATE',
      'bmad-loop',
      '`[stories] source = "tickets"`',
      'worktree isolation',
      'gh-intake.toml',
      'guardrails',
      'hitl',
      'refined',
      'Story Sync CI 只回写',
      '不清理开发机 worktree',
      'active container 前提',
      '## 配置分层与校验',
      'customize.toml',
      'rules.toml',
      'rules.user.toml',
      '<skill>.toml',
      '<skill>.user.toml',
      'config.user.toml',
      '所有团队层先按 root 顺序合并',
      '## 官方来源',
      'https://docs.bmad-method.org/start/how-bmad-works/',
      'https://docs.bmad-method.org/build/autonomous-development-loops/',
      'https://docs.bmad-method.org/existing-codebases/set-and-maintain-project-context/',
      'https://docs.bmad-method.org/clarify/clarify-the-idea/',
      'https://github.com/bmad-code-org/BMAD-METHOD',
      'https://github.com/bmad-code-org/bmad-loop',
    ]) {
      expect(shared, token).toContain(token);
    }
    expect(shared).not.toContain('或在 PR 上追加 Story Review');
    expect(shared).not.toMatch(/review=high|high\/thorough/i);
    expect(shared).not.toMatch(/\bL[0-4]\b|分级|分档/);

    for (const token of [
      '# BMAD 场景使用指南',
      '(../../skills/bmad-gh-story-context/references/bmad-scenarios.md)',
      '(../../skills/bmad-gh-autopilot/references/autonomy-model.md)',
      '配置与文档小改',
      '单次小改',
      '独立 ticket 闭环',
      'Epic/Initiative',
      '受控无人值守与 Autopilot',
      '现有代码库',
      '澄清、对话与原型',
      'PR 与代码评审',
      '团队治理与定制',
      'review=medium',
      '合法兼容映射 `thorough`',
      'quick`/`thorough`/`auto',
      'TEA',
      'bmad-tea-test-design',
      'hitl',
      'auto_merge',
    ]) {
      expect(human, token).toContain(token);
    }
    expect(human).not.toMatch(/review=high|high\/thorough/i);
    expect(human).not.toMatch(/\bL[0-4]\b|分级|分档/);
    expect(wcLineCount(human)).toBeLessThan(wcLineCount(shared));
    expect(wcLineCount(human)).toBeLessThanOrEqual(60);
    expect(human).not.toContain('所有团队层先按 root 顺序合并');
    expect(human).not.toContain('https://docs.bmad-method.org/start/how-bmad-works/');
  });

  it('declares the team scenario rules as agent and workflow persistent facts', () => {
    const rules = readText(join(REPO_ROOT, '_bmad/custom/rules.toml'));
    const expectedRepoFacts = [
      '所有 BMAD 产物（tickets/GitHub issues、spec、plan、review 记录、result 文档、repo-native docs、README/docs 更新）默认使用简体中文；仓库级规则可覆盖。',
      '简体中文 BMAD 产物中的代码、命令、标识符、路径、分支名、标签名与提交类型前缀保持英文或仓库原有写法。',
      '配置与文档小改不走 BMAD；直接修改并运行相关检查，不创建 ticket/issue。',
      '单次小改及高风险、共享契约、治理或安全改动统一 review=medium（BMAD v7.3+ `bmad-agent-dev`/`bmad-code-review`）；BMAD v7.2.1 与当前 Story Build/Autopilot 的 `bmad-build` 路径只接受 `quick`/`thorough`/`auto`，不直接传 `medium`/`high`，需要等价完整评审时使用 `thorough` 兼容映射。',
      '完整场景遵循 skills/bmad-gh-story-context/references/bmad-scenarios.md 的场景判定与最小够用路径；Autopilot 自主执行与人工闸门遵循 skills/bmad-gh-autopilot/references/autonomy-model.md。',
      'Story 实现与 PR 交付固定执行 TEA gate：先使用 bmad-tea-test-design 在 {test_artifacts}/test-design/ 产出或更新测试设计，再按 bmad-tea-automate red/expand 或等价 TDD RED→GREEN 补齐验收测试；打开 PR 前运行 bmad-tea-test-review 与 bmad-tea-trace，修复 CONFIRMED 缺口并重跑验证，在 story result/plan 与 PR 正文记录结论；TEA 缺失、未配置、失败或 gate 未通过必须 fail-closed/blocked，只有维护者在人工流程中显式 waiver 并记录后才可在人工路径继续，Autopilot 不得自动接受 WAIVED。',
    ];
    const parsed = parseTomlSource(rules);
    expect(parsed.rules).toHaveLength(2);
    for (const surface of ['workflow', 'agent']) {
      const rule = parsed.rules.find((item) => item.surface === surface);
      expect(rule, surface).toBeDefined();
      expect(Object.keys(rule).sort()).toEqual(['id', 'match', 'surface', surface].sort());
      expect(rule.match).toHaveLength(surface === 'workflow' ? 22 : 10);
      expect(rule[surface].persistent_facts).toEqual(expectedRepoFacts);
    }
    expect(rules).not.toMatch(/\bL[0-4]\b|分级|分档/);
    expect(rules).not.toMatch(/review=high|high\/thorough/i);
  });

  it('ships a valid mergeable scenario rules template without numeric levels', () => {
    const templatePath = join(
      REPO_ROOT,
      'skills/bmad-gh-story-context/references/rules-template.toml',
    );
    expect(existsSync(templatePath)).toBe(true);
    const template = readText(templatePath);
    const parsed = parseTomlSource(template);
    expect(parsed.rules).toHaveLength(2);
    const expectedTemplateFacts = [
      '配置与文档小改不走 BMAD：不改变行为、契约、权限、调度或自动化策略时，直接编辑并运行相关检查，不创建 ticket/Issue。',
      '单次小改及高风险、共享契约、治理或安全改动统一使用 review=medium（BMAD v7.3+）；BMAD v7.2.1 与当前 Story Build 的 bmad-build 路径只接受 quick/thorough/auto，不直接传 medium/high，需要等价完整评审时使用 thorough 兼容映射；单次小改不创建 ticket/Issue，仅本地分支提交。',
      '独立 ticket、Epic/Initiative、现有代码库、澄清/原型、PR/代码评审、团队治理与定制等完整场景遵循 `bmad-gh-story-context` skill 的 `references/bmad-scenarios.md`。',
      'Story 实现与 PR 交付固定执行 TEA gate：使用 bmad-tea-test-design 产出或更新 {test_artifacts}/test-design/ 测试设计，按 bmad-tea-automate red/expand 或等价 TDD RED→GREEN 补齐验收测试，打开 PR 前运行 bmad-tea-test-review 与 bmad-tea-trace 并修复 CONFIRMED 缺口、记录结果；TEA 缺失、失败或 gate 未通过必须阻塞，只有维护者在人工流程中显式 waiver 记录在 result/PR 后才可在人工路径继续，Autopilot 不得自动接受 WAIVED。',
    ];
    for (const surface of ['workflow', 'agent']) {
      const rule = parsed.rules.find((item) => item.surface === surface);
      expect(rule, surface).toBeDefined();
      expect(Object.keys(rule).sort()).toEqual(['id', 'match', 'surface', surface].sort());
      expect(rule.id).toBe(`bmad-scenario-${surface}-facts`);
      expect(rule.match).toBe('bmad-*');
      expect(rule[surface].persistent_facts).toEqual(expectedTemplateFacts);
    }
    expect(template).not.toMatch(/\bL[0-4]\b|分级|分档/);
    expect(template).not.toMatch(/review=high|high\/thorough/i);
  });

  it('routes installed skill references through active module rules', () => {
    const routingPath = join(SKILLS_ROOT, 'bmod-bmad-gh/help/routing.toml');
    const routing = readText(routingPath);
    const parsed = parseTomlSource(routing);
    expect(Array.isArray(parsed.module.rules)).toBe(true);
    expect(
      parsed.module.rules.some(
        (rule) =>
          rule.includes('bmad-gh-story-context') && rule.includes('references/bmad-scenarios.md'),
      ),
    ).toBe(true);
    expect(
      parsed.module.rules.some(
        (rule) =>
          rule.includes('bmad-gh-autopilot') && rule.includes('references/autonomy-model.md'),
      ),
    ).toBe(true);
    expect(routing).not.toMatch(/\bL[0-4]\b|分级|分档/);
  });

  it('validates rules files with a real TOML parser and rejects malformed syntax', () => {
    expect(() => parseTomlSource('[[rules]] garbage')).toThrow();
    expect(() => parseTomlSource('[workflow]\npersistent_facts = [, "a"]\n')).toThrow();
    expect(() =>
      parseTomlSource('[workflow]\npersistent_facts = ["a"]\npersistent_facts = ["b"]\n'),
    ).toThrow();
    expect(parseTomlSource("[[rules]]\nsurface = 'workflow'\n").rules[0].surface).toBe('workflow');
  });

  it('keeps the development guide project structure aligned with the docs layout', () => {
    const development = readText(join(REPO_ROOT, 'docs/development/development.md'));
    const structure = development.match(/## 项目结构\n\n```text\n([\s\S]*?)\n```/)?.[1] ?? '';
    for (const token of [
      '├── docs/',
      '│   ├── README.md',
      '│   ├── architecture.md',
      '│   ├── glossary.md',
      '│   ├── development/',
      '│   │   ├── development.md',
      '│   │   ├── testing.md',
      '│   │   └── review.md',
      '│   ├── guides/',
      '│   │   ├── bmad-scenarios.md',
      '│   │   ├── getting-started.md',
      '│   │   └── ticket-tree.md',
      '│   └── reference/',
      '│       ├── autopilot.md',
      '│       └── configuration.md',
      '├── README.md',
      '├── AGENTS.md',
      '├── CONTRIBUTING.md',
      '├── .github/workflows/release.yml',
      '├── .github/workflows/bmad-story-sync.yml',
      '├── .github/scripts/bmad-story-sync.mjs',
      '├── .github/scripts/github-core.mjs',
      'bmad-gh-github-ops/',
      'github-core.mjs',
      'github-ops.mjs',
      'bmad-gh-story-sync-content/',
      'sync-issue-content.mjs',
      'bmad-gh-story-pr-check/',
      'pr-check.mjs',
      'story-handoff.mjs',
      'references/autonomy-model.md',
      'references/bmad-scenarios.md',
      'references/rules-template.toml',
    ]) {
      expect(structure, token).toContain(token);
    }
    for (const file of readdirSync(join(REPO_ROOT, 'docs/guides')).filter((name) =>
      name.endsWith('.md'),
    )) {
      expect(structure, file).toContain(file);
    }
    for (const obsolete of [
      'ARCHITECTURE.md',
      'DEVELOPMENT.md',
      'GLOSSARY.md',
      'REVIEW.md',
      'TESTING.md',
    ]) {
      expect(structure).not.toMatch(new RegExp(`^[├└]── ${obsolete}$`, 'm'));
    }
  });

  it('keeps relative Markdown links in repository documentation resolvable', () => {
    for (const file of repositoryDocumentationFiles()) {
      const content = readText(file);
      for (const match of content.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const target = match[1].replace(/^<|>$/g, '');
        if (/^(?:https?:|mailto:)/.test(target)) continue;
        const [targetPath, fragment] = target.split(/[?#]/, 2);
        const targetFile = targetPath ? join(dirname(file), targetPath) : file;
        if (!existsSync(targetFile)) {
          expect.fail(`${relative(REPO_ROOT, file)} -> ${target}: target file does not exist`);
        }
        if (!fragment || !targetFile.endsWith('.md')) continue;
        expect(
          githubHeadingAnchors(readText(targetFile)).has(
            decodeURIComponent(fragment).toLowerCase(),
          ),
          `${relative(REPO_ROOT, file)} -> ${target}: missing Markdown heading anchor`,
        ).toBe(true);
      }
    }
  });

  it('normalizes GitHub-style Markdown heading anchors', () => {
    const markdown = [
      '---',
      '# frontmatter comment',
      '---',
      '```toml',
      '# _bmad/custom/config.toml',
      '```',
      '## observe / assist / auto 差异',
      '### `_bmad/`',
      '## Duplicate',
      '## Duplicate',
    ].join('\n');
    expect([...githubHeadingAnchors(markdown)]).toEqual([
      'observe--assist--auto-差异',
      '_bmad',
      'duplicate',
      'duplicate-1',
    ]);
  });

  it('keeps AGENTS.md concise and links to the detailed repository guides', () => {
    const agents = readText(join(REPO_ROOT, 'AGENTS.md'));
    const lines = wcLineCount(agents);
    expect(lines).toBeGreaterThanOrEqual(60);
    expect(lines).toBeLessThanOrEqual(120);
    const pointerSection = agents.split(/^## 按需阅读$/m)[1]?.split(/^## /m)[0] ?? '';
    for (const [target, trigger] of Object.entries(agentPointers)) {
      const line = pointerSection.split('\n').find((item) => item.includes(`](${target})`));
      expect(line, target).toBeDefined();
      expect(line, target).toContain(trigger);
      expect(line, target).toMatch(/^- .+：读 \[.+\]\(.+\)。$/);
    }
    expect(agents).not.toMatch(/^#{1,6}[ \t]+.*(?:目录结构|项目结构|目录布局|项目布局)[ \t]*$/m);
    expect(agents).not.toMatch(/[├└]──/);
    expect(agents).not.toMatch(
      /^- `(?:\.agents|\.codex-plugin|\.github|\.opencode|_bmad|_bmad-output|docs|skills|tests)\/?`：/m,
    );
  });

  it('keeps numbered or tier terminology out of documentation, skills, and rules', () => {
    const files = new Set([
      ...repositoryDocumentationFiles(),
      ...filesUnder(SKILLS_ROOT),
      join(REPO_ROOT, '_bmad/custom/rules.toml'),
    ]);
    for (const file of files) {
      expect(readText(file), relative(REPO_ROOT, file)).not.toMatch(/\bL[0-4]\b|分级|分档/);
    }
  });

  it('keeps active workflow guidance on review=medium and deepseek-flash without legacy defaults', () => {
    const activeFiles = [
      join(REPO_ROOT, 'AGENTS.md'),
      join(REPO_ROOT, 'README.md'),
      join(REPO_ROOT, 'CONTRIBUTING.md'),
      join(REPO_ROOT, '_bmad/custom/rules.toml'),
      join(REPO_ROOT, '_bmad/custom/gh-intake.toml'),
      join(REPO_ROOT, '.github/scripts/bmad-gh-autopilot.mjs'),
      ...filesUnder(join(REPO_ROOT, 'docs')).filter((file) => file.endsWith('.md')),
      ...filesUnder(SKILLS_ROOT).filter((file) => /\.(?:md|toml|mjs)$/.test(file)),
    ];
    for (const file of activeFiles) {
      expect(readText(file), relative(REPO_ROOT, file)).not.toMatch(
        /review=high|high\/thorough|thorough\/high|deepseek-v4-pro/i,
      );
    }
    for (const policyFile of [
      join(REPO_ROOT, '_bmad/custom/gh-intake.toml'),
      join(SKILLS_ROOT, 'bmad-gh-autopilot/assets/gh-intake.toml'),
    ]) {
      const policy = readText(policyFile);
      expect(policy, relative(REPO_ROOT, policyFile)).toContain('model = "deepseek-flash"');
      expect(policy, relative(REPO_ROOT, policyFile)).toContain('review_model = "deepseek-flash"');
    }
  });

  it('keeps README.md below the 229-line baseline', () => {
    const readme = readText(join(REPO_ROOT, 'README.md'));
    expect(wcLineCount(readme)).toBeLessThan(229);
    expect(readme.endsWith('\n')).toBe(true);
  });

  it('documents the verified delivery workflow, commands, policies and architecture', () => {
    const content = Object.fromEntries(docs.map((name) => [name, readText(join(REPO_ROOT, name))]));
    const required = {
      'AGENTS.md': [
        '配置与文档小改不走 BMAD',
        '单次小改默认 review=medium',
        'review=medium',
        '非平凡改动先写',
        'refined=true',
        'hitl=false',
        'Autopilot 获授权 `/bmad run`',
        'BMAD v7.3+',
        'quick`/`thorough`/`auto',
        'docs/guides/bmad-scenarios.md',
        'skills/bmad-gh-story-context/references/bmad-scenarios.md',
        'skills/bmad-gh-autopilot/references/autonomy-model.md',
        '受控无人值守',
        'npm ci',
        'npm run check',
        'npm test',
        '_bmad/scripts/resolve_config.py',
        '_bmad-output/initiative-*/',
        'Sofia',
        'bmad-story-sync.yml',
        'bmad-gh-autopilot',
        'gh-intake.toml',
      ],
      'CONTRIBUTING.md': [
        'npm ci',
        'npm run check',
        'npm test',
        'Sofia',
        'bmad-gh-story-build',
        'bmad-gh-story-sync',
        'bmad-gh-story-sync-content',
        'bmad-gh-story-pr-check',
        'bmad-gh-github-ops',
        'github-core.mjs',
        '.codex-plugin/plugin.json',
        '.agents/plugins/marketplace.json',
        'package.json',
        'package-lock.json',
        'skills/bmod-bmad-gh/bmod.toml',
        'gh-intake.toml',
        'bmad-gh-story-setup-autopilot',
        'autopilot.mjs',
        'docs/guides/getting-started.md',
        'SemVer',
        'gh release create',
        '.github/workflows/release.yml',
        '--verify-tag',
        'github.token',
      ],
      'docs/development/testing.md': [
        'tests/packaging.test.mjs',
        'tests/bmad-gh/skills.test.mjs',
        'tests/bmad-gh/sync-github-status.test.mjs',
        'npm test',
        'npm run check',
        'validate_manifests.py',
        'validate_skills.py --strict',
        'CODEX_HOME',
        'OpenCode v2',
        '--dry-run',
        'autopilot-policy.test.mjs',
        'autopilot-engine.test.mjs',
        'feedback-intake.test.mjs',
        'github-ops.test.mjs',
        'sync-issue-content.test.mjs',
        'story-handoff.test.mjs',
        'github-core.mjs',
        'DEEPSEEK_API_KEY',
        '真实发布',
        '--verify-tag',
        '.github/workflows/release.yml',
        '五条团队持久事实',
      ],
      'docs/development/review.md': [
        '版本一致性',
        '宿主边界',
        '中文',
        '上游引用',
        'Story Sync',
        'BMAD Autopilot',
        'feedback:new',
        '未接纳',
        'auto_merge',
        'CODEX_HOME',
        'review=medium',
        '合法兼容映射 `thorough`',
        '独立多代理评审',
        'github-core.mjs',
        'no-checks',
        'tickets.py body',
        'skills/bmad-gh-story-context/references/bmad-scenarios.md',
        'skills/bmad-gh-autopilot/references/autonomy-model.md',
      ],
      'docs/glossary.md': [
        'BMAD',
        'Sofia',
        'Initiative',
        'Epic',
        'Story',
        'Spike',
        'Bug',
        'ticket tree',
        'tickets.toml',
        'tracker_id',
        'remote',
        'worktree_root',
        'GitHub Issues store',
        'Story Sync',
        'Story Build',
        'Story Open PR',
        'Story Review',
        'Story PR Check',
        'Story Sync Content',
        'GitHub Ops',
        'no-checks',
        'Story Setup CI',
        'Story Context',
        'BMAD Autopilot',
        '一仓一策',
        'observe',
        'lease',
        'model profile',
        'OpenCode v2',
        'Codex plugin',
        'bmod',
      ],
      'docs/architecture.md': [
        'skills/',
        '.codex-plugin/plugin.json',
        '.agents/plugins/marketplace.json',
        '.opencode/plugins/bmad-gh.js',
        '_bmad/',
        '_bmad-output/',
        '.github/workflows/ci.yml',
        '.github/workflows/release.yml',
        '.github/workflows/bmad-story-sync.yml',
        'bmad-gh-autopilot',
        'bmad-gh-feedback-intake',
        'bmad-gh-github-ops',
        'bmad-gh-story-sync-content',
        'bmad-gh-story-pr-check',
        'github-core.mjs',
        'feedback-core.mjs',
        'feedback-acceptance.mjs',
        'story-handoff.mjs',
        'bmad-gh-autopilot.yml',
        '_bmad/custom/gh-intake.toml',
        'skills/bmad-gh-story-context/references/bmad-scenarios.md',
        'skills/bmad-gh-autopilot/references/autonomy-model.md',
        '受控无人值守',
        'external_feedback',
        '扩展新宿主',
        'docs/guides/getting-started.md',
      ],
    };
    for (const [name, tokens] of Object.entries(required)) {
      for (const token of tokens) {
        expect(content[name], `${name}: ${token}`).toContain(token);
      }
    }
    const packageVersion = JSON.parse(readText(join(REPO_ROOT, 'package.json'))).version;
    const contributing = content['CONTRIBUTING.md'];
    const configuration = content['docs/reference/configuration.md'];
    expect(contributing).toContain(packageVersion);
    expect(contributing).toContain('五处版本声明文件');
    expect(contributing).not.toContain('四处版本声明文件');
    expect(contributing).not.toContain('2.108.0');
    expect(contributing).toContain('`package-lock.json` 的根 `version` 与 `packages[""].version`');
    expect(contributing).toContain('由 `gh` 解析当前/默认仓库');
    expect(configuration).toContain('由 `gh` 解析当前/默认仓库');
    const gettingStarted = readText(join(REPO_ROOT, 'docs/guides/getting-started.md'));
    expect(gettingStarted).toContain(
      'Story Sync CI 需要 `contents: write`、`issues: write` 与 `pull-requests: read`',
    );
    expect(gettingStarted).toContain('Intake/Autopilot workflow 顶层权限为 `{}`');
  });
});
