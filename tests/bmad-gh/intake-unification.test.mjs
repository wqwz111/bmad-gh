import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO_ROOT, 'skills/bmad-gh-autopilot/scripts/autopilot.mjs');
const WORKFLOW = join(REPO_ROOT, 'skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml');
const INSTALLED_WORKFLOW = join(REPO_ROOT, '.github/workflows/bmad-gh-autopilot.yml');
const TEMPLATE_V2 = join(REPO_ROOT, 'skills/bmad-gh-autopilot/assets/gh-intake.toml');
const LOCAL_V2 = join(REPO_ROOT, '_bmad/custom/gh-intake.toml');

const api = await import(SCRIPT);
const feedbackCore = await import(
  join(REPO_ROOT, 'skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs')
);
const feedbackProposal = await import(
  join(REPO_ROOT, 'skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs')
);
const triagePipeline = await import(
  join(REPO_ROOT, 'skills/bmad-gh-autopilot/scripts/triage-pipeline.mjs')
);

const ISSUE_REPO = 'wqwz111/bmad-gh';
const NOW = '2027-01-01T03:00:00.000Z';

function baseV2Policy(overrides = {}) {
  return {
    version: 2,
    enabled: true,
    timezone: 'Asia/Shanghai',
    intake: {
      mode: 'auto',
      admission: 'issue_first',
      default_target: 'backlog',
      content_drift: 'hold',
      type_labels: {
        story: ['story', 'type:story'],
        spike: ['spike', 'type:spike'],
        bug: ['bug', 'type:bug'],
        epic: ['epic', 'type:epic'],
      },
      triage: {
        mode: 'proposal',
        model_profile: 'triage',
        author_associations: ['OWNER', 'MEMBER'],
        require_human_for: ['external_feedback', 'high_risk', 'needs_clarification'],
      },
      external_feedback: { enabled: false },
      control: {
        command_users: 'maintainers',
        human_gate_labels: ['needs-human'],
        lease_ttl_minutes: 180,
      },
    },
    consume: {
      mode: 'auto',
      statuses: ['backlog', 'ready'],
      max_parallel: 3,
      max_attempts: 3,
      implement_timeout_minutes: 90,
      review_timeout_minutes: 60,
      retry_backoff_minutes: 30,
      exclude_labels: ['needs-human'],
      auto_merge: false,
      require_ci_green: true,
      max_changed_files: 40,
      allowed_paths: [],
      forbid_paths: ['.git/**'],
      max_daily_runs: 20,
      accept_unmerged_close: false,
      ci_timeout_minutes: 60,
    },
    models: {
      roles: { triage: 'triage', plan: 'deepseek', implement: 'deepseek', review: 'deepseek' },
      profiles: {
        triage: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          base_url: 'https://api.deepseek.com/',
          api_key_env: 'TRIAGE_API_KEY',
        },
        deepseek: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          base_url: 'https://api.deepseek.com/',
          api_key_env: 'DEEPSEEK_API_KEY',
        },
      },
    },
    schedule: { tick: '*/30 * * * *', on_outside_window: 'pause', windows: [] },
    ...overrides,
  };
}

function liveIssue(overrides = {}) {
  return {
    number: 77,
    title: 'Fix crash',
    body: 'stack trace and reproduction',
    state: 'OPEN',
    stateReason: null,
    labels: [{ name: 'story' }, { name: 'backlog' }],
    assignees: [],
    url: `https://github.com/${ISSUE_REPO}/issues/77`,
    comments: [],
    ...overrides,
  };
}

function trustedComment(id, createdAt, body) {
  return {
    id,
    createdAt,
    body,
    author: { login: 'github-actions[bot]' },
    authorAssociation: 'NONE',
  };
}

function commandComment(id, createdAt, body, association = 'OWNER') {
  return {
    id,
    createdAt,
    body,
    author: { login: 'maintainer' },
    authorAssociation: association,
  };
}

function marker(kind, data) {
  return `<!-- bmad-gh-intake:${kind} ${JSON.stringify(data)} -->`;
}

