import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SKILL_ROOT = join(REPO_ROOT, 'skills/bmad-gh-autopilot');
const SCRIPT = join(SKILL_ROOT, 'scripts/autopilot.mjs');
const TEMPLATE = join(SKILL_ROOT, 'assets/gh-autopilot.toml');

const {
  buildCodexInvocation,
  computePolicyHash,
  evaluateSchedule,
  loadPolicy,
  parseClock,
  parseToml,
  renderCodexConfig,
  validatePolicy,
} = await import(SCRIPT);

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

function basePolicy(overrides = {}) {
  return {
    version: 1,
    enabled: true,
    mode: 'auto',
    timezone: 'UTC',
    intake: { mode: 'all', require_labels: [], issue_edit: 'warn' },
    consume: {
      statuses: ['backlog', 'ready'],
      max_parallel: 1,
      max_attempts: 3,
      lease_ttl_minutes: 60,
      retry_backoff_minutes: 30,
      scope_labels: [],
      exclude_labels: [],
      auto_merge: false,
      require_ci_green: true,
      max_changed_files: 20,
      allowed_paths: [],
      forbid_paths: ['.git/**'],
      max_daily_runs: 5,
      command_users: 'maintainers',
      accept_unmerged_close: false,
      ci_timeout_minutes: 60,
    },
    models: {
      roles: { triage: 'fast', plan: 'fast', implement: 'strong', review: 'review' },
      profiles: {
        fast: {
          provider: 'openai',
          model: 'gpt-fast',
          api_key_env: 'OPENAI_API_KEY',
          reasoning_effort: 'low',
        },
        strong: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          review_model: 'deepseek-v4-pro',
          base_url: 'https://api.deepseek.com/',
          api_key_env: 'DEEPSEEK_API_KEY',
          reasoning_effort: 'high',
          wire_api: 'responses',
          supports_standalone_web_search: true,
        },
        review: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          review_model: 'deepseek-v4-pro',
          base_url: 'https://api.deepseek.com/',
          api_key_env: 'DEEPSEEK_API_KEY',
          reasoning_effort: 'high',
        },
      },
    },
    schedule: {
      tick: '*/30 * * * *',
      on_outside_window: 'pause',
      fallback_profile: 'fast',
      allow_inflight_finish: true,
      windows: [
        {
          name: 'day',
          timezone: 'UTC',
          days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
          start: '09:00',
          end: '17:00',
          model_profile: 'strong',
        },
      ],
    },
    ...overrides,
  };
}

function writePolicy(content) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-autopilot-policy-'));
  cleanup.push(root);
  const path = join(root, 'gh-autopilot.toml');
  writeFileSync(path, content);
  return path;
}

function expectPolicyError(raw, pattern) {
  let error;
  try {
    validatePolicy(raw);
  } catch (err) {
    error = err;
  }
  expect(error, `expected validation error ${pattern}`).toBeTruthy();
  expect(error.message).toMatch(pattern);
  expect(error.message).toMatch(/策略|policy/i);
}

