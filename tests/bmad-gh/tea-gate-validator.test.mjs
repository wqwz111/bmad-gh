import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO_ROOT, 'skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs');
const STORY_KEY = 'demo--e1-s1';
const RUN_KEY = `story-${STORY_KEY}`;

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf-8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function writeTeaSkills(codexHome, version = '4.10.3') {
  const root = join(codexHome, 'skills');
  for (const skill of [
    'bmad-tea-test-design',
    'bmad-tea-automate',
    'bmad-tea-test-review',
    'bmad-tea-trace',
    'bmod-tea',
  ]) {
    write(join(root, skill, 'SKILL.md'), `---\nname: ${skill}\n---\n`);
  }
  write(join(root, 'bmod-tea', 'bmod.toml'), `[bmod]\ncode = "tea"\nversion = "${version}"\n`);
}

function makeFixture(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-tea-validator-'));
  cleanup.push(root);
  const project = join(root, 'project');
  const bin = join(root, 'bin');
  const codexHome = join(root, 'codex-home');
  const cfgPath = join(root, 'fixture.json');
  const outside = join(root, 'outside');
  mkdirSync(project, { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const teaArtifacts = overrides.teaArtifacts ?? '{project-root}/_bmad-output/test-artifacts';
  write(join(project, 'src/code.js'), 'export const value = 1;\n');
  write(join(project, '.gitignore'), '_bmad-output/\n');
  write(join(project, '_bmad/config.toml'), `[modules.tea]\ntest_artifacts = "${teaArtifacts}"\n`);
  write(join(project, '_bmad/scripts/resolve_config.py'), '');
  write(join(project, '_bmad/method/scripts/tickets.py'), '');
  git(project, ['init', '-b', 'main']);
  git(project, ['config', 'user.name', 'Fixture']);
  git(project, ['config', 'user.email', 'fixture@example.invalid']);
  git(project, ['add', '.']);
  git(project, ['commit', '-m', 'init']);
  const head = git(project, ['rev-parse', 'HEAD']);
  if (overrides.teaSkills !== false) writeTeaSkills(codexHome, overrides.teaVersion ?? '4.10.3');

  const ticket = overrides.ticket ?? {
    ref: '1.1',
    file: 'story-demo.md',
    title: 'Demo story',
    folder: 'epic-demo',
    epic: 'epic-demo',
    epic_file: join(project, '_bmad-output/initiative-demo/tickets/epic-demo/epic-demo.md'),
    tracker_id: '3',
  };
  const resolved =
    overrides.teaConfig === false
      ? { 'core.output_folder': join(project, '_bmad-output') }
      : {
          'core.output_folder': join(project, '_bmad-output'),
          'modules.tea.test_artifacts': teaArtifacts,
        };
  const fixtureConfig = { resolved, ticket };
  write(cfgPath, JSON.stringify(fixtureConfig, null, 2));
  write(
    join(bin, 'uv'),
    String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const cfg = JSON.parse(fs.readFileSync(process.env.FAKE_TEA_GATE_CONFIG, 'utf8'));
const args = process.argv.slice(2);
const script = args.find((arg) => arg.endsWith('.py')) || '';
if (script.endsWith('resolve_config.py')) {
  process.stdout.write(JSON.stringify(cfg.resolved));
  process.exit(0);
}
if (script.endsWith('tickets.py')) {
  process.stdout.write(JSON.stringify(cfg.ticket));
  process.exit(0);
}
process.stderr.write('unexpected fake uv invocation: ' + JSON.stringify(args) + '\n');
process.exit(1);
`,
  );
  chmodSync(join(bin, 'uv'), 0o755);

  const artifactsRoot = overrides.artifactsSymlink
    ? join(project, '_bmad-output/test-artifacts')
    : join(project, '_bmad-output/test-artifacts');
  if (overrides.artifactsSymlink) {
    symlinkSync(outside, join(project, '_bmad-output'));
  }

  const planStatus = overrides.planStatus ?? 'PASS';
  const planSection =
    planStatus === 'WAIVED'
      ? [
          '- 状态：WAIVED',
          `- 原因：${overrides.waiverReason ?? '维护者显式豁免本次 TEA gate。'}`,
          `- 批准人：${overrides.waiverApprover ?? '@maintainer'}`,
          `- 日期：${overrides.waiverDate ?? '2026-12-28'}`,
          `- 范围：${overrides.waiverScope ?? 'story 1.1 的本次交付'}${overrides.omitWaiverApprover ? '' : ''}`,
        ]
      : ['- 结论：PASS', `- test-review：Approve`, `- trace：PASS`];
  if (overrides.omitWaiverApprover) {
    planSection.splice(
      planSection.findIndex((line) => line.includes('批准人')),
      1,
    );
  }
  const planFile = join(project, '_bmad-output/implementation-artifacts/story-demo.md');
  write(
    planFile,
    `---\nstatus: built\n---\n\n# Story\n\n## TEA Gate\n\n${planSection.join('\n')}\n`,
  );

  if (!overrides.artifactsSymlink) {
    const recommendation = overrides.recommendation ?? 'Approve';
    const decisionRecommendation = overrides.decisionRecommendation ?? recommendation;
    const targetId = overrides.targetId ?? '1.1';
    const sourceSha = overrides.sourceSha ?? head;
    const traceGateStatus = overrides.traceGateStatus ?? 'PASS';
    write(
      join(artifactsRoot, 'test-design/test-design-epic-1.md'),
      '# Test Design\n\n- Acceptance criteria and risks.\n',
    );
    write(
      join(artifactsRoot, `test-review/test-review-${RUN_KEY}.md`),
      `---\nworkflowType: 'testarch-test-review'\nrunScope: 'story'\nrunKey: '${RUN_KEY}'\nstoryId: '1.1'\nstoryKey: '${STORY_KEY}'\n---\n\n## Executive Summary\n\n**Recommendation**: ${recommendation}\n\n## Decision\n\n**Recommendation**: ${decisionRecommendation}\n`,
    );
    write(
      join(artifactsRoot, `trace/traceability-matrix-${RUN_KEY}.md`),
      `---\nrunScope: 'story'\nrunKey: '${RUN_KEY}'\ntargetType: 'story'\ntargetId: '${targetId}'\n---\n\n## Gate Decision: ${traceGateStatus}\n`,
    );
    write(
      join(artifactsRoot, `trace/e2e-trace-summary-${RUN_KEY}.json`),
      `${JSON.stringify(
        {
          schema_version: '0.3.0',
          snapshot_at: new Date().toISOString(),
          collection_status: 'COLLECTED',
          gate_basis: 'priority_thresholds',
          source_sha: sourceSha,
          target: { type: 'story', id: targetId, label: 'Story 1.1' },
          gate_status: traceGateStatus,
          gate_criteria: { p0_status: 'MET', p1_status: 'MET', overall_status: 'MET' },
          blockers: [],
        },
        null,
        2,
      )}\n`,
    );
    write(
      join(artifactsRoot, `trace/gate-decision-${RUN_KEY}.json`),
      `${JSON.stringify(
        {
          schema_version: '0.1.0',
          evaluated_at: new Date().toISOString(),
          collection_status: 'COLLECTED',
          gate_basis: 'priority_thresholds',
          gate_status: traceGateStatus,
          gate_policy: { p0_required: 100, p1_target: 90, p1_minimum: 80, overall_minimum: 80 },
          rationale: 'fixture',
          target: { type: 'story', id: targetId },
          p0_status: 'MET',
          p1_status: 'MET',
          overall_status: 'MET',
          critical_open: 0,
        },
        null,
        2,
      )}\n`,
    );
  }

  if (overrides.uncommittedCode) {
    write(join(project, 'src/code.js'), 'export const value = 2;\n');
  }
  if (overrides.postGateCommit) {
    write(join(project, 'src/code.js'), 'export const value = 3;\n');
    git(project, ['add', 'src/code.js']);
    git(project, ['commit', '-m', 'post gate code change']);
  }

  const run = (extraArgs = [], extraEnv = {}) => {
    const result = spawnSync(
      process.execPath,
      [
        SCRIPT,
        '--project-root',
        project,
        '--worktree',
        project,
        '--plan-file',
        planFile,
        '--ticket-ref',
        '1.1',
        ...extraArgs,
      ],
      {
        cwd: project,
        env: {
          ...process.env,
          PATH: [bin, process.env.PATH].join(delimiter),
          CODEX_HOME: codexHome,
          FAKE_TEA_GATE_CONFIG: cfgPath,
          DEEPSEEK_API_KEY: 'sk-validator-secret-sentinel',
          ...extraEnv,
        },
        encoding: 'utf-8',
      },
    );
    let json = null;
    try {
      json = JSON.parse(result.stdout);
    } catch {
      json = null;
    }
    return { ...result, json };
  };
  return { root, project, planFile, run };
}

describe('manual-flow deterministic TEA gate validator', () => {
  it('validates a matching TEA 4.10.3 PASS gate and reports run identity', () => {
    const fixture = makeFixture();
    const result = fixture.run();
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      ok: true,
      status: 'pass',
      gate_status: 'PASS',
      run_key: RUN_KEY,
      story_id: '1.1',
      story_key: STORY_KEY,
    });
  });

  it('rejects targetId values that use story_key instead of TEA story id', () => {
    const fixture = makeFixture({ targetId: STORY_KEY });
    const result = fixture.run();
    expect(result.status).toBe(1);
    expect(result.json).toMatchObject({ ok: false, code: 'tea_gate_failed' });
    expect(result.json.error).toMatch(/target|故事/i);
  });

  it('rejects inconsistent test-review Recommendation copies', () => {
    const fixture = makeFixture({ recommendation: 'Approve', decisionRecommendation: 'Block' });
    const result = fixture.run();
    expect(result.status).toBe(1);
    expect(result.json.code).toBe('tea_gate_failed');
    expect(result.json.error).toMatch(/Recommendation/i);
  });

  it('rejects code committed after the TEA source_sha', () => {
    const fixture = makeFixture({ postGateCommit: true });
    const result = fixture.run();
    expect(result.status).toBe(1);
    expect(result.json.code).toBe('tea_gate_failed');
    expect(result.json.error).toMatch(/source_sha|HEAD/i);
  });

  it('rejects uncommitted code changes before validation', () => {
    const fixture = makeFixture({ uncommittedCode: true });
    const result = fixture.run();
    expect(result.status).toBe(1);
    expect(result.json.code).toBe('tea_gate_failed');
    expect(result.json.error).toMatch(/未提交/);
  });

  it('rejects a symlinked artifact root that escapes the worktree', () => {
    const fixture = makeFixture({ artifactsSymlink: true });
    const result = fixture.run();
    expect(result.status).toBe(1);
    expect(result.json.code).toBe('tea_unavailable');
    expect(result.json.error).toMatch(/worktree|symlink|工作树/i);
  });

  it('rejects a TEA version other than 4.10.3', () => {
    const fixture = makeFixture({ teaVersion: '4.9.0' });
    const result = fixture.run();
    expect(result.status).toBe(1);
    expect(result.json.code).toBe('tea_unavailable');
    expect(result.json.error).toContain('4.10.3');
    expect(result.json.error).toContain('4.9.0');
  });

  it('accepts a structured manual waiver only with the explicit manual waiver flag', () => {
    const fixture = makeFixture({ planStatus: 'WAIVED' });
    const blocked = fixture.run();
    expect(blocked.status).toBe(1);
    expect(blocked.json.code).toBe('tea_gate_blocked');
    const waived = fixture.run(['--allow-manual-waiver']);
    expect(waived.status, waived.stderr).toBe(0);
    expect(waived.json).toMatchObject({
      ok: true,
      status: 'waived',
      waiver: {
        reason: '维护者显式豁免本次 TEA gate。',
        approver: '@maintainer',
        date: '2026-12-28',
        scope: 'story 1.1 的本次交付',
      },
    });
  });

  it('rejects an incomplete manual waiver record', () => {
    const fixture = makeFixture({ planStatus: 'WAIVED', omitWaiverApprover: true });
    const result = fixture.run(['--allow-manual-waiver']);
    expect(result.status).toBe(1);
    expect(result.json.code).toBe('tea_gate_blocked');
    expect(result.json.error).toMatch(/approver|批准人/i);
  });
});