describe('issue-first 领域不变量与准入', () => {
  it('requires a live issue in issueRepo and rejects local-only or cross-repo tickets', () => {
    expect(typeof api.validateLiveIssue).toBe('function');
    const issue = liveIssue();
    expect(api.validateLiveIssue(issue, { issueRepo: ISSUE_REPO, issueNumber: 77 })).toMatchObject({
      ok: true,
      identity: { repo: ISSUE_REPO, number: 77, key: `${ISSUE_REPO}#77` },
    });
    expect(
      api.validateLiveIssue(
        { ...issue, url: 'https://github.com/acme/other/issues/77' },
        { issueRepo: ISSUE_REPO, issueNumber: 77 },
      ),
    ).toMatchObject({ ok: false, code: 'remote_repo_mismatch' });

    const ticket = { tracker_id: '77', remote: issue.url, type: 'story', title: 'Fix crash' };
    expect(
      api.assertAdmittedTicket(ticket, { issueRepo: ISSUE_REPO, liveIssue: issue }),
    ).toMatchObject({
      tracker_id: '77',
      remote: issue.url,
    });
    expect(() =>
      api.assertAdmittedTicket(
        { tracker_id: '', remote: '' },
        { issueRepo: ISSUE_REPO, liveIssue: issue },
      ),
    ).toThrow(/issue-first/i);

    const audit = api.auditIssueFirstTickets(
      [
        { ref: '10.1', type: 'story', tracker_id: '77', remote: issue.url },
        { ref: '10.2', type: 'story', tracker_id: '', remote: '' },
        { ref: 'epic-10', type: 'epic', tracker_id: '', remote: '' },
      ],
      { issueRepo: ISSUE_REPO, liveIssues: [issue] },
    );
    expect(audit.ok).toBe(false);
    expect(audit.violations.map((item) => item.code)).toEqual(
      expect.arrayContaining(['missing_tracker_id', 'missing_remote', 'live_issue_missing']),
    );
  });

  it('materializes only from a validated live issue and records provenance idempotently', () => {
    expect(typeof api.admitMaterialize).toBe('function');
    const issue = liveIssue();
    const built = feedbackProposal.buildFeedbackProposal({
      semantic: {
        classification: 'story',
        summary: '修复崩溃',
        scope: ['修复崩溃路径'],
        non_goals: [],
        acceptance_criteria: ['不再崩溃'],
        bug: null,
        duplicate_candidates: [],
        risk: { level: 'low', reason: '局部修复' },
        hitl: false,
        dependencies: [],
        target: { kind: 'backlog', ref: null, covers: [], reason: '独立工单' },
      },
      issue: { number: 77, url: issue.url, source_repo: ISSUE_REPO },
      sourceRepo: ISSUE_REPO,
      remote: issue.url,
      sourceHash: feedbackCore.feedbackSourceHash(issue, [], { sourceRepo: ISSUE_REPO }),
      policyHash: 'b'.repeat(64),
      modelProfile: 'triage',
      modelRole: 'triage',
    });
    expect(built.ok).toBe(true);
    const proposal = built.proposal;
    const calls = [];
    const bmad = {
      status: () => ({ tickets: [] }),
      add: (target, item) => {
        calls.push(['add', target, item]);
        return {
          id: 1,
          ref: '10.1',
          folder: 'epic-issue-first-admission',
          entry: { file: 'story.md' },
        };
      },
      mirror: (target, items) => {
        calls.push(['mirror', target, items]);
        return { mirrored: [{ file: 'story.md' }] };
      },
    };
    const admitted = api.admitMaterialize({
      issue,
      liveIssue: issue,
      proposal,
      proposalHash: proposal.proposal_hash,
      type: 'story',
      source: 'planned_issue',
      issueRepo: ISSUE_REPO,
      bmad,
      targetPath: '/tmp/epic',
      now: NOW,
    });
    expect(admitted.ok).toBe(true);
    expect(admitted.admission).toMatchObject({
      tracker_id: '77',
      remote: issue.url,
      origin: 'planned_issue',
      admitted_at: NOW,
      admitted_from_hash: `sha256:${proposal.proposal_hash}`,
    });
    expect(calls.map((call) => call[0])).toEqual(['add', 'mirror']);

    const rejected = api.admitMaterialize({
      issue,
      liveIssue: { ...issue, url: 'https://github.com/acme/other/issues/77' },
      proposal,
      proposalHash: proposal.proposal_hash,
      type: 'story',
      issueRepo: ISSUE_REPO,
      bmad,
      targetPath: '/tmp/epic',
      now: NOW,
    });
    expect(rejected).toMatchObject({ ok: false, reason: 'remote_repo_mismatch' });
    expect(calls).toHaveLength(2);
  });

  it('rejects local-first tickets.py add and hides local-only tickets from next', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-ticket-issue-first-'));
    try {
      const backlog = join(root, '_bmad-output/backlog');
      mkdirSync(join(root, '_bmad/custom'), { recursive: true });
      mkdirSync(backlog, { recursive: true });
      writeFileSync(
        join(root, '_bmad/config.toml'),
        '[core]\nproject_name = "demo"\noutput_folder = "{project-root}/_bmad-output"\n',
      );
      writeFileSync(
        join(root, '_bmad/custom/ticketing-store-config.toml'),
        '[tickets]\nstore = "github"\nrepo = "acme/demo"\n',
      );
      writeFileSync(join(backlog, 'tickets.toml'), '');
      writeFileSync(
        join(backlog, 'story-local.md'),
        '---\nid: 1\ntype: story\ntitle: "Local only"\nrefined: true\ntracker_status: backlog\n---\n\n# Local only\n',
      );
      writeFileSync(
        join(backlog, 'story-unrefined.md'),
        '---\nid: 2\ntype: story\ntitle: "Local unrefined"\nrefine: true\nrefined: false\ntracker_status: backlog\n---\n\n# Local unrefined\n',
      );
      writeFileSync(
        join(backlog, 'story-blocked.md'),
        '---\nid: 3\ntype: story\ntitle: "Local blocked"\nrefined: true\nblocked_at: "2027-01-01"\nblocked_reason: "waiting"\n---\n\n# Local blocked\n',
      );
      const ticketsPy = join(REPO_ROOT, '_bmad/method/scripts/tickets.py');
      const env = { ...process.env, UV_CACHE_DIR: '/tmp/uv-cache' };
      delete env.BMAD_GH_ADMITTED_ISSUE;
      const refused = spawnSync('uv', ['run', ticketsPy, '--project-root', root, 'add', backlog], {
        cwd: REPO_ROOT,
        input: JSON.stringify({ type: 'story', title: 'Local first', refined: true }),
        encoding: 'utf-8',
        env,
      });
      expect(refused.status).toBe(2);
      expect(`${refused.stdout}\n${refused.stderr}`).toMatch(
        /must first have a live GitHub Issue|issue_first_required/i,
      );
      const next = spawnSync(
        'uv',
        ['run', ticketsPy, '--project-root', root, 'next', '--synced', backlog],
        {
          cwd: REPO_ROOT,
          encoding: 'utf-8',
          env,
        },
      );
      expect(next.status, next.stderr).toBe(0);
      const view = JSON.parse(next.stdout);
      expect(view.ready_to_start).toEqual([]);
      expect(view.ready_to_refine).toEqual([]);
      expect(view.blocked).toEqual([]);
      expect(view.missing_issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ ref: '1', reason: 'issue_first_required' }),
          expect.objectContaining({ ref: '2', reason: 'issue_first_required' }),
          expect.objectContaining({ ref: '3', reason: 'issue_first_required' }),
        ]),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('统一策略与模型 proposal', () => {
  it('ships conservative v2 template and dogfood v2 policy, while loading v1 with migration warnings', () => {
    expect(typeof api.loadPolicy).toBe('function');
    const template = api.loadPolicy(TEMPLATE_V2, { projectRoot: REPO_ROOT });
    expect(template.policy.version).toBe(2);
    expect(template.policy.intake.mode).toBe('observe');
    expect(template.policy.consume.mode).toBe('observe');
    expect(template.policy.consume.auto_merge).toBe(false);
    expect(template.policy.external_feedback.enabled).toBe(false);

    const local = api.loadPolicy(LOCAL_V2, { projectRoot: REPO_ROOT });
    expect(local.policy.version).toBe(2);
    expect(local.policy.intake.mode).toBe('auto');
    expect(local.policy.consume.mode).toBe('auto');
    expect(local.policy.consume.auto_merge).toBe(true);

    const legacyDir = mkdtempSync(join(tmpdir(), 'bmad-intake-v1-'));
    const legacyPath = join(legacyDir, 'gh-autopilot.toml');
    writeFileSync(
      legacyPath,
      [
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
        'exclude_labels = ["needs-human", "autopilot:paused", "autopilot:failed"]',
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
      ].join('\n'),
    );
    let legacy;
    try {
      legacy = api.loadPolicy(legacyPath, { projectRoot: legacyDir });
    } finally {
      rmSync(legacyDir, { recursive: true, force: true });
    }
    expect(legacy.policy.version).toBe(2);
    expect(legacy.compatibility.warnings.join('\n')).toMatch(/gh-intake\.toml|迁移/);
    expect(legacy.policy.intake.triage).toMatchObject({ mode: 'off' });
  });

  it('removes keyword triage and keeps untyped or failed proposals unadmitted', () => {
    const policy = api.validatePolicy(baseV2Policy());
    const untyped = liveIssue({ labels: [{ name: 'backlog' }] });
    expect(api.shouldIntake(untyped, policy)).toBe(false);
    expect(api.shouldIntake(liveIssue(), policy)).toBe(true);
    expect(
      api.shouldIntake(
        liveIssue({ labels: [{ name: 'story' }, { name: 'feedback:new' }] }),
        policy,
        {
          externalFeedback: true,
        },
      ),
    ).toBe(false);
    expect(() =>
      api.validatePolicy(
        baseV2Policy({
          intake: {
            ...baseV2Policy().intake,
            triage: {
              mode: 'proposal',
              rules: [{ type: 'bug', title_contains: ['[bug]'] }],
            },
          },
        }),
      ),
    ).toThrow(/rules|unknown/i);
  });

  it('rejects retired internal labels in policy and strict validation', () => {
    expect(api.isRetiredInternalLabel('autopilot:paused')).toBe(true);
    expect(() =>
      api.validatePolicy(
        baseV2Policy({
          consume: { ...baseV2Policy().consume, exclude_labels: ['autopilot:paused'] },
        }),
      ),
    ).toThrow(/autopilot/i);
    expect(() =>
      api.validatePolicy(
        baseV2Policy({
          intake: {
            ...baseV2Policy().intake,
            control: { command_users: 'maintainers', human_gate_labels: ['autopilot:failed'] },
          },
        }),
      ),
    ).toThrow(/autopilot/i);
  });

  it('keeps triage model failures and invalid proposals unadmitted with no fallback', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-triage-failure-'));
    try {
      const policy = api.validatePolicy(
        baseV2Policy({
          intake: {
            ...baseV2Policy().intake,
            triage: {
              ...baseV2Policy().intake.triage,
              mode: 'proposal',
              model_profile: 'triage',
            },
          },
        }),
      );
      mkdirSync(join(root, '_bmad/custom'), { recursive: true });
      mkdirSync(join(root, '_bmad/scripts'), { recursive: true });
      writeFileSync(
        join(root, '_bmad/scripts/config_utils.py'),
        'from pathlib import Path\ndef find_bmad_roots(root):\n    return [Path(root)]\n',
      );
      const policyPath = join(root, '_bmad/custom/gh-intake.toml');
      writeFileSync(policyPath, api.serializePolicyToml(policy));
      writeFileSync(
        join(root, '_bmad/custom/ticketing-store-config.toml'),
        '[tickets]\nstore = "github"\nrepo = "wqwz111/bmad-gh"\n',
      );
      const failedPath = join(root, 'failed.json');
      writeFileSync(failedPath, JSON.stringify({ ok: false, reason: 'model_failed' }));
      const failed = triagePipeline.writebackTriageProposal({
        projectRoot: root,
        policyPath,
        proposalPath: failedPath,
        now: NOW,
      });
      expect(failed).toMatchObject({
        status: 'skipped',
        reason: 'model_failed',
        applied: false,
        no_side_effects: true,
      });

      const untyped = liveIssue({ labels: [{ name: 'backlog' }, { name: 'triage' }] });
      expect(api.shouldIntake(untyped, policy)).toBe(false);
      expect(
        api.evaluateIntakeProposal({
          issue: untyped,
          comments: [],
          policy,
          issueRepo: ISSUE_REPO,
        }).valid,
      ).toBe(false);
      const analysisInput = triagePipeline.buildAnalysisInput({
        issue: untyped,
        issueRepo: ISSUE_REPO,
        policy,
        policyHash: api.computePolicyHash(policy),
        now: NOW,
      });
      expect(analysisInput.ok).toBe(true);
      expect(analysisInput.input).toMatchObject({
        kind: 'triage',
        issue: 77,
        source_repo: ISSUE_REPO,
        analysis: {
          model_role: 'triage',
          api_key_env: 'TRIAGE_API_KEY',
        },
      });

      const proposal = feedbackProposal.buildFeedbackProposal({
        semantic: {
          classification: 'bug',
          summary: '修复崩溃',
          scope: ['修复崩溃路径'],
          non_goals: [],
          acceptance_criteria: ['不再崩溃'],
          bug: {
            reproduction_steps: ['点击按钮'],
            expected_behavior: '保存数据',
            actual_behavior: '页面报错',
            environment: 'Linux / Node 22',
            log_summary: 'TypeError',
            severity_hint: 'high',
            regression_acceptance: ['重复操作不报错'],
          },
          duplicate_candidates: [],
          risk: { level: 'low', reason: '局部修复' },
          hitl: false,
          dependencies: [],
          target: { kind: 'backlog', ref: null, covers: [], reason: '独立修复' },
        },
        issue: { number: 77, url: untyped.url, source_repo: ISSUE_REPO },
        sourceRepo: ISSUE_REPO,
        remote: untyped.url,
        sourceHash: feedbackCore.feedbackSourceHash(untyped, [], { sourceRepo: ISSUE_REPO }),
        policyHash: api.computePolicyHash(policy),
        modelProfile: 'triage',
        modelRole: 'triage',
      }).proposal;
      const wrongRolePath = join(root, 'wrong-role.json');
      writeFileSync(
        wrongRolePath,
        JSON.stringify({ ok: true, proposal: { ...proposal, model_role: 'feedback_analysis' } }),
      );
      expect(
        triagePipeline.writebackTriageProposal({
          projectRoot: root,
          policyPath,
          proposalPath: wrongRolePath,
          now: NOW,
        }),
      ).toMatchObject({ reason: 'invalid_model_role', applied: false });

      const badHashPath = join(root, 'bad-hash.json');
      writeFileSync(
        badHashPath,
        JSON.stringify({ ok: true, proposal: { ...proposal, proposal_hash: '0'.repeat(64) } }),
      );
      expect(
        triagePipeline.writebackTriageProposal({
          projectRoot: root,
          policyPath,
          proposalPath: badHashPath,
          now: NOW,
        }),
      ).toMatchObject({ reason: 'proposal_invalid', applied: false });

      const foreign = liveIssue({
        url: 'https://github.com/acme/other/issues/77',
        source_repo: 'acme/other',
      });
      const foreignProposal = feedbackProposal.buildFeedbackProposal({
        semantic: {
          classification: 'story',
          summary: '来自其他仓库的建议',
          scope: ['修改行为'],
          non_goals: [],
          acceptance_criteria: ['行为可验证'],
          bug: null,
          duplicate_candidates: [],
          risk: { level: 'low', reason: '局部变更' },
          hitl: false,
          dependencies: [],
          target: { kind: 'backlog', ref: null, covers: [], reason: '独立故事' },
        },
        issue: { number: 77, url: foreign.url, source_repo: 'acme/other' },
        sourceRepo: 'acme/other',
        remote: foreign.url,
        sourceHash: feedbackCore.feedbackSourceHash(foreign, [], { sourceRepo: 'acme/other' }),
        policyHash: api.computePolicyHash(policy),
        modelProfile: 'triage',
        modelRole: 'triage',
      }).proposal;
      const foreignPath = join(root, 'foreign.json');
      writeFileSync(foreignPath, JSON.stringify({ ok: true, proposal: foreignProposal }));
      expect(
        triagePipeline.writebackTriageProposal({
          projectRoot: root,
          policyPath,
          proposalPath: foreignPath,
          now: NOW,
        }),
      ).toMatchObject({ reason: 'source_repo_mismatch', applied: false });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('uses only the issue token and strips model/code secrets in cross-repo triage collection', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-triage-token-'));
    try {
      const bin = join(root, 'bin');
      const project = join(root, 'project');
      mkdirSync(bin, { recursive: true });
      mkdirSync(join(project, '_bmad/custom'), { recursive: true });
      mkdirSync(join(project, '_bmad/scripts'), { recursive: true });
      writeFileSync(
        join(project, '_bmad/scripts/config_utils.py'),
        'from pathlib import Path\ndef find_bmad_roots(root):\n    return [Path(root)]\n',
      );
      const logPath = join(root, 'gh-env.jsonl');
      const fakeGh = join(bin, 'gh');
      writeFileSync(
        fakeGh,
        `#!/usr/bin/env node\n` +
          `const fs = require('node:fs');\n` +
          `fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args: process.argv.slice(2), env: process.env }) + '\\n');\n` +
          `process.stdout.write(JSON.stringify({ number: 77, title: 'Crash', body: 'stack trace issue-token-sentinel code-token-sentinel', state: 'OPEN', stateReason: null, labels: [{ name: 'backlog' }], assignees: [], author: { login: 'owner' }, createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z', url: 'https://github.com/acme/planning/issues/77', milestone: null, comments: [] }));\n`,
      );
      chmodSync(fakeGh, 0o755);
      const policy = api.validatePolicy(baseV2Policy());
      const policyPath = join(project, '_bmad/custom/gh-intake.toml');
      writeFileSync(policyPath, api.serializePolicyToml(policy));
      writeFileSync(
        join(project, '_bmad/custom/ticketing-store-config.toml'),
        '[tickets]\nstore = "github"\nrepo = "acme/planning"\n',
      );
      const reportPath = join(root, 'plan.json');
      writeFileSync(
        reportPath,
        JSON.stringify({
          issue_repo: 'acme/planning',
          code_repo: 'acme/demo',
          intake_triage: { analysis_candidates: [{ issue: 77 }] },
        }),
      );
      const outputDir = join(root, 'triage-input');
      const result = spawnSync(
        process.execPath,
        [
          join(REPO_ROOT, 'skills/bmad-gh-autopilot/scripts/triage-pipeline.mjs'),
          'collect',
          '--project-root',
          project,
          '--policy',
          policyPath,
          '--plan-report',
          reportPath,
          '--output-dir',
          outputDir,
          '--now',
          NOW,
        ],
        {
          cwd: project,
          encoding: 'utf-8',
          env: {
            ...process.env,
            PATH: [bin, process.env.PATH].join(delimiter),
            FAKE_GH_LOG: logPath,
            GH_TOKEN: 'code-token-sentinel',
            GITHUB_TOKEN: 'github-code-sentinel',
            TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
            AUTOPILOT_GITHUB_TOKEN: 'autopilot-token-sentinel',
            DEEPSEEK_API_KEY: 'deepseek-secret-sentinel',
            TRIAGE_API_KEY: 'triage-secret-sentinel',
            EXTERNAL_FEEDBACK_API_KEY: 'feedback-secret-sentinel',
            GITHUB_REPOSITORY: 'acme/demo',
            GITHUB_ACTIONS: 'true',
          },
        },
      );
      expect(result.status, result.stderr).toBe(0);
      const artifact = readFileSync(join(outputDir, 'issues/77.json'), 'utf8');
      expect(artifact).not.toContain('issue-token-sentinel');
      expect(artifact).not.toContain('code-token-sentinel');
      expect(artifact).not.toContain('deepseek-secret-sentinel');
      const calls = readFileSync(logPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      expect(calls.length).toBeGreaterThan(0);
      const call = calls[0];
      expect(call.args).toEqual(
        expect.arrayContaining(['issue', 'view', '77', '-R', 'acme/planning']),
      );
      expect(call.env.GH_TOKEN).toBe('issue-token-sentinel');
      expect(call.env.GITHUB_TOKEN).toBeUndefined();
      expect(call.env.TICKET_ISSUE_TOKEN).toBeUndefined();
      expect(call.env.AUTOPILOT_GITHUB_TOKEN).toBeUndefined();
      expect(call.env.DEEPSEEK_API_KEY).toBeUndefined();
      expect(call.env.TRIAGE_API_KEY).toBeUndefined();
      expect(call.env.EXTERNAL_FEEDBACK_API_KEY).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('统一 reducer、控制事件与并发 lease', () => {
  it('reduces out-of-order pause/resume and retry events deterministically without internal labels', () => {
    expect(typeof api.reduceIntakeState).toBe('function');
    const pauseCommand = commandComment(100, '2027-01-01T01:00:00Z', '/bmad pause');
    const pauseMarker = trustedComment(
      101,
      '2027-01-01T01:00:01Z',
      marker('command', { version: 1, command: 'pause', comment_id: 100 }),
    );
    const resumeCommand = commandComment(102, '2027-01-01T02:00:00Z', '/bmad resume');
    const resumeMarker = trustedComment(
      103,
      '2027-01-01T02:00:01Z',
      marker('command', { version: 1, command: 'resume', comment_id: 102 }),
    );
    const issue = liveIssue({ comments: [resumeMarker, resumeCommand, pauseMarker, pauseCommand] });
    const state = api.reduceIntakeState({
      issue,
      comments: issue.comments,
      policy: api.validatePolicy(baseV2Policy()),
      now: NOW,
    });
    expect(state.paused).toBe(false);
    const paused = api.reduceIntakeState({
      issue: liveIssue({ comments: [pauseMarker, pauseCommand] }),
      comments: [pauseMarker, pauseCommand],
      policy: api.validatePolicy(baseV2Policy()),
      now: NOW,
    });
    expect(paused.paused).toBe(true);
    expect(paused.queueEligible).toBe(false);

    const failedRun = trustedComment(
      200,
      '2027-01-01T02:30:00Z',
      marker('run', {
        version: 1,
        issue: 77,
        run_id: 'run-1',
        attempt: 3,
        status: 'failed',
        started_at: '2027-01-01T02:00:00Z',
        finished_at: '2027-01-01T02:30:00Z',
      }),
    );
    const retryCommand = commandComment(201, '2027-01-01T02:40:00Z', '/bmad retry');
    const retryMarker = trustedComment(
      202,
      '2027-01-01T02:40:01Z',
      marker('retry', { version: 1, comment_id: 201, created_at: '2027-01-01T02:40:01Z' }),
    );
    const recovered = api.reduceIntakeState({
      issue: liveIssue({ comments: [retryMarker, retryCommand, failedRun] }),
      comments: [retryMarker, retryCommand, failedRun],
      policy: api.validatePolicy(baseV2Policy()),
      now: NOW,
      ticket: { tracker_id: '77', status: 'in-progress', hitl: true },
      approved: false,
    });
    expect(recovered.retryAuthorized).toBe(true);
    expect(recovered.lifecycle).not.toBe('Failed');
  });

  it('dual-reads legacy markers and retired labels but never treats two active leases as owned', () => {
    const legacyPause = trustedComment(
      1,
      '2027-01-01T01:00:00Z',
      '<!-- bmad-gh-autopilot:command {"version":1,"command":"pause","comment_id":10} -->',
    );
    const issue = liveIssue({
      labels: [{ name: 'story' }, { name: 'backlog' }, { name: 'autopilot:paused' }],
      comments: [legacyPause],
    });
    const legacyState = api.reduceIntakeState({
      issue,
      comments: issue.comments,
      policy: api.validatePolicy(baseV2Policy()),
      now: NOW,
    });
    expect(legacyState.paused).toBe(true);
    expect(legacyState.legacy.labels).toContain('autopilot:paused');

    const leaseA = trustedComment(
      300,
      '2027-01-01T02:50:00Z',
      marker('lease', {
        version: 1,
        issue: 77,
        run_id: 'a',
        status: 'claimed',
        attempt: 1,
        created_at: '2027-01-01T02:50:00Z',
        expires_at: '2027-01-01T05:00:00Z',
      }),
    );
    const leaseB = trustedComment(
      301,
      '2027-01-01T02:51:00Z',
      marker('lease', {
        version: 1,
        issue: 77,
        run_id: 'b',
        status: 'claimed',
        attempt: 1,
        created_at: '2027-01-01T02:51:00Z',
        expires_at: '2027-01-01T05:00:00Z',
      }),
    );
    const conflict = api.reduceIntakeState({
      issue: liveIssue({ comments: [leaseB, leaseA] }),
      comments: [leaseB, leaseA],
      policy: api.validatePolicy(baseV2Policy()),
      now: NOW,
    });
    expect(conflict.leaseConflict).toBe(true);
    expect(conflict.failClosed).toBe(true);
    expect(conflict.activeLease).toBeNull();
  });

  it('claims with write-then-reread and fails closed when a competing lease appears', async () => {
    expect(typeof api.claimIntakeLease).toBe('function');
    const comments = [];
    const github = {
      viewerLogin: () => 'github-actions[bot]',
      issue: (_number, { refresh } = {}) => {
        expect(refresh).toBe(true);
        return liveIssue({ comments: [...comments] });
      },
      comment: (_number, body) => {
        comments.push(trustedComment(500, NOW, body));
        comments.push(
          trustedComment(
            501,
            NOW,
            marker('lease', {
              version: 1,
              issue: 77,
              run_id: 'competing-run',
              status: 'claimed',
              attempt: 1,
              created_at: NOW,
              expires_at: '2027-01-01T06:00:00Z',
            }),
          ),
        );
      },
    };
    const result = await api.claimIntakeLease({
      github,
      issueNumber: 77,
      issueRepo: ISSUE_REPO,
      policy: api.validatePolicy(baseV2Policy()),
      runId: 'run-1',
      attempt: 1,
      now: NOW,
    });
    expect(result).toMatchObject({ claimed: false, reason: 'lease_conflict', failClosed: true });
  });
});

describe('旧标签停写、迁移转换与历史 local-only 回填', () => {
  it('plans and applies legacy label conversion without mutating historical comments', () => {
    expect(typeof api.planLegacyLabelMigration).toBe('function');
    expect(typeof api.applyLegacyLabelMigration).toBe('function');
    const issues = [
      liveIssue({ number: 77, labels: [{ name: 'story' }, { name: 'autopilot:paused' }] }),
      liveIssue({
        number: 78,
        state: 'CLOSED',
        labels: [{ name: 'story' }, { name: 'autopilot:failed' }],
      }),
    ];
    const plan = api.planLegacyLabelMigration({ issues });
    expect(plan.dry_run).toBe(true);
    expect(plan.issues).toHaveLength(2);
    expect(plan.labels_to_remove).toEqual(
      expect.arrayContaining(['autopilot:paused', 'autopilot:failed']),
    );
    const writes = [];
    const github = {
      listIssues: () => issues,
      comment: (number, body) => writes.push(['comment', number, body]),
      editIssue: (number, changes) => writes.push(['editIssue', number, changes]),
      deleteLabel: (name) => writes.push(['deleteLabel', name]),
    };
    const dry = api.applyLegacyLabelMigration({ issues, github, dryRun: true, confirm: true });
    expect(dry.dry_run).toBe(true);
    expect(writes).toHaveLength(0);
    const applied = api.applyLegacyLabelMigration({ issues, github, confirm: true });
    expect(applied.ok).toBe(true);
    expect(applied.comments_added).toEqual([77, 78]);
    expect(
      writes.some(
        ([kind, , body]) =>
          kind === 'comment' && body.includes('<!-- bmad-gh-intake:legacy_label_converted'),
      ),
    ).toBe(true);
    expect(
      writes.some(([kind, , body]) => kind === 'comment' && body.includes('bmad-gh-autopilot:')),
    ).toBe(false);
    expect(writes.filter(([kind]) => kind === 'editIssue')).toHaveLength(2);
    expect(writes.some(([kind]) => kind === 'deleteLabel')).toBe(false);

    const strictAudit = api.auditIssueFirstTickets(
      [
        {
          ref: '10.1',
          type: 'story',
          tracker_id: '77',
          remote: 'https://github.com/wqwz111/bmad-gh/issues/77',
        },
      ],
      { issueRepo: ISSUE_REPO, liveIssues: issues, strict: true },
    );
    expect(strictAudit.ok).toBe(false);
    expect(strictAudit.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'retired_internal_label', issue: 77 }),
        expect.objectContaining({ code: 'retired_internal_label', issue: 78 }),
        expect.objectContaining({ code: 'missing_admission_origin', ref: '10.1' }),
        expect.objectContaining({ code: 'missing_admitted_at', ref: '10.1' }),
        expect.objectContaining({ code: 'missing_admitted_from_hash', ref: '10.1' }),
      ]),
    );

    const deleteCalls = [];
    const stale = api.applyLegacyLabelMigration({
      issues,
      labels: [{ name: 'autopilot:paused' }, { name: 'autopilot:failed' }],
      github: {
        listIssues: () => issues,
        comment: () => {},
        editIssue: () => {},
        deleteLabel: (name) => deleteCalls.push(name),
      },
      confirm: true,
      deleteLabels: true,
    });
    expect(stale).toMatchObject({ ok: false, reason: 'label_references_remaining' });
    expect(deleteCalls).toEqual([]);

    const cleanedIssues = issues.map((issue) => ({
      ...issue,
      labels: issue.labels.filter((label) => !label.name.startsWith('autopilot:')),
    }));
    const cleaned = api.applyLegacyLabelMigration({
      issues,
      labels: [{ name: 'autopilot:paused' }, { name: 'autopilot:failed' }],
      github: {
        listIssues: () => cleanedIssues,
        comment: () => {},
        editIssue: () => {},
        deleteLabel: (name) => deleteCalls.push(name),
      },
      confirm: true,
      deleteLabels: true,
    });
    expect(cleaned.ok).toBe(true);
    expect(cleaned.labels_deleted).toEqual(['autopilot:failed', 'autopilot:paused']);
    expect(deleteCalls).toEqual(['autopilot:failed', 'autopilot:paused']);
  });

  it('supports no-comment migration and refuses label deletion while references remain', () => {
    const labels = ['autopilot:paused', 'autopilot:failed'];
    const makeIssues = () => [
      liveIssue({ number: 77, labels: [{ name: 'story' }, { name: 'autopilot:paused' }] }),
      liveIssue({
        number: 78,
        state: 'CLOSED',
        labels: [{ name: 'story' }, { name: 'autopilot:failed' }],
      }),
    ];
    const issues = makeIssues();
    const plan = api.planLegacyLabelMigration({ issues, labels, noComment: true });
    expect(plan).toMatchObject({
      comments_skipped: true,
      labels_to_remove: ['autopilot:failed', 'autopilot:paused'],
      labels_to_delete: ['autopilot:failed', 'autopilot:paused'],
      historical_comments: 'unchanged',
    });
    expect(plan.issues).toHaveLength(2);
    expect(plan.issues.every((item) => !Object.hasOwn(item, 'comment'))).toBe(true);
    expect(JSON.stringify(plan)).not.toContain('legacy_label_converted');

    const calls = [];
    const listRequests = [];
    const github = {
      listIssues: (options) => {
        listRequests.push(options);
        return issues;
      },
      editIssue(number, changes) {
        calls.push(['editIssue', number, changes]);
        const issue = issues.find((item) => item.number === number);
        const removed = new Set(changes.removeLabels ?? []);
        issue.labels = issue.labels.filter((label) => !removed.has(label.name));
      },
      deleteLabel: (name) => calls.push(['deleteLabel', name]),
    };
    const applied = api.applyLegacyLabelMigration({
      issues,
      labels,
      github,
      confirm: true,
      deleteLabels: true,
      noComment: true,
    });
    expect(applied).toMatchObject({
      ok: true,
      dry_run: false,
      comments_added: [],
      comments_skipped: true,
      labels_deleted: ['autopilot:failed', 'autopilot:paused'],
      remaining_references: [],
      historical_comments: 'unchanged',
    });
    expect(calls).toEqual([
      ['editIssue', 77, { removeLabels: ['autopilot:paused'] }],
      ['editIssue', 78, { removeLabels: ['autopilot:failed'] }],
      ['deleteLabel', 'autopilot:failed'],
      ['deleteLabel', 'autopilot:paused'],
    ]);
    expect(listRequests).toEqual([{ refresh: true }]);

    const staleIssues = makeIssues();
    const staleCalls = [];
    const stale = api.applyLegacyLabelMigration({
      issues: staleIssues,
      labels,
      github: {
        listIssues: () => staleIssues,
        comment: () => staleCalls.push(['comment']),
        editIssue: (number, changes) => staleCalls.push(['editIssue', number, changes]),
        deleteLabel: (name) => staleCalls.push(['deleteLabel', name]),
      },
      confirm: true,
      deleteLabels: true,
      noComment: true,
    });
    expect(stale).toMatchObject({
      ok: false,
      reason: 'label_references_remaining',
      comments_added: [],
      comments_skipped: true,
      labels_deleted: [],
    });
    expect(staleCalls.some(([kind]) => kind === 'comment')).toBe(false);
    expect(staleCalls.some(([kind]) => kind === 'deleteLabel')).toBe(false);

    const unconfirmedCalls = [];
    expect(() =>
      api.applyLegacyLabelMigration({
        issues: makeIssues(),
        labels,
        github: {
          editIssue: (...args) => unconfirmedCalls.push(args),
          comment: (...args) => unconfirmedCalls.push(args),
        },
        confirm: false,
        noComment: true,
      }),
    ).toThrow(/explicit confirm/);
    expect(unconfirmedCalls).toEqual([]);

    const missingCommentCalls = [];
    expect(() =>
      api.applyLegacyLabelMigration({
        issues: makeIssues(),
        labels,
        github: {
          editIssue: (...args) => missingCommentCalls.push(args),
        },
        confirm: true,
      }),
    ).toThrow(/comment/);
    expect(missingCommentCalls).toEqual([]);

    const missingDeleteCalls = [];
    expect(() =>
      api.applyLegacyLabelMigration({
        issues: makeIssues(),
        labels,
        github: {
          editIssue: (...args) => missingDeleteCalls.push(args),
        },
        confirm: true,
        deleteLabels: true,
        noComment: true,
      }),
    ).toThrow(/deleteLabel/);
    expect(missingDeleteCalls).toEqual([]);

    const missingListCalls = [];
    expect(() =>
      api.applyLegacyLabelMigration({
        issues: [],
        labels,
        github: {
          deleteLabel: (...args) => missingListCalls.push(args),
        },
        confirm: true,
        deleteLabels: true,
        noComment: true,
      }),
    ).toThrow(/listIssues/);
    expect(missingListCalls).toEqual([]);

    const refreshFailureDeletes = [];
    const refreshFailure = api.applyLegacyLabelMigration({
      issues: [],
      labels,
      github: {
        listIssues: () => {
          throw new Error('GitHub unavailable');
        },
        deleteLabel: (name) => refreshFailureDeletes.push(name),
      },
      confirm: true,
      deleteLabels: true,
      noComment: true,
    });
    expect(refreshFailure).toMatchObject({
      ok: false,
      reason: 'reference_check_failed',
      comments_added: [],
      comments_skipped: true,
      labels_deleted: [],
    });
    expect(refreshFailureDeletes).toEqual([]);
  });

  it('documents --no-comment and drives the real convert-labels CLI without comments', () => {
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], {
      encoding: 'utf-8',
    });
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain(
      'convert-labels [--dry-run] [--confirm] [--delete-labels] [--no-comment]',
    );

    const root = mkdtempSync(join(tmpdir(), 'bmad-convert-labels-cli-'));
    try {
      const bin = join(root, 'bin');
      const project = join(root, 'project');
      const logPath = join(root, 'gh-calls.jsonl');
      const statePath = join(root, 'gh-issues.json');
      mkdirSync(bin, { recursive: true });
      mkdirSync(join(project, '_bmad/custom'), { recursive: true });
      mkdirSync(join(project, '_bmad/scripts'), { recursive: true });
      mkdirSync(join(project, '_bmad/method/scripts'), { recursive: true });
      writeFileSync(
        join(project, '_bmad/config.toml'),
        '[core]\nproject_name = "demo"\noutput_folder = "{project-root}/_bmad-output"\n',
      );
      writeFileSync(join(project, '_bmad/scripts/resolve_config.py'), '# fixture\n');
      writeFileSync(join(project, '_bmad/method/scripts/tickets.py'), '# fixture\n');
      writeFileSync(
        join(project, '_bmad/custom/ticketing-store-config.toml'),
        '[tickets]\nstore = "github"\nrepo = "acme/demo"\n',
      );
      const policyPath = join(project, '_bmad/custom/gh-intake.toml');
      writeFileSync(policyPath, api.serializePolicyToml(api.validatePolicy(baseV2Policy())));
      const issuePayload = [
        {
          number: 77,
          title: 'Legacy paused issue',
          body: '',
          state: 'CLOSED',
          stateReason: null,
          labels: [{ name: 'story' }, { name: 'autopilot:paused' }],
          assignees: [],
          author: { login: 'maintainer' },
          createdAt: '2027-01-01T00:00:00Z',
          updatedAt: '2027-01-01T00:00:00Z',
          url: 'https://github.com/acme/demo/issues/77',
          milestone: null,
          comments: [],
        },
      ];
      writeFileSync(statePath, JSON.stringify(issuePayload));
      const fakeGh = join(bin, 'gh');
      writeFileSync(
        fakeGh,
        `#!/usr/bin/env node\n` +
          `const fs = require('node:fs');\n` +
          `const args = process.argv.slice(2);\n` +
          `const statePath = ${JSON.stringify(statePath)};\n` +
          `const readIssues = () => JSON.parse(fs.readFileSync(statePath, 'utf8'));\n` +
          `const writeIssues = (issues) => fs.writeFileSync(statePath, JSON.stringify(issues));\n` +
          `fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args }) + '\\n');\n` +
          `if (args[0] === 'repo' && args[1] === 'view') {\n` +
          `  process.stdout.write(${JSON.stringify(JSON.stringify({ owner: { login: 'acme' }, name: 'demo', defaultBranchRef: { name: 'main' }, url: 'https://github.com/acme/demo' }))});\n` +
          `} else if (args[0] === 'issue' && args[1] === 'list') {\n` +
          `  process.stdout.write(fs.readFileSync(statePath, 'utf8'));\n` +
          `} else if (args[0] === 'label' && args[1] === 'list') {\n` +
          `  process.stdout.write(${JSON.stringify(JSON.stringify([{ name: 'autopilot:paused' }, { name: 'story' }]))});\n` +
          `} else if (args[0] === 'issue' && args[1] === 'edit') {\n` +
          `  const number = Number(args[2]);\n` +
          `  const removed = new Set();\n` +
          `  for (let i = 0; i < args.length; i++) {\n` +
          `    if (args[i] === '--remove-label' && args[i + 1]) removed.add(args[i + 1]);\n` +
          `  }\n` +
          `  writeIssues(readIssues().map((issue) => issue.number === number ? { ...issue, labels: issue.labels.filter((label) => !removed.has(label.name)) } : issue));\n` +
          `} else if (args[0] === 'issue' && args[1] === 'comment') {\n` +
          `  process.stderr.write('unexpected issue comment');\n` +
          `  process.exit(98);\n` +
          `}\n`,
      );
      chmodSync(fakeGh, 0o755);
      const result = spawnSync(
        process.execPath,
        [
          SCRIPT,
          'convert-labels',
          '--project-root',
          project,
          '--policy',
          policyPath,
          '--confirm',
          '--delete-labels',
          '--no-comment',
        ],
        {
          cwd: project,
          encoding: 'utf-8',
          env: {
            ...process.env,
            PATH: [bin, process.env.PATH].join(delimiter),
            FAKE_GH_LOG: logPath,
            GH_TOKEN: 'fake-token',
            GITHUB_ACTIONS: 'false',
          },
        },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        ok: true,
        dry_run: false,
        comments_added: [],
        comments_skipped: true,
        labels_deleted: ['autopilot:paused'],
        remaining_references: [],
        historical_comments: 'unchanged',
      });
      const calls = readFileSync(logPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line).args);
      expect(calls.some((args) => args[0] === 'issue' && args[1] === 'comment')).toBe(false);
      const firstList = calls.findIndex((args) => args[0] === 'issue' && args[1] === 'list');
      const edit = calls.findIndex((args) => args[0] === 'issue' && args[1] === 'edit');
      const refreshList = calls.findLastIndex((args) => args[0] === 'issue' && args[1] === 'list');
      const deleteLabel = calls.findIndex((args) => args[0] === 'label' && args[1] === 'delete');
      expect(firstList).toBeGreaterThanOrEqual(0);
      expect(edit).toBeGreaterThan(firstList);
      expect(refreshList).toBeGreaterThan(edit);
      expect(deleteLabel).toBeGreaterThan(refreshList);
      expect(
        calls.some(
          (args) =>
            args[0] === 'issue' &&
            args[1] === 'edit' &&
            args.includes('77') &&
            args.includes('--remove-label') &&
            args.includes('autopilot:paused'),
        ),
      ).toBe(true);
      expect(
        calls.some(
          (args) =>
            args[0] === 'label' && args[1] === 'delete' && args.includes('autopilot:paused'),
        ),
      ).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('requires explicit confirmation and a closed migration state for legacy backfill', () => {
    expect(typeof api.planLegacyBackfill).toBe('function');
    expect(typeof api.backfillLegacyIssues).toBe('function');
    const tickets = [
      { ref: 'legacy-1', type: 'story', title: 'Legacy', tracker_id: '', remote: '', origin: '' },
      {
        ref: 'new-1',
        type: 'story',
        title: 'New',
        tracker_id: '',
        remote: '',
        origin: 'planned_issue',
      },
    ];
    const plan = api.planLegacyBackfill({ tickets });
    expect(plan.candidates.map((item) => item.ref)).toEqual(['legacy-1']);
    expect(plan.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ref: 'new-1', code: 'new_ticket_missing_issue' }),
      ]),
    );
    const calls = [];
    const github = { createIssue: (payload) => calls.push(['createIssue', payload]) };
    expect(() =>
      api.backfillLegacyIssues({ tickets, github, dryRun: false, confirm: false }),
    ).toThrow(/confirm/i);
    expect(
      api.backfillLegacyIssues({ tickets, github, dryRun: true, confirm: true }),
    ).toMatchObject({ dry_run: true, ok: true });
    expect(calls).toHaveLength(0);
    expect(() =>
      api.backfillLegacyIssues({ tickets, github, dryRun: false, confirm: true, completed: true }),
    ).toThrow(/closed|completed/i);
  });
});

