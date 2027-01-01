import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_PATH,
  analysisApi,
  analysisInput,
  execFileAsync,
  FEEDBACK_ROOT,
  fakeGhScript,
  feedbackIssue,
  INSTALLED_WORKFLOW_PATH,
  PIPELINE_PATH,
  pipelineApi,
  proposalApi,
  REPO_ROOT,
  rawPolicy,
  resolvedPolicy,
  semantic,
  textResponse,
  validatePolicy,
  WORKFLOW_PATH,
  writeTicketTree,
} from './feedback-pipeline-fixtures.mjs';

describe('external feedback analysis policy and isolation', () => {
  it('loads legacy gh-autopilot.toml when the feedback CLI default gh-intake path is absent', async () => {
    const { root } = writeTicketTree();
    mkdirSync(join(root, '_bmad/custom'), { recursive: true });
    writeFileSync(
      join(root, '_bmad/custom/gh-autopilot.toml'),
      readFileSync(join(REPO_ROOT, 'skills/bmad-gh-autopilot/assets/gh-intake.toml'), 'utf-8'),
    );
    const bin = join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    const ghPath = join(bin, 'gh');
    writeFileSync(ghPath, fakeGhScript());
    chmodSync(ghPath, 0o755);
    const statePath = join(root, 'gh-state.json');
    const callsPath = join(root, 'gh-calls.jsonl');
    writeFileSync(statePath, JSON.stringify({ issue: null, issues: [] }));
    const outputDir = join(root, 'legacy-input');
    await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        root,
        '--issues',
        '0',
        '--output-dir',
        outputDir,
        '--now',
        '2027-01-01T00:00:00Z',
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          HOME: process.env.HOME,
          LANG: process.env.LANG,
          FAKE_GH_STATE: statePath,
          FAKE_GH_CALLS: callsPath,
        },
        encoding: 'utf-8',
      },
    );
    const manifest = JSON.parse(readFileSync(join(outputDir, 'manifest.json'), 'utf-8'));
    expect(manifest.requests).toEqual([]);
  });

  it('resolves model_profile first or the feedback_analysis role with a dedicated key', () => {
    const byProfile = resolvedPolicy();
    expect(byProfile.external_feedback.analysis).toMatchObject({
      model_profile: 'feedback',
      model_role: 'feedback_analysis',
      api_key_env: 'EXTERNAL_FEEDBACK_API_KEY',
      max_attempts: 2,
      timeout_seconds: 30,
      max_output_chars: 20000,
    });

    const raw = rawPolicy({ analysis: { max_attempts: 3 } });
    const byRole = validatePolicy(raw);
    expect(byRole.external_feedback.analysis).toMatchObject({
      model_profile: 'feedback',
      model_role: 'feedback_analysis',
      api_key_env: 'EXTERNAL_FEEDBACK_API_KEY',
      max_attempts: 3,
    });
  });

  it('fails closed for missing, invalid or consume-overlapping analysis models', () => {
    const missing = rawPolicy({ analysis: {} });
    delete missing.models.roles.feedback_analysis;
    expect(() => validatePolicy(missing)).toThrow(/model_profile|feedback_analysis/i);

    const invalid = rawPolicy({ analysis: { model_profile: 'missing' } });
    expect(() => validatePolicy(invalid)).toThrow(/missing profile|model_profile/i);

    const overlap = rawPolicy();
    overlap.models.profiles.feedback.api_key_env = 'DEEPSEEK_API_KEY';
    expect(() => validatePolicy(overlap)).toThrow(/api_key_env|separate|overlap/i);
  });

  it('calls only the configured provider endpoint with untrusted data and no tools or secrets', async () => {
    const secret = 'feedback-secret-sentinel-123456';
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), init });
      return textResponse(JSON.stringify(semantic()));
    };
    const input = analysisInput();
    const result = await analysisApi.analyzeFeedbackRequest(input, {
      env: { EXTERNAL_FEEDBACK_API_KEY: secret },
      fetchImpl,
      now: '2026-12-28T00:00:00Z',
    });

    expect(result.ok).toBe(true);
    expect(result.proposal).toMatchObject({
      classification: 'bug',
      summary: semantic().summary,
      issue: 50,
      source_hash: input.source_hash,
      policy_hash: input.policy_hash,
      model_profile: 'feedback',
      model_role: 'feedback_analysis',
    });
    expect(result.metrics).toMatchObject({
      proposals: 1,
      classifications: { bug: 1 },
      skipped: 0,
      model_retries: 0,
      schema_rejections: 0,
      model_profile: 'feedback',
      model_role: 'feedback_analysis',
    });
    expect(result.side_effects).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://feedback.example/v1/responses');
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${secret}`);
    const body = JSON.parse(calls[0].init.body);
    expect(body.model).toBe('deepseek-flash');
    expect(body.tools).toBeUndefined();
    expect(JSON.stringify(body)).toContain('untrusted');
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('fails closed without calling the model when GitHub, Deploy or other keys are in the environment', async () => {
    const key = 'feedback-key-sentinel';
    const forbidden = {
      GITHUB_TOKEN: 'github-token-sentinel',
      GH_TOKEN: 'gh-token-sentinel',
      GH_ENTERPRISE_TOKEN: 'enterprise-token-sentinel',
      GH_PAT: 'github-pat-sentinel',
      AUTOPILOT_GITHUB_TOKEN: 'autopilot-github-sentinel',
      TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
      TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
      TICKET_SYNC_DEPLOY_KEY: 'deploy-key-sentinel',
      AWS_SECRET_ACCESS_KEY: 'aws-secret-sentinel',
      DEEPSEEK_API_KEY: 'deepseek-sentinel',
      OPENAI_API_KEY: 'openai-sentinel',
      AUTOPILOT_API_KEY: 'autopilot-model-sentinel',
    };
    let fetchCalls = 0;
    const result = await analysisApi.analyzeFeedbackRequest(analysisInput(), {
      env: { EXTERNAL_FEEDBACK_API_KEY: key, ...forbidden },
      fetchImpl: async () => {
        fetchCalls += 1;
        return textResponse(JSON.stringify(semantic()));
      },
    });

    expect(fetchCalls).toBe(0);
    expect(result).toMatchObject({ ok: false, status: 'blocked', reason: 'isolation_failed' });
    expect(result.isolation.violations).toEqual(expect.arrayContaining(Object.keys(forbidden)));
    const serialized = JSON.stringify(result);
    for (const value of [key, ...Object.values(forbidden)]) {
      expect(serialized).not.toContain(value);
    }
  });

  it('blocks analysis before model use when source_hash does not bind the untrusted envelope', async () => {
    let fetchCalls = 0;
    const input = analysisInput();
    input.source_hash = 'b'.repeat(64);
    const result = await analysisApi.analyzeFeedbackRequest(input, {
      env: { EXTERNAL_FEEDBACK_API_KEY: 'feedback-key' },
      fetchImpl: async () => {
        fetchCalls += 1;
        return textResponse(JSON.stringify(semantic()));
      },
    });

    expect(fetchCalls).toBe(0);
    expect(result).toMatchObject({
      ok: false,
      status: 'blocked',
      reason: 'invalid_context',
      model_called: false,
    });
    expect(result.error.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'source_hash' })]),
    );
  });

  it('retries only model/schema failures, records metrics and never falls back to rules', async () => {
    let attempt = 0;
    const result = await analysisApi.analyzeFeedbackRequest(analysisInput(), {
      env: { EXTERNAL_FEEDBACK_API_KEY: 'feedback-key' },
      fetchImpl: async () => {
        attempt += 1;
        return textResponse(attempt === 1 ? 'not-json' : JSON.stringify(semantic()));
      },
    });
    expect(result.ok).toBe(true);
    expect(result.attempts).toHaveLength(2);
    expect(result.metrics).toMatchObject({ model_retries: 1, schema_rejections: 1 });

    const blocked = await analysisApi.analyzeFeedbackRequest(analysisInput(), {
      env: { EXTERNAL_FEEDBACK_API_KEY: 'feedback-key' },
      fetchImpl: async () => textResponse(JSON.stringify({ ...semantic(), accepted: true })),
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('skipped');
    expect(blocked.proposal).toBeNull();
    expect(blocked.attempts).toHaveLength(2);
    expect(blocked.metrics).toMatchObject({
      proposals: 0,
      skipped: 1,
      model_retries: 1,
      schema_rejections: 2,
    });
    const serialized = JSON.stringify(blocked);
    expect(serialized).not.toContain('rule_fallback');
    expect(serialized).not.toContain('fallback_classification');
  });

  it('redacts provider failures and does not expose model keys', async () => {
    const secret = 'provider-secret-sentinel';
    const result = await analysisApi.analyzeFeedbackRequest(analysisInput(), {
      env: { EXTERNAL_FEEDBACK_API_KEY: secret },
      fetchImpl: async () => {
        throw new Error(`provider rejected ${secret}`);
      },
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe('skipped');
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('blocks missing keys and times out stalled providers without calling fallback rules', async () => {
    const missing = await analysisApi.analyzeFeedbackRequest(analysisInput(), { env: {} });
    expect(missing).toMatchObject({
      ok: false,
      status: 'blocked',
      reason: 'model_not_configured',
      model_called: false,
    });

    const input = analysisInput();
    input.analysis.timeout_seconds = 1;
    input.analysis.max_attempts = 1;
    const started = Date.now();
    const timedOut = await analysisApi.analyzeFeedbackRequest(input, {
      env: { EXTERNAL_FEEDBACK_API_KEY: 'timeout-key-sentinel' },
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted by test')));
        }),
    });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(timedOut).toMatchObject({
      ok: false,
      status: 'skipped',
      reason: 'model_timeout',
      model_called: true,
    });
    expect(timedOut.attempts).toHaveLength(1);
    expect(timedOut.metrics).toMatchObject({ proposals: 0, skipped: 1, model_retries: 0 });
    expect(JSON.stringify(timedOut)).not.toContain('timeout-key-sentinel');
  });
});

describe('isolated workflow, installation copies and OKR-7 reports', () => {
  it('splits collect, analyze and writeback into least-privilege jobs with isolated secrets', () => {
    const template = readFileSync(WORKFLOW_PATH, 'utf-8');
    const installed = readFileSync(INSTALLED_WORKFLOW_PATH, 'utf-8');
    expect(installed).toBe(template);
    const analyzeStart = template.indexOf('  feedback-analyze:');
    const writebackStart = template.indexOf('  feedback-writeback:');
    expect(analyzeStart).toBeGreaterThan(0);
    expect(writebackStart).toBeGreaterThan(analyzeStart);
    const analyze = template.slice(analyzeStart, writebackStart);
    const writeback = template.slice(writebackStart);
    const collectStart = template.indexOf('  feedback-collect:');
    const collect = template.slice(collectStart, analyzeStart);

    expect(analyze).toContain('permissions: {}');
    expect(analyze).not.toContain('actions/checkout');
    expect(analyze).not.toContain('GH_TOKEN');
    expect(analyze).not.toContain('GITHUB_TOKEN');
    expect(analyze).not.toContain('GH_ENTERPRISE_TOKEN');
    expect(analyze).not.toContain('AUTOPILOT_GITHUB_TOKEN');
    expect(analyze).not.toContain('TICKET_ISSUE_TOKEN');
    expect(analyze).not.toContain('TICKET_BRIDGE_TOKEN');
    expect(analyze).not.toContain('TICKET_SYNC_DEPLOY_KEY');
    expect(analyze).not.toContain('secrets.DEEPSEEK_API_KEY');
    expect(analyze).not.toContain('secrets.OPENAI_API_KEY');
    expect(analyze).not.toContain('secrets.AUTOPILOT_API_KEY');
    expect(analyze).toContain('secrets.EXTERNAL_FEEDBACK_API_KEY');
    expect(analyze).toContain('env -i');
    expect(analyze).toContain('EXTERNAL_FEEDBACK_API_KEY="$EXTERNAL_FEEDBACK_API_KEY"');
    expect(collect).not.toContain('secrets.EXTERNAL_FEEDBACK_API_KEY');
    expect(collect).toContain('issues: read');
    expect(writeback).toContain('contents: read');
    expect(writeback).toContain('issues: write');
    expect(writeback).not.toContain('contents: write');
    expect(writeback).not.toContain('secrets.EXTERNAL_FEEDBACK_API_KEY');
    expect(writeback).not.toContain('secrets.DEEPSEEK_API_KEY');
    expect(writeback).not.toContain('secrets.AUTOPILOT_API_KEY');
    expect(template.slice(0, collectStart)).not.toContain('EXTERNAL_FEEDBACK_API_KEY');
    expect(template.slice(writebackStart)).not.toContain('secrets.EXTERNAL_FEEDBACK_API_KEY');

    const analysisSource = readFileSync(ANALYSIS_PATH, 'utf-8');
    expect(analysisSource).not.toMatch(/child_process|execFile|spawnSync|spawn\(|runGh|runGit/);
    for (const file of [
      'feedback-core.mjs',
      'feedback-proposal.mjs',
      'feedback-analysis.mjs',
      'feedback-pipeline.mjs',
    ]) {
      expect(
        Buffer.compare(
          readFileSync(join(REPO_ROOT, '.github/scripts', file)),
          readFileSync(join(FEEDBACK_ROOT, 'scripts', file)),
        ),
        file,
      ).toBe(0);
    }

    for (const skill of ['bmad-gh-autopilot', 'bmad-gh-story-setup-autopilot']) {
      const bmod = readFileSync(join(REPO_ROOT, 'skills', skill, 'bmod.toml'), 'utf-8');
      for (const file of [
        'feedback-proposal.mjs',
        'feedback-analysis.mjs',
        'feedback-pipeline.mjs',
      ]) {
        expect(bmod, `${skill}/bmod.toml`).toContain(file);
      }
    }
  });

  it('keeps external feedback disabled by default and reports OKR-7 metrics without fallback fields', () => {
    const template = readFileSync(
      join(REPO_ROOT, 'skills/bmad-gh-autopilot/assets/gh-intake.toml'),
      'utf-8',
    );
    const repository = readFileSync(join(REPO_ROOT, '_bmad/custom/gh-intake.toml'), 'utf-8');
    expect(template.match(/mode = "auto"/g)?.length).toBe(2);
    expect(template).toContain('enabled = false');
    expect(template).toContain('[intake.external_feedback.analysis]');
    expect(template).toContain('EXTERNAL_FEEDBACK_API_KEY');
    expect(repository).toContain('[intake.external_feedback.analysis]');
    expect(repository).toContain('EXTERNAL_FEEDBACK_API_KEY');

    const report = pipelineApi.buildOkr7Metrics({
      proposal: { classification: 'bug' },
      attempts: [{ code: 'schema_invalid' }, { code: null }],
      skipped: false,
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
    });
    expect(report).toMatchObject({
      proposals: 1,
      classifications: { bug: 1 },
      skipped: 0,
      model_retries: 1,
      schema_rejections: 1,
      model_profile: 'feedback',
      model_role: 'feedback_analysis',
    });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toMatch(/rule_fallback|fallback_classification|keyword_classification/);
  });

  it('ships conservative migration defaults and reports shared OKR-8 acceptance metrics', async () => {
    const template = readFileSync(
      join(REPO_ROOT, 'skills/bmad-gh-autopilot/assets/gh-intake.toml'),
      'utf-8',
    );
    const repository = readFileSync(join(REPO_ROOT, '_bmad/custom/gh-intake.toml'), 'utf-8');
    for (const policy of [template, repository]) {
      expect(policy).toContain('[intake.external_feedback]');
      expect(policy).toContain('enabled = false');
      expect(policy).not.toMatch(/rule_fallback|fallback_classification|keyword_mode/i);
    }
    expect(template.match(/mode = "auto"/g)?.length).toBe(2);
    expect(template).toContain('auto_merge = false');

    const skill = readFileSync(join(REPO_ROOT, 'skills/bmad-gh-feedback-intake/SKILL.md'), 'utf-8');
    expect(skill).toContain('## 迁移与启用顺序');
    expect(skill).toContain('先升级到包含未接纳隔离');
    expect(skill).toContain('Issue Forms 与状态标签');
    expect(skill).toContain('自动改写历史 issue');

    const formsRoot = join(REPO_ROOT, 'skills/bmad-gh-feedback-intake/assets/issue-templates');
    for (const form of ['bug', 'feature', 'spike', 'other']) {
      const text = readFileSync(join(formsRoot, `${form}.yml`), 'utf-8');
      expect(text).not.toMatch(/^labels:|^type:/m);
      expect(text).toContain('label:');
    }

    for (const file of ['feedback-core.mjs', 'feedback-proposal.mjs', 'feedback-acceptance.mjs']) {
      expect(
        Buffer.compare(
          readFileSync(join(REPO_ROOT, '.github/scripts', file)),
          readFileSync(join(FEEDBACK_ROOT, 'scripts', file)),
        ),
        file,
      ).toBe(0);
    }
    const acceptance = await import(
      pathToFileURL(join(FEEDBACK_ROOT, 'scripts/feedback-acceptance.mjs')).href
    );
    expect(
      acceptance.buildOkr8Metrics({
        acceptance: {
          processed: 3,
          accepted: [{ status: 'accepted' }, { status: 'noop' }],
          rejected: [{ status: 'rejected' }],
          dry_run: [{ status: 'dry_run' }],
        },
        externalFeedback: { isolated: [{ issue: 1 }], closed_unaccepted: [{ issue: 2 }] },
        lifecycle: [{ type: 'external_feedback_change_conflict' }],
      }),
    ).toEqual({
      shared_contract: 'bmad-gh-feedback-acceptance-result/v1',
      acceptance_processed: 3,
      acceptance_accepted: 2,
      acceptance_noop: 1,
      acceptance_rejected: 1,
      acceptance_dry_run: 1,
      unaccepted_isolated: 1,
      closed_unaccepted: 1,
      external_change_conflicts: 1,
    });
  });
});

describe('CLI end-to-end handoff with fake GitHub and local provider', () => {
  it('collects, analyzes in isolation, prepares and writes back exactly once', async () => {
    const { root } = writeTicketTree();
    const serverCalls = [];
    const provider = createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      serverCalls.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body,
      });
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: JSON.stringify(semantic()) }],
            },
          ],
        }),
      );
    });
    await new Promise((resolvePromise) => provider.listen(0, '127.0.0.1', resolvePromise));
    const port = provider.address().port;
    try {
      mkdirSync(join(root, '_bmad/custom'), { recursive: true });
      let policySource = readFileSync(join(REPO_ROOT, '_bmad/custom/gh-intake.toml'), 'utf-8');
      policySource = policySource.replace('enabled = false', 'enabled = true');
      const [beforeFeedback, afterFeedback] = policySource.split('[models.profiles.feedback]');
      const feedbackPolicy = afterFeedback.replace(
        'base_url = "https://api.deepseek.com/"',
        `base_url = "http://127.0.0.1:${port}/v1"`,
      );
      writeFileSync(
        join(root, '_bmad/custom/gh-intake.toml'),
        `${beforeFeedback}[models.profiles.feedback]${feedbackPolicy}`,
      );
      const bin = join(root, 'bin');
      mkdirSync(bin, { recursive: true });
      const ghPath = join(bin, 'gh');
      writeFileSync(ghPath, fakeGhScript());
      chmodSync(ghPath, 0o755);
      const statePath = join(root, 'gh-state.json');
      const callsPath = join(root, 'gh-calls.jsonl');
      const issue = feedbackIssue(70);
      writeFileSync(
        statePath,
        JSON.stringify({ issue, issues: [{ number: 99, title: 'Existing issue' }] }),
      );
      const baseEnv = {
        PATH: `${bin}:${process.env.PATH}`,
        HOME: process.env.HOME,
        LANG: process.env.LANG,
        FAKE_GH_STATE: statePath,
        FAKE_GH_CALLS: callsPath,
      };
      const inputDir = join(root, 'input');
      await execFileAsync(
        'node',
        [
          PIPELINE_PATH,
          'collect',
          '--policy',
          '_bmad/custom/gh-intake.toml',
          '--project-root',
          root,
          '--issues',
          '70',
          '--output-dir',
          inputDir,
          '--now',
          '2026-12-28T00:00:00Z',
        ],
        {
          cwd: root,
          env: {
            ...baseEnv,
            GH_TOKEN: 'collect-gh-token',
            EXTERNAL_FEEDBACK_API_KEY: 'collect-must-not-use-this-key',
          },
          encoding: 'utf-8',
        },
      );
      const manifest = JSON.parse(readFileSync(join(inputDir, 'manifest.json'), 'utf-8'));
      expect(manifest.requests).toEqual([{ issue: 70, file: 'issues/70.json' }]);
      const proposalPath = join(root, 'proposal.json');
      const analyzeKey = 'feedback-cli-provider-key';
      await execFileAsync(
        'node',
        [
          ANALYSIS_PATH,
          'analyze',
          '--input',
          join(inputDir, 'issues/70.json'),
          '--output',
          proposalPath,
          '--now',
          '2026-12-28T00:00:00Z',
        ],
        {
          cwd: root,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            LANG: process.env.LANG,
            EXTERNAL_FEEDBACK_API_KEY: analyzeKey,
          },
          encoding: 'utf-8',
        },
      );
      expect(serverCalls).toHaveLength(1);
      expect(serverCalls[0].url).toBe('/v1/responses');
      expect(serverCalls[0].headers.authorization).toBe(`Bearer ${analyzeKey}`);
      expect(JSON.parse(serverCalls[0].body).tools).toBeUndefined();
      expect(serverCalls[0].body).not.toContain(analyzeKey);
      expect(readFileSync(proposalPath, 'utf-8')).not.toContain(analyzeKey);

      const writebackPath = join(root, 'writeback.json');
      const writebackEnv = {
        ...baseEnv,
        GH_TOKEN: 'writeback-gh-token',
      };
      await execFileAsync(
        'node',
        [
          PIPELINE_PATH,
          'writeback',
          '--policy',
          '_bmad/custom/gh-intake.toml',
          '--project-root',
          root,
          '--proposal',
          proposalPath,
          '--output',
          writebackPath,
          '--now',
          '2026-12-28T00:00:00Z',
        ],
        { cwd: root, env: writebackEnv, encoding: 'utf-8' },
      );
      const firstReport = JSON.parse(readFileSync(writebackPath, 'utf-8'));
      expect(firstReport).toMatchObject({ ok: true, status: 'applied', applied: true });
      expect(readFileSync(writebackPath, 'utf-8')).not.toContain(analyzeKey);
      const callsAfterFirst = readFileSync(callsPath, 'utf-8').trim().split('\n');
      expect(callsAfterFirst).toHaveLength(2);
      expect(callsAfterFirst[0]).toContain('"command":"issue edit"');
      expect(callsAfterFirst[1]).toContain('"command":"issue comment"');

      await execFileAsync(
        'node',
        [
          PIPELINE_PATH,
          'writeback',
          '--policy',
          '_bmad/custom/gh-intake.toml',
          '--project-root',
          root,
          '--proposal',
          proposalPath,
          '--output',
          writebackPath,
          '--now',
          '2026-12-28T00:01:00Z',
        ],
        { cwd: root, env: writebackEnv, encoding: 'utf-8' },
      );
      const replayReport = JSON.parse(readFileSync(writebackPath, 'utf-8'));
      expect(replayReport).toMatchObject({ ok: true, status: 'noop', applied: false });
      expect(readFileSync(callsPath, 'utf-8').trim().split('\n')).toHaveLength(2);
    } finally {
      await new Promise((resolvePromise) => provider.close(resolvePromise));
    }
  }, 20000);

  it('rejects a writeback plan with labels outside the policy allowlist', async () => {
    const result = await proposalApi.executeFeedbackProposalWriteback({
      plan: {
        status: 'write',
        issue: 50,
        actions: [
          {
            type: 'set_feedback_status',
            add_labels: ['arbitrary:write'],
            remove_labels: ['feedback:new'],
            rollback: { add_labels: ['feedback:new'], remove_labels: ['arbitrary:write'] },
          },
          {
            type: 'append_proposal_comment',
            body: 'body',
            proposal_hash: 'a'.repeat(64),
          },
        ],
      },
      github: {
        editIssue: async () => {
          throw new Error('must not write');
        },
        comment: async () => {
          throw new Error('must not write');
        },
      },
      mode: 'auto',
      dryRun: false,
      allowedLabels: ['feedback:new', 'feedback:proposed', 'feedback:needs-clarification'],
      expectedIssue: 50,
      expectedProposalHash: 'a'.repeat(64),
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe('failed');
    expect(result.error.code).toBe('label_not_allowed');
  });
});
