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
  'bmad-gh-story-build',
  'bmad-gh-story-context',
  'bmad-gh-story-init',
  'bmad-gh-story-open-pr',
  'bmad-gh-story-review',
  'bmad-gh-story-setup-ci',
  'bmad-gh-story-setup-autopilot',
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

function readJson(path) {
  return JSON.parse(readText(path));
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true })
    .map((rel) => join(dir, rel))
    .filter((path) => statSync(path).isFile());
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
    expect(pluginJson.version).toBe('0.1.0');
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
    expect(entry.version).toBe('0.1.0');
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
    expect(pluginJson.version).toBe('0.1.0');
    expect(manifestEntry.version).toBe('0.1.0');
    expect(pkg.version).toBe('0.1.0');
    expect(lock.version).toBe('0.1.0');
    expect(lock.packages[''].version).toBe('0.1.0');
    expect(tomlString(bmod, 'bmod', 'version')).toBe('0.1.0');
  });
});

describe('OpenCode package packaging', () => {
  const pkg = readJson(join(REPO_ROOT, 'package.json'));
  const lock = readJson(join(REPO_ROOT, 'package-lock.json'));
  const skillsDir = join(REPO_ROOT, 'skills');

  it('exposes the plugin through package main and exports with the expected metadata', () => {
    expect(pkg.name).toBe('bmad-gh');
    expect(pkg.version).toBe('0.1.0');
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
      expect.arrayContaining(['.agents', '.codex-plugin', '.opencode', 'skills', 'index.js']),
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
    expect(packaged.has('index.js')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-sync/scripts/sync-github-status.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-story-sync/assets/bmad-story-sync.yml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/scripts/autopilot.mjs')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml')).toBe(true);
    expect(packaged.has('skills/bmad-gh-autopilot/assets/gh-autopilot.toml')).toBe(true);
    expect(packaged.has('skills/bmod-bmad-gh/help/routing.toml')).toBe(true);
    expect(packaged.has('package.json')).toBe(true);
    expect(packaged.has('README.md')).toBe(true);
    expect(packaged.has('LICENSE')).toBe(true);
    for (const file of packaged) {
      expect(file).not.toMatch(/^(tests|_bmad|_bmad-output|\.github)\//);
    }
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
      ['README.md', '`Closes <owner>/<repo>#N`'],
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
    const development = readText(join(REPO_ROOT, 'DEVELOPMENT.md'));

    for (const token of [
      '## 项目定位',
      '## 前置条件',
      'codex plugin marketplace add wqwz111/bmad-gh',
      'codex plugin add bmad-gh@bmad-gh',
      'opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"',
      "npx skills add wqwz111/bmad-gh/skills --skill '*'",
      'bmad setup bmad-gh',
      'gh` CLI](https://cli.github.com/) **2.94+**',
      'Node.js](https://nodejs.org/) v22+',
      '[`uv`](https://docs.astral.sh/uv/)',
      'BMAD v7.2.1+',
      '## 调用方式',
      '## 9 个 skill 一览',
      '## 工作流程',
      '## 配置',
      'modules.bmad-gh.worktree_root',
      'ticketing-store-config.toml',
      'story/<ticket_key>',
      '--dry-run',
      '--issue',
      '--event-repo',
      '--accept-closed',
      '--adopt-v2',
      '`--adopt-v2 <path> --dry-run`',
      '与 `--issue` 同用时',
      '`package.json` 的 `main`/`exports`',
      'bmad-gh-story-init',
      'bmad-gh-story-build',
      'bmad-gh-story-open-pr',
      'bmad-gh-story-review',
      'bmad-gh-story-sync',
      'bmad-gh-story-setup-ci',
      'bmad-gh-story-context',
      'bmad-gh-autopilot',
      'bmad-gh-story-setup-autopilot',
      'gh-autopilot.toml',
      'bmad-gh-autopilot.yml',
      '## GitHub 布局',
      '## 标签',
      '## 状态生命周期',
      '## 并行 worktree 开发',
      '## 故障排查与边界',
      'OpenCode 仅支持 v2',
      'BMAD 仅支持 v7',
      '## 许可证',
      '## 参考工程',
      REFERENCE_URL,
    ]) {
      expect(readme, token).toContain(token);
    }
    const opencodeInstall =
      'opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"';
    expect(readme.match(/^opencode plugin .+$/gm)).toEqual([opencodeInstall]);
    expect(development.match(/^opencode plugin .+$/gm)).toEqual([opencodeInstall]);
    for (const token of [
      'validate_manifests.py',
      'validate_skills.py',
      'npm run check',
      'npm test',
      'Extending',
      'Version',
      'skills/',
      '.codex-plugin/plugin.json',
      '.agents/plugins/marketplace.json',
      '.opencode/plugins/bmad-gh.js',
      'package-lock.json',
    ]) {
      expect(development, token).toContain(token);
    }
  });
});

