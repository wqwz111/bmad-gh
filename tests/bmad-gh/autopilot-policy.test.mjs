import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SKILL_ROOT = join(REPO_ROOT, 'skills/bmad-gh-autopilot');
const SCRIPT = join(SKILL_ROOT, 'scripts/autopilot.mjs');
const TEMPLATE = join(SKILL_ROOT, 'assets/gh-intake.toml');
const LOCAL_POLICY = join(REPO_ROOT, '_bmad/custom/gh-intake.toml');

const {
  buildCodexInvocation,
  computePolicyHash,
  createTempCodexHome,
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

function realSystemTemp() {
  try {
    return realpathSync('/tmp');
  } catch {
    return resolve('/tmp');
  }
}

function isUnderSystemTemp(target) {
  const realTmp = realSystemTemp();
  const realTarget = realpathSync(target);
  return realTarget === realTmp || realTarget.startsWith(`${realTmp}${sep}`);
}

function makeSafeTestRoot(prefix) {
  const realTmp = realSystemTemp();
  for (const base of [join(homedir(), '.cache'), '/var/tmp']) {
    const absolute = resolve(base);
    try {
      mkdirSync(absolute, { recursive: true });
      const realBase = realpathSync(absolute);
      if (realBase === realTmp || realBase.startsWith(`${realTmp}${sep}`)) continue;
      const root = mkdtempSync(join(absolute, prefix));
      cleanup.push(root);
      return root;
    } catch {
      // Try the next non-/tmp root.
    }
  }
  throw new Error('No safe non-/tmp test directory is available.');
}

function withEnv(overrides, callback) {
  const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return callback();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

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
          review_model: 'deepseek-flash',
          base_url: 'https://api.deepseek.com/',
          api_key_env: 'DEEPSEEK_API_KEY',
          reasoning_effort: 'high',
          wire_api: 'responses',
          supports_standalone_web_search: true,
        },
        review: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          review_model: 'deepseek-flash',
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

function baseV2Policy(overrides = {}) {
  const source = basePolicy();
  const consume = { ...source.consume, mode: 'auto' };
  delete consume.command_users;
  delete consume.lease_ttl_minutes;
  delete consume.execution_timeout_minutes;
  return {
    version: 2,
    enabled: source.enabled,
    timezone: source.timezone,
    intake: {
      mode: 'auto',
      admission: 'issue_first',
      default_target: 'backlog',
      content_drift: 'hold',
      legacy_backfill: 'closed',
      type_labels: {
        story: ['story', 'type:story'],
        spike: ['spike', 'type:spike'],
        bug: ['bug', 'type:bug'],
        epic: ['epic', 'type:epic'],
      },
      triage: {
        mode: 'off',
        model_profile: 'triage',
        author_associations: ['OWNER', 'MEMBER'],
        require_human_for: ['external_feedback', 'high_risk', 'needs_clarification'],
      },
      external_feedback: { enabled: false },
      control: {
        command_users: 'maintainers',
        human_gate_labels: ['needs-human'],
        lease_ttl_minutes: 60,
      },
    },
    consume,
    models: {
      ...source.models,
      roles: { ...source.models.roles, triage: 'triage' },
      profiles: {
        ...source.models.profiles,
        triage: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          base_url: 'https://api.deepseek.com/',
          api_key_env: 'TRIAGE_API_KEY',
          reasoning_effort: 'high',
          wire_api: 'responses',
        },
      },
    },
    schedule: source.schedule,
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
  it('rejects repository fields because repository identity comes from the shared ticket store', () => {
    for (const field of ['repo', 'issue_repo', 'code_repo']) {
      expectPolicyError(
        { ...basePolicy(), [field]: 'acme/planning' },
        new RegExp(`${field}.*unknown key`, 'i'),
      );
    }
  });

  it('parses the template as default-enabled without auto-merge and the repository policy as auto with auto-merge and DeepSeek peak-valley windows', () => {
    const loaded = loadPolicy(TEMPLATE, { projectRoot: REPO_ROOT });
    expect(loaded.policy.version).toBe(2);
    expect(loaded.policy.enabled).toBe(true);
    expect(loaded.policy.mode).toBe('auto');
    expect(loaded.policy.intake.mode).toBe('auto');
    expect(loaded.policy.consume.mode).toBe('auto');
    expect(loaded.policy.consume.auto_merge).toBe(false);
    expect(loaded.policy.consume.require_ci_green).toBe(true);
    expect(loaded.policy.external_feedback.enabled).toBe(false);
    expect(loaded.policy.intake.admission).toBe('issue_first');
    expect(loaded.policy.intake.require_labels).toEqual([]);
    expect(loaded.policy.intake.enforce_type_labels).toBe(true);
    expect(loaded.policy.intake.type_labels).toEqual({
      story: ['story', 'type:story'],
      spike: ['spike', 'type:spike'],
      bug: ['bug', 'type:bug'],
      epic: ['epic', 'type:epic'],
    });
    expect(loaded.policy.intake.triage.mode).toBe('proposal');
    expect(loaded.policy.intake.triage.rules).toBeUndefined();
    expect(loaded.policy.intake.triage.author_associations).toEqual([
      'OWNER',
      'MEMBER',
      'COLLABORATOR',
    ]);
    expect(loaded.policy.external_feedback.require_human_acceptance).toBe(true);
    expect(loaded.policy.consume.scope_labels).toEqual([]);
    expect(loaded.policy.consume.max_parallel).toBe(3);
    expect(loaded.policy.consume.max_daily_runs).toBe(20);
    expect(loaded.policy.consume.lease_ttl_minutes).toBe(180);
    expect(loaded.policy.consume.implement_timeout_minutes).toBe(90);
    expect(loaded.policy.consume.review_timeout_minutes).toBe(60);
    expect(loaded.policy.consume.execution_timeout_minutes).toBe(45);
    expect(loaded.policy.consume.ci_timeout_minutes).toBe(60);
    expect(loaded.policy.models.profiles.deepseek).toMatchObject({
      provider: 'deepseek',
      model: 'deepseek-flash',
      review_model: 'deepseek-flash',
      base_url: 'https://api.deepseek.com/',
      api_key_env: 'DEEPSEEK_API_KEY',
      wire_api: 'responses',
    });
    expect(loaded.policy.schedule.on_outside_window).toBe('pause');
    expect(loaded.policy.schedule.windows.map((item) => item.name)).toEqual(
      expect.arrayContaining([
        'deepseek-offpeak',
        'deepseek-offpeak-midday',
        'deepseek-offpeak-evening',
        'deepseek-weekend',
        'deepseek-holiday-2026',
        'deepseek-holiday-2027',
      ]),
    );
    const weekdayWindows = loaded.policy.schedule.windows.filter((item) => item.days?.length === 5);
    expect(weekdayWindows.map((item) => [item.start, item.end])).toEqual([
      ['00:00', '09:00'],
      ['12:00', '14:00'],
      ['18:00', '24:00'],
    ]);
    expect(
      loaded.policy.schedule.windows.find((item) => item.name === 'deepseek-weekend'),
    ).toMatchObject({
      timezone: 'Asia/Shanghai',
      days: ['sat', 'sun'],
      start: '00:00',
      end: '24:00',
      model_profile: 'deepseek',
    });
    expect(
      loaded.policy.schedule.windows.find((item) => item.name === 'deepseek-holiday-2026'),
    ).toMatchObject({
      timezone: 'Asia/Shanghai',
      start: '00:00',
      end: '24:00',
      model_profile: 'deepseek',
    });
    const holiday2026 = loaded.policy.schedule.windows.find(
      (item) => item.name === 'deepseek-holiday-2026',
    ).dates;
    const holiday2027 = loaded.policy.schedule.windows.find(
      (item) => item.name === 'deepseek-holiday-2027',
    ).dates;
    expect(holiday2026).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-02-15',
      '2026-02-16',
      '2026-02-17',
      '2026-02-18',
      '2026-02-19',
      '2026-02-20',
      '2026-02-21',
      '2026-02-22',
      '2026-02-23',
      '2026-04-04',
      '2026-04-05',
      '2026-04-06',
      '2026-05-01',
      '2026-05-02',
      '2026-05-03',
      '2026-05-04',
      '2026-05-05',
      '2026-06-19',
      '2026-06-20',
      '2026-06-21',
      '2026-09-25',
      '2026-09-26',
      '2026-09-27',
      '2026-10-01',
      '2026-10-02',
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
    ]);
    expect(holiday2027).toEqual([
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-02-05',
      '2027-02-06',
      '2027-02-07',
      '2027-02-08',
      '2027-02-09',
      '2027-02-10',
      '2027-02-11',
      '2027-02-12',
      '2027-02-13',
      '2027-04-03',
      '2027-04-04',
      '2027-04-05',
      '2027-05-01',
      '2027-05-02',
      '2027-05-03',
      '2027-05-04',
      '2027-05-05',
      '2027-06-09',
      '2027-09-15',
      '2027-10-01',
      '2027-10-02',
      '2027-10-03',
      '2027-10-04',
      '2027-10-05',
      '2027-10-06',
      '2027-10-07',
    ]);
    for (const makeupWorkday of [
      '2026-01-04',
      '2026-02-14',
      '2026-02-28',
      '2026-05-09',
      '2026-09-20',
      '2026-10-10',
      '2027-01-31',
      '2027-02-14',
      '2027-05-08',
      '2027-09-26',
      '2027-10-09',
    ]) {
      expect(holiday2026, makeupWorkday).not.toContain(makeupWorkday);
      expect(holiday2027, makeupWorkday).not.toContain(makeupWorkday);
    }
    for (const window of loaded.policy.schedule.windows) {
      expect(window.model_profile, window.name).toBe('deepseek');
      expect(window.timezone, window.name).toBe('Asia/Shanghai');
    }

    const localText = readFileSync(LOCAL_POLICY, 'utf-8');
    for (const text of [readFileSync(TEMPLATE, 'utf-8'), localText]) {
      for (const token of [
        'https://api-docs.deepseek.com/zh-cn/quick_start/pricing',
        'https://api-docs.deepseek.com/quick_start/pricing',
        'https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm',
        'https://www.gov.cn/zhengce/content/202611/content_7085101.htm',
        'model = "deepseek-flash"',
        'review_model = "deepseek-flash"',
        '2026-12-25',
        '国务院办公厅',
        '调休上班',
      ]) {
        expect(text).toContain(token);
      }
      expect(text).toMatch(/implement\/review.*deepseek-flash|deepseek-flash.*implement\/review/);
      expect(text).not.toContain('deepseek-v4-pro');
      expect(text).toMatch(/后续年份.*维护|维护.*后续年份/);
    }

    const repository = loadPolicy(LOCAL_POLICY, { projectRoot: REPO_ROOT });
    expect(repository.policy.mode).toBe('auto');
    expect(repository.policy.intake.mode).toBe('auto');
    expect(repository.policy.consume.mode).toBe('auto');
    expect(repository.policy.consume.auto_merge).toBe(true);
    expect(repository.policy.intake.require_labels).toEqual([]);
    expect(repository.policy.intake.triage.mode).toBe('proposal');
    expect(repository.policy.intake.triage.selected_profile).toBe('triage');
    expect(repository.policy.consume.scope_labels).toEqual([]);
    expect(repository.policy.consume.max_parallel).toBe(3);
    expect(repository.policy.consume.max_daily_runs).toBe(20);
    expect(repository.policy.consume.lease_ttl_minutes).toBe(180);
    expect(repository.policy.consume.implement_timeout_minutes).toBe(90);
    expect(repository.policy.consume.review_timeout_minutes).toBe(60);
    expect(repository.policy.consume.execution_timeout_minutes).toBe(45);
    expect(repository.policy.consume.ci_timeout_minutes).toBe(60);
    expect(repository.policy.models.profiles.deepseek).toMatchObject({
      model: 'deepseek-flash',
      review_model: 'deepseek-flash',
    });
    expect(repository.policy.external_feedback.enabled).toBe(false);
    expect(loaded.policy.external_feedback.enabled).toBe(false);
    expect(loaded.policy.intake.triage.mode).toBe('proposal');
    expect(repository.policy.intake.triage.mode).toBe('proposal');
    for (const protectedPath of [
      '.github/workflows/ci.yml',
      '.github/workflows/bmad-gh-autopilot.yml',
      '.github/scripts/bmad-gh-autopilot.mjs',
      '.github/scripts/github-core.mjs',
      '.github/scripts/intake-core.mjs',
      '.github/scripts/intake-reducer.mjs',
      '.github/scripts/intake-migrate.mjs',
      '.github/scripts/triage-pipeline.mjs',
      '_bmad/custom/gh-intake.toml',
    ]) {
      expect(loaded.policy.consume.forbid_paths).toContain(protectedPath);
    }
    expect(loaded.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computePolicyHash(loaded.policy)).toBe(loaded.hash);
  });

  it('keeps triage on its dedicated secret name when the workflow supports a missing-secret fallback', () => {
    for (const policyPath of [TEMPLATE, LOCAL_POLICY]) {
      const loaded = loadPolicy(policyPath, { projectRoot: REPO_ROOT });
      expect(loaded.policy.models.profiles.triage.api_key_env).toBe('TRIAGE_API_KEY');
      expect(loaded.policy.models.profiles.deepseek.api_key_env).toBe('DEEPSEEK_API_KEY');
      expect(loaded.policy.models.profiles.feedback.api_key_env).toBe('EXTERNAL_FEEDBACK_API_KEY');
    }

    const overlap = baseV2Policy();
    overlap.intake.triage.mode = 'proposal';
    overlap.models.profiles.fast.api_key_env = 'TRIAGE_API_KEY';
    expectPolicyError(
      overlap,
      /intake\.triage\.model_profile: api_key_env TRIAGE_API_KEY must be separate from consume role plan/,
    );

    const collapsedTriage = baseV2Policy();
    collapsedTriage.intake.triage.mode = 'proposal';
    collapsedTriage.models.profiles.triage.api_key_env = 'OPENAI_API_KEY';
    expectPolicyError(
      collapsedTriage,
      /intake\.triage\.model_profile: api_key_env OPENAI_API_KEY must be separate from consume role plan/,
    );
  });

  it('protects the installed shared GitHub core when a policy omits forbid_paths', () => {
    const consume = { ...basePolicy().consume };
    delete consume.forbid_paths;
    const policy = validatePolicy({ ...basePolicy(), consume });
    expect(policy.consume.forbid_paths).toContain('.github/scripts/github-core.mjs');
    expect(policy.consume.forbid_paths).toContain('.github/scripts/feedback-core.mjs');
    expect(policy.consume.forbid_paths).toContain('.github/scripts/triage-pipeline.mjs');
    expect(policy.consume.forbid_paths).toContain('.github/scripts/bmad-gh-autopilot.mjs');
  });

  it('validates independent stage budgets, legacy fallback, and lease TTL bounds', () => {
    const omitted = validatePolicy(basePolicy());
    expect(omitted.consume.execution_timeout_minutes).toBe(45);
    expect(omitted.consume.implement_timeout_minutes).toBe(45);
    expect(omitted.consume.review_timeout_minutes).toBe(45);

    const legacy = validatePolicy({
      ...basePolicy(),
      consume: {
        ...basePolicy().consume,
        lease_ttl_minutes: 180,
        execution_timeout_minutes: 120,
      },
    });
    expect(legacy.consume.execution_timeout_minutes).toBe(120);
    expect(legacy.consume.implement_timeout_minutes).toBe(120);
    expect(legacy.consume.review_timeout_minutes).toBe(120);

    const independent = validatePolicy({
      ...basePolicy(),
      consume: {
        ...basePolicy().consume,
        lease_ttl_minutes: 180,
        implement_timeout_minutes: 90,
        review_timeout_minutes: 60,
      },
    });
    expect(independent.consume.implement_timeout_minutes).toBe(90);
    expect(independent.consume.review_timeout_minutes).toBe(60);

    const mixed = validatePolicy({
      ...basePolicy(),
      consume: {
        ...basePolicy().consume,
        lease_ttl_minutes: 180,
        execution_timeout_minutes: 120,
        implement_timeout_minutes: 75,
      },
    });
    expect(mixed.consume.implement_timeout_minutes).toBe(75);
    expect(mixed.consume.review_timeout_minutes).toBe(120);

    const shortLegacy = validatePolicy({
      ...basePolicy(),
      consume: {
        ...basePolicy().consume,
        lease_ttl_minutes: 30,
        execution_timeout_minutes: 20,
      },
    });
    expect(shortLegacy.consume.implement_timeout_minutes).toBe(20);
    expect(shortLegacy.consume.review_timeout_minutes).toBe(20);

    const explicitShortLease = validatePolicy({
      ...basePolicy(),
      consume: {
        ...basePolicy().consume,
        lease_ttl_minutes: 40,
        implement_timeout_minutes: 20,
        review_timeout_minutes: 10,
      },
    });
    expect(explicitShortLease.consume.execution_timeout_minutes).toBe(45);
    expect(explicitShortLease.consume.implement_timeout_minutes).toBe(20);
    expect(explicitShortLease.consume.review_timeout_minutes).toBe(10);

    for (const field of [
      'execution_timeout_minutes',
      'implement_timeout_minutes',
      'review_timeout_minutes',
    ]) {
      for (const invalid of [0, -5, 1.5, '120']) {
        expectPolicyError(
          {
            ...basePolicy(),
            consume: { ...basePolicy().consume, [field]: invalid },
          },
          new RegExp(`${field}.*positive integer`, 'i'),
        );
      }
    }
    for (const [field, leaseTtlMinutes, value] of [
      ['execution_timeout_minutes', 45, 45],
      ['implement_timeout_minutes', 60, 60],
      ['review_timeout_minutes', 60, 61],
    ]) {
      expectPolicyError(
        {
          ...basePolicy(),
          consume: {
            ...basePolicy().consume,
            lease_ttl_minutes: leaseTtlMinutes,
            [field]: value,
          },
        },
        new RegExp(`${field}.*lease_ttl_minutes`, 'i'),
      );
    }
    expectPolicyError(
      {
        ...basePolicy(),
        consume: { ...basePolicy().consume, lease_ttl_minutes: 30 },
      },
      /execution_timeout_minutes.*lease_ttl_minutes/i,
    );
  });

  it('keeps each stage budget strictly below the extended lease TTL', () => {
    const boundary = validatePolicy({
      ...basePolicy(),
      consume: {
        ...basePolicy().consume,
        lease_ttl_minutes: 121,
        execution_timeout_minutes: 120,
        implement_timeout_minutes: 120,
        review_timeout_minutes: 120,
      },
    });
    expect(boundary.consume.lease_ttl_minutes).toBe(121);
    expect(boundary.consume.execution_timeout_minutes).toBe(120);
    expect(boundary.consume.implement_timeout_minutes).toBe(120);
    expect(boundary.consume.review_timeout_minutes).toBe(120);

    for (const [field, leaseTtlMinutes, stageTimeoutMinutes] of [
      ['execution_timeout_minutes', 120, 120],
      ['implement_timeout_minutes', 180, 180],
      ['review_timeout_minutes', 180, 181],
    ]) {
      expectPolicyError(
        {
          ...basePolicy(),
          consume: {
            ...basePolicy().consume,
            lease_ttl_minutes: leaseTtlMinutes,
            [field]: stageTimeoutMinutes,
          },
        },
        new RegExp(`${field}.*lease_ttl_minutes`, 'i'),
      );
    }
  });

  it('normalizes v2 intake modes and requires issue-first admission', () => {
    for (const mode of ['off', 'observe', 'assist', 'auto']) {
      const validated = validatePolicy(
        baseV2Policy({ intake: { ...baseV2Policy().intake, mode } }),
      );
      expect(validated.version).toBe(2);
      expect(validated.intake.mode).toBe(mode);
      expect(validated.intake.admission).toBe('issue_first');
    }
    expectPolicyError(
      baseV2Policy({ intake: { ...baseV2Policy().intake, mode: 'labeled' } }),
      /intake\.mode/i,
    );
    expectPolicyError(
      baseV2Policy({ intake: { ...baseV2Policy().intake, admission: 'local_first' } }),
      /intake\.admission/i,
    );
  });

  it('validates type label aliases, model triage proposals and v1 migration warnings', () => {
    const base = baseV2Policy();
    const configured = validatePolicy(
      baseV2Policy({
        intake: {
          ...base.intake,
          type_labels: {
            story: ['story', 'type:story'],
            spike: ['spike', 'type:spike'],
            bug: ['bug', 'defect'],
            epic: ['epic', 'type:epic'],
          },
          triage: { ...base.intake.triage, mode: 'proposal' },
        },
      }),
    );
    expect(configured.intake).toMatchObject({
      mode: 'auto',
      admission: 'issue_first',
      type_labels: {
        story: ['story', 'type:story'],
        spike: ['spike', 'type:spike'],
        bug: ['bug', 'defect'],
        epic: ['epic', 'type:epic'],
      },
      triage: {
        mode: 'proposal',
        selected_profile: 'triage',
        author_associations: ['OWNER', 'MEMBER'],
      },
    });
    expect(configured.intake.triage.rules).toBeUndefined();

    const legacy = validatePolicy({
      ...basePolicy(),
      intake: {
        mode: 'labeled',
        require_labels: [],
        issue_edit: 'warn',
        type_labels: base.intake.type_labels,
        triage: {
          mode: 'opt_in',
          opt_in_labels: ['triage'],
          author_associations: ['OWNER'],
          rules: [{ type: 'bug', title_contains: ['[bug]'] }],
        },
      },
    });
    expect(legacy.version).toBe(2);
    expect(legacy.intake.triage.mode).toBe('off');
    expect(legacy.intake.triage.rules).toBeUndefined();
    expect(legacy.compatibility.warnings.join('\n')).toMatch(/keyword triage|gh-intake/i);
    expect(validatePolicy(configured).intake.mode).toBe('auto');
  });

  it('rejects malformed v2 type mappings, retired labels and keyword rules', () => {
    const make = (intakeOverrides = {}, consumeOverrides = {}) => {
      const base = baseV2Policy();
      return baseV2Policy({
        intake: { ...base.intake, ...intakeOverrides },
        consume: { ...base.consume, ...consumeOverrides },
      });
    };
    expectPolicyError(
      make({ type_labels: { track: ['track'] } }),
      /intake\.type_labels\.track.*unknown/i,
    );
    expectPolicyError(
      make({ type_labels: { story: ['story'], bug: ['story'] } }),
      /duplicate label|type_labels/i,
    );
    expectPolicyError(
      make({ triage: { mode: 'model', author_associations: ['OWNER'] } }),
      /intake\.triage\.mode/i,
    );
    expectPolicyError(
      make({
        triage: {
          mode: 'proposal',
          rules: [{ type: 'bug', title_contains: ['bug:'] }],
        },
      }),
      /intake\.triage\.rules.*unknown/i,
    );
    expectPolicyError(make({ type_labels: { story: ['autopilot:paused'] } }), /autopilot/i);
    expectPolicyError(
      make({
        control: {
          command_users: 'maintainers',
          human_gate_labels: ['autopilot:failed'],
          lease_ttl_minutes: 60,
        },
      }),
      /autopilot/i,
    );
    expectPolicyError(make({ type_labels: { story: ['backlog'] } }), /status label/i);
    expectPolicyError(make({ admission: 'published' }), /issue_first/i);
    expectPolicyError(
      make({ type_labels: baseV2Policy().intake.type_labels, enforce_type_labels: false }),
      /unknown key/i,
    );
    expectPolicyError(make({}, { exclude_labels: ['autopilot:paused'] }), /autopilot/i);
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
    expect(normalized.version).toBe(2);
    expect(normalized.mode).toBe('auto');
    expect(normalized.intake.mode).toBe('auto');
    expect(normalized.consume.mode).toBe('auto');
    expect(normalized.intake.admission).toBe('issue_first');
    expect(normalized.intake.triage.mode).toBe('off');
    expect(normalized.consume.auto_merge).toBe(false);
    expect(normalized.schedule.windows[0].dates).toBeUndefined();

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
    for (const reserved of [
      'AUTOPILOT_GITHUB_TOKEN',
      'TICKET_SYNC_DEPLOY_KEY',
      'BMAD_GH_GIT_TOKEN',
    ]) {
      expectPolicyError(
        {
          ...basePolicy(),
          models: {
            roles: basePolicy().models.roles,
            profiles: {
              ...basePolicy().models.profiles,
              strong: {
                ...basePolicy().models.profiles.strong,
                api_key_env: reserved,
              },
            },
          },
        },
        /api_key_env.*GitHub|api_key_env.*credential/i,
      );
    }
  });

  it('supports all-day 24:00 windows and optional date-specific windows alongside legacy weekday windows', () => {
    const normalized = validatePolicy(
      basePolicy({
        schedule: {
          ...basePolicy().schedule,
          windows: [
            basePolicy().schedule.windows[0],
            {
              name: 'weekend',
              timezone: 'Asia/Shanghai',
              days: ['sat', 'sun'],
              start: '00:00',
              end: '24:00',
              model_profile: 'strong',
            },
            {
              name: 'holidays',
              timezone: 'Asia/Shanghai',
              dates: ['2026-12-31', '2027-01-01', '2027-01-01'],
              start: '00:00',
              end: '24:00',
              model_profile: 'strong',
            },
          ],
        },
      }),
    );
    expect(normalized.schedule.windows[0]).toMatchObject({
      name: 'day',
      days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      start: '09:00',
      end: '17:00',
    });
    expect(normalized.schedule.windows[0].dates).toBeUndefined();
    expect(normalized.schedule.windows[1]).toMatchObject({ end: '24:00' });
    expect(normalized.schedule.windows[2]).toMatchObject({
      dates: ['2026-12-31', '2027-01-01'],
      start: '00:00',
      end: '24:00',
    });
    expect(normalized.schedule.windows[2].days).toBeUndefined();
  });

  it('rejects malformed and impossible dates, missing selectors, and 24:00 starts', () => {
    for (const dates of [['2026-2-3'], ['2026-02-29'], ['2026-13-01'], ['not-a-date']]) {
      expectPolicyError(
        basePolicy({
          schedule: {
            ...basePolicy().schedule,
            windows: [
              {
                name: 'bad-date',
                timezone: 'Asia/Shanghai',
                dates,
                start: '00:00',
                end: '24:00',
                model_profile: 'strong',
              },
            ],
          },
        }),
        /schedule\.windows\[0\]\.dates.*YYYY-MM-DD.*\d{4}-\d{2}-\d{2}/i,
      );
    }
    expectPolicyError(
      basePolicy({
        schedule: {
          ...basePolicy().schedule,
          windows: [
            {
              name: 'missing-selector',
              timezone: 'Asia/Shanghai',
              start: '00:00',
              end: '24:00',
              model_profile: 'strong',
            },
          ],
        },
      }),
      /schedule\.windows\[0\]\.days.*weekday.*dates/i,
    );
    expectPolicyError(
      basePolicy({
        schedule: {
          ...basePolicy().schedule,
          windows: [{ ...basePolicy().schedule.windows[0], start: '24:00', end: '24:00' }],
        },
      }),
      /schedule\.windows\[0\]\.start.*00:00.*23:59/i,
    );
    for (const dates of [[], '2026-10-02', ['2026-10-02', '2026-02-30']]) {
      expectPolicyError(
        basePolicy({
          schedule: {
            ...basePolicy().schedule,
            windows: [
              {
                name: 'bad-dates-shape',
                timezone: 'Asia/Shanghai',
                dates,
                start: '00:00',
                end: '24:00',
                model_profile: 'strong',
              },
            ],
          },
        }),
        Array.isArray(dates) && dates.length === 0
          ? /schedule\.windows\[0\]\.dates.*YYYY-MM-DD/i
          : /schedule\.windows\[0\]\.dates/i,
      );
    }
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
    expect(parseClock('24:00')).toBe(1440);
    expect(() => parseClock('24:01')).toThrow(/HH:MM/i);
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

  it('matches date-specific all-day windows in the window timezone and across years', () => {
    const policy = schedulePolicy([
      {
        name: 'new-year',
        timezone: 'Asia/Shanghai',
        dates: ['2026-12-31', '2027-01-01'],
        start: '00:00',
        end: '24:00',
        model_profile: 'strong',
      },
    ]);
    expect(evaluateSchedule(policy, '2026-12-30T15:59:59Z').in_window).toBe(false); // Dec 30 23:59:59
    expect(evaluateSchedule(policy, '2026-12-30T16:00:00Z').in_window).toBe(true); // Dec 31 00:00
    expect(evaluateSchedule(policy, '2026-12-31T15:59:59Z').in_window).toBe(true); // Dec 31 23:59:59
    expect(evaluateSchedule(policy, '2026-12-31T16:00:00Z').in_window).toBe(true); // Jan 1 00:00
    expect(evaluateSchedule(policy, '2027-01-01T15:59:59Z').in_window).toBe(true); // Jan 1 23:59:59
    expect(evaluateSchedule(policy, '2027-01-01T16:00:00Z').in_window).toBe(false); // Jan 2 00:00
  });

  it('uses the start local date for cross-midnight date windows and honors both days and dates', () => {
    const overnight = schedulePolicy([
      {
        name: 'new-year-overnight',
        timezone: 'Asia/Shanghai',
        dates: ['2026-12-31'],
        start: '22:00',
        end: '02:00',
        model_profile: 'strong',
      },
    ]);
    expect(evaluateSchedule(overnight, '2026-12-31T13:59:00Z').in_window).toBe(false); // Dec 31 21:59
    expect(evaluateSchedule(overnight, '2026-12-31T14:00:00Z').in_window).toBe(true); // Dec 31 22:00
    expect(evaluateSchedule(overnight, '2026-12-31T17:59:00Z').in_window).toBe(true); // Jan 1 01:59
    expect(evaluateSchedule(overnight, '2026-12-31T18:00:00Z').in_window).toBe(false); // Jan 1 02:00
    expect(evaluateSchedule(overnight, '2027-01-01T14:30:00Z').in_window).toBe(false); // Jan 1 22:30

    const ancientOvernight = schedulePolicy([
      {
        name: 'year-0001-overnight',
        timezone: 'UTC',
        dates: ['0001-01-01'],
        start: '22:00',
        end: '02:00',
        model_profile: 'strong',
      },
    ]);
    expect(evaluateSchedule(ancientOvernight, '0001-01-02T01:00:00Z').in_window).toBe(true);
    expect(evaluateSchedule(ancientOvernight, '0001-01-02T02:00:00Z').in_window).toBe(false);

    const both = schedulePolicy([
      {
        name: 'friday-date',
        timezone: 'Asia/Shanghai',
        days: ['fri'],
        dates: ['2026-10-01', '2026-10-02'],
        start: '10:00',
        end: '11:00',
        model_profile: 'strong',
      },
    ]);
    expect(evaluateSchedule(both, '2026-10-01T02:30:00Z').in_window).toBe(false); // Thursday
    expect(evaluateSchedule(both, '2026-10-02T02:30:00Z').in_window).toBe(true); // Friday
    expect(evaluateSchedule(both, '2026-10-09T02:30:00Z').in_window).toBe(false); // Friday outside dates
  });

  it('follows the committed DeepSeek Beijing peak, weekday off-peak, weekend, and holiday rules', () => {
    const { policy } = loadPolicy(TEMPLATE, { projectRoot: REPO_ROOT });
    const at = (value) => evaluateSchedule(policy, value);

    // 2026-12-28 is Monday in Beijing. Peak hours do not consume.
    for (const value of [
      '2026-12-28T01:00:00Z', // 09:00
      '2026-12-28T03:59:00Z', // 11:59
      '2026-12-28T06:00:00Z', // 14:00
      '2026-12-28T09:59:00Z', // 17:59
    ]) {
      expect(at(value), value).toMatchObject({
        in_window: false,
        action: 'pause',
        consume_allowed: false,
        model_profiles: null,
      });
    }

    // Weekday off-peak windows are all consumable.
    for (const [value, windowName] of [
      ['2026-12-27T16:00:00Z', 'deepseek-offpeak'], // Mon 00:00
      ['2026-12-28T00:59:00Z', 'deepseek-offpeak'], // Mon 08:59
      ['2026-12-28T04:00:00Z', 'deepseek-offpeak-midday'], // Mon 12:00
      ['2026-12-28T04:30:00Z', 'deepseek-offpeak-midday'], // Mon 12:30
      ['2026-12-28T05:59:00Z', 'deepseek-offpeak-midday'], // Mon 13:59
      ['2026-12-28T10:00:00Z', 'deepseek-offpeak-evening'], // Mon 18:00
      ['2026-12-28T15:59:00Z', 'deepseek-offpeak-evening'], // Mon 23:59
    ]) {
      expect(at(value), value).toMatchObject({
        in_window: true,
        action: 'run',
        consume_allowed: true,
        window: { name: windowName },
      });
    }

    // Weekends are all-day off-peak, including the 2026-01-04 make-up Sunday.
    expect(at('2026-12-26T02:00:00Z').window.name).toBe('deepseek-weekend'); // Sat 10:00
    expect(at('2026-12-27T07:00:00Z').window.name).toBe('deepseek-weekend'); // Sun 15:00
    expect(at('2026-01-04T02:00:00Z')).toMatchObject({
      in_window: true,
      consume_allowed: true,
      window: { name: 'deepseek-weekend' },
    });

    // Chinese public holidays are off-peak all day, even at weekday peak times.
    expect(at('2026-10-02T02:00:00Z')).toMatchObject({
      in_window: true,
      action: 'run',
      consume_allowed: true,
      window: { name: 'deepseek-holiday-2026' },
    });
    expect(at('2026-10-01T19:00:00Z')).toMatchObject({
      in_window: true,
      consume_allowed: true,
      window: { name: 'deepseek-holiday-2026' },
    }); // Fri 03:00, overlapping the recurring weekday off-peak window
    expect(at('2027-02-10T02:00:00Z')).toMatchObject({
      in_window: true,
      action: 'run',
      consume_allowed: true,
      window: { name: 'deepseek-holiday-2027' },
    });
    expect(at('2027-02-09T19:00:00Z')).toMatchObject({
      in_window: true,
      consume_allowed: true,
      window: { name: 'deepseek-holiday-2027' },
    }); // Wed 03:00, overlapping the recurring weekday off-peak window
    expect(at('2026-09-30T02:00:00Z').in_window).toBe(false); // Wed before 2026 National Day
    expect(at('2026-10-08T02:00:00Z').in_window).toBe(false); // Thu after 2026 National Day
    expect(at('2027-02-15T02:00:00Z').in_window).toBe(false); // Mon after 2027 Spring Festival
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
    expect(reviewConfig).toContain('model = "deepseek-flash"');

    const overrideReviewConfig = renderCodexConfig(
      { ...profile, review_model: 'review-override-model' },
      { role: 'review' },
    );
    expect(overrideReviewConfig).toContain('model = "review-override-model"');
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
    expect(override.args).not.toContain('--no-subagents');
    expect(override.args).not.toContain('multi_agent_v2');
    expect(override.args).not.toContain('--disable');
  });

  it('keeps default Codex subagent capability enabled for implement and review', () => {
    const policy = validatePolicy(basePolicy());
    for (const role of ['implement', 'review']) {
      const invocation = buildCodexInvocation({
        policy,
        role,
        workdir: '/tmp/story-worktree',
        prompt: `Run ${role}`,
      });
      expect(invocation.args, role).not.toContain('--no-subagents');
      expect(invocation.args, role).not.toContain('multi_agent_v2');
      expect(invocation.args, role).not.toContain('--disable');
    }
  });

  it('prefers a non-/tmp RUNNER_TEMP over TMPDIR and creates a private cleaned CODEX_HOME', () => {
    const runnerTemp = makeSafeTestRoot('runner-temp-');
    const bmadTemp = makeSafeTestRoot('bmad-temp-');
    const xdgTemp = makeSafeTestRoot('xdg-temp-');

    withEnv(
      {
        RUNNER_TEMP: runnerTemp,
        BMAD_GH_AUTOPILOT_TMP_ROOT: bmadTemp,
        XDG_CACHE_HOME: xdgTemp,
        TMPDIR: '/tmp',
        TMP: '/tmp',
        TEMP: '/tmp',
        HOME: '/tmp',
      },
      () => {
        const temp = createTempCodexHome({
          configToml: 'env_key = "DEEPSEEK_API_KEY"\n',
        });
        try {
          expect(temp.home.startsWith(`${runnerTemp}${sep}`)).toBe(true);
          expect(temp.home.startsWith(`${bmadTemp}${sep}`)).toBe(false);
          expect(temp.home.startsWith(`${xdgTemp}${sep}`)).toBe(false);
          expect(temp.home.split(sep).at(-1)).toMatch(/^bmad-gh-autopilot-codex-/);
          expect(isUnderSystemTemp(temp.home)).toBe(false);
          expect(statSync(temp.home).mode & 0o777).toBe(0o700);
          expect(statSync(temp.configPath).mode & 0o777).toBe(0o600);
          const config = readFileSync(temp.configPath, 'utf8');
          expect(config).toContain('env_key = "DEEPSEEK_API_KEY"');
          expect(config).not.toContain('sk-');
        } finally {
          temp.cleanup();
        }
        expect(existsSync(temp.home)).toBe(false);
      },
    );
  });

  it('excludes symlink-resolved /tmp candidates and falls back to BMAD_GH_AUTOPILOT_TMP_ROOT', () => {
    const linkParent = makeSafeTestRoot('runner-link-');
    const tmpLink = join(linkParent, 'tmp-link');
    symlinkSync('/tmp', tmpLink, 'dir');
    const fallback = makeSafeTestRoot('bmad-fallback-');
    const xdgTemp = makeSafeTestRoot('xdg-fallback-');

    withEnv(
      {
        RUNNER_TEMP: tmpLink,
        BMAD_GH_AUTOPILOT_TMP_ROOT: fallback,
        XDG_CACHE_HOME: xdgTemp,
        TMPDIR: '/tmp',
        TMP: '/tmp',
        TEMP: '/tmp',
        HOME: '/tmp',
      },
      () => {
        const temp = createTempCodexHome({ configToml: 'model = "deepseek-flash"\n' });
        try {
          expect(temp.home.startsWith(`${fallback}${sep}`)).toBe(true);
          expect(temp.home.startsWith(`${xdgTemp}${sep}`)).toBe(false);
          expect(isUnderSystemTemp(temp.home)).toBe(false);
        } finally {
          temp.cleanup();
        }
      },
    );
  });

  it('rejects /tmp candidates instead of falling back to the system temporary directory', () => {
    withEnv(
      {
        RUNNER_TEMP: '/tmp/runner-temp',
        BMAD_GH_AUTOPILOT_TMP_ROOT: '/tmp/bmad-gh-autopilot',
        XDG_CACHE_HOME: '/tmp/cache',
        TMPDIR: '/tmp',
        TMP: '/tmp',
        TEMP: '/tmp',
        HOME: '/tmp',
      },
      () => {
        expect(() => createTempCodexHome({ configToml: 'model = "deepseek-flash"\n' })).toThrow(
          /safe temporary.*outside \/tmp/i,
        );
      },
    );
  });

  it('falls back from rejected high-priority roots to XDG_CACHE_HOME and the user cache', () => {
    const xdgTemp = makeSafeTestRoot('xdg-safe-');

    withEnv(
      {
        RUNNER_TEMP: '/tmp/runner-temp',
        BMAD_GH_AUTOPILOT_TMP_ROOT: '/tmp/bmad-gh-autopilot',
        XDG_CACHE_HOME: xdgTemp,
        TMPDIR: '/tmp',
        TMP: '/tmp',
        TEMP: '/tmp',
        HOME: '/tmp',
      },
      () => {
        const temp = createTempCodexHome({ configToml: 'model = "deepseek-flash"\n' });
        try {
          expect(temp.home.startsWith(`${xdgTemp}${sep}`)).toBe(true);
        } finally {
          temp.cleanup();
        }
      },
    );

    const userHome = makeSafeTestRoot('user-home-');
    const expectedRoot = join(userHome, '.cache');
    withEnv(
      {
        RUNNER_TEMP: '/tmp/runner-temp',
        BMAD_GH_AUTOPILOT_TMP_ROOT: '/tmp/bmad-gh-autopilot',
        XDG_CACHE_HOME: '/tmp/cache',
        TMPDIR: '/tmp',
        TMP: '/tmp',
        TEMP: '/tmp',
        HOME: userHome,
      },
      () => {
        const temp = createTempCodexHome({ configToml: 'model = "deepseek-flash"\n' });
        try {
          expect(temp.home.startsWith(`${expectedRoot}${sep}`)).toBe(true);
        } finally {
          temp.cleanup();
        }
      },
    );
  });

  it('excludes a custom OS temporary directory and explains the full exclusion in errors', () => {
    const customTemp = makeSafeTestRoot('custom-os-temp-');
    withEnv(
      {
        RUNNER_TEMP: customTemp,
        BMAD_GH_AUTOPILOT_TMP_ROOT: '/tmp/bmad-gh-autopilot',
        XDG_CACHE_HOME: '/tmp/cache',
        TMPDIR: customTemp,
        TMP: customTemp,
        TEMP: customTemp,
        HOME: '/tmp',
      },
      () => {
        expect(() => createTempCodexHome({ configToml: 'model = "deepseek-flash"\n' })).toThrow(
          /safe temporary.*outside \/tmp.*OS temporary directory/i,
        );
      },
    );
  });

  it('keeps temporary CODEX_HOME outside repository and worktree roots', () => {
    const fakeRepo = makeSafeTestRoot('fake-repo-');
    const runnerInsideRepo = join(fakeRepo, 'runner-temp');
    mkdirSync(runnerInsideRepo, { recursive: true });
    const fallback = makeSafeTestRoot('bmad-fallback-');

    withEnv(
      {
        RUNNER_TEMP: runnerInsideRepo,
        BMAD_GH_AUTOPILOT_TMP_ROOT: fallback,
        XDG_CACHE_HOME: undefined,
        TMPDIR: '/tmp',
        HOME: '/tmp',
      },
      () => {
        const temp = createTempCodexHome(
          { configToml: 'model = "deepseek-flash"\n' },
          { avoidRoots: [fakeRepo] },
        );
        try {
          expect(temp.home.startsWith(`${fallback}${sep}`)).toBe(true);
          expect(temp.home.startsWith(`${fakeRepo}${sep}`)).toBe(false);
        } finally {
          temp.cleanup();
        }
      },
    );
  });

  it('excludes a symlink that resolves into an avoided repository root', () => {
    const linkParent = makeSafeTestRoot('repo-link-');
    const fakeRepo = makeSafeTestRoot('fake-repo-');
    const repoTemp = join(fakeRepo, 'runner-temp');
    mkdirSync(repoTemp, { recursive: true });
    const repoLink = join(linkParent, 'repo-temp-link');
    symlinkSync(repoTemp, repoLink, 'dir');
    const fallback = makeSafeTestRoot('bmad-fallback-');

    withEnv(
      {
        RUNNER_TEMP: repoLink,
        BMAD_GH_AUTOPILOT_TMP_ROOT: fallback,
        XDG_CACHE_HOME: '/tmp',
        TMPDIR: '/tmp',
        HOME: '/tmp',
      },
      () => {
        const temp = createTempCodexHome(
          { configToml: 'model = "deepseek-flash"\n' },
          { avoidRoots: [fakeRepo] },
        );
        try {
          expect(temp.home.startsWith(`${fallback}${sep}`)).toBe(true);
          expect(temp.home.startsWith(`${fakeRepo}${sep}`)).toBe(false);
        } finally {
          temp.cleanup();
        }
      },
    );
  });

  it('allows a safe RUNNER_TEMP below cwd when cwd is only a repository ancestor', () => {
    const ancestor = makeSafeTestRoot('cwd-ancestor-');
    const fakeRepo = join(ancestor, 'repo');
    const runnerTemp = join(ancestor, 'runner-temp');
    mkdirSync(fakeRepo, { recursive: true });
    mkdirSync(runnerTemp, { recursive: true });
    const previousCwd = process.cwd();
    try {
      process.chdir(ancestor);
      withEnv(
        {
          RUNNER_TEMP: runnerTemp,
          BMAD_GH_AUTOPILOT_TMP_ROOT: '/tmp',
          XDG_CACHE_HOME: '/tmp',
          TMPDIR: '/tmp',
          HOME: '/tmp',
        },
        () => {
          const temp = createTempCodexHome(
            { configToml: 'model = "deepseek-flash"\n' },
            { avoidRoots: [fakeRepo] },
          );
          try {
            expect(temp.home.startsWith(`${runnerTemp}${sep}`)).toBe(true);
            expect(temp.home.startsWith(`${fakeRepo}${sep}`)).toBe(false);
          } finally {
            temp.cleanup();
          }
        },
      );
    } finally {
      process.chdir(previousCwd);
    }
  });

  it('copies plugin discovery entries so writes in the temporary home cannot mutate the source', () => {
    const runnerTemp = makeSafeTestRoot('copy-runner-temp-');
    const sourceHome = makeSafeTestRoot('source-codex-home-');
    const sourcePlugin = join(sourceHome, 'plugins', 'marker.txt');
    const sourceLinkedPlugin = join(sourceHome, 'plugins', 'linked.txt');
    const sourceSkill = join(sourceHome, 'skills', 'demo', 'SKILL.md');
    const sourceModels = join(sourceHome, 'models.json');
    mkdirSync(dirname(sourcePlugin), { recursive: true });
    mkdirSync(dirname(sourceSkill), { recursive: true });
    writeFileSync(sourcePlugin, 'plugin-original\n');
    writeFileSync(sourceLinkedPlugin, 'linked-original\n');
    symlinkSync(sourceLinkedPlugin, join(sourceHome, 'plugins', 'linked-link.txt'));
    writeFileSync(sourceSkill, 'skill-original\n');
    writeFileSync(sourceModels, '{"version":1}\n');

    withEnv(
      {
        CODEX_HOME: sourceHome,
        RUNNER_TEMP: runnerTemp,
        BMAD_GH_AUTOPILOT_TMP_ROOT: '/tmp',
        XDG_CACHE_HOME: '/tmp',
        TMPDIR: '/tmp',
        HOME: '/tmp',
      },
      () => {
        const temp = createTempCodexHome({ configToml: 'model = "deepseek-flash"\n' });
        try {
          expect(readFileSync(join(temp.home, 'plugins', 'marker.txt'), 'utf8')).toBe(
            'plugin-original\n',
          );
          expect(readFileSync(join(temp.home, 'plugins', 'linked-link.txt'), 'utf8')).toBe(
            'linked-original\n',
          );
          expect(readFileSync(join(temp.home, 'skills', 'demo', 'SKILL.md'), 'utf8')).toBe(
            'skill-original\n',
          );
          expect(readFileSync(join(temp.home, 'models.json'), 'utf8')).toBe('{"version":1}\n');
          writeFileSync(join(temp.home, 'plugins', 'marker.txt'), 'plugin-temporary\n');
          writeFileSync(join(temp.home, 'plugins', 'linked-link.txt'), 'linked-temporary\n');
          writeFileSync(join(temp.home, 'skills', 'demo', 'SKILL.md'), 'skill-temporary\n');
          writeFileSync(join(temp.home, 'models.json'), '{"version":2}\n');
          expect(readFileSync(sourcePlugin, 'utf8')).toBe('plugin-original\n');
          expect(readFileSync(sourceLinkedPlugin, 'utf8')).toBe('linked-original\n');
          expect(readFileSync(sourceSkill, 'utf8')).toBe('skill-original\n');
          expect(readFileSync(sourceModels, 'utf8')).toBe('{"version":1}\n');
        } finally {
          temp.cleanup();
        }
      },
    );
  });
});

