import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPolicy } from '../../skills/bmad-gh-autopilot/scripts/autopilot.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');
const INSTALLER = join(SKILLS_ROOT, 'bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs');

const RUNTIME_FILES = [
  ['.github/workflows/bmad-gh-autopilot.yml', 'bmad-gh-autopilot/assets/bmad-gh-autopilot.yml'],
  ['bmad-gh-autopilot.mjs', 'bmad-gh-autopilot/scripts/autopilot.mjs'],
  ['intake-core.mjs', 'bmad-gh-autopilot/scripts/intake-core.mjs'],
  ['intake-reducer.mjs', 'bmad-gh-autopilot/scripts/intake-reducer.mjs'],
  ['intake-migrate.mjs', 'bmad-gh-autopilot/scripts/intake-migrate.mjs'],
  ['triage-pipeline.mjs', 'bmad-gh-autopilot/scripts/triage-pipeline.mjs'],
  ['github-core.mjs', 'bmad-gh-github-ops/scripts/github-core.mjs'],
  ['feedback-core.mjs', 'bmad-gh-feedback-intake/scripts/feedback-core.mjs'],
  ['feedback-proposal.mjs', 'bmad-gh-feedback-intake/scripts/feedback-proposal.mjs'],
  ['feedback-analysis.mjs', 'bmad-gh-feedback-intake/scripts/feedback-analysis.mjs'],
  ['feedback-pipeline.mjs', 'bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs'],
  ['feedback-acceptance.mjs', 'bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs'],
].map(([targetBasename, source]) => ({
  target:
    targetBasename === '.github/workflows/bmad-gh-autopilot.yml'
      ? targetBasename
      : `.github/scripts/${targetBasename}`,
  source: join(SKILLS_ROOT, source),
}));

const roots = [];

function makeProject() {
  const root = mkdtempSync(join(tmpdir(), 'bmad-gh-autopilot-install-'));
  roots.push(root);
  return root;
}