describe('repository-native documentation', () => {
  const docs = [
    'AGENTS.md',
    'CONTRIBUTING.md',
    'TESTING.md',
    'REVIEW.md',
    'GLOSSARY.md',
    'ARCHITECTURE.md',
  ];

  it('ships every Chinese repository guide without generic owner placeholders', () => {
    for (const name of docs) {
      const path = join(REPO_ROOT, name);
      expect(existsSync(path), name).toBe(true);
      const content = readText(path);
      expect(content, name).toMatch(/[\u4e00-\u9fff]/);
      expect(content, name).not.toMatch(/\bOWNER\b/);
    }
  });

  it('keeps AGENTS.md concise and links to the detailed repository guides', () => {
    const agents = readText(join(REPO_ROOT, 'AGENTS.md'));
    const lines = agents.trimEnd().split('\n').length;
    expect(lines).toBeGreaterThanOrEqual(50);
    expect(lines).toBeLessThanOrEqual(130);
    for (const target of docs.filter((name) => name !== 'AGENTS.md')) {
      expect(agents, target).toContain(`](${target})`);
    }
  });

  it('documents the verified delivery workflow, commands, policies and architecture', () => {
    const content = Object.fromEntries(docs.map((name) => [name, readText(join(REPO_ROOT, name))]));
    const required = {
      'AGENTS.md': [
        'npm ci',
        'npm run check',
        'npm test',
        '_bmad/scripts/resolve_config.py',
        '_bmad-output/initiative-*/',
        'Sofia',
        'bmad-story-sync.yml',
        'bmad-gh-autopilot',
        'gh-autopilot.toml',
      ],
      'CONTRIBUTING.md': [
        'npm ci',
        'npm run check',
        'npm test',
        'Sofia',
        'bmad-gh-story-build',
        'bmad-gh-story-sync',
        '.codex-plugin/plugin.json',
        '.agents/plugins/marketplace.json',
        'package.json',
        'package-lock.json',
        'skills/bmod-bmad-gh/bmod.toml',
        'gh-autopilot.toml',
        'bmad-gh-story-setup-autopilot',
        'autopilot.mjs',
        'SemVer',
        'gh release create',
      ],
      'TESTING.md': [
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
        'DEEPSEEK_API_KEY',
        '真实发布',
      ],
      'REVIEW.md': [
        '版本一致性',
        '宿主边界',
        '中文',
        '上游引用',
        'Story Sync',
        'BMAD Autopilot',
        'auto_merge',
        'CODEX_HOME',
        'review=high',
      ],
      'GLOSSARY.md': [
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
      'ARCHITECTURE.md': [
        'skills/',
        '.codex-plugin/plugin.json',
        '.agents/plugins/marketplace.json',
        '.opencode/plugins/bmad-gh.js',
        '_bmad/',
        '_bmad-output/',
        '.github/workflows/ci.yml',
        '.github/workflows/bmad-story-sync.yml',
        'bmad-gh-autopilot',
        'bmad-gh-autopilot.yml',
        '_bmad/custom/gh-autopilot.toml',
        '扩展新宿主',
      ],
    };
    for (const [name, tokens] of Object.entries(required)) {
      for (const token of tokens) {
        expect(content[name], `${name}: ${token}`).toContain(token);
      }
    }
    const packageVersion = JSON.parse(readText(join(REPO_ROOT, 'package.json'))).version;
    expect(content['CONTRIBUTING.md']).toContain(packageVersion);
  });
});