describe('external feedback policy schema', () => {
  it('defaults disabled in templates, repository policy and legacy policies', () => {
    const template = loadPolicy(TEMPLATE, { projectRoot: REPO_ROOT }).policy;
    const repository = loadPolicy(LOCAL_POLICY, { projectRoot: REPO_ROOT }).policy;
    const legacy = validatePolicy(basePolicy());
    for (const policy of [template, repository, legacy]) {
      expect(policy.external_feedback).toMatchObject({
        enabled: false,
        status_labels: {
          new: 'feedback:new',
          proposed: 'feedback:proposed',
          needs_clarification: 'feedback:needs-clarification',
        },
        author_associations: ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER'],
        acceptance: { author_associations: ['OWNER', 'MEMBER'] },
        max_body_chars: 12000,
        max_comments: 50,
        max_per_run: 10,
        max_per_author_open: 3,
      });
      expect(policy.external_feedback.templates.map((item) => item.id)).toEqual([
        'bug',
        'feature',
        'spike',
        'other',
      ]);
    }
    expect(template.consume.forbid_paths).toContain('.github/scripts/feedback-core.mjs');
    expect(repository.consume.forbid_paths).toContain('.github/scripts/feedback-core.mjs');
    expect(template.consume.forbid_paths).toContain('.github/scripts/feedback-acceptance.mjs');
    expect(repository.consume.forbid_paths).toContain('.github/scripts/feedback-acceptance.mjs');
  });

  it('rejects overlapping feedback labels and unsafe source metadata or limits', () => {
    const base = basePolicy();
    for (const label of ['story', 'backlog', 'triage', 'autopilot:paused']) {
      expectPolicyError(
        {
          ...base,
          external_feedback: {
            enabled: true,
            status_labels: {
              new: label,
              proposed: 'feedback:proposed',
              needs_clarification: 'feedback:needs-clarification',
            },
          },
        },
        /overlap|collision|feedback/i,
      );
    }
    expectPolicyError(
      {
        ...base,
        external_feedback: { enabled: true, author_associations: ['OWNER'] },
      },
      /OWNER|owner|member/i,
    );
    for (const association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER']) {
      expectPolicyError(
        {
          ...base,
          external_feedback: {
            enabled: true,
            acceptance: { author_associations: ['OWNER', association] },
          },
        },
        /external|never|acceptance/i,
      );
    }
    const withFeedback = structuredClone(base);
    withFeedback.models.profiles.feedback = {
      provider: 'deepseek',
      model: 'deepseek-flash',
      api_key_env: 'EXTERNAL_FEEDBACK_API_KEY',
    };
    withFeedback.models.roles.feedback_analysis = 'feedback';
    const collaborator = validatePolicy({
      ...withFeedback,
      external_feedback: {
        enabled: true,
        acceptance: { author_associations: ['OWNER', 'MEMBER', 'COLLABORATOR'] },
      },
    });
    expect(collaborator.external_feedback.acceptance.author_associations).toEqual([
      'OWNER',
      'MEMBER',
      'COLLABORATOR',
    ]);
    expectPolicyError(
      {
        ...base,
        external_feedback: { enabled: true, max_body_chars: 0 },
      },
      /max_body_chars|positive/i,
    );
    expectPolicyError(
      {
        ...base,
        external_feedback: {
          enabled: true,
          templates: [
            { id: 'bug', required_headings: ['复现步骤'] },
            { id: 'bug', required_headings: ['预期行为'] },
          ],
        },
      },
      /duplicate|template/i,
    );
    expectPolicyError(
      {
        ...base,
        external_feedback: {
          enabled: true,
          templates: [{ id: 'bug', required_headings: ['复现步骤'], type: 'bug' }],
        },
      },
      /unknown|type/i,
    );
  });

  it('does not reserve feedback labels while the capability is disabled', () => {
    const raw = basePolicy();
    raw.intake = {
      ...raw.intake,
      type_labels: {
        story: ['story'],
        spike: ['spike'],
        bug: ['feedback:new'],
        epic: ['epic'],
      },
    };
    const disabled = validatePolicy({
      ...raw,
      external_feedback: { enabled: false },
    });
    expect(disabled.external_feedback.enabled).toBe(false);
    expectPolicyError({ ...raw, external_feedback: { enabled: true } }, /overlap|feedback/i);
  });
});