function runInstaller(root, ...args) {
  const result = spawnSync(process.execPath, [INSTALLER, '--project-root', root, ...args], {
    encoding: 'utf-8',
  });
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    // Assertions surface raw stdout/stderr for missing or invalid output.
  }
  return { ...result, report };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('default BMAD Autopilot integration', () => {
  it('keeps repository dogfood copies and default policy aligned with canonical sources', () => {
    for (const { target, source } of RUNTIME_FILES) {
      expect(
        Buffer.compare(readFileSync(join(REPO_ROOT, target)), readFileSync(source)),
        target,
      ).toBe(0);
    }
    const withoutComments = (source) =>
      source
        .split(/\r?\n/)
        .filter((line) => !/^\s*#/.test(line))
        .join('\n');
    const normalizeMode = (source) =>
      withoutComments(source).replace(
        /^auto_merge = (?:true|false)$/m,
        'auto_merge = <repository-override>',
      );
    const templatePath = join(SKILLS_ROOT, 'bmad-gh-autopilot/assets/gh-intake.toml');
    const dogfoodPath = join(REPO_ROOT, '_bmad/custom/gh-intake.toml');
    expect(normalizeMode(readFileSync(dogfoodPath, 'utf-8'))).toBe(
      normalizeMode(readFileSync(templatePath, 'utf-8')),
    );

    const templatePolicy = loadPolicy(templatePath, { projectRoot: REPO_ROOT, strict: true });
    expect(templatePolicy.policy).toMatchObject({
      enabled: true,
      intake: { mode: 'auto' },
      consume: { mode: 'auto', auto_merge: false, require_ci_green: true },
      external_feedback: { enabled: false },
    });
    const dogfoodPolicy = loadPolicy(dogfoodPath, { projectRoot: REPO_ROOT, strict: true });
    expect(dogfoodPolicy.policy.consume.auto_merge).toBe(true);
  });

  it('installs the enabled workflow, policy, and canonical scripts for a fresh project', () => {
    const root = makeProject();
    const result = runInstaller(root);

    expect(result.status, result.stderr).toBe(0);
    expect(result.report).toMatchObject({
      ok: true,
      status: 'installed',
      policy: { action: 'installed' },
    });
    for (const { target, source } of RUNTIME_FILES) {
      const installed = join(root, target);
      expect(existsSync(installed), target).toBe(true);
      expect(Buffer.compare(readFileSync(installed), readFileSync(source)), target).toBe(0);
    }

    const policyPath = join(root, '_bmad/custom/gh-intake.toml');
    const loaded = loadPolicy(policyPath, { projectRoot: root, strict: true });
    expect(loaded.policy.enabled).toBe(true);
    expect(loaded.policy.intake.mode).toBe('auto');
    expect(loaded.policy.consume.mode).toBe('auto');
    expect(loaded.policy.consume.auto_merge).toBe(false);
    expect(loaded.policy.consume.require_ci_green).toBe(true);
    expect(loaded.policy.external_feedback.enabled).toBe(false);
    expect(loaded.policy.intake.control.human_gate_labels).toContain('needs-human');
    expect(loaded.policy.consume.forbid_paths).toContain('_bmad/custom/gh-intake.toml');

    const second = runInstaller(root);
    expect(second.status, second.stderr).toBe(0);
    expect(second.report).toMatchObject({ ok: true, status: 'unchanged' });
    expect(second.report.policy.action).toBe('kept');
    expect(second.report.files.every((file) => file.action === 'unchanged')).toBe(true);

    const checked = runInstaller(root, '--check');
    expect(checked.status, checked.stderr).toBe(0);
    expect(checked.report).toMatchObject({ ok: true, status: 'unchanged' });
  });

  it('preserves explicit custom policy and runtime files until --force is requested', () => {
    const root = makeProject();
    expect(runInstaller(root).status).toBe(0);
    const policyPath = join(root, '_bmad/custom/gh-intake.toml');
    const customPolicy = `${readFileSync(policyPath, 'utf-8')}\n# repository-owned comment\n`;
    writeFileSync(policyPath, customPolicy);
    const workflowPath = join(root, '.github/workflows/bmad-gh-autopilot.yml');
    writeFileSync(workflowPath, 'name: Custom Control Plane\n');

    const preserved = runInstaller(root);
    expect(preserved.status, preserved.stderr).toBe(0);
    expect(preserved.report.ok).toBe(true);
    expect(preserved.report.conflicts).toContain('.github/workflows/bmad-gh-autopilot.yml');
    expect(readFileSync(workflowPath, 'utf-8')).toBe('name: Custom Control Plane\n');
    expect(readFileSync(policyPath, 'utf-8')).toBe(customPolicy);

    const checked = runInstaller(root, '--check');
    expect(checked.status).not.toBe(0);
    expect(checked.report.ok).toBe(false);
    expect(checked.report.conflicts).toContain('.github/workflows/bmad-gh-autopilot.yml');

    const refreshed = runInstaller(root, '--force');
    expect(refreshed.status, refreshed.stderr).toBe(0);
    expect(
      refreshed.report.files.find((file) => file.path === '.github/workflows/bmad-gh-autopilot.yml')
        .action,
    ).toBe('overwritten');
    expect(
      Buffer.compare(
        readFileSync(workflowPath),
        readFileSync(join(SKILLS_ROOT, 'bmad-gh-autopilot/assets/bmad-gh-autopilot.yml')),
      ),
    ).toBe(0);
    expect(readFileSync(policyPath, 'utf-8')).toBe(customPolicy);
  });

  it('rejects invalid policy content during install and --check', () => {
    const root = makeProject();
    expect(runInstaller(root).status).toBe(0);
    const policyPath = join(root, '_bmad/custom/gh-intake.toml');
    writeFileSync(
      policyPath,
      readFileSync(policyPath, 'utf-8').replace('mode = "auto"', 'mode = "invalid"'),
    );

    const checked = runInstaller(root, '--check');
    expect(checked.status).not.toBe(0);
    expect(checked.report).toMatchObject({
      ok: false,
      status: 'invalid-policy',
      policy: { action: 'invalid', valid: false },
      conflicts: ['_bmad/custom/gh-intake.toml'],
    });

    const installed = runInstaller(root);
    expect(installed.status).not.toBe(0);
    expect(installed.report).toMatchObject({ ok: false, status: 'invalid-policy' });
  });

  it('refuses to follow symlinked target parents outside the project root', () => {
    const root = makeProject();
    const outside = makeProject();
    symlinkSync(outside, join(root, '.github'), 'dir');

    const githubSymlink = runInstaller(root);
    expect(githubSymlink.status).not.toBe(0);
    expect(githubSymlink.report).toMatchObject({
      ok: false,
      status: 'unsafe-target',
    });
    expect(githubSymlink.report.conflicts).toContain('.github/workflows/bmad-gh-autopilot.yml');
    expect(existsSync(join(outside, 'workflows/bmad-gh-autopilot.yml'))).toBe(false);
    expect(existsSync(join(outside, 'scripts/bmad-gh-autopilot.mjs'))).toBe(false);

    const policyRoot = makeProject();
    const policyOutside = makeProject();
    symlinkSync(policyOutside, join(policyRoot, '_bmad'), 'dir');

    const policySymlink = runInstaller(policyRoot);
    expect(policySymlink.status).not.toBe(0);
    expect(policySymlink.report).toMatchObject({
      ok: false,
      status: 'unsafe-target',
    });
    expect(policySymlink.report.conflicts).toContain('_bmad/custom/gh-intake.toml');
    expect(existsSync(join(policyOutside, 'custom/gh-intake.toml'))).toBe(false);
  });

  it('supports persistent opt-out and explicit re-enable without silently overriding policy', () => {
    const root = makeProject();
    const disabled = runInstaller(root, '--disabled');
    expect(disabled.status, disabled.stderr).toBe(0);
    expect(disabled.report).toMatchObject({
      ok: true,
      status: 'disabled',
      policy: { action: 'installed-disabled' },
    });
    expect(existsSync(join(root, '.github/workflows/bmad-gh-autopilot.yml'))).toBe(false);
    const policyPath = join(root, '_bmad/custom/gh-intake.toml');
    expect(loadPolicy(policyPath, { projectRoot: root, strict: true }).policy.enabled).toBe(false);

    const defaultRun = runInstaller(root);
    expect(defaultRun.status, defaultRun.stderr).toBe(0);
    expect(defaultRun.report).toMatchObject({
      ok: true,
      status: 'disabled',
      policy: { action: 'kept-disabled' },
    });
    expect(existsSync(join(root, '.github/workflows/bmad-gh-autopilot.yml'))).toBe(false);

    const enabled = runInstaller(root, '--enable');
    expect(enabled.status, enabled.stderr).toBe(0);
    expect(enabled.report.policy.action).toBe('enabled');
    expect(existsSync(join(root, '.github/workflows/bmad-gh-autopilot.yml'))).toBe(true);
    expect(loadPolicy(policyPath, { projectRoot: root, strict: true }).policy.enabled).toBe(true);
  });

  it('keeps legacy policy files in place while installing missing runtime files', () => {
    const root = makeProject();
    const customDir = join(root, '_bmad/custom');
    mkdirSync(customDir, { recursive: true });
    const legacyPath = join(customDir, 'gh-autopilot.toml');
    const legacy = [
      'version = 1',
      'enabled = true',
      'mode = "observe"',
      'timezone = "UTC"',
      '[intake]',
      'mode = "labeled"',
      'require_labels = []',
      'issue_edit = "warn"',
      '[intake.type_labels]',
      'story = ["story"]',
      'spike = ["spike"]',
      'bug = ["bug"]',
      'epic = ["epic"]',
      '[intake.triage]',
      'mode = "opt_in"',
      'opt_in_labels = ["triage"]',
      'author_associations = ["OWNER"]',
      '[[intake.triage.rules]]',
      'type = "bug"',
      'title_contains = ["[bug]"]',
      '[consume]',
      'statuses = ["backlog"]',
      'max_parallel = 1',
      'max_attempts = 3',
      'lease_ttl_minutes = 180',
      'implement_timeout_minutes = 90',
      'review_timeout_minutes = 60',
      'retry_backoff_minutes = 30',
      'exclude_labels = ["needs-human"]',
      '[models.roles]',
      'triage = "fast"',
      'plan = "fast"',
      'implement = "strong"',
      'review = "strong"',
      '[models.profiles.fast]',
      'provider = "openai"',
      'model = "gpt-fast"',
      'api_key_env = "OPENAI_API_KEY"',
      '[models.profiles.strong]',
      'provider = "deepseek"',
      'model = "deepseek-flash"',
      'base_url = "https://api.deepseek.com/"',
      'api_key_env = "DEEPSEEK_API_KEY"',
      '[schedule]',
      'tick = "*/30 * * * *"',
      'on_outside_window = "pause"',
      'windows = []',
      '',
    ].join('\n');
    writeFileSync(legacyPath, legacy);

    const result = runInstaller(root);
    expect(result.status, result.stderr).toBe(0);
    expect(result.report.policy.action).toBe('kept-legacy');
    expect(result.report.policy.path).toBe(legacyPath);
    expect(readFileSync(legacyPath, 'utf-8')).toBe(legacy);
    expect(existsSync(join(customDir, 'gh-intake.toml'))).toBe(false);
    expect(existsSync(join(root, '.github/workflows/bmad-gh-autopilot.yml'))).toBe(true);
    expect(existsSync(join(root, '.github/scripts/bmad-gh-autopilot.mjs'))).toBe(true);
  });
});
