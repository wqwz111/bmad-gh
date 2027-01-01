import { spawnSync } from 'node:child_process';
import {
  chmodSync,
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
import { delimiter, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');
const ghExpr = (expression) => ['$', '{{ ', expression, ' }}'].join('');

const RECORD = 'bmod-bmad-gh';
const RECORD_DESCRIPTION = 'Required bmod metadata. Never invoke this skill.';
const EXPECTED_MEMBERS = [
  'bmad-gh-autopilot',
  'bmad-gh-feedback-intake',
  'bmad-gh-github-ops',
  'bmad-gh-story-init',
  'bmad-gh-story-build',
  'bmad-gh-story-open-pr',
  'bmad-gh-story-review',
  'bmad-gh-story-pr-check',
  'bmad-gh-story-sync-content',
  'bmad-gh-story-sync',
  'bmad-gh-story-setup-ci',
  'bmad-gh-story-setup-autopilot',
  'bmad-gh-story-context',
];
const LEGACY_HOST = ['cl', 'aude'].join('');
const LEGACY_PLUGIN_ROOT = ['CL', 'AUDE_', 'PLUGIN_ROOT'].join('');
const LEGACY_MARKET = ['.', 'cl', 'aude-plugin'].join('');
const LEGACY_SLASH_RE =
  /(?:^|[\s`"'(])\/story-(?:init|build|open-pr|review|sync|setup-ci|context)\b/m;

const skillDirs = readdirSync(SKILLS_ROOT)
  .filter((name) => statSync(join(SKILLS_ROOT, name)).isDirectory())
  .filter((name) => existsSync(join(SKILLS_ROOT, name, 'SKILL.md')))
  .sort();
const memberDirs = skillDirs.filter((name) => name !== RECORD);

function frontmatter(skill) {
  const content = readFileSync(join(SKILLS_ROOT, skill, 'SKILL.md'), 'utf-8');
  const match = content.match(/^---\n([\s\S]*?)\n---\n/);
  return match ? match[1] : '';
}

function description(skill) {
  const raw = frontmatter(skill).match(/^description:\s*(.*)$/m)?.[1] ?? '';
  return raw.startsWith("'") ? raw.slice(1, -1).replaceAll("''", "'") : raw;
}

function consumeFailureStepScript(workflow) {
  const stepStart = workflow.indexOf('      - name: Report consume failure');
  const runStart = workflow.indexOf('        run: |\n', stepStart);
  if (stepStart < 0 || runStart < 0) throw new Error('consume failure step not found');
  const lines = workflow.slice(runStart + '        run: |\n'.length).split('\n');
  const script = [];
  for (const line of lines) {
    if (line.trim() && !line.startsWith('          ')) break;
    script.push(line.slice(10));
  }
  const matrixIssue = ['$', '{{ matrix.issue }}'].join('');
  return script.join('\n').replaceAll(matrixIssue, '3');
}

function runConsumeFailureStep(workflow, reportContent, existingComment = '', extraEnv = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-autopilot-fallback-'));
  try {
    const bin = join(root, 'bin');
    const scriptPath = join(root, 'consume-failure.sh');
    const logPath = join(root, 'gh-calls.jsonl');
    const authLogPath = join(root, 'gh-auth.jsonl');
    const reportPath = join(root, 'bmad-gh-autopilot-consume-3.json');
    mkdirSync(bin, { recursive: true });
    if (reportContent !== null) writeFileSync(reportPath, reportContent);
    writeFileSync(scriptPath, consumeFailureStepScript(workflow));
    writeFileSync(
      join(bin, 'jq'),
      String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const expr = args.find((arg) => arg.startsWith('.')) || '';
const file = args.at(-1);
let data;
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  process.stderr.write('parse error\n');
  process.exit(2);
}
if (args.includes('-e')) {
  const ok = data && typeof data === 'object' && !Array.isArray(data) &&
    (!expr.includes('.command') || data.command === 'consume');
  process.exit(ok ? 0 : 1);
}
const key = (expr.match(/^\.([a-z_]+)/) || [])[1];
const fallback = expr.includes('false') && !expr.includes('empty') ? 'false' : '';
const value = key && data[key] !== undefined && data[key] !== null ? data[key] : fallback;
process.stdout.write(String(value) + '\n');
`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(bin, 'gh'),
      String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + '\n');
fs.appendFileSync(process.env.FAKE_GH_AUTH_LOG, JSON.stringify({
  args,
  env: Object.fromEntries(['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GH_HOST', 'TICKET_ISSUE_TOKEN'].map((name) => [name, process.env[name] || null])),
}) + '\n');
if (args[0] === 'label' && args[1] === 'list') {
  process.stdout.write('autopilot:failed\n');
} else if (args[0] === 'issue' && args[1] === 'view') {
  process.stdout.write(process.env.FAKE_EXISTING_COMMENT || '');
}
`,
      { mode: 0o755 },
    );
    chmodSync(join(bin, 'jq'), 0o755);
    chmodSync(join(bin, 'gh'), 0o755);
    const result = spawnSync('bash', ['-e', scriptPath], {
      cwd: root,
      env: {
        ...process.env,
        RUNNER_TEMP: root,
        ISSUE_NUMBER: '3',
        FAKE_GH_LOG: logPath,
        FAKE_GH_AUTH_LOG: authLogPath,
        FAKE_EXISTING_COMMENT: existingComment,
        PATH: [bin, process.env.PATH].join(delimiter),
        ...extraEnv,
      },
      encoding: 'utf-8',
    });
    const calls = existsSync(logPath)
      ? readFileSync(logPath, 'utf-8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
    const authCalls = existsSync(authLogPath)
      ? readFileSync(authLogPath, 'utf-8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
    return { result, calls, authCalls };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function stepRunScript(workflow, name) {
  const stepStart = workflow.indexOf(`      - name: ${name}\n`);
  if (stepStart < 0) throw new Error(`${name} step not found`);
  const runStart = workflow.indexOf('        run: |\n', stepStart);
  if (runStart < 0) throw new Error(`${name} run script not found`);
  const lines = workflow.slice(runStart + '        run: |\n'.length).split('\n');
  const script = [];
  for (const line of lines) {
    if (line.trim() && !line.startsWith('          ')) break;
    script.push(line.slice(10));
  }
  return script.join('\n');
}

function workflowStepBlock(workflow, marker) {
  const start = workflow.indexOf(marker);
  if (start < 0) return '';
  const lineStart = workflow.lastIndexOf('\n', start) + 1;
  const nextStep = workflow.indexOf('\n      - ', start + marker.length);
  const jobTail = workflow.slice(start + marker.length);
  const jobMatch = jobTail.match(/\n {2}[A-Za-z0-9_-]+:\s*\n/);
  const nextJob = jobMatch ? start + marker.length + jobMatch.index : -1;
  const next = Math.min(...[nextStep, nextJob].filter((value) => value >= 0), workflow.length);
  return workflow.slice(lineStart, next);
}

function runTriageAnalyzeStep(
  workflow,
  { triageKey = '', deepseekKey = '', deepseekFallback = false } = {},
) {
  const step = workflowStepBlock(workflow, '- name: Analyze triage input in isolation');
  const expression = step.match(/^\s*TRIAGE_API_KEY:\s*\$\{\{\s*(.+?)\s*\}\}\s*$/m)?.[1] ?? '';
  expect(expression).toBe(
    "secrets.TRIAGE_API_KEY || (needs.triage-collect.outputs.deepseek_fallback == 'true' && secrets.DEEPSEEK_API_KEY) || ''",
  );
  const resolvedKey = triageKey || (deepseekFallback && deepseekKey) || '';
  const root = mkdtempSync(join(tmpdir(), 'bmad-triage-analyze-'));
  try {
    const bin = join(root, 'bin');
    const inputPath = join(root, 'triage-input/issues/7.json');
    const runnerPath = join(root, 'triage-input/runner');
    const childEnvPath = join(root, 'child-env.json');
    const scriptPath = join(root, 'analyze.sh');
    mkdirSync(bin, { recursive: true });
    mkdirSync(dirname(inputPath), { recursive: true });
    mkdirSync(runnerPath, { recursive: true });
    writeFileSync(inputPath, '{}\n');
    writeFileSync(
      join(bin, 'node'),
      `#!${process.execPath}\n` +
        `const fs = require('node:fs');\n` +
        `fs.writeFileSync(${JSON.stringify(childEnvPath)}, JSON.stringify({ args: process.argv.slice(2), env: process.env }));\n`,
      { mode: 0o755 },
    );
    const matrixExpression = ['$', '{{ matrix.issue }}'].join('');
    writeFileSync(
      scriptPath,
      stepRunScript(workflow, 'Analyze triage input in isolation').replaceAll(
        matrixExpression,
        '7',
      ),
    );
    const result = spawnSync('bash', ['-e', scriptPath], {
      cwd: root,
      env: {
        ...process.env,
        PATH: [bin, process.env.PATH].join(delimiter),
        HOME: root,
        RUNNER_TEMP: root,
        TRIAGE_API_KEY: resolvedKey,
        DEEPSEEK_API_KEY: deepseekKey,
        GH_TOKEN: 'outer-gh-token-sentinel',
        GITHUB_TOKEN: 'outer-github-token-sentinel',
        TICKET_ISSUE_TOKEN: 'outer-issue-token-sentinel',
      },
      encoding: 'utf-8',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(childEnvPath)).toBe(true);
    return JSON.parse(readFileSync(childEnvPath, 'utf-8'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runGitAuthSelectionStep(workflow, name, remoteUrl) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-git-auth-'));
  try {
    const bin = join(root, 'bin');
    const scriptPath = join(root, 'select-auth.sh');
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, 'git'),
      `#!/bin/sh\nif [ "$1" = "remote" ] && [ "$2" = "get-url" ] && [ "$3" = "origin" ]; then\n  printf '%s\\n' '${remoteUrl}'\n  exit 0\nfi\nexit 1\n`,
      { mode: 0o755 },
    );
    chmodSync(join(bin, 'git'), 0o755);
    writeFileSync(scriptPath, stepRunScript(workflow, name));
    return spawnSync('bash', ['-e', scriptPath], {
      cwd: root,
      env: { ...process.env, PATH: [bin, process.env.PATH].join(delimiter) },
      encoding: 'utf-8',
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runIntakePolicySelection(workflow, files) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-intake-policy-'));
  try {
    for (const file of files) {
      const target = join(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, '# policy fixture\n');
    }
    const outputPath = join(root, 'github-output.txt');
    const scriptPath = join(root, 'select-policy.sh');
    writeFileSync(scriptPath, stepRunScript(workflow, 'Select intake policy'));
    writeFileSync(outputPath, '');
    const result = spawnSync('bash', ['-e', scriptPath], {
      cwd: root,
      env: { ...process.env, GITHUB_OUTPUT: outputPath },
      encoding: 'utf-8',
    });
    return { result, output: readFileSync(outputPath, 'utf-8') };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runBridgeDispatchStep(
  workflow,
  env = {},
  stepName = 'Send minimal closed-event dispatch',
  options = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-story-sync-bridge-'));
  try {
    const bin = join(root, 'bin');
    const scriptPath = join(root, 'bridge.sh');
    const logPath = join(root, 'gh-calls.jsonl');
    mkdirSync(bin, { recursive: true });
    writeFileSync(scriptPath, stepRunScript(workflow, stepName));
    writeFileSync(
      join(bin, 'gh'),
      options.failWithToken
        ? String.raw`#!/usr/bin/env node
const token = process.env.GH_TOKEN || process.env.GH_ENTERPRISE_TOKEN || '';
process.stderr.write('bridge gh failed with ' + token + '\n');
process.exit(1);
`
        : String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const input = fs.readFileSync(0, 'utf8');
const names = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GH_HOST', 'TICKET_ISSUE_TOKEN', 'TICKET_BRIDGE_TOKEN', 'TICKET_SYNC_DEPLOY_KEY'];
const secretEnv = Object.fromEntries(names.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args: process.argv.slice(2), input, secretEnv }) + '\n');
`,
      { mode: 0o755 },
    );
    chmodSync(join(bin, 'gh'), 0o755);
    const result = spawnSync('bash', ['-e', scriptPath], {
      cwd: root,
      env: {
        ...process.env,
        PATH: [bin, process.env.PATH].join(delimiter),
        FAKE_GH_LOG: logPath,
        ...env,
      },
      encoding: 'utf-8',
    });
    const calls = existsSync(logPath)
      ? readFileSync(logPath, 'utf-8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
    return { result, calls };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runReleasePublishStep(workflow, { localTagSha, remoteTagSha }) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-release-publish-'));
  try {
    const bin = join(root, 'bin');
    const scriptPath = join(root, 'publish.sh');
    const logPath = join(root, 'gh-calls.jsonl');
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, 'git'),
      `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === 'rev-parse' && args[1] === 'refs/tags/' + process.env.RELEASE_TAG) {
  process.stdout.write(process.env.FAKE_LOCAL_TAG_SHA + '\\n');
  process.exit(0);
}
process.exit(1);
`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(bin, 'gh'),
      `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + '\\n');
if (args[0] === 'api') {
  process.stdout.write(process.env.FAKE_REMOTE_TAG_SHA + '\\n');
  process.exit(0);
}
if (args[0] === 'release' && args[1] === 'create') process.exit(0);
process.exit(1);
`,
      { mode: 0o755 },
    );
    writeFileSync(
      scriptPath,
      stepRunScript(workflow, 'Create GitHub Release with generated notes'),
    );
    const result = spawnSync('bash', ['-e', scriptPath], {
      cwd: root,
      env: {
        ...process.env,
        PATH: [bin, process.env.PATH].join(delimiter),
        RELEASE_TAG: 'v0.2.0',
        GITHUB_REPOSITORY: 'acme/bmad-gh',
        GH_TOKEN: 'test-token',
        FAKE_LOCAL_TAG_SHA: localTagSha,
        FAKE_REMOTE_TAG_SHA: remoteTagSha,
        FAKE_GH_LOG: logPath,
      },
      encoding: 'utf-8',
    });
    const calls = existsSync(logPath)
      ? readFileSync(logPath, 'utf-8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
    return { result, calls };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runDependencyInstallStep(
  workflow,
  {
    files = {},
    failManager = null,
    managers = ['npm', 'pnpm', 'yarn', 'corepack'],
    yarnVersion = '1.22.22',
  } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-autopilot-deps-'));
  try {
    const bin = join(root, 'bin');
    const scriptPath = join(root, 'install-dependencies.sh');
    const logPath = join(root, 'package-manager.log');
    const corepackTemplate = join(root, 'fake-corepack');
    mkdirSync(bin, { recursive: true });
    symlinkSync(process.execPath, join(bin, 'node'));
    writeFileSync(scriptPath, stepRunScript(workflow, 'Install repository dependencies'));
    writeFileSync(
      corepackTemplate,
      `#!/bin/sh\nprintf '%s\\n' "corepack $*" >> "$FAKE_DEP_LOG"\nif [ "$FAKE_DEP_FAIL" = "corepack" ]; then\n  echo "corepack failed" >&2\n  exit 1\nfi\n`,
      { mode: 0o755 },
    );
    chmodSync(corepackTemplate, 0o755);
    for (const manager of managers) {
      const path = join(bin, manager);
      let content;
      if (manager === 'npm') {
        content = `#!/bin/sh
if [ "$1" = "install" ] && [ "$2" = "--global" ] && [ "$3" = "corepack@0.37.0" ]; then
  printf '%s\\n' "npm $*" >> "$FAKE_DEP_LOG"
  if [ "$FAKE_DEP_FAIL" = "npm" ]; then
    echo "npm failed" >&2
    exit 1
  fi
  /bin/cp "$FAKE_DEP_COREPACK_TEMPLATE" "$FAKE_DEP_BIN/corepack"
  /bin/chmod +x "$FAKE_DEP_BIN/corepack"
  exit 0
fi
printf '%s\\n' "npm $*" >> "$FAKE_DEP_LOG"
if [ "$FAKE_DEP_FAIL" = "npm" ]; then
  echo "npm failed" >&2
  exit 1
fi
`;
      } else if (manager === 'yarn') {
        content = `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' "${yarnVersion}"
  exit 0
fi
printf '%s\\n' "yarn $*" >> "$FAKE_DEP_LOG"
if [ "$FAKE_DEP_FAIL" = "yarn" ]; then
  echo "yarn failed" >&2
  exit 1
fi
`;
      } else {
        content = `#!/bin/sh
printf '%s\\n' "${manager} $*" >> "$FAKE_DEP_LOG"
if [ "$FAKE_DEP_FAIL" = "${manager}" ]; then
  echo "${manager} failed" >&2
  exit 1
fi
`;
      }
      writeFileSync(path, content, { mode: 0o755 });
      chmodSync(path, 0o755);
    }
    for (const [file, content] of Object.entries(files)) {
      const target = join(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    const result = spawnSync('/bin/bash', ['-e', scriptPath], {
      cwd: root,
      env: {
        ...process.env,
        PATH: bin,
        FAKE_DEP_LOG: logPath,
        FAKE_DEP_FAIL: failManager ?? '',
        FAKE_DEP_BIN: bin,
        FAKE_DEP_COREPACK_TEMPLATE: corepackTemplate,
      },
      encoding: 'utf-8',
    });
    const calls = existsSync(logPath)
      ? readFileSync(logPath, 'utf-8').trim().split('\n').filter(Boolean)
      : [];
    return { result, calls };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true })
    .map((rel) => join(dir, rel))
    .filter((path) => statSync(path).isFile());
}

function readToml(...parts) {
  return readFileSync(join(SKILLS_ROOT, ...parts), 'utf-8');
}

/** The text of one TOML table ('' for the root table), enough for these flat manifests. */
function tomlTable(content, table) {
  const parts = content.split(/^\[/m);
  return table === '' ? parts[0] : (parts.find((part) => part.startsWith(`${table}]`)) ?? '');
}

/** A `key = "value"` string in one TOML table. */
function tomlString(content, table, key) {
  return tomlTable(content, table).match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];
}

/** A `key = [ "a", "b" ]` list of strings in one TOML table. */
function tomlStringList(content, table, key) {
  const body = tomlTable(content, table);
  const list = body.match(new RegExp(`^${key}\\s*=\\s*\\[([\\s\\S]*?)\\]`, 'm'))?.[1] ?? '';
  return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

describe('skills are self-contained (BMad v7 skill layout)', () => {
  it('finds the module record and exactly the thirteen member skills', () => {
    expect(skillDirs).toEqual([...EXPECTED_MEMBERS, RECORD].sort());
    expect(memberDirs).toEqual([...EXPECTED_MEMBERS].sort());
  });

  it.each(skillDirs)('%s: contains SKILL.md and bmod.toml', (skill) => {
    expect(existsSync(join(SKILLS_ROOT, skill, 'SKILL.md'))).toBe(true);
    expect(existsSync(join(SKILLS_ROOT, skill, 'bmod.toml'))).toBe(true);
  });

  it.each(skillDirs)('%s: frontmatter name matches its directory', (skill) => {
    expect(frontmatter(skill)).toMatch(new RegExp(`^name: ${skill}$`, 'm'));
  });

  it.each(skillDirs)('%s: has no host-specific legacy markers', (skill) => {
    for (const file of filesUnder(join(SKILLS_ROOT, skill))) {
      const content = readFileSync(file, 'utf-8');
      const rel = relative(REPO_ROOT, file);
      expect(content, rel).not.toContain(LEGACY_PLUGIN_ROOT);
      expect(content.toLowerCase(), rel).not.toContain(LEGACY_HOST);
      expect(content, rel).not.toContain(LEGACY_MARKET);
      expect(content, rel).not.toMatch(LEGACY_SLASH_RE);
    }
  });

  it.each(skillDirs)('%s: every ./ reference resolves inside the skill', (skill) => {
    const skillDir = join(SKILLS_ROOT, skill);
    for (const file of filesUnder(skillDir).filter((path) => path.endsWith('.md'))) {
      const content = readFileSync(file, 'utf-8');
      for (const [, ref] of content.matchAll(/`(\.\/[^`\s]+)`/g)) {
        const target = join(dirname(file), ref);
        expect(existsSync(target), `${relative(REPO_ROOT, file)} -> ${ref}`).toBe(true);
        expect(target.startsWith(skillDir), `${ref} leaves ${skill}`).toBe(true);
      }
    }
  });
});

describe('no file is duplicated across skills', () => {
  it('every file content is unique to one skill', () => {
    const owners = new Map();
    for (const skill of skillDirs) {
      for (const file of filesUnder(join(SKILLS_ROOT, skill))) {
        const content = readFileSync(file, 'utf-8');
        const other = owners.get(content);
        expect(
          other === undefined || other.skill === skill,
          `${relative(REPO_ROOT, file)} duplicates ${other && relative(REPO_ROOT, other.file)}; ` +
            'keep shared steps in the context skill and invoke it',
        ).toBe(true);
        owners.set(content, { skill, file });
      }
    }
  });
});

describe('shared steps live in one skill', () => {
  const CONTEXT = 'bmad-gh-story-context';
  const skillText = (skill) => readFileSync(join(SKILLS_ROOT, skill, 'SKILL.md'), 'utf-8');

  it('only the context skill resolves BMad config and reads the store config', () => {
    for (const skill of memberDirs.filter((name) => name !== CONTEXT)) {
      expect(skillText(skill), skill).not.toMatch(/uv run .*resolve_config\.py/);
      expect(skillText(skill), skill).not.toContain('needs BMad v7 with the Method module');
      expect(skillText(skill), skill).not.toContain('[tickets] store');
    }
  });

  it('only the context skill reads a ticket from a story branch name', () => {
    for (const skill of memberDirs.filter((name) => name !== CONTEXT)) {
      expect(skillText(skill), skill).not.toContain('<N>.<M>`, then');
      expect(skillText(skill), skill).not.toMatch(/legacy[^\n]*`<N>-<M>-<slug>`/i);
    }
  });

  it('routes scenario judgement through the shared context reference', () => {
    const context = skillText(CONTEXT);
    const scenariosPath = join(SKILLS_ROOT, CONTEXT, 'references/bmad-scenarios.md');
    const templatePath = join(SKILLS_ROOT, CONTEXT, 'references/rules-template.toml');
    expect(context).toMatch(/read `references\/bmad-scenarios\.md`/);
    expect(existsSync(scenariosPath)).toBe(true);
    expect(existsSync(templatePath)).toBe(true);
    const scenarios = readFileSync(scenariosPath, 'utf-8');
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
      '本仓统一要求 `review=medium`（BMAD v7.3+）',
      '高风险、安全、迁移、权限、共享契约与治理改动也使用 `medium`',
      '完整评审使用合法兼容映射 `thorough`',
      'bmad-agent-dev',
      '`bmad-agent-dev` auto',
      '`ORCHESTRATE`',
      '`bmad-loop`',
      '`[stories] source = "tickets"`',
      'worktree isolation',
      'bmad-code-review',
      'bmad-tea-test-design',
      'bmad-tea-automate',
      'bmad-tea-test-review',
      'bmad-tea-trace',
      '{test_artifacts}',
      'gate-decision',
      'CONFIRMED',
      'fail-closed',
      'waiver',
      'bmad-project-context',
      'bmad-walkthrough',
      'bmad-deep-recon',
      'bmad-distill',
      'John',
      'Sally',
      'Winston',
      'Sofia',
      'bmad-review',
      'lenses',
      'bmad-customize',
      'bmad-retrospective',
      'bmad-toolsmith',
      'Story Sync CI 只回写',
      '不清理开发机 worktree',
      'customize.toml',
      'rules.toml',
      'config.user.toml',
      'https://docs.bmad-method.org/start/how-bmad-works/',
      'https://docs.bmad-method.org/build/autonomous-development-loops/',
      'https://github.com/bmad-code-org/BMAD-METHOD',
    ]) {
      expect(scenarios, token).toContain(token);
    }
    expect(scenarios).not.toContain('或在 PR 上追加 Story Review');
    expect(scenarios).not.toMatch(/review=high|high\/thorough/i);
    expect(scenarios).not.toMatch(/\bL[0-4]\b|分级|分档/);
  });

  it('the CI workflow only runs the script Story Sync installs beside it', () => {
    const sync = join(SKILLS_ROOT, 'bmad-gh-story-sync');
    const workflow = readFileSync(join(sync, 'assets/bmad-story-sync.yml'), 'utf-8');
    const installed = '.github/scripts/bmad-story-sync.mjs';
    expect(workflow).toContain(`node ${installed}`);
    expect(skillText('bmad-gh-story-sync')).toContain(
      `cp "{skill-root}/scripts/sync-github-status.mjs" ${installed}`,
    );
    expect(workflow).not.toMatch(/tickets\.py|resolve_config\.py|gh (api|issue|pr) /);
  });
});

describe('workflows pin every action to a full commit SHA with a tag comment', () => {
  const SHA = /^[0-9a-f]{40}$/;
  const TAG_COMMENT = /^v\d/;
  const workflows = {
    ci: readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf-8'),
    release: readFileSync(join(REPO_ROOT, '.github/workflows/release.yml'), 'utf-8'),
    template: readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-story-sync/assets/bmad-story-sync.yml'),
      'utf-8',
    ),
    autopilot: readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-autopilot/assets/bmad-gh-autopilot.yml'),
      'utf-8',
    ),
  };

  const actions = (text) =>
    [...text.matchAll(/^\s*-?\s*uses:\s*([^@\s]+)@(\S+)(?:\s+#\s*(\S.*))?$/gm)].map(
      ([, action, ref, comment]) => ({ action, ref, comment }),
    );

  it.each(Object.keys(workflows))(
    '%s: every action uses a full SHA and carries its tag as a comment',
    (name) => {
      const uses = actions(workflows[name]);
      expect(uses.length).toBeGreaterThan(0);
      for (const { action, ref, comment } of uses) {
        expect(ref, action).toMatch(SHA);
        expect(comment, action).toMatch(TAG_COMMENT);
      }
    },
  );

  it('ci: the BMad checkout is pinned to a full SHA', () => {
    const ref = workflows.ci.match(
      /repository: bmad-code-org\/BMAD-METHOD\n(?:\s*#.*\n)*\s*ref: (\S+)/,
    );
    expect(ref?.[1]).toMatch(SHA);
  });

  it('the templates and this repository pin the same setup-uv commit', () => {
    const pin = (text) => actions(text).find(({ action }) => action === 'astral-sh/setup-uv')?.ref;
    expect(pin(workflows.template)).toBe(pin(workflows.ci));
    expect(pin(workflows.autopilot)).toBe(pin(workflows.ci));
    expect(pin(workflows.release)).toBe(pin(workflows.ci));
  });

  it('the release workflow reuses the CI checkout and setup-node pins', () => {
    const pin = (text, action) => actions(text).find((entry) => entry.action === action)?.ref;
    expect(pin(workflows.release, 'actions/checkout')).toBe(pin(workflows.ci, 'actions/checkout'));
    expect(pin(workflows.release, 'actions/setup-node')).toBe(
      pin(workflows.ci, 'actions/setup-node'),
    );
  });
});

describe('automatic GitHub Release workflow', () => {
  const release = readFileSync(join(REPO_ROOT, '.github/workflows/release.yml'), 'utf-8');

  it('runs only for v* tag pushes with sole contents: write permission', () => {
    expect(release).toMatch(/^on:\n {2}push:\n {4}tags: \['v\*'\]$/m);
    const permissions = release.match(
      /^permissions:\n((?:[ ]{2}[a-z-]+: (?:read|write|none)\n)+)/m,
    )?.[1];
    expect(
      permissions
        ?.trim()
        .split('\n')
        .map((line) => line.trim()),
    ).toEqual(['contents: write']);
  });

  it('checks out the pushed tag without persisting credentials and installs locked dependencies', () => {
    const checkout = workflowStepBlock(release, '- uses: actions/checkout@');
    expect(checkout).toContain(`ref: ${ghExpr('github.ref')}`);
    expect(checkout).toContain('fetch-depth: 0');
    expect(checkout).toContain('persist-credentials: false');
    expect(release).toMatch(
      /- uses: actions\/setup-node@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+node-version: 26\n\s+cache: npm/,
    );
    expect(release).toContain('npm ci');
  });

  it('reuses release-check for the existing tag before creating notes automatically', () => {
    const verify = release.indexOf(
      'node scripts/release-check.mjs --verify-tag "$RELEASE_TAG" --timeout-ms 900000',
    );
    const remoteTag = release.indexOf(
      'gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$RELEASE_TAG"',
    );
    const publish = release.indexOf(
      'gh release create "$RELEASE_TAG" --verify-tag --generate-notes',
    );
    const install = release.indexOf('npm ci');

    expect(install).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(install);
    expect(remoteTag).toBeGreaterThan(verify);
    expect(publish).toBeGreaterThan(remoteTag);
    expect(release).toContain(`RELEASE_TAG: ${ghExpr('github.ref_name')}`);
    expect(release).toContain(`GH_TOKEN: ${ghExpr('github.token')}`);
    expect(release).not.toContain('npm run check');
    expect(release).not.toContain('npm test');
    expect(release).not.toContain('resolve_config.py');
    expect(release).not.toContain('bmad-gh-autopilot.mjs --check');
  });

  it('gives release-check enough timeout for the full test suite', () => {
    expect(release).toContain(
      'node scripts/release-check.mjs --verify-tag "$RELEASE_TAG" --timeout-ms 900000',
    );
    expect(release).toContain('timeout-minutes: 30');
  });

  it('blocks the Release if the remote tag moved after local validation', () => {
    const localTagSha = 'a'.repeat(40);
    const remoteTagSha = 'b'.repeat(40);
    const apiCall = ['api', 'repos/acme/bmad-gh/git/ref/tags/v0.2.0', '--jq', '.object.sha'];

    const moved = runReleasePublishStep(release, { localTagSha, remoteTagSha });
    expect(moved.result.status).not.toBe(0);
    expect(moved.result.stdout + moved.result.stderr).toMatch(/changed/i);
    expect(moved.calls).toEqual([apiCall]);

    const stable = runReleasePublishStep(release, { localTagSha, remoteTagSha: localTagSha });
    expect(stable.result.status, stable.result.stderr).toBe(0);
    expect(stable.calls).toEqual([
      apiCall,
      ['release', 'create', 'v0.2.0', '--verify-tag', '--generate-notes'],
    ]);
  });

  it('does not publish to npm or depend on extra secrets', () => {
    expect(release).not.toMatch(/\bnpm publish\b/);
    expect(release).not.toContain('NPM_TOKEN');
    expect(release).not.toContain('secrets.');
  });
});

describe('CI and Story Sync workflow behavior', () => {
  const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf-8');
  const installedSyncWorkflow = join(REPO_ROOT, '.github/workflows/bmad-story-sync.yml');
  const installedSyncScript = join(REPO_ROOT, '.github/scripts/bmad-story-sync.mjs');
  const syncSkillRoot = join(SKILLS_ROOT, 'bmad-gh-story-sync');
  const template = readFileSync(
    join(SKILLS_ROOT, 'bmad-gh-story-sync/assets/bmad-story-sync.yml'),
    'utf-8',
  );

  it('ci runs npm checks and tests plus both BMad validators', () => {
    for (const token of [
      'npm ci',
      'npm run check',
      'npm test',
      'validate_manifests.py',
      'validate_skills.py --strict',
    ]) {
      expect(ci, token).toContain(token);
    }
  });

  it('ci triggers check for slash-containing branches on push and pull_request', () => {
    expect(ci).toMatch(
      /^on:\n {2}push:\n {4}branches: \['\*\*'\]\n {2}pull_request:\n {4}branches: \['\*\*'\]$/m,
    );
    expect(ci).not.toMatch(/^ {4}branches: \['\*'\]$/m);
    expect(ci).toContain('  check:');
  });

  it('Story Sync CI keeps the completed-close guard, event repo, and file-scoped staging', () => {
    for (const token of [
      'types: [closed]',
      "state_reason == 'completed'",
      '--issue "$ISSUE_NUMBER" --event-repo "$GITHUB_REPOSITORY"',
      'contents: write',
      'issues: write',
      'pull-requests: read',
      'git --literal-pathspecs add --pathspec-from-file="$FILES"',
      'ssh-key:',
    ]) {
      expect(template, token).toContain(token);
    }
  });

  it('Story Sync selects SSH Deploy Key or GITHUB_TOKEN HTTPS from the checkout remote', () => {
    const template = readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-story-sync/assets/bmad-story-sync.yml'),
      'utf-8',
    );
    const checkout = workflowStepBlock(template, '- uses: actions/checkout@');
    expect(checkout).toContain(`ssh-key: ${ghExpr('secrets.TICKET_SYNC_DEPLOY_KEY')}`);
    expect(template.match(/secrets\.TICKET_SYNC_DEPLOY_KEY/g)).toHaveLength(1);

    const ssh = runGitAuthSelectionStep(
      template,
      'Select ticket sync push authentication',
      'git@github.com:acme/demo.git',
    );
    expect(ssh.status, ssh.stderr).toBe(0);
    expect(ssh.stdout).toMatch(/SSH deploy key/i);

    const https = runGitAuthSelectionStep(
      template,
      'Select ticket sync push authentication',
      'https://github.com/acme/demo.git',
    );
    expect(https.status, https.stderr).toBe(0);
    expect(https.stdout).toMatch(/GITHUB_TOKEN\/HTTPS/);

    const invalid = runGitAuthSelectionStep(
      template,
      'Select ticket sync push authentication',
      'file:///tmp/demo.git',
    );
    expect(invalid.status).not.toBe(0);
  });

  it('installs the Story Sync workflow and runner byte-for-byte from the skill', () => {
    expect(
      Buffer.compare(
        readFileSync(installedSyncWorkflow),
        readFileSync(join(syncSkillRoot, 'assets/bmad-story-sync.yml')),
      ),
    ).toBe(0);
    expect(
      Buffer.compare(
        readFileSync(installedSyncScript),
        readFileSync(join(syncSkillRoot, 'scripts/sync-github-status.mjs')),
      ),
    ).toBe(0);
    expect(
      Buffer.compare(
        readFileSync(join(REPO_ROOT, '.github/scripts/github-core.mjs')),
        readFileSync(join(SKILLS_ROOT, 'bmad-gh-github-ops/scripts/github-core.mjs')),
      ),
    ).toBe(0);
    expect(readFileSync(join(syncSkillRoot, 'SKILL.md'), 'utf-8')).toContain(
      'cp "{skill-root}/../bmad-gh-github-ops/scripts/github-core.mjs" .github/scripts/github-core.mjs',
    );
  });

  it('installed Story Sync CI runs only for a completed issue close with minimal permissions', () => {
    const installed = readFileSync(installedSyncWorkflow, 'utf-8');
    expect(installed).toMatch(/^on:\n[ ]{2}issues:\n[ ]{4}types: \[closed\]$/m);
    expect(installed).toContain("if: github.event.issue.state_reason == 'completed'");
    const permissions = installed.match(
      /^permissions:\n((?:[ ]{2}[a-z-]+: (?:read|write|none)\n)+)/m,
    )?.[1];
    expect(
      permissions
        ?.trim()
        .split('\n')
        .map((line) => line.trim()),
    ).toEqual(['contents: write', 'issues: write', 'pull-requests: read']);
  });

  it('the installed Story Sync workflow, template and CI pin the same setup-uv commit', () => {
    const pin = (text) =>
      text.match(/^\s*-?\s*uses:\s*astral-sh\/setup-uv@([0-9a-f]{40})\s+#\s*v/m)?.[1];
    const installed = readFileSync(installedSyncWorkflow, 'utf-8');
    expect(pin(installed)).toMatch(/^[0-9a-f]{40}$/);
    expect(pin(installed)).toBe(pin(template));
    expect(pin(installed)).toBe(pin(ci));
  });

  it('Story Sync supports same-repo closes plus manual, scheduled, and validated dispatch entry points', () => {
    expect(template).toMatch(/^on:\n {2}issues:\n {4}types: \[closed\]$/m);
    expect(template).toContain('  workflow_dispatch:\n');
    expect(template).toContain('  repository_dispatch:\n    types: [bmad-story-sync-closed]');
    expect(template).toContain('  schedule:\n');
    expect(template).toContain(
      "if: github.event.issue.state_reason == 'completed' || github.event_name == 'workflow_dispatch' || github.event_name == 'repository_dispatch' || github.event_name == 'schedule'",
    );
    expect(template).toContain('--issue "$ISSUE_NUMBER" --event-repo "$GITHUB_REPOSITORY"');
    expect(template).toContain('node .github/scripts/bmad-story-sync.mjs --workflow-plan');
    expect(template).toContain('node .github/scripts/bmad-story-sync.mjs --dispatch');
  });

  it('Story Sync isolates issue, code, bridge, and deploy secrets by step', () => {
    expect(template.match(/secrets\.TICKET_SYNC_DEPLOY_KEY/g)).toHaveLength(1);
    expect(template.match(/secrets\.TICKET_ISSUE_TOKEN/g)).toHaveLength(1);
    expect(template).not.toContain('TICKET_BRIDGE_TOKEN');
    expect(template).not.toMatch(/^\s*GITHUB_TOKEN:/m);

    const checkout = workflowStepBlock(template, '- uses: actions/checkout@');
    expect(checkout).toContain(`ssh-key: ${ghExpr('secrets.TICKET_SYNC_DEPLOY_KEY')}`);
    expect(checkout).not.toContain('TICKET_ISSUE_TOKEN');

    const sameRepo = workflowStepBlock(
      template,
      '- name: Mirror the closed issue into the ticket tree',
    );
    expect(sameRepo).toContain(`GH_TOKEN: ${ghExpr('github.token')}`);
    expect(sameRepo).toContain(
      `DEFAULT_BRANCH: ${ghExpr('github.event.repository.default_branch')}`,
    );
    expect(sameRepo).not.toContain('TICKET_ISSUE_TOKEN');
    expect(sameRepo).not.toContain('TICKET_BRIDGE_TOKEN');

    const external = workflowStepBlock(
      template,
      '- name: Mirror the external issue repository into the ticket tree',
    );
    expect(external).toContain(`GH_TOKEN: ${ghExpr('github.token')}`);
    expect(external).toContain(`TICKET_ISSUE_TOKEN: ${ghExpr('secrets.TICKET_ISSUE_TOKEN')}`);
    expect(external).toContain(
      `DEFAULT_BRANCH: ${ghExpr('github.event.repository.default_branch')}`,
    );
    expect(external).not.toContain('TICKET_BRIDGE_TOKEN');
    expect(external).not.toContain('TICKET_SYNC_DEPLOY_KEY');

    const commit = workflowStepBlock(template, '- name: Commit and push');
    expect(commit).not.toContain('GH_TOKEN');
    expect(commit).not.toContain('TICKET_');
    expect(commit).not.toContain('secrets.');
    expect(commit).not.toContain('actions/upload-artifact');
  });

  it('Story Sync event bridge is a minimal issue-repo relay with the four-field payload', () => {
    const bridgePath = join(syncSkillRoot, 'assets/bmad-story-sync-bridge.yml');
    expect(existsSync(bridgePath)).toBe(true);
    const bridge = readFileSync(bridgePath, 'utf-8');
    expect(bridge).toMatch(/^on:\n {2}issues:\n {4}types: \[closed\]$/m);
    expect(bridge).toContain("if: github.event.issue.state_reason == 'completed'");
    expect(bridge).toMatch(/^permissions: \{\}$/m);
    expect(bridge).not.toMatch(/\buses:/);
    expect(bridge).not.toContain('actions/checkout');
    expect(bridge).not.toMatch(/gh (?:issue (?:edit|comment|close)|label)/);
    expect(bridge.match(/secrets\.TICKET_BRIDGE_TOKEN/g)).toHaveLength(1);
    expect(bridge).not.toContain('TICKET_ISSUE_TOKEN');
    expect(bridge).not.toContain('TICKET_SYNC_DEPLOY_KEY');
    expect(bridge).not.toContain('github.token');
    expect(bridge).toContain('TICKET_BRIDGE_TARGET_REPO');
    expect(bridge).toContain('bmad-story-sync-closed');
    expect(template).toContain('types: [bmad-story-sync-closed]');

    const result = runBridgeDispatchStep(bridge, {
      TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
      TICKET_BRIDGE_TARGET_REPO: 'acme/shop',
      EVENT_REPO: 'acme/planning',
      ISSUE_NUMBER: '63',
      STATE_REASON: 'completed',
      GITHUB_TOKEN: 'github-token-sentinel',
      TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
      GITHUB_SERVER_URL: 'https://github.com',
    });
    expect(result.result.status, result.result.stderr).toBe(0);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].args).toEqual([
      'api',
      '--method',
      'POST',
      'repos/acme/shop/dispatches',
      '--input',
      '-',
    ]);
    expect(JSON.parse(result.calls[0].input)).toEqual({
      event_type: 'bmad-story-sync-closed',
      client_payload: {
        kind: 'story-sync',
        event_repo: 'acme/planning',
        issue: 63,
        state_reason: 'completed',
      },
    });
    expect(result.calls[0].secretEnv).toEqual({ GH_TOKEN: 'bridge-token-sentinel' });
    for (const sentinel of [
      'bridge-token-sentinel',
      'github-token-sentinel',
      'issue-token-sentinel',
    ]) {
      expect(result.result.stdout + result.result.stderr).not.toContain(sentinel);
    }

    const ghe = runBridgeDispatchStep(bridge, {
      TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
      TICKET_BRIDGE_TARGET_REPO: 'ghe.example/acme/shop',
      EVENT_REPO: 'acme/planning',
      GITHUB_SERVER_URL: 'https://ghe.example',
      ISSUE_NUMBER: '63',
      STATE_REASON: 'completed',
    });
    expect(ghe.result.status, ghe.result.stderr).toBe(0);
    expect(JSON.parse(ghe.calls[0].input).client_payload.event_repo).toBe(
      'ghe.example/acme/planning',
    );
    expect(ghe.calls[0].args).toEqual([
      'api',
      '--hostname',
      'ghe.example',
      '--method',
      'POST',
      'repos/acme/shop/dispatches',
      '--input',
      '-',
    ]);
    expect(ghe.calls[0].secretEnv).toEqual({
      GH_ENTERPRISE_TOKEN: 'bridge-token-sentinel',
      GH_HOST: 'ghe.example',
    });

    for (const invalidEnv of [
      { STATE_REASON: 'not_planned' },
      { ISSUE_NUMBER: '63; echo injected' },
      { TICKET_BRIDGE_TARGET_REPO: 'invalid-target' },
      { TICKET_BRIDGE_TOKEN: '' },
    ]) {
      const invalid = runBridgeDispatchStep(bridge, {
        TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
        TICKET_BRIDGE_TARGET_REPO: 'acme/shop',
        EVENT_REPO: 'acme/planning',
        ISSUE_NUMBER: '63',
        STATE_REASON: 'completed',
        ...invalidEnv,
      });
      expect(invalid.result.status).not.toBe(0);
      expect(invalid.calls).toEqual([]);
      expect(invalid.result.stdout + invalid.result.stderr).not.toContain('bridge-token-sentinel');
    }
  });

  it('Story Sync skill documents external tokens and the issue-repo bridge without code checkout', () => {
    const sync = readFileSync(join(SKILLS_ROOT, 'bmad-gh-story-sync/SKILL.md'), 'utf-8');
    const setup = readFileSync(join(SKILLS_ROOT, 'bmad-gh-story-setup-ci/SKILL.md'), 'utf-8');
    for (const text of [sync, setup]) {
      expect(text).toContain('TICKET_ISSUE_TOKEN');
      expect(text).toContain('TICKET_BRIDGE_TOKEN');
      expect(text).toContain('TICKET_BRIDGE_TARGET_REPO');
      expect(text).toContain('workflow_dispatch');
      expect(text).toContain('repository_dispatch');
      expect(text).toContain('TICKET_SYNC_DEPLOY_KEY');
    }
    expect(sync).toContain('assets/bmad-story-sync-bridge.yml');
    expect(sync).not.toContain('A workflow here never sees those issues close');
    expect(setup).not.toContain('issues in this repository');
  });
});

describe('workflow skill safety contracts', () => {
  const skillText = (skill) => readFileSync(join(SKILLS_ROOT, skill, 'SKILL.md'), 'utf-8');

  it('Story Review requires an open PR, a clean worktree, and commits a plan-only review block', () => {
    const review = skillText('bmad-gh-story-review');
    expect(review).toContain('state is not `OPEN`');
    expect(review).toContain('git status --porcelain');
    expect(review).toContain('如果只有 `{plan_file}` 改变');
    expect(review).not.toContain('sole reviewer');
    expect(review).toContain('Review is completed by the agent independently');
    expect(review).not.toContain('high review depth');
  });

  it('uses unified medium review with v7.2.1 thorough compatibility in Story Build and Story Review', () => {
    const build = skillText('bmad-gh-story-build');
    for (const token of [
      'review=medium',
      'BMAD v7.3+',
      '`bmad-build` 兼容入口不接受 `medium`/`high`',
      '`thorough` 兼容映射',
      '独立评审与 subagent',
    ]) {
      expect(build, token).toContain(token);
    }
    expect(build).not.toMatch(/review=high|high\/thorough/i);

    const review = skillText('bmad-gh-story-review');
    for (const token of [
      'review=medium',
      'BMAD v7.3+',
      'BMAD v7.2.1',
      '`thorough` compatibility mapping',
      'never pass `medium`/`high`',
      'independent review',
      'fixed TEA gates',
    ]) {
      expect(review, token).toContain(token);
    }
    expect(review).toMatch(/subagent\s+capability/);
    expect(review).not.toMatch(/high review depth|review=high|high\/thorough/i);
  });

  it('Story Open PR refreshes shared labels when updating an existing PR', () => {
    const openPr = skillText('bmad-gh-story-open-pr');
    expect(openPr).toContain('continue with Phase 4');
    expect(openPr).toContain('gh pr edit <number> --add-label');
    expect(openPr).toContain('Apply the shared labels to the issue');
    expect(openPr).not.toContain('then continue with Phase 6');
  });
});

describe('C1–C4 controlled GitHub sync and handoff contracts', () => {
  const skillText = (skill) => readFileSync(join(SKILLS_ROOT, skill, 'SKILL.md'), 'utf-8');

  it('documents dual code/issue repository routing across manual story skills', () => {
    const expectations = {
      'bmad-gh-story-context': [
        'resolve-repo.mjs',
        'code_repo',
        'issue_repo',
        'issue_repo_qualified',
        'same_repo',
        'HOST/OWNER/REPO',
        'gh pr',
      ],
      'bmad-gh-story-init': [
        'issueRepo',
        'codeRepo',
        'tracker_id',
        'remote',
        'feedback_accepted: true',
        'bmad-gh-feedback:accept',
        'install-autopilot.mjs',
        '--disabled',
      ],
      'bmad-gh-story-build': ['issue_repo', 'code_repo', 'remote'],
      'bmad-gh-story-open-pr': [
        'issueRepo',
        'codeRepo',
        'Closes {issue-prefix}#{issue_number}',
        'PR 与 issue',
      ],
      'bmad-gh-story-sync': ['issueRepo', 'codeRepo', '--event-repo', '合并证明'],
      'bmad-gh-story-sync-content': [
        'issueRepo',
        'codeRepo',
        'remote_missing',
        'remote_repo_mismatch',
      ],
      'bmad-gh-story-pr-check': ['codeRepo', 'issue_ref', '源仓库前缀'],
      'bmad-gh-github-ops': ['issue_repo', 'code_repo', 'same_repo', 'issue_ref'],
    };
    for (const [skill, tokens] of Object.entries(expectations)) {
      const content = skillText(skill);
      for (const token of tokens) {
        expect(content, `${skill}: ${token}`).toContain(token);
      }
    }
    expect(skillText('bmad-gh-story-open-pr')).not.toContain('{repo}');
    expect(skillText('bmad-gh-story-sync')).not.toContain('{repo}');
    expect(skillText('bmad-gh-story-context')).toContain('--allow-unconfigured');
    expect(skillText('bmad-gh-story-pr-check')).toContain('[host/]owner/repo');
  });

  it('C1 documents safe content sync through tickets.py body with dry-run/check and conflict codes', () => {
    const content = skillText('bmad-gh-story-sync-content');
    for (const token of [
      'tickets.py body',
      '--dry-run',
      '--check',
      'remote_edited',
      'both_changed',
      'baseline_missing',
      '状态标签',
      '其他 GitHub 仓库',
    ]) {
      expect(content, token).toContain(token);
    }
  });

  it('Story Init excludes accepted feedback tickets and halts on mismatched tracker remotes', () => {
    const content = skillText('bmad-gh-story-init');
    expect(content).toContain('Explicitly exclude accepted external-feedback tickets');
    expect(content).toContain('feedback_accepted: true');
    expect(content).toContain('bmad-gh-feedback:accept');
    expect(content).toContain('must never create a second issue');
    expect(content).toContain(
      'Validates that every formal ticket already has a matching live Issue in `issueRepo`',
    );
    expect(content).toContain('never creates missing Issues');
    expect(content).toContain('points to another repository, HALT');
  });

  it('C2 keeps Story Build ownership/stop_after explicit and emits structured side effects without markers', () => {
    const build = skillText('bmad-gh-story-build');
    expect(existsSync(join(SKILLS_ROOT, 'bmad-gh-story-build/scripts/story-handoff.mjs'))).toBe(
      true,
    );
    for (const token of [
      'ownership=bmad-gh|caller',
      'stop_after=claim|worktree|build',
      '{skill-root}/scripts/story-handoff.mjs',
      'side_effects.executed',
      'side_effects.unexecuted',
      'caller_actions',
      '不读取或写入',
      '默认不传参数',
    ]) {
      expect(build, token).toContain(token);
    }
    const script = readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-story-build/scripts/story-handoff.mjs'),
      'utf-8',
    );
    expect(script).not.toMatch(/writeFile|appendFile|mkdir|renameSync/);
  });

  it('C3 exposes exactly the five low-risk atomic actions and shared module contract', () => {
    const ops = skillText('bmad-gh-github-ops');
    for (const token of [
      'find-issue',
      'ensure-issue-ref',
      'update-status',
      'pr-checks',
      'comment',
      '--dry-run',
      '--expected-head',
      'no-checks',
      'github-core.mjs',
      '退出码',
    ]) {
      expect(ops, token).toContain(token);
    }
  });

  it('C4 keeps manual PR checks bounded, five-state, and explicit about untrusted failure data', () => {
    const prCheck = skillText('bmad-gh-story-pr-check');
    for (const token of [
      'green',
      'pending',
      'failed',
      'timeout',
      'no-checks',
      '0..60',
      'failed_checks',
      '不可信',
      '不执行长时间',
    ]) {
      expect(prCheck, token).toContain(token);
    }
  });

  it('routes the new controlled sync, PR check, and atomic CLI entries through bmod help', () => {
    const routing = readFileSync(join(SKILLS_ROOT, RECORD, 'help/routing.toml'), 'utf-8');
    for (const token of [
      'recommend = "bmad-gh-story-sync-content"',
      'recommend = "bmad-gh-story-pr-check"',
      'recommend = "bmad-gh-github-ops"',
    ]) {
      expect(routing).toContain(token);
    }
  });
});

describe('BMAD Autopilot skills and workflow contracts', () => {
  const autopilotRoot = join(SKILLS_ROOT, 'bmad-gh-autopilot');
  const setupRoot = join(SKILLS_ROOT, 'bmad-gh-story-setup-autopilot');
  const template = readFileSync(join(autopilotRoot, 'assets/bmad-gh-autopilot.yml'), 'utf-8');
  const installedWorkflow = readFileSync(
    join(REPO_ROOT, '.github/workflows/bmad-gh-autopilot.yml'),
    'utf-8',
  );
  const skillText = readFileSync(join(autopilotRoot, 'SKILL.md'), 'utf-8');
  const setupText = readFileSync(join(setupRoot, 'SKILL.md'), 'utf-8');
  const autonomyPath = join(autopilotRoot, 'references/autonomy-model.md');
  const templatePolicyPath = join(autopilotRoot, 'assets/gh-intake.toml');

  it('keeps both autopilot skills self-contained with complete metadata', () => {
    for (const root of [autopilotRoot, setupRoot]) {
      expect(existsSync(join(root, 'SKILL.md'))).toBe(true);
      expect(existsSync(join(root, 'bmod.toml'))).toBe(true);
    }
    for (const rel of [
      'bmod.toml',
      'scripts/autopilot.mjs',
      'assets/bmad-gh-autopilot.yml',
      'assets/gh-intake.toml',
      'references/autonomy-model.md',
    ]) {
      expect(existsSync(join(autopilotRoot, rel)), rel).toBe(true);
    }
    expect(skillText).toContain('./scripts/autopilot.mjs');
    expect(skillText).toContain('./assets/bmad-gh-autopilot.yml');
    expect(skillText).toContain('./assets/gh-intake.toml');
    expect(skillText).toContain('./references/autonomy-model.md');
    expect(skillText).toContain('自主执行与人工闸门');
    expect(setupText).toContain('bmad-gh-autopilot');
    expect(setupText).toContain('install-autopilot.mjs');
    expect(setupText).toMatch(/覆盖|overwrite/i);
    expect(setupText).toMatch(/权限|permissions/i);
    expect(setupText).toMatch(/密钥|secret/i);
    expect(setupText).toContain('受控无人值守');
    expect(setupText).toContain('enabled = false');
    expect(setupText).toMatch(/默认集成|默认启用/);
    expect(setupText).toContain('auto_merge = false');
    expect(setupText).not.toMatch(/\bL[0-4]\b/);
  });

  it('documents autonomous execution, human gates, and conservative template defaults', () => {
    expect(existsSync(autonomyPath)).toBe(true);
    const autonomy = readFileSync(autonomyPath, 'utf-8');
    for (const token of [
      '# 自主执行与人工闸门',
      '开始前',
      '`refined`',
      '验收条件',
      '`after`/blocked-by',
      '`tickets.py next --synced`',
      '租约冲突',
      '`exclude_labels`',
      '`allowed_paths`',
      '`forbid_paths`',
      '`max_changed_files`',
      '`max_parallel`',
      '`max_daily_runs`',
      '`lease_ttl_minutes`',
      '`execution_timeout_minutes`',
      '`implement_timeout_minutes`',
      '`review_timeout_minutes`',
      '`autopilot-recovery/`',
      '`bmad-code-review`',
      '`thorough` 兼容映射',
      '独立多代理评审',
      '`models.roles`/`models.profiles`',
      'issue → consume → TEA test-design → implement (TEA automate/TDD) → code review → TEA test-review + trace → PR → CI 绿灯 → auto_merge → 关闭关联 issue 并回写 done',
      'hitl=false',
      'auto_merge = true',
      'require_ci_green = true',
      '无需人工',
      'hitl=true',
      '已映射工单',
      '无需额外 intake 标签',
      '高风险',
      '安全',
      '迁移',
      '共享契约',
      '引擎本身不读取工单 `risk` 字段',
      '自动重试',
      'guardrail',
      'CI 失败',
      '冲突',
      'head 变化',
      '超过重试',
      'mode = "assist"',
      'content-drift',
      'needs-human',
      '只有列入 `consume.exclude_labels`',
      '`recovery_skipped`',
      'HITL',
      '工单属性',
      'review=medium',
      'deepseek-flash',
      '`none|quick|thorough|auto`',
      '独立执行',
      'bmad-agent-dev auto',
      '停在 `built`',
      'Story Sync',
      'intake.mode = "auto"',
      'consume.mode = "auto"',
      'enabled = false',
      'auto_merge = false',
      '显式',
    ]) {
      expect(autonomy, token).toContain(token);
    }
    expect(autonomy).not.toMatch(/implement.*review.*共享绝对截止时间|共享执行预算/);
    expect(autonomy).not.toMatch(/review=high|high\/thorough|deepseek-v4-pro/i);
    expect(autonomy).not.toMatch(/\bL[0-4]\b|分级|分档/);

    for (const token of [
      '自主执行与人工闸门',
      'hitl` 是工单属性',
      '`auto_merge = false`',
      '人工闸门',
      '`require_ci_green = true`',
      '自动重试',
      '引擎不读取 `risk` 字段',
    ]) {
      expect(skillText, token).toContain(token);
    }
    for (const token of ['review=medium', 'deepseek-flash']) {
      expect(skillText, token).toContain(token);
    }
    expect(skillText).not.toMatch(/review=high|high\/thorough|deepseek-v4-pro/i);
    expect(skillText).not.toMatch(/\bL[0-4]\b|分级|分档/);

    const templatePolicy = readFileSync(templatePolicyPath, 'utf-8');
    for (const token of ['guardrails', '受控无人值守', 'require_ci_green', 'auto_merge']) {
      expect(templatePolicy, token).toContain(token);
    }
    expect(templatePolicy).not.toMatch(/\bL[0-4]\b|分级|分档/);
  });

  it('installs the autopilot workflow and scripts byte-for-byte while keeping auto_merge distinct', () => {
    expect(
      Buffer.compare(
        readFileSync(join(REPO_ROOT, '.github/scripts/bmad-gh-autopilot.mjs')),
        readFileSync(join(autopilotRoot, 'scripts/autopilot.mjs')),
      ),
    ).toBe(0);
    expect(
      Buffer.compare(
        readFileSync(join(REPO_ROOT, '.github/scripts/triage-pipeline.mjs')),
        readFileSync(join(autopilotRoot, 'scripts/triage-pipeline.mjs')),
      ),
    ).toBe(0);
    expect(
      Buffer.compare(
        readFileSync(join(REPO_ROOT, '.github/workflows/bmad-gh-autopilot.yml')),
        readFileSync(join(autopilotRoot, 'assets/bmad-gh-autopilot.yml')),
      ),
    ).toBe(0);
    expect(
      Buffer.compare(
        readFileSync(join(REPO_ROOT, '.github/scripts/github-core.mjs')),
        readFileSync(join(SKILLS_ROOT, 'bmad-gh-github-ops/scripts/github-core.mjs')),
      ),
    ).toBe(0);
    expect(setupText).toContain('github-core.mjs');
    const installedPolicy = readFileSync(join(REPO_ROOT, '_bmad/custom/gh-intake.toml'), 'utf-8');
    const templatePolicy = readFileSync(join(autopilotRoot, 'assets/gh-intake.toml'), 'utf-8');
    const withoutCommentLines = (source) =>
      source
        .split(/\r?\n/)
        .filter((line) => !/^\s*#/.test(line))
        .join('\n');
    const installedConfig = withoutCommentLines(installedPolicy);
    const templateConfig = withoutCommentLines(templatePolicy);
    expect(installedConfig).toContain('version = 2');
    expect(installedConfig.match(/mode = "auto"/g)?.length).toBe(2);
    expect(installedConfig).toContain('auto_merge = true');
    expect(installedConfig).toContain('mode = "proposal"');
    expect(installedConfig).toContain('model = "deepseek-flash"');
    expect(installedConfig).toContain('review_model = "deepseek-flash"');
    expect(templateConfig).toContain('version = 2');
    expect(templateConfig.match(/mode = "auto"/g)?.length).toBe(2);
    expect(templateConfig).toContain('auto_merge = false');
    expect(templateConfig).toContain('enabled = false');
    expect(templateConfig).toContain('model = "deepseek-flash"');
    expect(templateConfig).toContain('review_model = "deepseek-flash"');
    const normalizeAllowedPolicyDiff = (source) =>
      source
        .replace(/^mode = "(?:observe|auto)"$/gm, 'mode = "<mode>"')
        .replace(/^auto_merge = (?:true|false)$/gm, 'auto_merge = <bool>');
    expect(normalizeAllowedPolicyDiff(installedConfig)).toBe(
      normalizeAllowedPolicyDiff(templateConfig),
    );
    expect(installedWorkflow).toBe(template);
  });

  it('selects an existing intake policy after main checkout and falls back to the legacy path', () => {
    expect(installedWorkflow).toBe(template);
    const policySteps = [
      '- name: Plan, sync, commands, leases, and selection',
      '- name: Report plan failure',
      '- name: Collect sanitized triage input',
      '- name: Write back validated triage proposal',
      '- name: Collect untrusted feedback input',
      '- name: Write back validated proposal',
    ];
    expect([...template.matchAll(/--policy /g)]).toHaveLength(policySteps.length);
    for (const marker of policySteps) {
      const step = workflowStepBlock(template, marker);
      expect(step, marker).toContain('--policy "$POLICY_PATH"');
      expect(step, marker).not.toMatch(/--policy\s+_bmad\/custom\//);
    }

    const policyJobs = [
      'plan',
      'triage-collect',
      'triage-writeback',
      'feedback-collect',
      'feedback-writeback',
    ];
    const selectionMarker = '      - name: Select intake policy\n';
    expect(template.split(selectionMarker)).toHaveLength(policyJobs.length + 1);
    for (const job of policyJobs) {
      const start = template.search(new RegExp(`^  ${job}:\\s*$`, 'm'));
      expect(start, job).toBeGreaterThan(-1);
      const tail = template.slice(start + job.length + 3);
      const next = tail.search(/^ {2}[a-z][a-z0-9-]*:\s*$/m);
      const section = next < 0 ? tail : tail.slice(0, next);
      expect(section, job).toContain(selectionMarker);
      expect(section, job).toContain(`POLICY_PATH: ${ghExpr('steps.policy.outputs.path')}`);
      expect(section, job).toContain('--policy "$POLICY_PATH"');
      expect(section.indexOf('ref: main'), job).toBeGreaterThan(-1);
      expect(section.indexOf('ref: main'), job).toBeLessThan(section.indexOf(selectionMarker));
    }

    const checkouts = template.match(/ {6}- uses: actions\/checkout@[\s\S]*?(?=\n {6}- )/g) ?? [];
    expect(checkouts.length).toBeGreaterThan(0);
    for (const checkout of checkouts) {
      expect(checkout).toContain('ref: main');
      expect(checkout).not.toContain('github.event.pull_request.head');
    }

    const rendered = template
      .split(selectionMarker)
      .slice(1)
      .map((tail) => tail.slice(0, tail.indexOf('\n      - ')));
    for (const block of rendered) expect(block).toBe(rendered[0]);
    expect(rendered[0]).toContain('_bmad/custom/gh-intake.toml');
    expect(rendered[0]).toContain('_bmad/custom/gh-autopilot.toml');

    const both = runIntakePolicySelection(template, [
      '_bmad/custom/gh-intake.toml',
      '_bmad/custom/gh-autopilot.toml',
    ]);
    expect(both.result.status, both.result.stderr).toBe(0);
    expect(both.output).toBe('path=_bmad/custom/gh-intake.toml\n');

    const current = runIntakePolicySelection(template, ['_bmad/custom/gh-intake.toml']);
    expect(current.result.status, current.result.stderr).toBe(0);
    expect(current.output).toBe('path=_bmad/custom/gh-intake.toml\n');

    const legacy = runIntakePolicySelection(template, ['_bmad/custom/gh-autopilot.toml']);
    expect(legacy.result.status, legacy.result.stderr).toBe(0);
    expect(legacy.output).toBe('path=_bmad/custom/gh-autopilot.toml\n');

    const missing = runIntakePolicySelection(template, []);
    expect(missing.result.status).not.toBe(0);
    expect(missing.result.stderr).toContain('_bmad/custom/gh-intake.toml');
    expect(missing.result.stderr).toContain('_bmad/custom/gh-autopilot.toml');
    expect(missing.output).toBe('');
  });

  it('keeps Deploy Key authentication in plan checkout and out of consume and artifacts', () => {
    const [planPart, consumePart] = template.split(/^\s{2}consume:\s*$/m);
    expect(consumePart).toBeTruthy();
    expect(planPart.match(/secrets\.TICKET_SYNC_DEPLOY_KEY/g)).toHaveLength(1);
    const planCheckout = workflowStepBlock(planPart, '- uses: actions/checkout@');
    expect(planCheckout).toContain(`ssh-key: ${ghExpr('secrets.TICKET_SYNC_DEPLOY_KEY')}`);
    expect(consumePart).not.toContain('TICKET_SYNC_DEPLOY_KEY');
    expect(planPart).not.toContain('secrets.AUTOPILOT_GITHUB_TOKEN');
    expect(planPart).not.toMatch(/secrets\.(?:DEEPSEEK_API_KEY|OPENAI_API_KEY|AUTOPILOT_API_KEY)/);

    const consumeCheckout = consumePart.slice(
      consumePart.indexOf('- uses: actions/checkout@'),
      consumePart.indexOf('- uses: actions/setup-node@'),
    );
    expect(consumeCheckout).toContain('persist-credentials: false');
    expect(consumeCheckout).not.toContain('ssh-key:');
    const artifactStep = consumePart.slice(
      consumePart.indexOf('- uses: actions/upload-artifact@'),
      consumePart.indexOf('- name: Write consume job summary'),
    );
    expect(artifactStep).not.toContain('TICKET_SYNC_DEPLOY_KEY');
  });

  it('selects SSH Deploy Key or GITHUB_TOKEN HTTPS for Autopilot plan mirror pushes', () => {
    const [planPart] = template.split(/^\s{2}consume:\s*$/m);
    const checkout = workflowStepBlock(planPart, '- uses: actions/checkout@');
    expect(checkout).toContain(`ssh-key: ${ghExpr('secrets.TICKET_SYNC_DEPLOY_KEY')}`);

    const ssh = runGitAuthSelectionStep(
      template,
      'Select ticket mirror push authentication',
      'git@github.com:acme/demo.git',
    );
    expect(ssh.status, ssh.stderr).toBe(0);
    expect(ssh.stdout).toMatch(/SSH deploy key/i);

    const https = runGitAuthSelectionStep(
      template,
      'Select ticket mirror push authentication',
      'https://github.com/acme/demo.git',
    );
    expect(https.status, https.stderr).toBe(0);
    expect(https.stdout).toMatch(/GITHUB_TOKEN\/HTTPS/);
  });

  it('documents deploy key bypass and deterministic opt-in triage boundaries', () => {
    const autopilot = readFileSync(join(autopilotRoot, 'SKILL.md'), 'utf-8');
    const autonomy = readFileSync(autonomyPath, 'utf-8');
    const setup = readFileSync(join(setupRoot, 'SKILL.md'), 'utf-8');
    const storySync = readFileSync(join(SKILLS_ROOT, 'bmad-gh-story-sync/SKILL.md'), 'utf-8');
    const setupCi = readFileSync(join(SKILLS_ROOT, 'bmad-gh-story-setup-ci/SKILL.md'), 'utf-8');
    const reference = readFileSync(join(REPO_ROOT, 'docs/reference/autopilot.md'), 'utf-8');
    const testing = readFileSync(join(REPO_ROOT, 'docs/development/testing.md'), 'utf-8');
    const configuration = readFileSync(join(REPO_ROOT, 'docs/reference/configuration.md'), 'utf-8');
    for (const token of [
      'TICKET_SYNC_DEPLOY_KEY',
      'ssh-key',
      'Deploy Key',
      '规则集',
      '写权限',
      '未配置',
      'GITHUB_TOKEN',
      'HTTPS',
      '轮换',
    ]) {
      expect(autopilot, `autopilot: ${token}`).toContain(token);
      expect(reference, `reference: ${token}`).toContain(token);
    }
    for (const token of ['mktemp', 'umask 077', '仓库外']) {
      expect(reference, `reference: ${token}`).toContain(token);
    }
    for (const token of ['不回退关键词规则', '显式类型标签', 'proposal']) {
      expect(reference, `reference: ${token}`).toContain(token);
    }
    for (const [name, text] of [
      ['autopilot', autopilot],
      ['autonomy', autonomy],
      ['reference', reference],
      ['setup', setup],
    ]) {
      for (const token of ['intake.type_labels', 'intake.triage', 'epic', 'proposal']) {
        expect(text, `${name}: ${token}`).toContain(token);
      }
    }
    for (const [name, text] of [
      ['autopilot', autopilot],
      ['autonomy', autonomy],
      ['setup', setup],
    ]) {
      for (const token of ['OWNER', 'MEMBER']) {
        expect(text, `${name}: ${token}`).toContain(token);
      }
    }
    for (const token of ['owner', 'member']) {
      expect(reference, `reference: ${token}`).toContain(token);
    }
    for (const [name, text] of [
      ['story-sync', storySync],
      ['story-setup-ci', setupCi],
      ['setup-autopilot', setup],
    ]) {
      for (const token of ['TICKET_SYNC_DEPLOY_KEY', 'Deploy Key', '规则集', '未配置', 'HTTPS']) {
        expect(text, `${name}: ${token}`).toContain(token);
      }
    }
    for (const token of [
      'TICKET_SYNC_DEPLOY_KEY',
      'intake.type_labels',
      'intake.triage',
      'epic',
      'observe',
    ]) {
      expect(testing, `testing: ${token}`).toContain(token);
      expect(configuration, `configuration: ${token}`).toContain(token);
    }
  });

  it('triggers issue, comment, PR lifecycle, verified CI workflow completion, schedule, and manual plans', () => {
    for (const token of [
      'issues:',
      'types: [opened, edited, labeled, unlabeled, reopened, closed, assigned, unassigned]',
      'issue_comment:',
      'pull_request:',
      'types: [opened, synchronize, reopened, ready_for_review, closed]',
      'workflow_run:',
      'workflows: [CI, OpenCode v2 Host Regression]',
      'types: [completed]',
      'schedule:',
      'cron:',
      'workflow_dispatch:',
      'repository_dispatch:',
      'types: [bmad-autopilot-issue-event]',
      `group: bmad-gh-autopilot-plan-${ghExpr('github.repository')}`,
      `group: bmad-gh-autopilot-consume-${ghExpr('github.repository')}-${ghExpr('matrix.issue')}`,
      'cancel-in-progress: false',
    ]) {
      expect(template, token).toContain(token);
    }
    expect(template).toMatch(/cron: ['"]\*\/(?:15|20|30) /);
    expect(template).not.toContain('check_suite:');
    expect(template).not.toMatch(/workflows:\s*\[[^\]]*BMAD Intake/);
    expect(template.match(/^concurrency:/m)).toBeNull();
    const [planJob, consumeJob] = template.split(/^jobs:\s*$/m)[1].split(/^\s{2}consume:\s*$/m);
    const planHeader = planJob;
    const consumeHeader = consumeJob.split(/^\s{4}steps:\s*$/m)[0];
    expect(planHeader).toContain('    concurrency:');
    expect(planHeader).toContain(
      `      group: bmad-gh-autopilot-plan-${ghExpr('github.repository')}`,
    );
    expect(planHeader).toContain('      cancel-in-progress: false');
    expect(consumeHeader).toContain('    concurrency:');
    expect(consumeHeader).toContain(
      `      group: bmad-gh-autopilot-consume-${ghExpr('github.repository')}-${ghExpr('matrix.issue')}`,
    );
    expect(consumeHeader).toContain('      cancel-in-progress: false');
    const planCondition = template.match(/^ {4}if: (.+)$/m)?.[1];
    expect(planCondition).toContain(
      "github.event_name != 'issue_comment' || !github.event.issue.pull_request",
    );
    expect(planCondition).toContain("github.event_name != 'workflow_run'");
    expect(planCondition).toContain("github.event.workflow_run.event == 'pull_request'");
    expect(planCondition).toContain("github.event.workflow_run.event == 'push'");
    expect(planCondition).toContain('github.event.workflow_run.head_branch &&');
    expect(planCondition).toContain(
      'github.event.workflow_run.head_branch != github.event.repository.default_branch',
    );
    expect(planCondition).toContain("github.event.workflow_run.status == 'completed'");
    expect(planCondition).toContain("github.event.workflow_run.conclusion != 'cancelled'");
    expect(planCondition).toContain("github.event.workflow_run.name != 'BMAD Intake'");
    const evaluatePlanCondition = (context) =>
      Function('context', `return (${planCondition.replace(/\bgithub\./g, 'context.')});`)(context);
    const eventContext = (eventName, event = {}) => ({
      event_name: eventName,
      event: {
        repository: { default_branch: 'main' },
        ...event,
      },
    });
    const workflowRunContext = (workflowRun) =>
      eventContext('workflow_run', {
        workflow_run: {
          status: 'completed',
          conclusion: 'success',
          name: 'CI',
          event: 'pull_request',
          head_branch: 'story/4.1-test',
          ...workflowRun,
        },
      });
    expect(
      evaluatePlanCondition(
        eventContext('issue_comment', {
          issue: { pull_request: { url: 'https://api.github.com/repos/acme/demo/pulls/1' } },
        }),
      ),
    ).toBe(false);
    expect(evaluatePlanCondition(eventContext('issue_comment', { issue: { number: 1 } }))).toBe(
      true,
    );
    expect(evaluatePlanCondition(workflowRunContext({}))).toBe(true);
    expect(
      evaluatePlanCondition(workflowRunContext({ event: 'push', head_branch: 'story/4.1-test' })),
    ).toBe(true);
    expect(evaluatePlanCondition(workflowRunContext({ event: 'push', head_branch: 'main' }))).toBe(
      false,
    );
    expect(evaluatePlanCondition(workflowRunContext({ conclusion: 'cancelled' }))).toBe(false);
    expect(evaluatePlanCondition(workflowRunContext({ name: 'BMAD Intake' }))).toBe(false);
    expect(evaluatePlanCondition(workflowRunContext({ status: 'in_progress' }))).toBe(false);
    expect(evaluatePlanCondition(workflowRunContext({ event: 'schedule' }))).toBe(false);
    expect(evaluatePlanCondition(eventContext('schedule'))).toBe(true);
    expect(template).toContain('closing issue');
    expect(template).toContain('plan job 只串行短暂的计划阶段');
  });

  it('declares the required permissions and skips consume in observe mode', () => {
    expect(template).toContain('permissions: {}');
    expect(template).not.toMatch(/^permissions:\n\s+contents:\s*write/m);
    const jobs = template.split(/^jobs:\s*$/m)[1] ?? '';
    expect(jobs).toMatch(/^ {2}plan:\n(?:.*\n)*? {4}permissions:\n {6}contents: write/m);
    expect(jobs).toMatch(
      /^ {2}plan:\n(?:.*\n)*? {4}permissions:\n(?: {6}.*\n)*? {6}pull-requests: write/m,
    );
    expect(jobs).toMatch(/^ {2}consume:\n(?:.*\n)*? {4}permissions:\n {6}contents: write/m);
    expect(jobs).toMatch(/^ {2}triage-analyze:\n(?:.*\n)*? {4}permissions: \{\}/m);
    expect(jobs).toMatch(/^ {2}feedback-analyze:\n(?:.*\n)*? {4}permissions: \{\}/m);
    expect(template).toContain('[ "$MODE" != "observe" ]');
    expect(template).toContain('has_issues');
    expect(template).toContain("mode != 'observe'");
    expect(template).toContain('if: needs.plan.outputs.has_issues ==');
    expect(template).toContain('outputs:');
    expect(template).toContain('id: plan');
    expect(template).toContain(`mode: ${ghExpr('steps.plan.outputs.mode')}`);
    expect(template).toContain(`matrix: ${ghExpr('steps.plan.outputs.matrix')}`);
    expect(template).toContain(`max_parallel: ${ghExpr('steps.plan.outputs.max_parallel')}`);
    expect(template).toContain(`has_issues: ${ghExpr('steps.plan.outputs.has_issues')}`);
    expect(template).toContain(
      "github.event_name != 'issue_comment' || !github.event.issue.pull_request",
    );
    expect(template).toContain('persist-credentials: false');
  });

  it('uses a dynamic matrix bounded by max_parallel and uploads/summarizes every run', () => {
    for (const token of [
      'strategy:',
      `matrix: ${ghExpr('fromJSON(needs.plan.outputs.matrix)')}`,
      'max-parallel: 256',
      'actions/upload-artifact@',
      'GITHUB_STEP_SUMMARY',
      'summary',
      'autopilot-plan.json',
      'autopilot-consume-',
      'chore(autopilot): mirror GitHub ticket state',
      'git --literal-pathspecs add --pathspec-from-file="$FILES"',
      'if: failure()',
      'gh issue comment',
      'will_retry',
    ]) {
      expect(template, token).toContain(token);
    }
  });

  it('never creates retired internal labels and reports failures through comments only', () => {
    const planFailureStart = template.indexOf('      - name: Report plan failure');
    const consumeFailureStart = template.indexOf('      - name: Report consume failure');
    expect(planFailureStart).toBeGreaterThan(-1);
    expect(consumeFailureStart).toBeGreaterThan(planFailureStart);
    const planFailureStep = template.slice(
      planFailureStart,
      template.indexOf('\n  consume:', planFailureStart),
    );
    const nextJob = template.indexOf('\n  triage-collect:', consumeFailureStart);
    const consumeFailureStep = template.slice(
      consumeFailureStart,
      nextJob < 0 ? template.length : nextJob,
    );
    for (const step of [planFailureStep, consumeFailureStep]) {
      expect(step).not.toContain('gh label create');
      expect(step).not.toContain('gh label list');
      expect(step).not.toContain('autopilot:failed');
      expect(step).not.toContain('--add-label');
      expect(step).toContain('bmad-gh-intake:audit');
      expect(step).toContain('需要人工检查');
      expect(step).toContain('/bmad retry');
    }
    expect(planFailureStep).toContain('Structured plan report exists');
    expect(planFailureStep.indexOf('Structured plan report exists')).toBeLessThan(
      planFailureStep.indexOf('gh issue comment'),
    );
    expect(consumeFailureStep.indexOf('if [ -f "$REPORT" ]')).toBeGreaterThan(-1);
    expect(consumeFailureStep).toContain('if [ -n "$RECOVERY_SKIPPED" ]');
    expect(consumeFailureStep).toContain(
      'if [ "$STATUS" = "failed" ] && [ "$WILL_RETRY" = "true" ]',
    );
    expect(consumeFailureStep).toContain('if [ "$STATUS" = "failed" ]; then');
  });

  it('falls back safely for missing or corrupt consume reports and deduplicates marked comments', () => {
    const corrupt = runConsumeFailureStep(template, '{"command":"consume","status":"fail');
    expect(corrupt.result.status, corrupt.result.stderr).toBe(0);
    const corruptComment = corrupt.calls.find(
      (args) => args[0] === 'issue' && args[1] === 'comment',
    );
    expect(corruptComment).toBeTruthy();
    const corruptBody = corruptComment[corruptComment.indexOf('--body') + 1];
    expect(corruptBody.startsWith('<!-- bmad-gh-intake:audit ')).toBe(true);
    expect(corruptBody).toContain('需要人工检查');
    expect(corruptBody).toContain('/bmad retry');
    expect(corruptBody).not.toMatch(/Run ID|github\.run_id|BMAD Autopilot consume failed/i);
    expect(
      corrupt.calls.some(
        (args) => args[0] === 'issue' && args[1] === 'edit' && args.includes('autopilot:failed'),
      ),
    ).toBe(false);

    const duplicate = runConsumeFailureStep(template, null, corruptBody);
    expect(duplicate.result.status, duplicate.result.stderr).toBe(0);
    expect(duplicate.calls.some((args) => args[0] === 'issue' && args[1] === 'comment')).toBe(
      false,
    );
    expect(
      duplicate.calls.some(
        (args) => args[0] === 'issue' && args[1] === 'edit' && args.includes('autopilot:failed'),
      ),
    ).toBe(false);

    const retryable = runConsumeFailureStep(
      template,
      JSON.stringify({ command: 'consume', status: 'failed', will_retry: true }),
    );
    expect(retryable.result.status, retryable.result.stderr).toBe(0);
    expect(retryable.calls).toEqual([]);

    const blocked = runConsumeFailureStep(
      template,
      JSON.stringify({
        command: 'consume',
        status: 'blocked',
        blocked_reason: 'unaccepted_external_feedback',
      }),
    );
    expect(blocked.result.status, blocked.result.stderr).toBe(0);
    expect(blocked.calls).toEqual([]);
  });

  it('routes cross-repo consume failure fallback through the issue token and issue repository', () => {
    const result = runConsumeFailureStep(template, null, '', {
      ISSUE_REPO: 'acme/planning',
      SAME_REPO: 'false',
      TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
      GH_TOKEN: 'code-token-sentinel',
    });
    expect(result.result.status, result.result.stderr).toBe(0);
    const issueCalls = result.authCalls.filter((call) => ['issue', 'label'].includes(call.args[0]));
    expect(issueCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      expect(call.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));
      expect(call.env.GH_TOKEN).toBe('issue-token-sentinel');
      expect(call.env.GITHUB_TOKEN).toBeNull();
      expect(call.env.TICKET_ISSUE_TOKEN).toBeNull();
    }

    const missingScope = runConsumeFailureStep(template, null, '', {
      ISSUE_REPO: 'acme/planning',
      SAME_REPO: '',
      TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
      GH_TOKEN: 'code-token-sentinel',
    });
    expect(missingScope.result.status, missingScope.result.stderr).toBe(0);
    expect(
      missingScope.authCalls
        .filter((call) => ['issue', 'label'].includes(call.args[0]))
        .every(
          (call) =>
            call.args.includes('-R') &&
            call.args.includes('acme/planning') &&
            call.env.GH_TOKEN === 'issue-token-sentinel' &&
            call.env.TICKET_ISSUE_TOKEN === null,
        ),
    ).toBe(true);
  });

  it('keeps runner context at step scope and avoids dynamic max-parallel expressions', () => {
    const jobs = template.split(/^jobs:\s*$/m)[1] ?? '';
    const jobBlocks = jobs.split(/^ {2}(?=[A-Za-z0-9_-]+:\s*$)/m).filter((block) => block.trim());
    const jobHeaders = jobBlocks.map((block) => ({
      name: block.match(/^([A-Za-z0-9_-]+):/)?.[1] ?? 'unknown',
      header: block.split(/^\s{4}steps:\s*$/m)[0] ?? '',
    }));

    expect(jobHeaders.length).toBeGreaterThanOrEqual(2);
    for (const { name, header } of jobHeaders) {
      expect(header, `${name} job header`).not.toContain('runner.');
    }

    const consume = jobs.split(/^\s{2}consume:\s*$/m)[1] ?? '';
    const consumeHeader = jobHeaders.find(({ name }) => name === 'consume')?.header ?? '';
    expect(consumeHeader).not.toMatch(/^\s{4}env:\s*$/m);
    expect(consumeHeader).toContain('max-parallel: 256');
    expect(consumeHeader).not.toMatch(/max-parallel:.*\$\{\{/);

    const steps = consume.split(/^\s{4}steps:\s*$/m)[1]?.split(/^\s{6}-\s+/m) ?? [];
    const installStep = steps.find((step) =>
      step.startsWith('name: Install Codex CLI, BMAD v7, and bmad-gh\n'),
    );
    const consumeStep = steps.find((step) => step.startsWith('name: Consume selected issue\n'));
    const codexHomeEnv = `        env:\n          CODEX_HOME: ${ghExpr('runner.temp')}/codex-home\n`;

    for (const step of [installStep, consumeStep]) {
      expect(step).toContain(codexHomeEnv);
    }
  });

  it('installs pinned Codex CLI, BMAD v7.2.1, and bmad-gh in the consume job', () => {
    const consume = template.split(/^\s{2}consume:\s*$/m)[1] ?? '';
    expect(consume).toContain('npm install --global @openai/codex@0.180.0');
    expect(consume).toContain('bmad-method@7.2.1');
    expect(consume).toContain('codex plugin marketplace add bmad-code-org/bmad-plugins');
    expect(consume).toContain('--ref 5017d550e88fd046e4401d56c9d8aaa18967eec3');
    expect(consume).toContain('codex plugin add bmad-tea@bmad');
    expect(consume).toContain('codex plugin marketplace add wqwz111/bmad-gh');
    expect(consume).toContain('--ref a0e9579778a1f5f4a7d0abe9f07f6e523ec0e91b');
    expect(consume).toContain('codex plugin add bmad-gh@bmad-gh');
  });

  it('executes pinned TEA installation in the consume job before bmad-gh', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-autopilot-install-'));
    try {
      const bin = join(root, 'bin');
      const log = join(root, 'tool-calls.log');
      mkdirSync(bin, { recursive: true });
      for (const tool of ['npm', 'npx', 'codex']) {
        const body =
          tool === 'npx'
            ? `#!/bin/sh
printf 'npx %s\\n' "$*" >> "$FAKE_TOOL_LOG"
mkdir -p "$RUNNER_TEMP/bmad-project/.agents/skills/bmad"
printf -- '---\\nname: bmad\\n---\\n' > "$RUNNER_TEMP/bmad-project/.agents/skills/bmad/SKILL.md"
`
            : `#!/bin/sh
printf '${tool} %s\\n' "$*" >> "$FAKE_TOOL_LOG"
`;
        writeFileSync(join(bin, tool), body, { mode: 0o755 });
        chmodSync(join(bin, tool), 0o755);
      }
      const scriptPath = join(root, 'install-tools.sh');
      writeFileSync(scriptPath, stepRunScript(template, 'Install Codex CLI, BMAD v7, and bmad-gh'));
      const result = spawnSync('bash', ['-e', scriptPath], {
        cwd: root,
        env: {
          ...process.env,
          PATH: [bin, process.env.PATH].join(delimiter),
          RUNNER_TEMP: root,
          CODEX_HOME: join(root, 'codex-home'),
          FAKE_TOOL_LOG: log,
        },
        encoding: 'utf-8',
      });
      expect(result.status, result.stderr).toBe(0);
      const calls = readFileSync(log, 'utf-8').trim().split('\n');
      expect(calls).toContain('npm install --global @openai/codex@0.180.0');
      expect(calls.some((line) => line.startsWith('npx --yes bmad-method@7.2.1 install'))).toBe(
        true,
      );
      const teaMarketplace = calls.indexOf(
        'codex plugin marketplace add bmad-code-org/bmad-plugins --ref 5017d550e88fd046e4401d56c9d8aaa18967eec3',
      );
      const teaPlugin = calls.indexOf('codex plugin add bmad-tea@bmad --json');
      const ghMarketplace = calls.findIndex((line) =>
        line.startsWith('codex plugin marketplace add wqwz111/bmad-gh --ref '),
      );
      const ghPlugin = calls.indexOf('codex plugin add bmad-gh@bmad-gh --json');
      expect(teaMarketplace).toBeGreaterThan(-1);
      expect(teaPlugin).toBeGreaterThan(teaMarketplace);
      expect(ghMarketplace).toBeGreaterThan(teaPlugin);
      expect(ghPlugin).toBeGreaterThan(ghMarketplace);
      expect(existsSync(join(root, 'codex-home/skills/bmad/SKILL.md'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('wires the fixed TEA gates into every Story Build, PR review, and Autopilot instruction', () => {
    const skillText = (skill) => readFileSync(join(SKILLS_ROOT, skill, 'SKILL.md'), 'utf-8');
    const storyBuild = skillText('bmad-gh-story-build');
    for (const token of [
      'bmad-tea-test-design',
      'bmad-tea-automate',
      'red',
      'expand',
      'TDD RED→GREEN',
      'bmad-tea-test-review',
      'bmad-tea-trace',
      'CONFIRMED',
      'gate-decision',
      'waiver',
      'fail-closed',
      '{test_artifacts}',
      '实现前测试设计',
      'validate-tea-gate.mjs',
      '--allow-manual-waiver',
    ]) {
      expect(storyBuild, token).toContain(token);
    }

    const openPr = skillText('bmad-gh-story-open-pr');
    for (const token of [
      'TEA Gate',
      '## TEA Gate',
      'bmad-tea-test-review',
      'bmad-tea-trace',
      'PASS',
      'waiver',
      'HALT',
      '固定 TEA gate',
      'validate-tea-gate.mjs',
      '--allow-manual-waiver',
    ]) {
      expect(openPr, token).toContain(token);
    }

    const storyReview = skillText('bmad-gh-story-review');
    for (const token of [
      'bmad-tea-test-review',
      'bmad-tea-trace',
      'CONFIRMED',
      '## TEA Gate',
      'fail-closed',
      '固定 TEA gate',
      'validate-tea-gate.mjs',
      '--allow-manual-waiver',
    ]) {
      expect(storyReview, token).toContain(token);
    }

    const autopilot = skillText('bmad-gh-autopilot');
    const autonomy = readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-autopilot/references/autonomy-model.md'),
      'utf-8',
    );
    for (const document of [autopilot, autonomy]) {
      for (const token of [
        'bmad-tea-test-design',
        'bmad-tea-automate',
        'bmad-tea-test-review',
        'bmad-tea-trace',
        'modules.tea.test_artifacts',
        'gate-decision',
        'tea_gate_failed',
        'fail-closed',
        '4.10.3',
        'bmod-tea',
        'source_sha',
        'COLLECTED',
        'blockers',
        'symlink',
      ]) {
        expect(document, token).toContain(token);
      }
    }

    const context = skillText('bmad-gh-story-context');
    expect(context).toContain('modules.tea.test_artifacts');
    expect(context).toContain('{test_artifacts}');
    expect(context).toContain('{tea_status}');
    expect(context).toContain('该目录专用于');

    for (const relativePath of [
      'AGENTS.md',
      '_bmad/custom/rules.toml',
      'skills/bmad-gh-story-context/references/rules-template.toml',
      'skills/bmad-gh-story-context/references/bmad-scenarios.md',
      'docs/reference/configuration.md',
      'docs/glossary.md',
    ]) {
      const content = readFileSync(join(REPO_ROOT, relativePath), 'utf-8');
      expect(content, `${relativePath} manual-only waiver`).toContain('人工流程');
      expect(content, `${relativePath} Autopilot WAIVED`).toMatch(
        /Autopilot[^\n]*(?:WAIVED|waiver)|(?:WAIVED|waiver)[^\n]*Autopilot/,
      );
    }
    const gettingStarted = readFileSync(join(REPO_ROOT, 'docs/guides/getting-started.md'), 'utf-8');
    expect(gettingStarted).toContain('--ref 5017d550e88fd046e4401d56c9d8aaa18967eec3');
    expect(gettingStarted).toContain('4.10.3');
  });

  it('installs repository dependencies after tool setup and before consume, with safe lockfile and failure handling', () => {
    expect(template).toBe(
      readFileSync(join(REPO_ROOT, '.github/workflows/bmad-gh-autopilot.yml'), 'utf-8'),
    );
    const jobs = template.split(/^jobs:\s*$/m)[1] ?? '';
    const consume = jobs.split(/^\s{2}consume:\s*$/m)[1] ?? '';
    const steps = consume.split(/^\s{4}steps:\s*$/m)[1]?.split(/^\s{6}-\s+/m) ?? [];
    const installIndex = steps.findIndex((step) =>
      step.startsWith('name: Install Codex CLI, BMAD v7, and bmad-gh\n'),
    );
    const dependenciesIndex = steps.findIndex((step) =>
      step.startsWith('name: Install repository dependencies\n'),
    );
    const recoveryIndex = steps.findIndex((step) =>
      step.startsWith('name: Recover dependency installation failure\n'),
    );
    const consumeIndex = steps.findIndex((step) =>
      step.startsWith('name: Consume selected issue\n'),
    );
    expect(installIndex).toBeGreaterThan(-1);
    expect(dependenciesIndex).toBeGreaterThan(installIndex);
    expect(recoveryIndex).toBeGreaterThan(dependenciesIndex);
    expect(consumeIndex).toBeGreaterThan(recoveryIndex);
    const dependenciesStep = steps[dependenciesIndex];
    expect(dependenciesStep).toContain('id: dependencies');
    expect(dependenciesStep).not.toContain('secrets.');
    expect(dependenciesStep).not.toContain('env:');
    expect(dependenciesStep).not.toContain('continue-on-error');
    expect(dependenciesStep).not.toMatch(
      /DEEPSEEK_API_KEY|OPENAI_API_KEY|GH_TOKEN|GITHUB_TOKEN|AUTOPILOT_GITHUB_TOKEN/,
    );
    const recoveryStep = steps[recoveryIndex];
    expect(recoveryStep).toContain("if: failure() && steps.dependencies.outcome == 'failure'");
    expect(recoveryStep).toContain(`GH_TOKEN: ${ghExpr('github.token')}`);
    expect(recoveryStep).toContain('--preflight-failure dependency_install_failed');
    expect(recoveryStep).toContain('matrix.run_id');
    expect(recoveryStep).not.toMatch(/DEEPSEEK_API_KEY|OPENAI_API_KEY|AUTOPILOT_GITHUB_TOKEN/);
    const failureStep = steps.find((step) => step.startsWith('name: Report consume failure\n'));
    expect(failureStep).toContain('if: failure()');

    const skipped = runDependencyInstallStep(template, { managers: [] });
    expect(skipped.result.status, skipped.result.stderr).toBe(0);
    expect(skipped.calls).toEqual([]);
    expect(skipped.result.stdout).toContain('skipping project dependency installation');

    const npm = runDependencyInstallStep(template, {
      managers: ['npm'],
      files: { 'package-lock.json': '{}\n' },
    });
    expect(npm.result.status, npm.result.stderr).toBe(0);
    expect(npm.calls).toEqual(['npm ci --no-audit --no-fund']);

    const pnpm = runDependencyInstallStep(template, {
      managers: ['corepack'],
      files: { 'pnpm-lock.yaml': 'lockfileVersion: 9\n' },
    });
    expect(pnpm.result.status, pnpm.result.stderr).toBe(0);
    expect(pnpm.calls).toEqual(['corepack pnpm install --frozen-lockfile']);

    const pnpmInstallsCorepack = runDependencyInstallStep(template, {
      managers: ['npm'],
      files: { 'pnpm-lock.yaml': 'lockfileVersion: 9\n' },
    });
    expect(pnpmInstallsCorepack.result.status, pnpmInstallsCorepack.result.stderr).toBe(0);
    expect(pnpmInstallsCorepack.calls).toEqual([
      'npm install --global corepack@0.37.0',
      'corepack pnpm install --frozen-lockfile',
    ]);

    const pnpmCorepackUnavailable = runDependencyInstallStep(template, {
      managers: ['npm'],
      files: { 'pnpm-lock.yaml': 'lockfileVersion: 9\n' },
      failManager: 'npm',
    });
    expect(pnpmCorepackUnavailable.result.status).not.toBe(0);
    expect(pnpmCorepackUnavailable.calls).toEqual(['npm install --global corepack@0.37.0']);

    const yarn = runDependencyInstallStep(template, {
      managers: ['yarn'],
      files: { 'yarn.lock': '# yarn lockfile v1\n' },
    });
    expect(yarn.result.status, yarn.result.stderr).toBe(0);
    expect(yarn.calls).toEqual(['yarn install --frozen-lockfile']);

    const yarnBerry = runDependencyInstallStep(template, {
      managers: ['yarn', 'corepack'],
      files: {
        'package.json': '{"packageManager":"yarn@4.5.0"}\n',
        'yarn.lock': '# yarn lockfile v4\n',
        '.yarnrc.yml': 'nodeLinker: node-modules\n',
      },
    });
    expect(yarnBerry.result.status, yarnBerry.result.stderr).toBe(0);
    expect(yarnBerry.calls).toEqual(['corepack yarn install --immutable']);

    const yarnBerryPackageManagerOnly = runDependencyInstallStep(template, {
      managers: ['yarn', 'corepack'],
      files: {
        'package.json': '{"packageManager":"yarn@4.5.0"}\n',
        'yarn.lock': '# yarn lockfile v4\n',
      },
    });
    expect(
      yarnBerryPackageManagerOnly.result.status,
      yarnBerryPackageManagerOnly.result.stderr,
    ).toBe(0);
    expect(yarnBerryPackageManagerOnly.calls).toEqual(['corepack yarn install --immutable']);

    const yarnBerryWithoutManager = runDependencyInstallStep(template, {
      managers: ['yarn', 'corepack'],
      files: { 'yarn.lock': '# yarn lockfile v4\n', '.yarnrc.yml': 'nodeLinker: node-modules\n' },
    });
    expect(yarnBerryWithoutManager.result.status).not.toBe(0);
    expect(yarnBerryWithoutManager.result.stderr).toContain('requires packageManager yarn@2+');
    expect(yarnBerryWithoutManager.calls).toEqual([]);

    const yarnBerryPath = runDependencyInstallStep(template, {
      managers: ['yarn'],
      files: {
        'yarn.lock': '# yarn lockfile v4\n',
        '.yarnrc.yml': 'nodeLinker: node-modules\nyarnPath: .yarn/releases/yarn-4.5.0.cjs\n',
        '.yarn/releases/yarn-4.5.0.cjs':
          'const fs=require("node:fs");fs.appendFileSync(process.env.FAKE_DEP_LOG,"yarnPath "+process.argv.slice(2).join(" ")+"\\n");\n',
      },
    });
    expect(yarnBerryPath.result.status, yarnBerryPath.result.stderr).toBe(0);
    expect(yarnBerryPath.calls).toEqual(['yarnPath install --immutable']);

    const failedInstall = runDependencyInstallStep(template, {
      managers: ['npm'],
      files: { 'package-lock.json': '{}\n' },
      failManager: 'npm',
    });
    expect(failedInstall.result.status).not.toBe(0);
    expect(failedInstall.calls).toEqual(['npm ci --no-audit --no-fund']);
    const fallback = runConsumeFailureStep(template, null);
    expect(fallback.result.status, fallback.result.stderr).toBe(0);
    const fallbackComment = fallback.calls.find(
      (args) => args[0] === 'issue' && args[1] === 'comment',
    );
    expect(fallbackComment?.[fallbackComment.indexOf('--body') + 1]).toContain(
      'workflow-consume-failure',
    );
    expect(
      fallback.calls.some(
        (args) => args[0] === 'issue' && args[1] === 'edit' && args.includes('autopilot:failed'),
      ),
    ).toBe(false);
  });

  it('documents dependency installation, legacy failure recovery, and slash-branch CI triggers', () => {
    const reference = readFileSync(join(REPO_ROOT, 'docs/reference/autopilot.md'), 'utf-8');
    const testing = readFileSync(join(REPO_ROOT, 'docs/development/testing.md'), 'utf-8');
    for (const token of [
      'package-lock.json',
      'pnpm-lock.yaml',
      'yarn.lock',
      'node_modules',
      'previous_failure',
      'implement_timeout_minutes',
      'review_timeout_minutes',
      'autopilot-recovery/',
      'recovery_restore',
    ]) {
      expect(skillText, token).toContain(token);
      expect(reference, token).toContain(token);
    }
    for (const token of [
      "branches: ['**']",
      'package-lock.json',
      'node_modules',
      'previous_failure',
      'implement_timeout_minutes',
      'review_timeout_minutes',
      'autopilot-recovery/',
      'recovery_restore',
    ]) {
      expect(testing, token).toContain(token);
    }
  });

  it('injects model secrets only into the isolated analysis and consume jobs', () => {
    const section = (name) => {
      const start = template.search(new RegExp(`^  ${name}:\\s*$`, 'm'));
      if (start < 0) return '';
      const rest = template.slice(start + name.length + 3);
      const next = rest.search(/^ {2}[a-z][a-z0-9-]*:\s*$/m);
      return next < 0 ? rest : rest.slice(0, next);
    };
    const planSection = template.slice(0, template.search(/^ {2}consume:\s*$/m));
    for (const secret of [
      'DEEPSEEK_API_KEY',
      'OPENAI_API_KEY',
      'TRIAGE_API_KEY',
      'EXTERNAL_FEEDBACK_API_KEY',
    ]) {
      expect(planSection).not.toContain(`secrets.${secret}`);
    }
    const consumeSection = section('consume');
    for (const secret of ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY']) {
      expect(consumeSection).toContain(`${secret}: ${ghExpr(`secrets.${secret}`)}`);
    }
    expect(consumeSection).toContain(
      `AUTOPILOT_GITHUB_TOKEN: ${ghExpr('secrets.AUTOPILOT_GITHUB_TOKEN')}`,
    );
    const triageAnalyze = section('triage-analyze');
    expect(triageAnalyze).toContain('permissions: {}');
    expect(triageAnalyze).toContain(
      `TRIAGE_API_KEY: ${ghExpr("secrets.TRIAGE_API_KEY || (needs.triage-collect.outputs.deepseek_fallback == 'true' && secrets.DEEPSEEK_API_KEY) || ''")}`,
    );
    expect(triageAnalyze).not.toContain('actions/checkout');
    expect(triageAnalyze).not.toMatch(/GH_TOKEN|GITHUB_TOKEN|TICKET_ISSUE_TOKEN/);
    const feedbackAnalyze = section('feedback-analyze');
    expect(feedbackAnalyze).toContain('permissions: {}');
    expect(feedbackAnalyze).toContain(
      `EXTERNAL_FEEDBACK_API_KEY: ${ghExpr('secrets.EXTERNAL_FEEDBACK_API_KEY')}`,
    );
    expect(feedbackAnalyze).not.toContain('actions/checkout');
    expect(feedbackAnalyze).not.toMatch(/GH_TOKEN|GITHUB_TOKEN|TICKET_ISSUE_TOKEN/);
  });

  it('prefers the dedicated triage secret and safely falls back only inside triage-analyze', () => {
    const installed = readFileSync(
      join(REPO_ROOT, '.github/workflows/bmad-gh-autopilot.yml'),
      'utf-8',
    );
    expect(installed).toBe(template);

    const section = (name) => {
      const start = installed.search(new RegExp(`^  ${name}:\\s*$`, 'm'));
      if (start < 0) return '';
      const rest = installed.slice(start + name.length + 3);
      const next = rest.search(/^ {2}[a-z][a-z0-9-]*:\s*$/m);
      return next < 0 ? rest : rest.slice(0, next);
    };
    const triageAnalyze = section('triage-analyze');
    const fallback = ghExpr(
      "secrets.TRIAGE_API_KEY || (needs.triage-collect.outputs.deepseek_fallback == 'true' && secrets.DEEPSEEK_API_KEY) || ''",
    );
    expect(triageAnalyze).toContain(`TRIAGE_API_KEY: ${fallback}`);
    expect(installed).toContain(
      `deepseek_fallback: ${ghExpr('steps.collect.outputs.deepseek_fallback')}`,
    );
    expect(installed).toContain(
      `DEEPSEEK_FALLBACK=$(jq -r '.deepseek_api_key_fallback // false' "$INPUT_DIR/manifest.json")`,
    );
    expect(triageAnalyze.match(/secrets\.TRIAGE_API_KEY/g)).toHaveLength(1);
    expect(triageAnalyze.match(/secrets\.DEEPSEEK_API_KEY/g)).toHaveLength(1);
    expect(triageAnalyze).toContain('permissions: {}');
    expect(triageAnalyze).not.toContain('actions/checkout');
    expect(triageAnalyze).not.toMatch(
      /GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|TICKET_ISSUE_TOKEN|AUTOPILOT_GITHUB_TOKEN/,
    );
    expect(triageAnalyze).toContain('env -i');
    expect(triageAnalyze).toContain('TRIAGE_API_KEY="$TRIAGE_API_KEY"');
    expect(triageAnalyze).not.toContain('DEEPSEEK_API_KEY="$DEEPSEEK_API_KEY"');

    for (const job of [
      'plan',
      'consume',
      'triage-collect',
      'triage-writeback',
      'feedback-collect',
      'feedback-analyze',
      'feedback-writeback',
    ]) {
      expect(section(job), job).not.toContain('secrets.TRIAGE_API_KEY');
    }
    for (const job of [
      'plan',
      'triage-collect',
      'triage-writeback',
      'feedback-collect',
      'feedback-analyze',
      'feedback-writeback',
    ]) {
      expect(section(job), job).not.toContain('secrets.DEEPSEEK_API_KEY');
    }

    const dedicatedOnly = runTriageAnalyzeStep(installed, {
      triageKey: 'dedicated-triage-sentinel',
      deepseekKey: 'deepseek-fallback-sentinel',
      deepseekFallback: true,
    });
    expect(dedicatedOnly.env.TRIAGE_API_KEY).toBe('dedicated-triage-sentinel');

    const fallbackOnly = runTriageAnalyzeStep(installed, {
      deepseekKey: 'deepseek-fallback-sentinel',
      deepseekFallback: true,
    });
    expect(fallbackOnly.env.TRIAGE_API_KEY).toBe('deepseek-fallback-sentinel');

    const fallbackBlocked = runTriageAnalyzeStep(installed, {
      deepseekKey: 'deepseek-fallback-sentinel',
      deepseekFallback: false,
    });
    expect(fallbackBlocked.env.TRIAGE_API_KEY).toBe('');

    for (const child of [dedicatedOnly, fallbackOnly, fallbackBlocked]) {
      expect(child.args).toEqual(
        expect.arrayContaining(['analyze', '--input', '--output', '--now']),
      );
      expect(Object.keys(child.env).sort()).toEqual(['HOME', 'PATH', 'TMPDIR', 'TRIAGE_API_KEY']);
      for (const forbidden of [
        'DEEPSEEK_API_KEY',
        'GH_TOKEN',
        'GITHUB_TOKEN',
        'TICKET_ISSUE_TOKEN',
      ]) {
        expect(child.env[forbidden]).toBeUndefined();
      }
    }
  });

  it('documents triage secret precedence and single-job fallback across skills and docs', () => {
    for (const relativePath of [
      'AGENTS.md',
      'CONTRIBUTING.md',
      'skills/bmad-gh-autopilot/SKILL.md',
      'skills/bmad-gh-story-setup-autopilot/SKILL.md',
      'docs/reference/autopilot.md',
      'docs/reference/configuration.md',
      'docs/development/development.md',
      'docs/development/testing.md',
      'docs/development/review.md',
      'docs/guides/getting-started.md',
      'docs/architecture.md',
    ]) {
      const content = readFileSync(join(REPO_ROOT, relativePath), 'utf-8');
      expect(content, relativePath).toContain('TRIAGE_API_KEY');
      expect(content, relativePath).toContain('DEEPSEEK_API_KEY');
      expect(content, relativePath).toMatch(/回退/);
      expect(content, relativePath).toContain('官方 DeepSeek');
    }
  });

  it('routes cross-repo Autopilot issue tokens only to issue operations and keeps the bridge token out of code workflows', () => {
    expect(template).not.toContain('TICKET_BRIDGE_TOKEN');
    const [planPart, consumePart] = template.split(/^\s{2}consume:\s*$/m);
    const planStep = workflowStepBlock(
      planPart,
      '- name: Plan, sync, commands, leases, and selection',
    );
    expect(planStep).toContain(`TICKET_ISSUE_TOKEN: ${ghExpr('secrets.TICKET_ISSUE_TOKEN')}`);
    expect(planStep).not.toContain('AUTOPILOT_GITHUB_TOKEN');
    expect(planStep).not.toMatch(/DEEPSEEK_API_KEY|OPENAI_API_KEY/);
    expect(template).toContain(
      `if .same_repo == true then "true" elif .same_repo == false then "false" else "" end`,
    );
    expect(template).not.toContain("SAME_REPO=$(jq -r '.same_repo // empty'");
    expect(template).toContain(`[ "$ISSUE_REPO" = "$SERVER_HOST/$GITHUB_REPOSITORY" ]`);
    expect(template).toContain('normalize_repo()');
    expect(template).toContain(
      `if [ "$FEEDBACK_ANALYSIS" = "true" ] && [ "$FEEDBACK_CANDIDATES" -gt 0 ]; then`,
    );
    expect(template).not.toContain(
      `if [ "$FEEDBACK_ANALYSIS" = "true" ] && [ "$FEEDBACK_CANDIDATES" -gt 0 ] && [ "$SAME_REPO" = "true" ]; then`,
    );

    const consumeStep = workflowStepBlock(consumePart, '- name: Consume selected issue');
    for (const token of ['GH_TOKEN', 'TICKET_ISSUE_TOKEN', 'AUTOPILOT_GITHUB_TOKEN']) {
      expect(consumeStep).toContain(
        `${token}: ${ghExpr(token === 'GH_TOKEN' ? 'github.token' : `secrets.${token}`)}`,
      );
    }
    const recoveryStep = workflowStepBlock(
      consumePart,
      '- name: Recover dependency installation failure',
    );
    expect(recoveryStep).toContain(`TICKET_ISSUE_TOKEN: ${ghExpr('secrets.TICKET_ISSUE_TOKEN')}`);
    expect(recoveryStep).not.toMatch(/DEEPSEEK_API_KEY|OPENAI_API_KEY|AUTOPILOT_GITHUB_TOKEN/);
    const failureStep = workflowStepBlock(consumePart, '- name: Report consume failure');
    expect(failureStep).toContain(`TICKET_ISSUE_TOKEN: ${ghExpr('secrets.TICKET_ISSUE_TOKEN')}`);
    expect(failureStep).not.toMatch(/DEEPSEEK_API_KEY|OPENAI_API_KEY/);
  });

  it('ships a minimal Autopilot issue-event bridge without checkout, issue writes, or extra credentials', () => {
    const bridge = readFileSync(join(autopilotRoot, 'assets/bmad-autopilot-bridge.yml'), 'utf-8');
    for (const token of [
      'name: BMAD Autopilot Issue Bridge',
      'permissions: {}',
      'issues:',
      'types: [opened, edited, labeled, unlabeled, reopened, closed, assigned, unassigned]',
      'issue_comment:',
      'TICKET_BRIDGE_TOKEN',
      'TICKET_BRIDGE_TARGET_REPO',
      'bmad-autopilot-issue-event',
      'Send minimal Autopilot issue-event dispatch',
    ]) {
      expect(bridge, token).toContain(token);
    }
    expect(bridge).not.toContain('actions/checkout');
    expect(bridge).not.toContain('github.token');
    expect(bridge).not.toMatch(/gh issue (?:edit|comment|close)/);
    expect(bridge).not.toContain('TICKET_ISSUE_TOKEN');

    const result = runBridgeDispatchStep(
      bridge,
      {
        TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
        TICKET_BRIDGE_TARGET_REPO: 'acme/demo',
        EVENT_REPO: 'acme/planning',
        ISSUE_NUMBER: '3',
        EVENT_ACTION: 'labeled',
        GITHUB_SERVER_URL: 'https://github.com',
      },
      'Send minimal Autopilot issue-event dispatch',
    );
    expect(result.result.status, result.result.stderr).toBe(0);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].args).toEqual(
      expect.arrayContaining([
        'api',
        '--method',
        'POST',
        'repos/acme/demo/dispatches',
        '--input',
        '-',
      ]),
    );
    expect(result.calls[0].secretEnv).toEqual({ GH_TOKEN: 'bridge-token-sentinel' });
    expect(JSON.parse(result.calls[0].input)).toEqual({
      event_type: 'bmad-autopilot-issue-event',
      client_payload: {
        kind: 'autopilot-issue-event',
        event_repo: 'acme/planning',
        issue: 3,
        action: 'labeled',
      },
    });

    const ghe = runBridgeDispatchStep(
      bridge,
      {
        TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
        TICKET_BRIDGE_TARGET_REPO: 'ghe.example/acme/demo',
        EVENT_REPO: 'acme/planning',
        ISSUE_NUMBER: '3',
        EVENT_ACTION: 'reopened',
        GITHUB_SERVER_URL: 'https://ghe.example',
      },
      'Send minimal Autopilot issue-event dispatch',
    );
    expect(ghe.result.status, ghe.result.stderr).toBe(0);
    expect(ghe.calls[0].args).toEqual(expect.arrayContaining(['--hostname', 'ghe.example']));
    expect(ghe.calls[0].secretEnv).toEqual({
      GH_ENTERPRISE_TOKEN: 'bridge-token-sentinel',
      GH_HOST: 'ghe.example',
    });
    expect(JSON.parse(ghe.calls[0].input).client_payload.event_repo).toBe(
      'ghe.example/acme/planning',
    );

    for (const invalidEnv of [
      { TICKET_BRIDGE_TOKEN: '' },
      { TICKET_BRIDGE_TARGET_REPO: 'invalid-target' },
      { EVENT_REPO: 'invalid repo' },
      { ISSUE_NUMBER: '3; echo injected' },
      { EVENT_ACTION: 'bad action' },
    ]) {
      const invalid = runBridgeDispatchStep(
        bridge,
        {
          TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
          TICKET_BRIDGE_TARGET_REPO: 'acme/demo',
          EVENT_REPO: 'acme/planning',
          ISSUE_NUMBER: '3',
          EVENT_ACTION: 'labeled',
          GITHUB_SERVER_URL: 'https://github.com',
          ...invalidEnv,
        },
        'Send minimal Autopilot issue-event dispatch',
      );
      expect(invalid.result.status, JSON.stringify(invalidEnv)).not.toBe(0);
      expect(invalid.calls).toEqual([]);
      expect(invalid.result.stdout + invalid.result.stderr).not.toContain('bridge-token-sentinel');
    }

    const failed = runBridgeDispatchStep(
      bridge,
      {
        TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
        TICKET_BRIDGE_TARGET_REPO: 'acme/demo',
        EVENT_REPO: 'acme/planning',
        ISSUE_NUMBER: '3',
        EVENT_ACTION: 'labeled',
        GITHUB_SERVER_URL: 'https://github.com',
      },
      'Send minimal Autopilot issue-event dispatch',
      { failWithToken: true },
    );
    expect(failed.result.status).not.toBe(0);
    expect(failed.result.stdout + failed.result.stderr).not.toContain('bridge-token-sentinel');
    expect(failed.result.stderr).toContain('[REDACTED]');
  });

  it('does not mutate issues from the observe-mode plan failure handler', () => {
    expect(template).toContain('if [ "$MODE" = "observe" ]');
    expect(template).toContain('Plan failed in observe or invalid policy mode');
  });
});

describe('external feedback intake skill contracts', () => {
  const feedbackRoot = join(SKILLS_ROOT, 'bmad-gh-feedback-intake');
  const formsRoot = join(feedbackRoot, 'assets/issue-templates');

  it('ships four structured Issue Forms and a shared installed feedback core', () => {
    const forms = {
      bug: ['复现步骤', '预期行为', '实际行为', '环境 / 版本', '日志 / 堆栈', '严重程度提示'],
      feature: ['问题', '建议方案', '预期价值', '替代方案'],
      spike: ['问题', '目标', '时间盒', '决策问题'],
      other: ['问题', '补充信息'],
    };
    for (const [id, headings] of Object.entries(forms)) {
      const file = join(formsRoot, `${id}.yml`);
      expect(existsSync(file), file).toBe(true);
      const text = readFileSync(file, 'utf-8');
      for (const heading of headings) expect(text, `${id}.yml`).toContain(`label: ${heading}`);
      expect(text).not.toMatch(/^labels:|^type:/m);
    }
    for (const script of [
      'feedback-core.mjs',
      'feedback-proposal.mjs',
      'feedback-analysis.mjs',
      'feedback-pipeline.mjs',
      'feedback-acceptance.mjs',
    ]) {
      expect(
        Buffer.compare(
          readFileSync(join(REPO_ROOT, '.github/scripts', script)),
          readFileSync(join(feedbackRoot, 'scripts', script)),
        ),
        script,
      ).toBe(0);
    }
  });

  it('documents conservative opt-in, untrusted data boundaries and no semantic implementation', () => {
    const feedbackSkill = readFileSync(join(feedbackRoot, 'SKILL.md'), 'utf-8');
    const autopilotSkill = readFileSync(join(SKILLS_ROOT, 'bmad-gh-autopilot/SKILL.md'), 'utf-8');
    const setupSkill = readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-story-setup-autopilot/SKILL.md'),
      'utf-8',
    );
    const storyBuildSkill = readFileSync(
      join(SKILLS_ROOT, 'bmad-gh-story-build/SKILL.md'),
      'utf-8',
    );
    for (const token of [
      '.github/ISSUE_TEMPLATE/',
      'feedback:new',
      'feedback:proposed',
      'feedback:needs-clarification',
      'enabled = false',
      'author_association',
      '不可信',
      'fail-closed',
      '不实现规则式语义分析',
      'feedback-analysis.mjs',
      'feedback-pipeline.mjs',
      'feedback-acceptance.mjs',
      'accept-feedback',
      'EXTERNAL_FEEDBACK_API_KEY',
      '无工具',
    ]) {
      expect(feedbackSkill, token).toContain(token);
    }
    for (const token of ['external_feedback', 'feedback:new', 'feedback-core.mjs', '不可信']) {
      expect(autopilotSkill, token).toContain(token);
    }
    for (const token of [
      'feedback-core.mjs',
      '.github/ISSUE_TEMPLATE/',
      'feedback:new',
      'external_feedback',
    ]) {
      expect(setupSkill, token).toContain(token);
    }
    expect(storyBuildSkill).toContain('feedback-guard.mjs');
    expect(storyBuildSkill).toContain('unaccepted_external_feedback');
    expect(existsSync(join(SKILLS_ROOT, 'bmad-gh-story-build/scripts/feedback-guard.mjs'))).toBe(
      true,
    );
  });

  it('routes external feedback setup through bmod help', () => {
    const routing = readFileSync(join(SKILLS_ROOT, RECORD, 'help/routing.toml'), 'utf-8');
    expect(routing).toContain('recommend = "bmad-gh-feedback-intake"');
  });
});

describe('BMad v7 module record (bmod.toml)', () => {
  const record = readToml(RECORD, 'bmod.toml');
  const source = tomlString(record, 'bmod', 'update_source');

  it('has no legacy or migration metadata', () => {
    expect(existsSync(join(SKILLS_ROOT, 'module.yaml'))).toBe(false);
    expect(existsSync(join(SKILLS_ROOT, 'module-help.csv'))).toBe(false);
    expect(existsSync(join(SKILLS_ROOT, RECORD, 'migration-1.toml'))).toBe(false);
    expect(existsSync(join(SKILLS_ROOT, RECORD, 'help/v2-to-v3.md'))).toBe(false);
  });

  it('is the bmad-gh module, updated from the canonical repository', () => {
    expect(tomlString(record, 'bmod', 'code')).toBe('bmad-gh');
    expect(tomlString(record, 'bmod', 'version')).toBe('0.3.0');
    expect(source).toBe('github:wqwz111/bmad-gh/skills');
    expect(tomlString(record, 'bmod', 'changelog_url')).toBe(
      'https://github.com/wqwz111/bmad-gh/blob/main/README.md',
    );
  });

  it('lists every member skill, and nothing else', () => {
    expect(tomlStringList(record, 'bmod', 'skills').sort()).toEqual([...memberDirs].sort());
  });

  it('requires the BMAD v7 Method skills and recommends review and retrospective', () => {
    for (const name of [
      'bmad',
      'bmad-agent-po',
      'bmad-build',
      'bmad-code-review',
      'bmad-retrospective',
    ]) {
      expect(record).toContain(`skill = "${name}"`);
    }
    for (const line of record.match(/\{ skill = "bmad[^\n]+\}/g) ?? []) {
      expect(line).toContain('version = "7.2.1"');
    }
  });

  it('has the fixed record description', () => {
    expect(description(RECORD)).toBe(RECORD_DESCRIPTION);
  });

  it.each(memberDirs)('%s: names the record and its source', (skill) => {
    const member = readToml(skill, 'bmod.toml');
    expect(tomlString(member, 'skill', 'bmod')).toBe(RECORD);
    expect(tomlString(member, 'skill', 'source')).toBe(source);
  });

  it('defines modules.bmad-gh.worktree_root and uses it in the context skill', () => {
    expect(record).toContain('modules.bmad-gh.worktree_root');
    expect(record).toMatch(/\[\[bmod\.config_questions\]\]\nkey = "worktree_root"/);
    const context = readFileSync(join(SKILLS_ROOT, 'bmad-gh-story-context/SKILL.md'), 'utf-8');
    expect(context).toContain('--key modules.bmad-gh.worktree_root');
    expect(context).not.toContain(['modules', 'bmad', 'github'].join('.'));
  });

  it('publishes help routing for the bmad-gh module', () => {
    const routing = readFileSync(join(SKILLS_ROOT, RECORD, 'help/routing.toml'), 'utf-8');
    expect(routing).toContain('docs_url = "https://github.com/wqwz111/bmad-gh"');
    expect(routing).toContain('recommend = "bmad-gh-story-build"');
    expect(routing).toContain('recommend = "bmad-gh-story-setup-autopilot"');
    expect(routing).toContain('bmad-gh-story-context');
    expect(routing).toContain('references/bmad-scenarios.md');
    expect(routing).toContain('bmad-gh-autopilot');
    expect(routing).toContain('references/autonomy-model.md');
    expect(routing).not.toMatch(/\bL[0-4]\b|分级|分档/);
    expect(routing).not.toContain(['bmad', 'github'].join('-'));
  });
});

describe('skill descriptions (BMad v7 SKILL-06)', () => {
  it.each(memberDirs)('%s: says when to use it, within 1024 characters', (skill) => {
    expect(description(skill)).toMatch(/Use (when|if)/);
    expect(description(skill).length).toBeLessThanOrEqual(1024);
  });
});

describe('repository identity and versions', () => {
  const files = {
    plugin: join(REPO_ROOT, '.codex-plugin/plugin.json'),
    marketplace: join(REPO_ROOT, '.agents/plugins/marketplace.json'),
    pkg: join(REPO_ROOT, 'package.json'),
    lock: join(REPO_ROOT, 'package-lock.json'),
  };

  it('matches across the Codex manifest, marketplace, npm package, lockfile and bmod.toml', () => {
    const plugin = JSON.parse(readFileSync(files.plugin, 'utf-8'));
    const marketplace = JSON.parse(readFileSync(files.marketplace, 'utf-8'));
    const pkg = JSON.parse(readFileSync(files.pkg, 'utf-8'));
    const lock = JSON.parse(readFileSync(files.lock, 'utf-8'));
    const bmod = readToml(RECORD, 'bmod.toml');
    const manifestEntry = marketplace.plugins[0];

    expect([
      plugin.name,
      marketplace.name,
      manifestEntry.name,
      pkg.name,
      tomlString(bmod, 'bmod', 'code'),
    ]).toEqual(['bmad-gh', 'bmad-gh', 'bmad-gh', 'bmad-gh', 'bmad-gh']);
    expect([
      plugin.version,
      manifestEntry.version,
      pkg.version,
      lock.version,
      lock.packages[''].version,
      tomlString(bmod, 'bmod', 'version'),
    ]).toEqual(['0.3.0', '0.3.0', '0.3.0', '0.3.0', '0.3.0', '0.3.0']);
  });
});