describe('autopilot policy schema', () => {
  it('parses the committed template and exposes the DeepSeek idle-window example', () => {
    const loaded = loadPolicy(TEMPLATE, { projectRoot: REPO_ROOT });
    expect(loaded.policy.version).toBe(1);
    expect(loaded.policy.enabled).toBe(true);
    expect(loaded.policy.mode).toBe('observe');
    expect(loaded.policy.consume.auto_merge).toBe(false);
    expect(loaded.policy.models.profiles.deepseek).toMatchObject({
      provider: 'deepseek',
      base_url: 'https://api.deepseek.com/',
      api_key_env: 'DEEPSEEK_API_KEY',
      wire_api: 'responses',
    });
    const window = loaded.policy.schedule.windows.find(
      (item) => item.timezone === 'Asia/Shanghai' && item.start === '00:30' && item.end === '08:30',
    );
    expect(window).toMatchObject({ model_profile: 'deepseek' });
    expect(readFileSync(TEMPLATE, 'utf-8')).toMatch(/DeepSeek.*公告|官方.*公告/);
    for (const protectedPath of [
      '.github/workflows/ci.yml',
      '.github/workflows/bmad-gh-autopilot.yml',
      '.github/scripts/bmad-gh-autopilot.mjs',
      '_bmad/custom/gh-autopilot.toml',
    ]) {
      expect(loaded.policy.consume.forbid_paths).toContain(protectedPath);
    }
    expect(loaded.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computePolicyHash(loaded.policy)).toBe(loaded.hash);
  });

  it('parses TOML tables, arrays of tables, comments, arrays, and inline tables', () => {
    const parsed = parseToml(`
      enabled = true # comment
      mode = "auto"
      tags = ["bmad", "autopilot"]
      inline = { max = 2, ok = true }

      [consume]
      max_parallel = 2

      [[schedule.windows]]
      name = "night"
      days = ["mon", "tue"]

      [[schedule.windows]]
      name = "evening"
      days = ["fri"]
    `);
    expect(parsed.enabled).toBe(true);
    expect(parsed.tags).toEqual(['bmad', 'autopilot']);
    expect(parsed.inline).toEqual({ max: 2, ok: true });
    expect(parsed.consume.max_parallel).toBe(2);
    expect(parsed.schedule.windows).toHaveLength(2);
    expect(parsed.schedule.windows[1].name).toBe('evening');
  });

  it('normalizes policy defaults and rejects missing or invalid fields with clear errors', () => {
    const normalized = validatePolicy(basePolicy());
    expect(normalized.mode).toBe('auto');
    expect(normalized.consume.auto_merge).toBe(false);

    expectPolicyError({ ...basePolicy(), mode: 'yolo' }, /mode.*observe.*assist.*auto/i);
    expectPolicyError({ ...basePolicy(), enabled: 'yes' }, /enabled.*boolean/i);
    expectPolicyError({ ...basePolicy(), timezone: 'Mars/Olympus' }, /timezone.*IANA/i);
    expectPolicyError({ ...basePolicy(), unknown_key: true }, /unknown_key.*unknown|unsupported/i);
    expectPolicyError(
      { ...basePolicy(), consume: { ...basePolicy().consume, max_parallel: 0 } },
      /max_parallel.*positive integer/i,
    );
    expectPolicyError(
      { ...basePolicy(), consume: { ...basePolicy().consume, command_users: 'everyone' } },
      /command_users.*maintainers.*collaborators.*any/i,
    );
    expectPolicyError(
      { ...basePolicy(), consume: { ...basePolicy().consume, forbid_paths: ['../secret'] } },
      /forbid_paths.*relative.*\.\./i,
    );
    expectPolicyError(
      {
        ...basePolicy(),
        models: {
          roles: { triage: 'fast', plan: 'fast', implement: 'missing', review: 'review' },
          profiles: basePolicy().models.profiles,
        },
      },
      /models\.roles\.implement.*missing/i,
    );
    expectPolicyError(
      {
        ...basePolicy(),
        schedule: {
          ...basePolicy().schedule,
          on_outside_window: 'fallback',
          fallback_profile: null,
        },
      },
      /fallback_profile/i,
    );
    expectPolicyError(
      {
        ...basePolicy(),
        schedule: {
          ...basePolicy().schedule,
          windows: [{ ...basePolicy().schedule.windows[0], start: '18:00', end: '18:00' }],
        },
      },
      /start.*end|end.*start/i,
    );
    expectPolicyError(
      {
        ...basePolicy(),
        schedule: {
          ...basePolicy().schedule,
          windows: [
            { ...basePolicy().schedule.windows[0], name: 'same' },
            { ...basePolicy().schedule.windows[0], name: 'same' },
          ],
        },
      },
      /window.*duplicate|unique/i,
    );
    expectPolicyError(
      {
        ...basePolicy(),
        models: {
          roles: basePolicy().models.roles,
          profiles: {
            ...basePolicy().models.profiles,
            strong: {
              ...basePolicy().models.profiles.strong,
              api_key_env: 'GH_TOKEN',
            },
          },
        },
      },
      /api_key_env.*GitHub|api_key_env.*credential/i,
    );
  });

  it('rejects invalid TOML and --check exits non-zero with a readable bilingual error', () => {
    expect(() => parseToml('enabled = [true')).toThrow(/TOML/i);
    const invalid = writePolicy('enabled = true\nmode = "invalid"\n');
    const result = spawnSync(process.execPath, [SCRIPT, '--check', '--policy', invalid], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/policy|策略/i);
    expect(result.stderr).toMatch(/mode/i);

    const ok = spawnSync(process.execPath, [SCRIPT, '--check', '--policy', TEMPLATE], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    expect(ok.status, ok.stderr).toBe(0);
  });

  it('rejects invalid clock values and accepts a valid HH:MM pair', () => {
    expect(parseClock('00:30')).toBe(30);
    expect(parseClock('23:59')).toBe(1439);
    expect(() => parseClock('24:00')).toThrow(/HH:MM/i);
    expect(() => parseClock('8:30')).toThrow(/HH:MM/i);
  });
});

describe('autopilot schedule evaluation', () => {
  function schedulePolicy(windows, outside = 'pause') {
    return validatePolicy({
      ...basePolicy(),
      schedule: {
        ...basePolicy().schedule,
        on_outside_window: outside,
        fallback_profile: 'fast',
        windows,
      },
    });
  }

  it('handles a cross-midnight window using the start day and a half-open end', () => {
    const policy = schedulePolicy([
      {
        name: 'overnight',
        timezone: 'Asia/Shanghai',
        days: ['fri'],
        start: '22:00',
        end: '06:00',
        model_profile: 'strong',
      },
    ]);
    expect(evaluateSchedule(policy, '2026-06-05T14:00:00Z').in_window).toBe(true); // Fri 22:00 +08
    expect(evaluateSchedule(policy, '2026-06-05T14:01:00Z').in_window).toBe(true); // Fri 22:01 +08
    expect(evaluateSchedule(policy, '2026-06-05T13:59:00Z').in_window).toBe(false); // Fri 21:59 +08
    expect(evaluateSchedule(policy, '2026-06-05T18:00:00Z').in_window).toBe(true); // Sat 02:00 +08
    expect(evaluateSchedule(policy, '2026-06-05T22:00:00Z').in_window).toBe(false); // Sat 06:00 +08
    expect(evaluateSchedule(policy, '2026-06-06T15:00:00Z').in_window).toBe(false); // Sun 23:00 +08
  });

  it('handles DST transitions in America/New_York', () => {
    const policy = schedulePolicy(
      [
        {
          name: 'dst',
          timezone: 'America/New_York',
          days: ['sun'],
          start: '01:00',
          end: '02:00',
          model_profile: 'strong',
        },
      ],
      'pause',
    );
    // 2026-11-01: 01:30 happens twice; both instants are inside the local wall-clock window.
    expect(evaluateSchedule(policy, '2026-11-01T05:30:00Z').window?.name).toBe('dst');
    expect(evaluateSchedule(policy, '2026-11-01T06:30:00Z').window?.name).toBe('dst');
    // 2026-03-08: 01:30 EST is still inside; after spring-forward, 03:30 EDT is outside.
    expect(evaluateSchedule(policy, '2026-03-08T07:30:00Z').in_window).toBe(false);
    expect(evaluateSchedule(policy, '2026-03-08T06:30:00Z').in_window).toBe(true);
  });

  it('distinguishes windows in different time zones deterministically', () => {
    const policy = schedulePolicy([
      {
        name: 'tokyo',
        timezone: 'Asia/Tokyo',
        days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        start: '09:00',
        end: '10:00',
        model_profile: 'strong',
      },
      {
        name: 'london',
        timezone: 'Europe/London',
        days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        start: '09:00',
        end: '10:00',
        model_profile: 'fast',
      },
    ]);
    expect(evaluateSchedule(policy, '2026-06-03T00:30:00Z').window?.name).toBe('tokyo');
    expect(evaluateSchedule(policy, '2026-06-03T08:30:00Z').window?.name).toBe('london');
  });

  it('applies outside-window pause, fallback, and run policies', () => {
    const windows = [
      {
        name: 'day',
        timezone: 'UTC',
        days: ['mon'],
        start: '09:00',
        end: '10:00',
        model_profile: 'review',
      },
    ];
    const outsideTime = '2026-06-02T12:00:00Z';

    const paused = evaluateSchedule(schedulePolicy(windows, 'pause'), outsideTime);
    expect(paused).toMatchObject({ in_window: false, action: 'pause', consume_allowed: false });
    expect(paused.model_profiles).toBeNull();

    const fallback = evaluateSchedule(schedulePolicy(windows, 'fallback'), outsideTime);
    expect(fallback.action).toBe('fallback');
    expect(fallback.model_profiles).toEqual({
      triage: 'fast',
      plan: 'fast',
      implement: 'fast',
      review: 'fast',
    });

    const run = evaluateSchedule(schedulePolicy(windows, 'run'), outsideTime);
    expect(run.action).toBe('run');
    expect(run.model_profiles).toEqual({
      triage: 'fast',
      plan: 'fast',
      implement: 'strong',
      review: 'review',
    });

    const inside = evaluateSchedule(schedulePolicy(windows, 'pause'), '2026-06-01T09:30:00Z');
    expect(inside.action).toBe('run');
    expect(inside.model_profiles.implement).toBe('review');
    expect(inside.consume_allowed).toBe(true);
  });

  it('evaluates the committed DeepSeek example at 03:00 Asia/Shanghai', () => {
    const { policy } = loadPolicy(TEMPLATE, { projectRoot: REPO_ROOT });
    const result = evaluateSchedule(policy, '2026-12-24T19:00:00Z'); // 03:00 +08, Friday
    expect(result).toMatchObject({ in_window: true, action: 'run' });
    expect(result.window.name).toBe('deepseek-offpeak');
    expect(result.model_profiles.implement).toBe('deepseek');
  });

  it('expands start/step cron syntax through the field maximum', () => {
    const policy = schedulePolicy(
      [
        {
          name: 'all-day',
          timezone: 'Asia/Shanghai',
          days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
          start: '00:00',
          end: '23:59',
          model_profile: 'strong',
        },
      ],
      'pause',
    );
    policy.schedule.tick = '0/30 * * * *';
    expect(evaluateSchedule(policy, '2026-12-24T19:30:00Z').tick_due).toBe(true);
    expect(evaluateSchedule(policy, '2026-12-24T19:15:00Z').tick_due).toBe(false);
  });
});

describe('Codex model profile rendering', () => {
  it('renders a temporary CODEX_HOME config without embedding secrets', () => {
    const policy = validatePolicy(basePolicy());
    const profile = policy.models.profiles.strong;
    const config = renderCodexConfig(profile, { role: 'implement' });

    expect(config).toContain('model = "deepseek-flash"');
    expect(config).toContain('model_provider = "deepseek"');
    expect(config).toContain('model_reasoning_effort = "high"');
    expect(config).toContain('approval_policy = "never"');
    expect(config).toContain('sandbox_mode = "workspace-write"');
    expect(config).toContain('[model_providers.deepseek]');
    expect(config).toContain('base_url = "https://api.deepseek.com/"');
    expect(config).toContain('wire_api = "responses"');
    expect(config).toContain('env_key = "DEEPSEEK_API_KEY"');
    expect(config).toContain('supports_standalone_web_search = true');
    expect(config).toContain('[shell_environment_policy.filters]');
    expect(config).toContain('"DEEPSEEK_API_KEY" = "exclude"');
    expect(config).not.toContain('sk-');

    const reviewConfig = renderCodexConfig(profile, { role: 'review' });
    expect(reviewConfig).toContain('model = "deepseek-v4-pro"');
  });

  it('uses openai_base_url for the built-in OpenAI provider instead of overriding model_providers.openai', () => {
    const policy = validatePolicy(basePolicy());
    const config = renderCodexConfig(
      { ...policy.models.profiles.fast, base_url: 'https://gateway.example/v1' },
      { role: 'plan' },
    );
    expect(config).toContain('model_provider = "openai"');
    expect(config).toContain('openai_base_url = "https://gateway.example/v1"');
    expect(config).not.toContain('[model_providers.openai]');
  });

  it('constructs real non-interactive Codex CLI arguments and honors profile overrides', () => {
    const policy = validatePolicy(basePolicy());
    const invocation = buildCodexInvocation({
      policy,
      role: 'implement',
      workdir: '/tmp/story-worktree',
      prompt: 'Build ticket 1.1',
    });
    expect(invocation.command).toBe('codex');
    expect(invocation.args).toEqual([
      '--sandbox',
      'workspace-write',
      '--ask-for-approval',
      'never',
      '--cd',
      '/tmp/story-worktree',
      'exec',
      '--json',
      '--ephemeral',
      '--model',
      'deepseek-flash',
      '--effort',
      'high',
      'Build ticket 1.1',
    ]);
    expect(invocation.configToml).toContain('[model_providers.deepseek]');
    expect(invocation.profileName).toBe('strong');

    const override = buildCodexInvocation({
      policy,
      role: 'review',
      profileName: 'fast',
      workdir: '/tmp/story-worktree',
      prompt: 'Review',
    });
    expect(override.model).toBe('gpt-fast');
    expect(override.args).toContain('gpt-fast');
  });
});