describe('统一 workflow 权限与 stop-write', () => {
  it('keeps installed workflow byte-identical and removes broad top-level write permissions and internal label writes', () => {
    const workflow = readFileSync(WORKFLOW, 'utf8');
    const installed = readFileSync(INSTALLED_WORKFLOW, 'utf8');
    expect(installed).toBe(workflow);
    expect(workflow).not.toMatch(/^permissions:\s*\n\s+contents:\s*write/m);
    expect(workflow).not.toContain("label create 'autopilot:");
    expect(workflow).not.toContain('--add-label "autopilot:');
    expect(workflow).toMatch(/analyze:[\s\S]*permissions:\s*\{\}/);
  });

  it('keeps installed Autopilot and migration scripts byte-identical to their skill sources', () => {
    for (const [source, installed] of [
      ['skills/bmad-gh-autopilot/scripts/autopilot.mjs', '.github/scripts/bmad-gh-autopilot.mjs'],
      ['skills/bmad-gh-autopilot/scripts/intake-migrate.mjs', '.github/scripts/intake-migrate.mjs'],
    ]) {
      expect(readFileSync(join(REPO_ROOT, installed))).toEqual(
        readFileSync(join(REPO_ROOT, source)),
      );
    }
  });
});

describe('收尾修复回归：真实行、事务、模式与严格校验', () => {
  it('hydrates remote and admission metadata from real ticket leaves and includes backlog containers', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-intake-rows-'));
    try {
      const output = join(root, '_bmad-output');
      const initiative = join(output, 'initiative-demo');
      const epic = join(initiative, 'tickets', 'epic-demo');
      const backlog = join(output, 'backlog');
      mkdirSync(join(epic, 'tickets'), { recursive: true });
      mkdirSync(backlog, { recursive: true });
      writeFileSync(join(initiative, 'initiative-demo.md'), '---\ntype: initiative\n---\n');
      writeFileSync(join(epic, 'epic-demo.md'), '---\ntype: epic\ntracker_id: "73"\n---\n');
      writeFileSync(join(initiative, 'tickets', 'tickets.toml'), '[[entry]]\n');
      writeFileSync(join(epic, 'tickets', 'tickets.toml'), '[[entry]]\n');
      const activeFile = join(epic, 'tickets', 'story-active.md');
      const backlogFile = join(backlog, 'story-backlog.md');
      const leaf = (title, id) =>
        `---\nid: ${id}\ntype: story\ntitle: "${title}"\nparent: epic-demo\ntracker_id: "${70 + id}"\nremote: "https://github.com/wqwz111/bmad-gh/issues/${70 + id}"\norigin: planned_issue\nadmitted_at: "2027-01-01T01:30:00Z"\nadmitted_from_hash: "sha256:${'a'.repeat(64)}"\n---\n\n# ${title}\n`;
      writeFileSync(activeFile, leaf('Active', 7));
      writeFileSync(backlogFile, leaf('Backlog', 8));
      const activeRow = {
        ref: '1.1',
        epic: 'epic-demo',
        file: 'story-active.md',
        tracker_id: '77',
        title: 'Active',
        type: 'story',
        tracker_status: 'backlog',
      };
      const backlogRow = {
        ref: 'story-backlog.md',
        file: 'story-backlog.md',
        tracker_id: '78',
        title: 'Backlog',
        type: 'story',
        tracker_status: 'backlog',
      };
      const bmad = {
        outputFolder: () => output,
        status: (container) => {
          if (container && basename(container) === 'backlog') {
            return { folder: 'backlog', tickets: [backlogRow] };
          }
          if (container && basename(container) === 'epic-demo') {
            return { folder: 'epic-demo', tickets: [activeRow] };
          }
          return {
            folder: 'initiative-demo',
            tickets: [activeRow],
            backlog: { folder: 'backlog', tickets: [backlogRow] },
          };
        },
        next: () => ({ folder: 'initiative-demo', ready_to_start: [activeRow] }),
      };
      const loaded = api.loadBmadRows(bmad);
      expect(loaded.rows.find((row) => row.tracker_id === '77')?.remote).toBe(
        'https://github.com/wqwz111/bmad-gh/issues/77',
      );
      expect(loaded.rows.find((row) => row.tracker_id === '78')?.remote).toBe(
        'https://github.com/wqwz111/bmad-gh/issues/78',
      );
      const collected = api.collectFormalTreeTickets(bmad);
      expect(collected.tickets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            ref: '1.1',
            tracker_id: '77',
            origin: 'planned_issue',
            admitted_at: '2027-01-01T01:30:00Z',
          }),
          expect.objectContaining({
            ref: 'story-backlog.md',
            tracker_id: '78',
            origin: 'planned_issue',
          }),
        ]),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('annotates the leaf returned by mirror and rolls back tickets.toml when materialization fails', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-intake-materialize-'));
    try {
      const policy = api.validatePolicy(baseV2Policy());
      const issue = liveIssue();
      const target = join(root, 'epic-demo');
      mkdirSync(join(target, 'tickets'), { recursive: true });
      writeFileSync(join(target, 'epic-demo.md'), '---\ntype: epic\n---\n');
      const bmad = {
        status: () => ({ tickets: [] }),
        add: () => {
          writeFileSync(join(target, 'tickets/tickets.toml'), '[[entry]]\nid = 1\n');
          return { id: 1, ref: '1.1', folder: 'epic-demo', entry: { id: 1 } };
        },
        mirror: (_target, items) => {
          const file = join(target, 'tickets', 'story-crash.md');
          writeFileSync(
            file,
            `---\nid: 1\ntype: story\ntitle: "Crash"\ntracker_id: "${items[0].tracker_id}"\nremote: "${items[0].remote}"\n---\n`,
          );
          return { mirrored: [{ ref: '1.1', file: 'story-crash.md' }] };
        },
      };
      const admitted = api.admitMaterialize({
        issue,
        liveIssue: issue,
        issueRepo: ISSUE_REPO,
        type: 'story',
        source: 'planned_issue',
        bmad,
        targetPath: target,
        now: NOW,
        policy,
      });
      expect(admitted).toMatchObject({
        ok: true,
        status: 'admitted',
        ticket: { file: 'story-crash.md' },
      });
      const leafText = readFileSync(join(target, 'tickets', 'story-crash.md'), 'utf8');
      expect(leafText).toContain('origin: "planned_issue"');
      expect(leafText).toContain(`admitted_at: "${NOW}"`);
      expect(leafText).toContain('admitted_from_hash: "sha256:');
      expect(leafText).toContain(`remote: "${issue.url}"`);

      const before = readFileSync(join(target, 'tickets/tickets.toml'), 'utf8');
      const failedIssue = {
        ...issue,
        number: 78,
        url: issue.url.replace('/77', '/78'),
      };
      const failed = api.admitMaterialize({
        issue: failedIssue,
        liveIssue: failedIssue,
        issueRepo: ISSUE_REPO,
        type: 'story',
        source: 'planned_issue',
        bmad: {
          ...bmad,
          add: () => {
            writeFileSync(join(target, 'tickets/tickets.toml'), `${before}[[entry]]\nid = 2\n`);
            return { id: 2, ref: '1.2', folder: 'epic-demo', entry: { id: 2 } };
          },
          mirror: () => {
            writeFileSync(join(target, 'tickets', 'story-failed.md'), '---\nid: 2\n---\n');
            throw new Error('mirror failed');
          },
        },
        targetPath: target,
        now: NOW,
        policy,
      });
      expect(failed).toMatchObject({ ok: false, status: 'failed', reason: 'materialize_failed' });
      expect(readFileSync(join(target, 'tickets/tickets.toml'), 'utf8')).toBe(before);
      expect(existsSync(join(target, 'tickets', 'story-failed.md'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects malformed v2 nested tables and keeps migrate --dry-run side-effect free with --confirm', () => {
    for (const invalid of [
      { ...baseV2Policy(), intake: { ...baseV2Policy().intake, type_labels: 'story' } },
      { ...baseV2Policy(), intake: { ...baseV2Policy().intake, triage: 'auto' } },
      { ...baseV2Policy(), intake: { ...baseV2Policy().intake, control: 'maintainers' } },
      { ...baseV2Policy(), intake: { ...baseV2Policy().intake, external_feedback: 'disabled' } },
    ]) {
      expect(() => api.validatePolicy(invalid)).toThrow(/must be a table|must be a non-empty list/);
    }
    const root = mkdtempSync(join(tmpdir(), 'bmad-migrate-dryrun-'));
    try {
      mkdirSync(join(root, '_bmad/custom'), { recursive: true });
      const policy = api.validatePolicy(baseV2Policy());
      const policyPath = join(root, '_bmad/custom/gh-intake.toml');
      const original = api.serializePolicyToml(policy);
      writeFileSync(policyPath, original);
      const result = spawnSync(
        process.execPath,
        [
          join(REPO_ROOT, 'skills/bmad-gh-autopilot/scripts/autopilot.mjs'),
          'migrate',
          '--project-root',
          root,
          '--policy',
          policyPath,
          '--output',
          policyPath,
          '--dry-run',
          '--confirm',
        ],
        { cwd: root, encoding: 'utf-8' },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(policyPath, 'utf8')).toBe(original);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps triage observe read-only and suppresses triage collection manifests', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-triage-observe-'));
    try {
      const project = join(root, 'project');
      mkdirSync(join(project, '_bmad/custom'), { recursive: true });
      mkdirSync(join(project, '_bmad/scripts'), { recursive: true });
      writeFileSync(
        join(project, '_bmad/scripts/config_utils.py'),
        'from pathlib import Path\ndef find_bmad_roots(root):\n    return [Path(root)]\n',
      );
      writeFileSync(
        join(project, '_bmad/custom/ticketing-store-config.toml'),
        '[tickets]\nstore = "github"\nrepo = "wqwz111/bmad-gh"\n',
      );
      const policy = api.validatePolicy(
        baseV2Policy({
          intake: { ...baseV2Policy().intake, mode: 'observe' },
        }),
      );
      const policyPath = join(project, '_bmad/custom/gh-intake.toml');
      writeFileSync(policyPath, api.serializePolicyToml(policy));
      const proposalPath = join(root, 'proposal.json');
      writeFileSync(proposalPath, JSON.stringify({ ok: true, proposal: {} }));
      expect(
        triagePipeline.writebackTriageProposal({
          projectRoot: project,
          policyPath,
          proposalPath,
          now: NOW,
        }),
      ).toMatchObject({ applied: false, reason: 'intake_mode_observe' });
      const reportPath = join(root, 'plan.json');
      writeFileSync(reportPath, JSON.stringify({ intake_triage: { analysis_candidates: [] } }));
      const outputDir = join(root, 'triage');
      const collected = triagePipeline.collectTriageInputs({
        projectRoot: project,
        policyPath,
        planReportPath: reportPath,
        outputDir,
        now: NOW,
      });
      expect(collected).toMatchObject({ reason: 'intake_mode_observe' });
      expect(collected.manifest.requests).toEqual([]);
      expect(existsSync(join(outputDir, 'manifest.json'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('allows the DeepSeek secret fallback only for the official triage profile', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-triage-fallback-gate-'));
    try {
      const project = join(root, 'project');
      mkdirSync(join(project, '_bmad/custom'), { recursive: true });
      mkdirSync(join(project, '_bmad/scripts'), { recursive: true });
      writeFileSync(
        join(project, '_bmad/scripts/config_utils.py'),
        'from pathlib import Path\ndef find_bmad_roots(root):\n    return [Path(root)]\n',
      );
      writeFileSync(
        join(project, '_bmad/custom/ticketing-store-config.toml'),
        '[tickets]\nstore = "github"\nrepo = "wqwz111/bmad-gh"\n',
      );
      const reportPath = join(root, 'plan.json');
      writeFileSync(
        reportPath,
        JSON.stringify({
          issue_repo: 'wqwz111/bmad-gh',
          code_repo: 'wqwz111/bmad-gh',
          intake_triage: { analysis_candidates: [] },
        }),
      );
      const base = baseV2Policy();
      base.intake.triage.mode = 'proposal';
      const cases = [
        {
          name: 'official-deepseek',
          mutate: () => {},
          expected: true,
        },
        {
          name: 'custom-provider',
          mutate: (policy) => {
            policy.models.profiles.triage.provider = 'custom';
            policy.models.profiles.triage.base_url = 'https://models.example/v1/';
          },
          expected: false,
        },
        {
          name: 'custom-endpoint',
          mutate: (policy) => {
            policy.models.profiles.triage.base_url = 'https://proxy.example/';
          },
          expected: false,
        },
        {
          name: 'custom-env-name',
          mutate: (policy) => {
            policy.models.profiles.triage.api_key_env = 'CUSTOM_TRIAGE_KEY';
          },
          expected: false,
        },
      ];
      for (const testCase of cases) {
        const policy = structuredClone(base);
        testCase.mutate(policy);
        const policyPath = join(project, `gh-intake-${testCase.name}.toml`);
        writeFileSync(policyPath, api.serializePolicyToml(api.validatePolicy(policy)));
        const outputDir = join(root, `triage-${testCase.name}`);
        const collected = triagePipeline.collectTriageInputs({
          projectRoot: project,
          policyPath,
          planReportPath: reportPath,
          outputDir,
          now: NOW,
        });
        expect(collected.manifest.deepseek_api_key_fallback, testCase.name).toBe(testCase.expected);
        expect(
          JSON.parse(readFileSync(join(outputDir, 'manifest.json'), 'utf8'))
            .deepseek_api_key_fallback,
          testCase.name,
        ).toBe(testCase.expected);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reduces migrated pause, accepted feedback and terminal failure markers fail-closed', () => {
    const policy = api.validatePolicy(baseV2Policy());
    const paused = api.reduceIntakeState({
      issue: liveIssue(),
      comments: [
        trustedComment(1, NOW, marker('pause', { version: 1, issue: 77, converted_at: NOW })),
      ],
      policy,
      now: NOW,
      ticket: { tracker_id: '77' },
    });
    expect(paused.paused).toBe(true);
    expect(paused.queueEligible).toBe(false);

    const accepted = api.reduceIntakeState({
      issue: liveIssue({ labels: [{ name: 'story' }, { name: 'feedback:proposed' }] }),
      comments: [
        trustedComment(
          2,
          NOW,
          `${marker('feedback', { version: 1, issue: 77, external: true, accepted: true })}\n${marker('accept', { version: 1, issue: 77, source_issue: 77 })}`,
        ),
      ],
      policy,
      now: NOW,
      ticket: { tracker_id: '77', feedback_accepted: true },
      externalFeedback: true,
    });
    expect(accepted.accepted).toBe(true);
    expect(accepted.unacceptedExternalFeedback).toBe(false);
    expect(accepted.lifecycle).not.toBe('Quarantined');

    const invalid = api.reduceIntakeState({
      issue: liveIssue(),
      comments: [
        { ...commandComment(3, NOW, '/bmad pause'), body: 'edited into plain text' },
        trustedComment(4, NOW, marker('command', { version: 1, command: 'pause', comment_id: 3 })),
      ],
      policy,
      now: NOW,
      ticket: { tracker_id: '77' },
    });
    expect(invalid.failClosed).toBe(true);
    expect(invalid.queueEligible).toBe(false);

    const failed = api.reduceIntakeState({
      issue: liveIssue(),
      comments: [
        trustedComment(
          5,
          NOW,
          marker('run', {
            version: 1,
            issue: 77,
            run_id: 'run-terminal',
            attempt: 1,
            status: 'failed',
            retrying: false,
            started_at: NOW,
            finished_at: NOW,
          }),
        ),
      ],
      policy,
      now: '2027-01-01T04:00:00Z',
      ticket: { tracker_id: '77' },
    });
    expect(failed.terminalFailed).toBe(true);
    expect(failed.queueEligible).toBe(false);

    const migratedFailure = api.reduceIntakeState({
      issue: liveIssue(),
      comments: [
        trustedComment(
          6,
          NOW,
          marker('failure', {
            version: 1,
            issue: 77,
            converted_from: 'autopilot:failed',
            reason: 'legacy_label_migrated',
            converted_at: NOW,
          }),
        ),
      ],
      policy,
      now: '2027-01-01T04:00:00Z',
      ticket: { tracker_id: '77' },
    });
    expect(migratedFailure.terminalFailed).toBe(true);
    expect(migratedFailure.queueEligible).toBe(false);
  });
});
