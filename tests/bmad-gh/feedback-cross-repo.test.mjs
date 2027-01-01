import { execFileSync } from 'node:child_process';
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
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUTOPILOT_PATH,
  analysisApi,
  analysisInput,
  core,
  execFileAsync,
  feedbackIssue,
  INSTALLED_WORKFLOW_PATH,
  PIPELINE_PATH,
  pipelineApi,
  proposalApi,
  REPO_ROOT,
  resolvedPolicy,
  semantic,
  WORKFLOW_PATH,
} from './feedback-pipeline-fixtures.mjs';

const ACCEPTANCE_PATH = join(
  REPO_ROOT,
  'skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs',
);
const acceptanceApi = await import(pathToFileURL(ACCEPTANCE_PATH).href);
const { loadPolicy } = await import(pathToFileURL(AUTOPILOT_PATH).href);
const TICKETS_PY = join(REPO_ROOT, '_bmad/method/scripts/tickets.py');
// biome-ignore lint/style/useTemplate: GitHub Actions expressions require literal braces.
const ghExpression = (value) => '$' + '{{ ' + value + ' }}';

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

const FAKE_UV = [
  '#!/usr/bin/env node',
  "const fs = require('node:fs');",
  'const args = process.argv.slice(2);',
  "if (args.includes('--no-project')) {",
  "  const cfg = JSON.parse(fs.readFileSync(process.env.FAKE_FEEDBACK_CONFIG, 'utf8'));",
  "  process.stdout.write(JSON.stringify({ layers: [{ tickets: { store: 'github', repo: cfg.storeRepo } }] }));",
  '  process.exit(0);',
  '}',
  "process.stderr.write('unexpected uv call: ' + args.join(' ') + '\\n');",
  'process.exit(1);',
].join('\n');

const FAKE_GH = [
  '#!/usr/bin/env node',
  "const fs = require('node:fs');",
  'const cfgPath = process.env.FAKE_FEEDBACK_CONFIG;',
  'const statePath = process.env.FAKE_FEEDBACK_GH_STATE;',
  'const callsPath = process.env.FAKE_FEEDBACK_GH_CALLS;',
  'const args = process.argv.slice(2);',
  "const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));",
  "const readState = () => JSON.parse(fs.readFileSync(statePath, 'utf8'));",
  'const writeState = (state) => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));',
  "const repoAt = args.indexOf('-R');",
  'const repo = repoAt >= 0 ? args[repoAt + 1] : null;',
  'fs.appendFileSync(callsPath, JSON.stringify({',
  '  args,',
  '  repo,',
  '  env: {',
  '    GH_TOKEN: process.env.GH_TOKEN || null,',
  '    GITHUB_TOKEN: process.env.GITHUB_TOKEN || null,',
  '    GH_ENTERPRISE_TOKEN: process.env.GH_ENTERPRISE_TOKEN || null,',
  '    GH_HOST: process.env.GH_HOST || null,',
  '    TICKET_ISSUE_TOKEN: process.env.TICKET_ISSUE_TOKEN || null,',
  '  },',
  "}) + '\\n');",
  "if (args[0] === 'repo' && args[1] === 'view') {",
  '  process.stdout.write(JSON.stringify({',
  '    owner: { login: cfg.codeOwner },',
  '    name: cfg.codeName,',
  "    defaultBranchRef: { name: 'main' },",
  '    url: cfg.codeUrl,',
  '  }));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'api' && args[1] === 'user') {",
  "  process.stdout.write('github-actions[bot]\\n');",
  '  process.exit(0);',
  '}',
  "if (args[0] === 'api' && args[1] === 'graphql') {",
  "  process.stdout.write('NONE\\n');",
  '  process.exit(0);',
  '}',
  "if (args[0] === 'api' && String(args[1]).includes('/collaborators/')) {",
  "  process.stdout.write('none\\n');",
  '  process.exit(0);',
  '}',
  "if (args[0] === 'issue' && args[1] === 'view') {",
  '  process.stdout.write(JSON.stringify(readState().issue));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'issue' && args[1] === 'list') {",
  '  process.stdout.write(JSON.stringify(readState().issues ?? []));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'issue' && args[1] === 'edit') {",
  '  const state = readState();',
  '  const addLabels = [];',
  '  const removeLabels = [];',
  '  for (let index = 0; index < args.length; index += 1) {',
  "    if (args[index] === '--add-label') addLabels.push(args[++index]);",
  "    if (args[index] === '--remove-label') removeLabels.push(args[++index]);",
  '  }',
  '  const remove = new Set(removeLabels.map((label) => String(label).toLowerCase()));',
  '  state.issue.labels = (state.issue.labels ?? []).filter(',
  '    (label) => !remove.has(String(label.name ?? label).toLowerCase()),',
  '  );',
  '  for (const label of addLabels) {',
  '    if (!state.issue.labels.some((entry) => String(entry.name ?? entry).toLowerCase() === label.toLowerCase())) {',
  '      state.issue.labels.push({ name: label });',
  '    }',
  '  }',
  '  writeState(state);',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'issue' && args[1] === 'comment') {",
  '  const state = readState();',
  "  const bodyAt = args.indexOf('--body');",
  "  const body = bodyAt >= 0 ? args[bodyAt + 1] : fs.readFileSync(0, 'utf8');",
  '  state.issue.comments = state.issue.comments ?? [];',
  '  state.issue.comments.push({',
  '    id: 1000 + state.issue.comments.length,',
  '    body,',
  "    author: { login: 'github-actions[bot]' },",
  "    authorAssociation: 'NONE',",
  '  });',
  '  writeState(state);',
  '  process.exit(0);',
  '}',
  "process.stderr.write('unexpected gh args: ' + args.join(' ') + '\\n');",
  'process.exit(1);',
].join('\n');

function writeExecutable(path, content) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function makeCrossRepoProject({
  storeRepo = 'acme/planning',
  codeUrl = 'https://github.com/acme/demo',
  issue,
  references = [],
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-feedback-cross-repo-'));
  cleanup.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(root, '_bmad/custom'), { recursive: true });
  writeExecutable(join(bin, 'uv'), FAKE_UV);
  writeExecutable(join(bin, 'gh'), FAKE_GH);
  writeFileSync(
    join(root, '_bmad/custom/ticketing-store-config.toml'),
    `[tickets]\nstore = "github"\nrepo = "${storeRepo}"\n`,
  );
  const policySource = readFileSync(join(REPO_ROOT, '_bmad/custom/gh-intake.toml'), 'utf8');
  writeFileSync(
    join(root, '_bmad/custom/gh-intake.toml'),
    policySource.replace('enabled = false', 'enabled = true'),
  );
  const cfgPath = join(root, 'fixture.json');
  const statePath = join(root, 'gh-state.json');
  const callsPath = join(root, 'gh-calls.jsonl');
  const code = new URL(codeUrl);
  const parts = code.pathname.split('/').filter(Boolean);
  writeFileSync(
    cfgPath,
    JSON.stringify({
      storeRepo,
      codeUrl,
      codeOwner: parts[0],
      codeName: parts[1],
    }),
  );
  writeFileSync(statePath, JSON.stringify({ issue, issues: references }));
  return {
    root,
    bin,
    cfgPath,
    statePath,
    callsPath,
    env: {
      PATH: [bin, process.env.PATH].join(delimiter),
      HOME: process.env.HOME,
      LANG: process.env.LANG,
      FAKE_FEEDBACK_CONFIG: cfgPath,
      FAKE_FEEDBACK_GH_STATE: statePath,
      FAKE_FEEDBACK_GH_CALLS: callsPath,
    },
  };
}

function ghCalls(project) {
  if (!existsSync(project.callsPath)) return [];
  return readFileSync(project.callsPath, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function crossRepoIssue(
  number = 70,
  overrides = {},
  { repo = 'acme/planning', host = 'github.com' } = {},
) {
  return feedbackIssue(number, {
    url: `https://${host}/${repo}/issues/${number}`,
    comments: [],
    ...overrides,
  });
}

function writeProposalFor({ issue, sourceRepo, remote = issue.url, policy = resolvedPolicy() }) {
  const sourceHash = proposalApi.computeFeedbackSourceHash(issue, issue.comments ?? [], {
    viewerLogin: 'github-actions[bot]',
    sourceRepo,
  });
  const built = proposalApi.buildFeedbackProposal({
    semantic: semantic(),
    issue,
    sourceHash,
    policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
    modelProfile: 'feedback',
    modelRole: 'feedback_analysis',
    sourceRepo,
    remote,
  });
  expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
  return built.proposal;
}

function projectPolicy(project) {
  return loadPolicy(join(project.root, '_bmad/custom/gh-intake.toml'), {
    projectRoot: project.root,
  }).policy;
}

describe('cross-repository external feedback source identity', () => {
  it('binds canonical source repository into envelopes, source hashes, proposals and markers', () => {
    const issue = crossRepoIssue(50);
    const policy = core.normalizeExternalFeedbackPolicy({ enabled: true }).policy;
    const envelope = core.buildUntrustedFeedbackEnvelope({
      issue,
      comments: [],
      policy,
      sourceRepo: 'acme/planning',
      metadata: {
        author_login: 'external-user',
        author_association: 'NONE',
        author_permission: 'none',
      },
      now: '2026-12-28T00:00:00Z',
    });
    expect(envelope.source_repo).toBe('acme/planning');
    expect(envelope.source).toMatchObject({
      repository: 'acme/planning',
      ref: 'acme/planning#50',
      remote: issue.url,
    });

    const planningHash = proposalApi.computeFeedbackSourceHash(issue, [], {
      sourceRepo: 'acme/planning',
    });
    const otherHash = proposalApi.computeFeedbackSourceHash(issue, [], {
      sourceRepo: 'acme/other',
    });
    expect(planningHash).toBe(envelope.content_sha256);
    expect(planningHash).not.toBe(otherHash);

    const proposal = writeProposalFor({ issue, sourceRepo: 'acme/planning' });
    expect(proposal).toMatchObject({
      issue: 50,
      source_repo: 'acme/planning',
      source_ref: 'acme/planning#50',
      remote: issue.url,
    });
    const parsed = proposalApi.parseFeedbackProposalMarkers(
      [
        {
          id: 1,
          body: proposalApi.renderFeedbackProposalComment(proposal),
          author: { login: 'github-actions[bot]' },
          authorAssociation: 'NONE',
        },
      ],
      { viewerLogin: 'github-actions[bot]' },
    );
    expect(parsed.entries[0]).toMatchObject({ valid: true });

    const marker = core.createFeedbackMarkerData({
      issue,
      templateId: 'bug',
      sourceRepo: 'acme/planning',
    });
    expect(marker).toMatchObject({
      issue: 50,
      source_repo: 'acme/planning',
      source_ref: 'acme/planning#50',
      remote: issue.url,
    });
    expect(
      core.feedbackMarkerSourceMatches(
        { version: 1, issue: 50, external: true, accepted: true },
        { issue, issueNumber: 50, issueRepo: 'acme/planning' },
      ),
    ).toBe(true);
    expect(
      core.feedbackMarkerSourceMatches(
        { version: 1, issue: 50, external: true, accepted: true },
        {
          issue: { ...issue, url: 'https://github.com/acme/other/issues/50' },
          issueNumber: 50,
          issueRepo: 'acme/planning',
        },
      ),
    ).toBe(false);
  });

  it('accepts legacy numeric markers only when the issue remote matches the configured issueRepo', () => {
    const marker = {
      id: 1,
      body: '<!-- bmad-gh-feedback:accept {"source_issue":120,"requested_type":"bug","actor":"maintainer"} -->',
      author: { login: 'github-actions[bot]' },
      authorAssociation: 'NONE',
    };
    const matching = acceptanceApi.parseFeedbackAcceptanceMarkers([marker], {
      policy: resolvedPolicy(),
      issueRepo: 'acme/planning',
      issue: { number: 120, url: 'https://github.com/acme/planning/issues/120' },
    });
    expect(matching.accepted).toHaveLength(1);
    expect(matching.accepted[0]).toMatchObject({ source_issue: 120 });

    const wrongRemote = acceptanceApi.parseFeedbackAcceptanceMarkers([marker], {
      policy: resolvedPolicy(),
      issueRepo: 'acme/planning',
      issue: { number: 120, url: 'https://github.com/acme/other/issues/120' },
    });
    expect(wrongRemote.accepted).toEqual([]);
    expect(wrongRemote.ignored).toEqual(
      expect.arrayContaining([expect.objectContaining({ reason: 'source_repo_mismatch' })]),
    );

    const withEmbeddedRemote = (remote) => ({
      ...marker,
      body:
        '<!-- bmad-gh-feedback:accept ' +
        JSON.stringify({
          source_issue: 120,
          remote,
          requested_type: 'bug',
          actor: 'maintainer',
        }) +
        ' -->',
    });
    const matchingEmbeddedRemote = acceptanceApi.parseFeedbackAcceptanceMarkers(
      [withEmbeddedRemote('https://github.com/acme/planning/issues/120')],
      {
        policy: resolvedPolicy(),
        issueRepo: 'acme/planning',
        issue: { number: 120, url: 'https://github.com/acme/planning/issues/120' },
      },
    );
    expect(matchingEmbeddedRemote.accepted).toHaveLength(1);
    const wrongEmbeddedRemote = acceptanceApi.parseFeedbackAcceptanceMarkers(
      [withEmbeddedRemote('https://github.com/acme/other/issues/120')],
      {
        policy: resolvedPolicy(),
        issueRepo: 'acme/planning',
        issue: { number: 120, url: 'https://github.com/acme/planning/issues/120' },
      },
    );
    expect(wrongEmbeddedRemote.accepted).toEqual([]);
    expect(wrongEmbeddedRemote.ignored).toEqual(
      expect.arrayContaining([expect.objectContaining({ reason: 'source_repo_mismatch' })]),
    );

    const legacyFeedback = { version: 1, issue: 70, external: true, accepted: true };
    const matchingFeedbackContext = {
      issue: crossRepoIssue(70),
      issueNumber: 70,
      issueRepo: 'acme/planning',
    };
    expect(
      core.feedbackMarkerSourceMatches(
        { ...legacyFeedback, remote: 'https://github.com/acme/planning/issues/70' },
        matchingFeedbackContext,
      ),
    ).toBe(true);
    expect(
      core.feedbackMarkerSourceMatches(
        { ...legacyFeedback, remote: 'https://github.com/acme/other/issues/70' },
        matchingFeedbackContext,
      ),
    ).toBe(false);
    expect(
      core.feedbackMarkerSourceMatches(
        {
          ...legacyFeedback,
          source_repo: 'acme/planning',
          source_ref: 'acme/planning#99',
        },
        matchingFeedbackContext,
      ),
    ).toBe(false);
    expect(
      core.feedbackMarkerSourceMatches(
        {
          source_repo: 'acme/planning',
          remote: 'https://github.com/acme/planning/issues/71',
          external: true,
          accepted: true,
        },
        matchingFeedbackContext,
      ),
    ).toBe(false);
    expect(
      core.feedbackMarkerSourceMatches(
        {
          ...legacyFeedback,
          issue: '070',
          source_repo: 'acme/planning',
          source_ref: 'acme/planning#70',
          remote: 'https://github.com/acme/planning/issues/71',
        },
        matchingFeedbackContext,
      ),
    ).toBe(false);
    expect(
      core.feedbackMarkerSourceMatches(
        {
          ...legacyFeedback,
          source_repo: 'invalid/repo/extra',
          source_ref: 'acme/planning#70',
        },
        matchingFeedbackContext,
      ),
    ).toBe(false);

    const qualifiedMismatch = acceptanceApi.parseFeedbackAcceptanceMarkers(
      [
        {
          ...marker,
          body:
            '<!-- bmad-gh-feedback:accept ' +
            JSON.stringify({
              source_repo: 'acme/other',
              source_ref: 'acme/other#120',
              source_issue: 120,
              requested_type: 'bug',
              actor: 'maintainer',
            }) +
            ' -->',
        },
      ],
      {
        policy: resolvedPolicy(),
        issueRepo: 'acme/planning',
        issue: { number: 120, url: 'https://github.com/acme/planning/issues/120' },
      },
    );
    expect(qualifiedMismatch.accepted).toEqual([]);
    expect(qualifiedMismatch.ignored).toEqual(
      expect.arrayContaining([expect.objectContaining({ reason: 'source_repo_mismatch' })]),
    );

    const acceptanceMarkerWith = (data) => ({
      ...marker,
      body: `<!-- bmad-gh-feedback:accept ${JSON.stringify(data)} -->`,
    });
    for (const conflicting of [
      {
        source_repo: 'acme/other',
        source_ref: 'acme/planning#120',
        source_issue: 120,
        requested_type: 'bug',
        actor: 'maintainer',
      },
      {
        source_repo: 'acme/planning',
        source_ref: 'acme/planning#99',
        source_issue: 120,
        requested_type: 'bug',
        actor: 'maintainer',
      },
    ]) {
      const parsedConflicting = acceptanceApi.parseFeedbackAcceptanceMarkers(
        [acceptanceMarkerWith(conflicting)],
        {
          policy: resolvedPolicy(),
          issueRepo: 'acme/planning',
          issue: { number: 120, url: 'https://github.com/acme/planning/issues/120' },
        },
      );
      expect(parsedConflicting.accepted).toEqual([]);
      expect(parsedConflicting.ignored).toEqual(
        expect.arrayContaining([expect.objectContaining({ reason: 'source_repo_mismatch' })]),
      );
    }
  });
});

describe('isolated analysis and cross-repository proposal binding', () => {
  it('rejects issue and bridge credentials even when configured as the analysis api key env', () => {
    for (const name of [
      'TICKET_ISSUE_TOKEN',
      'TICKET_BRIDGE_TOKEN',
      'GH_ENTERPRISE_TOKEN',
      'AUTOPILOT_GITHUB_TOKEN',
      'GH_PAT',
      'GITHUB_PAT',
      'AWS_SECRET_ACCESS_KEY',
      'OPENSSH_PRIVATE_KEY',
    ]) {
      const result = analysisApi.validateIsolatedAnalysisEnvironment({
        env: { [name]: 'sentinel-value' },
        apiKeyEnv: name,
      });
      expect(result, name).toMatchObject({ ok: false, reason: 'isolation_failed' });
      expect(result.violations, name).toContain(name);
    }
  });

  it('carries source repository metadata through analysis input into the deterministic proposal', async () => {
    const request = analysisInput();
    request.source_repo = 'acme/planning';
    request.remote = 'https://github.com/acme/planning/issues/50';
    request.envelope = core.buildUntrustedFeedbackEnvelope({
      issue: crossRepoIssue(50),
      comments: [],
      policy: core.normalizeExternalFeedbackPolicy({ enabled: true }).policy,
      sourceRepo: 'acme/planning',
      metadata: {
        author_login: 'external-user',
        author_association: 'NONE',
        author_permission: 'none',
      },
      now: '2026-12-28T00:00:00Z',
    });
    request.source_hash = proposalApi.computeFeedbackSourceHash(crossRepoIssue(50), [], {
      sourceRepo: 'acme/planning',
    });
    request.envelope.content_sha256 = request.source_hash;
    const result = await analysisApi.analyzeFeedbackRequest(request, {
      env: { EXTERNAL_FEEDBACK_API_KEY: 'feedback-test-key' },
      model: async () => JSON.stringify(semantic()),
      now: '2026-12-28T00:00:00Z',
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.proposal).toMatchObject({
      source_repo: 'acme/planning',
      source_ref: 'acme/planning#50',
      remote: 'https://github.com/acme/planning/issues/50',
    });
  });
});

describe('cross-repository CLI token and repository routing', () => {
  it('routes collect issue calls to issueRepo with TICKET_ISSUE_TOKEN and records canonical source metadata', async () => {
    const issue = crossRepoIssue(70);
    delete issue.authorAssociation;
    delete issue.authorPermission;
    const codeToken = 'code-token-sentinel';
    const issueToken = 'issue-token-sentinel';
    const bridgeToken = 'bridge-token-sentinel';
    const deployToken = 'deploy-token-sentinel';
    const modelToken = 'collect-model-sentinel';
    const githubToken = 'github-token-sentinel';
    const enterpriseToken = 'enterprise-token-sentinel';
    const autopilotToken = 'autopilot-token-sentinel';
    const ghPatToken = 'gh-pat-secret-value';
    const awsSecretToken = 'aws-secret-key-value';
    const privateKeyToken = 'ssh-private-key-value';
    const credentialLike = `ghp_${'a'.repeat(30)}`;
    const project = makeCrossRepoProject({
      issue,
      references: [
        {
          number: 999,
          title:
            'Other issue leaking ' +
            [issueToken, ghPatToken, awsSecretToken, privateKeyToken, credentialLike].join(' '),
        },
      ],
    });
    const backlogDir = join(project.root, '_bmad-output/backlog');
    mkdirSync(backlogDir, { recursive: true });
    writeFileSync(
      join(backlogDir, 'story-leak.md'),
      [
        '---',
        'id: 1',
        'type: story',
        'title: "Ticket leaking ' +
          [issueToken, ghPatToken, awsSecretToken, privateKeyToken].join(' ') +
          '"',
        `covers: ["${issueToken}", "${awsSecretToken}"]`,
        `remote: "https://github.com/acme/planning/issues/1?token=${privateKeyToken}"`,
        '---',
        '',
        '# Ticket',
        '',
      ].join('\n'),
    );
    const inputDir = join(project.root, 'input');
    const env = {
      ...project.env,
      GH_TOKEN: codeToken,
      GITHUB_TOKEN: githubToken,
      GH_ENTERPRISE_TOKEN: enterpriseToken,
      AUTOPILOT_GITHUB_TOKEN: autopilotToken,
      TICKET_ISSUE_TOKEN: issueToken,
      TICKET_BRIDGE_TOKEN: bridgeToken,
      TICKET_SYNC_DEPLOY_KEY: deployToken,
      GH_PAT: ghPatToken,
      AWS_SECRET_ACCESS_KEY: awsSecretToken,
      OPENSSH_PRIVATE_KEY: privateKeyToken,
      EXTERNAL_FEEDBACK_API_KEY: modelToken,
      GH_HOST: 'wrong-host.example',
      GH_REPO: 'wrong/repo',
    };
    const result = await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '70',
        '--output-dir',
        inputDir,
        '--now',
        '2026-12-28T00:00:00Z',
      ],
      { cwd: project.root, env, encoding: 'utf-8' },
    );
    const manifest = JSON.parse(readFileSync(join(inputDir, 'manifest.json'), 'utf8'));
    expect(manifest.source_repo).toBe('acme/planning');
    expect(manifest.requests).toEqual([{ issue: 70, file: 'issues/70.json' }]);
    const request = JSON.parse(readFileSync(join(inputDir, 'issues/70.json'), 'utf8'));
    expect(request).toMatchObject({
      issue: 70,
      source_repo: 'acme/planning',
      source_ref: 'acme/planning#70',
      remote: issue.url,
    });
    expect(request.envelope).toMatchObject({
      source_repo: 'acme/planning',
      source: {
        repository: 'acme/planning',
        ref: 'acme/planning#70',
        remote: issue.url,
      },
    });
    expect(request.references.issues).toEqual([
      expect.objectContaining({
        number: 999,
        title: expect.stringContaining('[REDACTED]'),
      }),
    ]);
    expect(JSON.stringify(request.references)).not.toContain(issueToken);
    expect(JSON.stringify(request.references)).not.toContain(credentialLike);
    expect(request.references.tickets).toEqual([
      expect.objectContaining({
        title: expect.stringContaining('[REDACTED]'),
        covers: expect.arrayContaining([expect.stringContaining('[REDACTED]')]),
        remote: expect.stringContaining('[REDACTED]'),
      }),
    ]);
    for (const secret of [ghPatToken, awsSecretToken, privateKeyToken]) {
      expect(JSON.stringify(request.references)).not.toContain(secret);
    }
    const calls = ghCalls(project);
    expect(calls.some((call) => call.args[0] === 'api' && call.args[1] === 'user')).toBe(true);
    expect(calls.some((call) => call.args[0] === 'api' && call.args[1] === 'graphql')).toBe(true);
    expect(
      calls.some(
        (call) => call.args[0] === 'api' && String(call.args[1]).includes('/collaborators/'),
      ),
    ).toBe(true);
    const issueCalls = calls.filter((call) => call.args[0] === 'issue' || call.args[0] === 'api');
    expect(issueCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      if (call.args[0] === 'issue') {
        expect(call.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));
      }
      expect(call.env.GH_TOKEN).toBe(issueToken);
      expect(call.env.GITHUB_TOKEN).toBeNull();
      expect(call.env.GH_ENTERPRISE_TOKEN).toBeNull();
      expect(call.env.GH_HOST).toBeNull();
    }
    const artifact = readFileSync(join(inputDir, 'issues/70.json'), 'utf8');
    const outputs = [
      result.stdout,
      result.stderr,
      readFileSync(join(inputDir, 'manifest.json'), 'utf8'),
      artifact,
    ].join('\n');
    for (const sentinel of [
      codeToken,
      githubToken,
      issueToken,
      bridgeToken,
      deployToken,
      modelToken,
      enterpriseToken,
      autopilotToken,
      ghPatToken,
      awsSecretToken,
      privateKeyToken,
    ]) {
      expect(outputs).not.toContain(sentinel);
    }
  });

  it('rejects a stale plan report whose repository identity no longer matches the current config', async () => {
    const issue = crossRepoIssue(76);
    const project = makeCrossRepoProject({ issue });
    const loaded = loadPolicy(join(project.root, '_bmad/custom/gh-intake.toml'), {
      projectRoot: project.root,
    });
    const planPath = join(project.root, 'plan-report.json');
    const outputDir = join(project.root, 'input-stale-plan');
    writeFileSync(
      planPath,
      JSON.stringify({
        mode: 'auto',
        policy_hash: loaded.hash,
        issue_repo: 'acme/other',
        code_repo: 'acme/demo',
        repository_boundary: {
          issue_repo: 'acme/other',
          code_repo: 'acme/demo',
          matched: true,
        },
        external_feedback: {
          source_repo: 'acme/other',
          analysis_candidates: [76],
        },
      }),
    );
    const run = async () => {
      try {
        const result = await execFileAsync(
          'node',
          [
            PIPELINE_PATH,
            'collect',
            '--policy',
            '_bmad/custom/gh-intake.toml',
            '--project-root',
            project.root,
            '--plan-report',
            planPath,
            '--output-dir',
            outputDir,
          ],
          { cwd: project.root, env: project.env, encoding: 'utf-8' },
        );
        return { code: 0, ...result };
      } catch (error) {
        return {
          code: typeof error.code === 'number' ? error.code : 1,
          stdout: error.stdout,
          stderr: error.stderr,
        };
      }
    };
    const mismatched = await run();
    expect(mismatched.code).toBeGreaterThan(0);
    expect(String(mismatched.stderr)).toContain('plan report');
    expect(String(mismatched.stderr)).toContain('does not match');
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);

    writeFileSync(
      planPath,
      JSON.stringify({
        mode: 'auto',
        policy_hash: loaded.hash,
        external_feedback: { analysis_candidates: [76] },
      }),
    );
    const missing = await run();
    expect(missing.code).toBeGreaterThan(0);
    expect(String(missing.stderr)).toContain('plan report');
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);

    writeFileSync(
      planPath,
      JSON.stringify({
        mode: 'auto',
        policy_hash: loaded.hash,
        issue_repo: 'acme/planning',
        external_feedback: {
          source_repo: 'acme/planning',
          analysis_candidates: [76],
        },
      }),
    );
    const missingCodeRepo = await run();
    expect(missingCodeRepo.code).toBeGreaterThan(0);
    expect(String(missingCodeRepo.stderr)).toContain('plan report');
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);

    writeFileSync(
      planPath,
      JSON.stringify({
        mode: 'auto',
        policy_hash: loaded.hash,
        issue_repo: 'acme/planning',
        code_repo: 'acme/other',
        repository_boundary: {
          issue_repo: 'acme/planning',
          code_repo: 'acme/other',
          matched: true,
        },
        external_feedback: {
          source_repo: 'acme/planning',
          analysis_candidates: [76],
        },
      }),
    );
    const wrongCodeRepo = await run();
    expect(wrongCodeRepo.code).toBeGreaterThan(0);
    expect(String(wrongCodeRepo.stderr)).toContain('does not match');
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);

    writeFileSync(
      planPath,
      JSON.stringify({
        mode: 'auto',
        policy_hash: loaded.hash,
        issue_repo: 'acme/planning',
        code_repo: 'acme/demo',
        repository_boundary: {
          issue_repo: 'acme/planning',
          code_repo: 'acme/demo',
          matched: false,
        },
        external_feedback: {
          source_repo: 'acme/planning',
          analysis_candidates: [76],
        },
      }),
    );
    const unmatchedBoundary = await run();
    expect(unmatchedBoundary.code).toBeGreaterThan(0);
    expect(String(unmatchedBoundary.stderr)).toContain('not matched');
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);
  });

  it('fails closed in GitHub Actions when cross-repo TICKET_ISSUE_TOKEN is missing', async () => {
    const project = makeCrossRepoProject({ issue: crossRepoIssue(71) });
    const inputDir = join(project.root, 'input-missing-token');
    const codeToken = 'code-token-sentinel';
    const result = await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '71',
        '--output-dir',
        inputDir,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GH_TOKEN: codeToken,
          TICKET_ISSUE_TOKEN: '',
        },
        encoding: 'utf-8',
      },
    ).catch((error) => error);
    expect(result.code).toBeGreaterThan(0);
    expect(String(result.stderr)).not.toContain(codeToken);
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);
  });

  it('maps cross-repo GHE issue calls to GH_ENTERPRISE_TOKEN and GH_HOST', async () => {
    const issue = crossRepoIssue(72, {}, { repo: 'acme/planning', host: 'ghe.example' });
    const project = makeCrossRepoProject({
      storeRepo: 'ghe.example/acme/planning',
      codeUrl: 'https://ghe.example/acme/demo',
      issue,
    });
    const inputDir = join(project.root, 'input-ghe');
    const codeToken = 'code-token-sentinel';
    const issueToken = 'issue-token-sentinel';
    await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '72',
        '--output-dir',
        inputDir,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GITHUB_SERVER_URL: 'https://ghe.example',
          GH_TOKEN: codeToken,
          TICKET_ISSUE_TOKEN: issueToken,
        },
        encoding: 'utf-8',
      },
    );
    const issueCalls = ghCalls(project).filter((call) => call.args[0] === 'issue');
    expect(issueCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      expect(call.args).toEqual(expect.arrayContaining(['-R', 'ghe.example/acme/planning']));
      expect(call.env.GH_HOST).toBe('ghe.example');
      expect(call.env.GH_ENTERPRISE_TOKEN).toBe(issueToken);
      expect(call.env.GH_TOKEN).not.toBe(codeToken);
    }
  });

  it('rejects a writeback proposal bound to a different source repository without writes', async () => {
    const issue = crossRepoIssue(73, { labels: [{ name: 'feedback:new' }] });
    const project = makeCrossRepoProject({ issue });
    const proposal = writeProposalFor({ issue, sourceRepo: 'acme/other' });
    const result = await pipelineApi.writebackFeedbackProposal({
      artifact: proposal,
      policy: resolvedPolicy(),
      github: {
        issue: async () => ({ ...issue, comments: [] }),
        comments: async () => [],
        viewerLogin: () => 'github-actions[bot]',
        editIssue: async () => {
          throw new Error('must not write labels');
        },
        comment: async () => {
          throw new Error('must not write comments');
        },
      },
      projectRoot: project.root,
      sourceRepo: 'acme/planning',
      mode: 'auto',
      dryRun: false,
      now: '2026-12-28T00:00:00Z',
    });
    expect(result).toMatchObject({
      ok: false,
      status: 'skipped',
      reason: 'source_repo_mismatch',
      applied: false,
    });
  });

  it('rejects writeback when the fresh issue or legacy proposal remote points to another repository', async () => {
    const issue = crossRepoIssue(75, { labels: [{ name: 'feedback:new' }], comments: [] });
    const project = makeCrossRepoProject({ issue });
    const policy = projectPolicy(project);
    const proposal = writeProposalFor({ issue, sourceRepo: 'acme/planning', policy });
    const writes = [];
    const adapter = (freshIssue, _artifact = proposal) => ({
      repository: () => 'acme/planning',
      issue: async () => freshIssue,
      comments: async () => [],
      viewerLogin: () => 'github-actions[bot]',
      editIssue: async (...args) => writes.push(['edit', ...args]),
      comment: async (...args) => writes.push(['comment', ...args]),
    });
    const wrongFresh = await pipelineApi.writebackFeedbackProposal({
      artifact: proposal,
      policy,
      github: adapter({
        ...issue,
        url: 'https://github.com/acme/other/issues/75',
        comments: [],
      }),
      projectRoot: project.root,
      sourceRepo: 'acme/planning',
      mode: 'auto',
      dryRun: false,
      now: '2026-12-28T00:00:00Z',
    });
    expect(wrongFresh).toMatchObject({
      ok: false,
      status: 'skipped',
      reason: 'source_repo_mismatch',
      applied: false,
    });
    expect(writes).toEqual([]);

    const legacy = proposalApi.buildFeedbackProposal({
      semantic: semantic(),
      issue: issue.number,
      sourceHash: proposalApi.computeFeedbackSourceHash(issue, []),
      policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
      remote: 'https://github.com/acme/other/issues/75',
    });
    expect(legacy.ok, JSON.stringify(legacy.errors ?? legacy.error)).toBe(true);
    const wrongLegacyRemote = await pipelineApi.writebackFeedbackProposal({
      artifact: legacy.proposal,
      policy,
      github: adapter({ ...issue, comments: [] }),
      projectRoot: project.root,
      sourceRepo: 'acme/planning',
      mode: 'auto',
      dryRun: false,
      now: '2026-12-28T00:00:00Z',
    });
    expect(wrongLegacyRemote).toMatchObject({
      ok: false,
      status: 'skipped',
      reason: 'source_repo_mismatch',
      applied: false,
    });
    expect(writes).toEqual([]);
  });

  it('writes cross-repo proposals only through issueRepo using TICKET_ISSUE_TOKEN', async () => {
    const issue = crossRepoIssue(74, { labels: [{ name: 'feedback:new' }], comments: [] });
    const project = makeCrossRepoProject({ issue });
    const proposal = writeProposalFor({
      issue,
      sourceRepo: 'acme/planning',
      policy: projectPolicy(project),
    });
    const proposalPath = join(project.root, 'proposal.json');
    const outputPath = join(project.root, 'writeback.json');
    writeFileSync(proposalPath, JSON.stringify(proposal));
    const codeToken = 'code-token-sentinel';
    const issueToken = 'issue-token-sentinel';
    await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'writeback',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--proposal',
        proposalPath,
        '--output',
        outputPath,
        '--now',
        '2026-12-28T00:00:00Z',
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GH_TOKEN: codeToken,
          TICKET_ISSUE_TOKEN: issueToken,
        },
        encoding: 'utf-8',
      },
    );
    const report = JSON.parse(readFileSync(outputPath, 'utf8'));
    expect(report).toMatchObject({
      ok: true,
      status: 'applied',
      applied: true,
      source_repo: 'acme/planning',
    });
    const writeCalls = ghCalls(project).filter(
      (call) => call.args[0] === 'issue' && ['edit', 'comment'].includes(call.args[1]),
    );
    expect(writeCalls.length).toBeGreaterThan(0);
    for (const call of writeCalls) {
      expect(call.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));
      expect(call.env.GH_TOKEN).toBe(issueToken);
      expect(call.env.GH_TOKEN).not.toBe(codeToken);
    }
  });
});

describe('cross-repository explicit acceptance and Story Init dedupe', () => {
  it('persists an accepted issueRepo epic child through real tickets.py status/trace for Story Init dedupe', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-feedback-accept-cross-repo-'));
    cleanup.push(root);
    mkdirSync(join(root, '_bmad/custom'), { recursive: true });
    writeFileSync(
      join(root, '_bmad/config.toml'),
      '[core]\nproject_name = "demo"\noutput_folder = "{project-root}/_bmad-output"\n',
    );
    writeFileSync(
      join(root, '_bmad/custom/ticketing-store-config.toml'),
      '[tickets]\nstore = "github"\nrepo = "acme/planning"\n',
    );
    const outputFolder = join(root, '_bmad-output');
    const backlog = join(outputFolder, 'backlog');
    mkdirSync(backlog, { recursive: true });
    writeFileSync(join(backlog, 'tickets.toml'), '');
    const initiative = join(outputFolder, 'initiative-demo');
    const epic = join(initiative, 'tickets/epic-demo');
    mkdirSync(join(epic, 'tickets'), { recursive: true });
    writeFileSync(
      join(initiative, 'initiative-demo.md'),
      '---\ntype: initiative\ntitle: "演示 Initiative"\n---\n# 演示 Initiative\n',
    );
    writeFileSync(
      join(initiative, 'tickets/tickets.toml'),
      '[[epic]]\nid = 8\nslug = "epic-demo"\ntitle = "演示 Epic"\ncovers = ["CAP-8", "E09-REQ-15"]\n',
    );
    writeFileSync(
      join(epic, 'epic-demo.md'),
      [
        '---',
        'type: epic',
        'tracker_id: "44"',
        'remote: "https://github.com/acme/planning/issues/44"',
        'title: "演示 Epic"',
        'parent: initiative-demo',
        'covers: ["CAP-8", "E09-REQ-15"]',
        '---',
        '# 演示 Epic',
        '',
        '## Requirements',
        '',
        '- **E09-REQ-15 — 归属：** 跨仓外部反馈。',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(epic, 'tickets/tickets.toml'),
      [
        '[[entry]]',
        'id = 1',
        'type = "story"',
        'title = "前置工单"',
        'covers = ["E09-REQ-15"]',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(epic, 'tickets/story-prerequisite.md'),
      [
        '---',
        'id: 1',
        'type: story',
        'title: "前置工单"',
        'parent: epic-demo',
        'covers: ["E09-REQ-15"]',
        'refined: true',
        'tracker_id: "999"',
        'remote: "https://github.com/acme/planning/issues/999"',
        'tracker_status: done',
        '---',
        '',
        '# 前置工单',
        '',
      ].join('\n'),
    );
    const issue = crossRepoIssue(140, {
      labels: [{ name: 'feedback:proposed' }, { name: 'human-note' }],
      assignees: [{ login: 'maintainer' }],
      comments: [],
    });
    const policy = resolvedPolicy();
    const sourceHash = proposalApi.computeFeedbackSourceHash(issue, [], {
      viewerLogin: 'github-actions[bot]',
      sourceRepo: 'acme/planning',
    });
    const built = proposalApi.buildFeedbackProposal({
      semantic: semantic({
        hitl: false,
        risk: { level: 'medium', reason: '中等风险。' },
        dependencies: [{ kind: 'issue', ref: '#999', reason: '依赖前置修复。' }],
        target: {
          kind: 'epic',
          ref: 'epic-demo',
          covers: ['E09-REQ-15'],
          reason: '属于既有 Epic。',
        },
      }),
      issue,
      sourceHash,
      policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
      sourceRepo: 'acme/planning',
      remote: issue.url,
    });
    expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
    issue.comments = [
      {
        id: 1401,
        body: proposalApi.renderFeedbackProposalComment(built.proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
        createdAt: '2026-12-28T00:00:01Z',
      },
      {
        id: 1402,
        body: '/bmad accept-feedback bug',
        author: { login: 'maintainer' },
        authorAssociation: 'OWNER',
        createdAt: '2026-12-28T00:00:02Z',
      },
    ];
    const runTickets = (args, input, envOverrides = {}) =>
      JSON.parse(
        execFileSync('uv', ['run', TICKETS_PY, '--project-root', root, ...args], {
          input,
          encoding: 'utf8',
          env: { ...process.env, UV_CACHE_DIR: '/tmp/uv-cache', ...envOverrides },
        }),
      );
    const bmad = {
      outputFolder: () => outputFolder,
      status: (container) => runTickets(['status', container]),
      next: () => runTickets(['next', '--synced', epic]),
      add: (container, item, options = {}) =>
        runTickets(
          ['add', container],
          JSON.stringify(item),
          options.admittedIssue
            ? { BMAD_GH_ADMITTED_ISSUE: JSON.stringify(options.admittedIssue) }
            : {},
        ),
      mirror: (container, items) => runTickets(['mirror', container], JSON.stringify(items)),
    };
    const githubCalls = [];
    const github = {
      listIssues: () => [
        issue,
        {
          number: 999,
          title: '前置工单',
          body: '前置',
          state: 'OPEN',
          url: 'https://github.com/acme/planning/issues/999',
        },
      ],
      viewerLogin: () => 'github-actions[bot]',
      issueAuthorAssociation: () => 'NONE',
      issueAuthorPermission: () => 'none',
      editIssue: (number, changes) => githubCalls.push(['editIssue', number, changes]),
      comment: (number, body) => githubCalls.push(['comment', number, body]),
    };
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      backlogPath: backlog,
      issue,
      comments: issue.comments,
      issueRepo: 'acme/planning',
      sourceRepo: 'acme/planning',
      policy,
      bmad,
      github,
      requestedType: 'bug',
      commandCommentId: 1402,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      status: 'accepted',
      audit: {
        source_repo: 'acme/planning',
        source_ref: 'acme/planning#140',
        remote: issue.url,
        parent: '44',
        blocked_by: ['999'],
        milestone: '演示 Initiative',
      },
      ticket: { refined: true },
    });
    const status = runTickets(['status', epic]);
    const accepted = status.tickets.find((ticket) => String(ticket.tracker_id) === '140');
    expect(accepted).toMatchObject({
      type: 'bug',
      tracker_id: '140',
      tracker_status: 'backlog',
      assignee: 'maintainer',
      refined: true,
      hitl: false,
      risk: 'medium',
      covers: ['E09-REQ-15'],
    });
    expect(accepted.after).toEqual(expect.arrayContaining([1]));
    expect(status.tickets.filter((ticket) => String(ticket.tracker_id) === '140')).toHaveLength(1);
    const trace = runTickets(['trace', epic]);
    expect(trace.clean, JSON.stringify(trace)).toBe(true);
    const leaf = readFileSync(join(epic, 'tickets', result.ticket.file), 'utf8');
    expect(leaf).toContain('feedback_accepted: true');
    expect(leaf).toContain('feedback_source_repo: "acme/planning"');
    expect(leaf).toContain('tracker_id: "140"');
    expect(leaf).toContain('remote: "https://github.com/acme/planning/issues/140"');
    expect(leaf).toContain('bmad-gh-feedback:accept');
    const editCall = githubCalls.find(([kind]) => kind === 'editIssue');
    expect(editCall?.[2]).toMatchObject({
      parent: 44,
      milestone: '演示 Initiative',
      addBlockedBy: [999],
    });
    const auditComment = githubCalls.find(([kind]) => kind === 'comment')?.[2];
    expect(auditComment).toContain('"source_repo":"acme/planning"');
    expect(auditComment).toContain('"source_ref":"acme/planning#140"');
    expect(auditComment).toContain('"remote":"https://github.com/acme/planning/issues/140"');
    const storyInit = readFileSync(join(REPO_ROOT, 'skills/bmad-gh-story-init/SKILL.md'), 'utf8');
    expect(storyInit).toContain('feedback_accepted: true');
    expect(storyInit).toContain('bmad-gh-feedback:accept');
    expect(storyInit).toContain('tracker_id');
    expect(storyInit).toContain('remote');
  });
});

describe('cross-repository feedback workflow contract', () => {
  it('enables cross-repo feedback collection while isolating analyze and scoping collect/writeback tokens', () => {
    const template = readFileSync(WORKFLOW_PATH, 'utf8');
    const installed = readFileSync(INSTALLED_WORKFLOW_PATH, 'utf8');
    expect(installed).toBe(template);
    const collectStart = template.indexOf('  feedback-collect:');
    const analyzeStart = template.indexOf('  feedback-analyze:');
    const writebackStart = template.indexOf('  feedback-writeback:');
    expect(collectStart).toBeGreaterThan(0);
    expect(analyzeStart).toBeGreaterThan(collectStart);
    expect(writebackStart).toBeGreaterThan(analyzeStart);
    const collect = template.slice(collectStart, analyzeStart);
    const analyze = template.slice(analyzeStart, writebackStart);
    const writeback = template.slice(writebackStart);

    const planBlock = template.slice(
      template.indexOf('FEEDBACK_ANALYSIS='),
      template.indexOf('echo "mode=$MODE"'),
    );
    expect(planBlock).not.toContain('[ "$SAME_REPO" = "true" ]');
    expect(collect).toContain(`GH_TOKEN: ${ghExpression('github.token')}`);
    expect(collect).toContain(`TICKET_ISSUE_TOKEN: ${ghExpression('secrets.TICKET_ISSUE_TOKEN')}`);
    expect(collect).toContain('astral-sh/setup-uv');
    expect(collect).not.toContain('secrets.EXTERNAL_FEEDBACK_API_KEY');
    expect(collect).toContain('issues: read');
    expect(analyze).toContain('permissions: {}');
    expect(analyze).not.toContain('actions/checkout');
    expect(analyze).not.toContain('GH_TOKEN');
    expect(analyze).not.toContain('GITHUB_TOKEN');
    expect(analyze).not.toContain('GH_ENTERPRISE_TOKEN');
    expect(analyze).not.toContain('AUTOPILOT_GITHUB_TOKEN');
    expect(analyze).not.toContain('github.token');
    expect(analyze).not.toContain('TICKET_ISSUE_TOKEN');
    expect(analyze).not.toContain('TICKET_BRIDGE_TOKEN');
    expect(analyze).not.toContain('TICKET_SYNC_DEPLOY_KEY');
    expect(analyze).not.toContain('secrets.DEEPSEEK_API_KEY');
    expect(analyze).toContain('EXTERNAL_FEEDBACK_API_KEY');
    expect(writeback).toContain('contents: read');
    expect(writeback).toContain('issues: write');
    expect(writeback).toContain('astral-sh/setup-uv');
    expect(writeback).toContain(
      `TICKET_ISSUE_TOKEN: ${ghExpression('secrets.TICKET_ISSUE_TOKEN')}`,
    );
    expect(writeback).not.toContain('contents: write');
    expect(writeback).not.toContain('EXTERNAL_FEEDBACK_API_KEY');
  });
});

describe('cross-repository feedback fail-closed regressions', () => {
  it('skips an issue whose remote points at a different repository', async () => {
    const issue = crossRepoIssue(78, {
      url: 'https://github.com/acme/other/issues/78',
    });
    const project = makeCrossRepoProject({ issue });
    const inputDir = join(project.root, 'input-wrong-remote');
    const result = await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '78',
        '--output-dir',
        inputDir,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GH_TOKEN: 'code-token-sentinel',
          TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
        },
        encoding: 'utf-8',
      },
    );
    const manifest = JSON.parse(readFileSync(join(inputDir, 'manifest.json'), 'utf8'));
    expect(manifest.requests).toEqual([]);
    expect(manifest.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ issue: 78, reason: 'source_repo_mismatch' }),
      ]),
    );
    expect(result.stdout).not.toContain('code-token-sentinel');
  });

  it('fails closed when the configured ticket store cannot be read', async () => {
    const project = makeCrossRepoProject({ issue: crossRepoIssue(79) });
    writeExecutable(
      join(project.bin, 'uv'),
      "#!/usr/bin/env node\nprocess.stderr.write('uv unavailable\\n');\nprocess.exit(1);\n",
    );
    const inputDir = join(project.root, 'input-store-error');
    const result = await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '79',
        '--output-dir',
        inputDir,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GH_TOKEN: 'code-token-sentinel',
          TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
        },
        encoding: 'utf-8',
      },
    ).catch((error) => error);
    expect(result.code).toBeGreaterThan(0);
    expect(String(result.stderr)).toContain('ticket store');
    expect(ghCalls(project).filter((call) => call.args[0] === 'issue')).toEqual([]);
  });

  it('keeps an explicit github.com issueRepo off a GHE code host', async () => {
    const issue = crossRepoIssue(80, {
      url: 'https://github.com/acme/planning/issues/80',
    });
    const project = makeCrossRepoProject({
      storeRepo: 'github.com/acme/planning',
      codeUrl: 'https://ghe.example/acme/demo',
      issue,
    });
    const inputDir = join(project.root, 'input-explicit-github');
    await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '80',
        '--output-dir',
        inputDir,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GITHUB_SERVER_URL: 'https://ghe.example',
          GH_TOKEN: 'code-token-sentinel',
          TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
        },
        encoding: 'utf-8',
      },
    );
    const issueCalls = ghCalls(project).filter((call) => call.args[0] === 'issue');
    expect(issueCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      expect(call.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));
      expect(call.env.GH_HOST).toBeNull();
      expect(call.env.GH_ENTERPRISE_TOKEN).toBeNull();
      expect(call.env.GH_TOKEN).toBe('issue-token-sentinel');
    }
  });

  it('writes a legacy source-less proposal while retaining the qualified source repository in the result', async () => {
    const issue = crossRepoIssue(81, {
      labels: [{ name: 'feedback:new' }],
      comments: [],
    });
    const policy = resolvedPolicy();
    const legacy = proposalApi.buildFeedbackProposal({
      semantic: semantic(),
      issue: issue.number,
      sourceHash: proposalApi.computeFeedbackSourceHash(issue, []),
      policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
    });
    expect(legacy.ok, JSON.stringify(legacy.errors ?? legacy.error)).toBe(true);
    expect(legacy.proposal.source_repo).toBeUndefined();
    const calls = [];
    const github = {
      repository: () => 'acme/planning',
      issue: async () => ({ ...issue, source_repo: 'acme/planning', comments: [] }),
      comments: async () => [],
      viewerLogin: () => 'github-actions[bot]',
      editIssue: async (...args) => {
        calls.push(['edit', ...args]);
        return true;
      },
      comment: async (...args) => {
        calls.push(['comment', ...args]);
        return true;
      },
    };
    const project = makeCrossRepoProject({ issue });
    const result = await pipelineApi.writebackFeedbackProposal({
      artifact: legacy.proposal,
      policy,
      github,
      projectRoot: project.root,
      sourceRepo: 'acme/planning',
      mode: 'auto',
      dryRun: false,
      now: '2026-12-28T00:00:00Z',
    });
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      status: 'applied',
      applied: true,
      source_repo: 'acme/planning',
    });
    expect(calls.length).toBeGreaterThan(0);
  });

  it('keeps code token precedence for same-repo feedback when both workflow tokens exist', async () => {
    const issue = crossRepoIssue(82, {
      url: 'https://github.com/acme/demo/issues/82',
    });
    const project = makeCrossRepoProject({ storeRepo: '', issue });
    const inputDir = join(project.root, 'input-same-repo');
    await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'collect',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--issues',
        '82',
        '--output-dir',
        inputDir,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GH_TOKEN: 'code-token-sentinel',
          TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
        },
        encoding: 'utf-8',
      },
    );
    const issueCalls = ghCalls(project).filter((call) => call.args[0] === 'issue');
    expect(issueCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      expect(call.env.GH_TOKEN).toBe('code-token-sentinel');
      expect(call.env.GH_TOKEN).not.toBe('issue-token-sentinel');
    }
  });

  it('routes GHE writeback through the enterprise issue token and rejects missing Actions token', async () => {
    const issue = crossRepoIssue(
      83,
      { labels: [{ name: 'feedback:new' }], comments: [] },
      { repo: 'acme/planning', host: 'ghe.example' },
    );
    const project = makeCrossRepoProject({
      storeRepo: 'ghe.example/acme/planning',
      codeUrl: 'https://ghe.example/acme/demo',
      issue,
    });
    const proposal = writeProposalFor({
      issue,
      sourceRepo: 'ghe.example/acme/planning',
      policy: projectPolicy(project),
    });
    const proposalPath = join(project.root, 'proposal-ghe.json');
    const outputPath = join(project.root, 'writeback-ghe.json');
    writeFileSync(proposalPath, JSON.stringify(proposal));
    const codeToken = 'code-token-sentinel';
    const issueToken = 'issue-token-sentinel';
    const githubToken = 'github-token-sentinel';
    const enterpriseToken = 'enterprise-token-sentinel';
    const bridgeToken = 'bridge-token-sentinel';
    const deployToken = 'deploy-token-sentinel';
    const modelToken = 'writeback-model-sentinel';
    const autopilotToken = 'autopilot-token-sentinel';
    await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'writeback',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        project.root,
        '--proposal',
        proposalPath,
        '--output',
        outputPath,
      ],
      {
        cwd: project.root,
        env: {
          ...project.env,
          GITHUB_ACTIONS: 'true',
          GITHUB_SERVER_URL: 'https://ghe.example',
          GH_TOKEN: codeToken,
          GITHUB_TOKEN: githubToken,
          GH_ENTERPRISE_TOKEN: enterpriseToken,
          AUTOPILOT_GITHUB_TOKEN: autopilotToken,
          TICKET_ISSUE_TOKEN: issueToken,
          TICKET_BRIDGE_TOKEN: bridgeToken,
          TICKET_SYNC_DEPLOY_KEY: deployToken,
          EXTERNAL_FEEDBACK_API_KEY: modelToken,
        },
        encoding: 'utf-8',
      },
    );
    const report = readFileSync(outputPath, 'utf8');
    expect(JSON.parse(report)).toMatchObject({
      ok: true,
      status: 'applied',
      applied: true,
      source_repo: 'ghe.example/acme/planning',
    });
    const writes = ghCalls(project).filter(
      (call) => call.args[0] === 'issue' && ['edit', 'comment'].includes(call.args[1]),
    );
    expect(writes.length).toBeGreaterThan(0);
    for (const call of writes) {
      expect(call.args).toEqual(expect.arrayContaining(['-R', 'ghe.example/acme/planning']));
      expect(call.env.GH_HOST).toBe('ghe.example');
      expect(call.env.GH_ENTERPRISE_TOKEN).toBe(issueToken);
      expect(call.env.GITHUB_TOKEN).toBeNull();
      expect(call.env.GH_TOKEN).not.toBe(codeToken);
    }
    for (const sentinel of [
      codeToken,
      issueToken,
      githubToken,
      enterpriseToken,
      bridgeToken,
      deployToken,
      modelToken,
      autopilotToken,
    ]) {
      expect(report).not.toContain(sentinel);
    }

    const missingProject = makeCrossRepoProject({
      issue: crossRepoIssue(84, { labels: [{ name: 'feedback:new' }], comments: [] }),
    });
    const missingProposal = writeProposalFor({
      issue: crossRepoIssue(84, { labels: [{ name: 'feedback:new' }], comments: [] }),
      sourceRepo: 'acme/planning',
      policy: projectPolicy(missingProject),
    });
    const missingProposalPath = join(missingProject.root, 'proposal-missing-token.json');
    writeFileSync(missingProposalPath, JSON.stringify(missingProposal));
    const missing = await execFileAsync(
      'node',
      [
        PIPELINE_PATH,
        'writeback',
        '--policy',
        '_bmad/custom/gh-intake.toml',
        '--project-root',
        missingProject.root,
        '--proposal',
        missingProposalPath,
      ],
      {
        cwd: missingProject.root,
        env: {
          ...missingProject.env,
          GITHUB_ACTIONS: 'true',
          GH_TOKEN: codeToken,
          TICKET_ISSUE_TOKEN: '',
        },
        encoding: 'utf-8',
      },
    ).catch((error) => error);
    expect(missing.code).toBeGreaterThan(0);
    expect(
      ghCalls(missingProject).filter(
        (call) => call.args[0] === 'issue' && ['edit', 'comment'].includes(call.args[1]),
      ),
    ).toEqual([]);
  });

  it('rejects a lock-time tracker_id mapping that belongs to another issue repository', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-feedback-mapping-conflict-'));
    cleanup.push(root);
    const outputFolder = join(root, '_bmad-output');
    const backlog = join(outputFolder, 'backlog');
    mkdirSync(backlog, { recursive: true });
    writeFileSync(join(backlog, 'tickets.toml'), '');
    const issue = crossRepoIssue(85, { labels: [{ name: 'feedback:proposed' }], comments: [] });
    const policy = resolvedPolicy();
    const proposal = writeProposalFor({ issue, sourceRepo: 'acme/planning', policy });
    issue.comments = [
      {
        id: 850,
        body: proposalApi.renderFeedbackProposalComment(proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
      {
        id: 851,
        body: '/bmad accept-feedback bug',
        author: { login: 'maintainer' },
        authorAssociation: 'OWNER',
      },
    ];
    const writes = [];
    const fakeGithub = {
      listIssues: () => [],
      issueAuthorAssociation: () => 'NONE',
      issueAuthorPermission: () => 'none',
      editIssue: async (...args) => writes.push(args),
      comment: async (...args) => writes.push(args),
    };
    const bmad = {
      outputFolder: () => outputFolder,
      status: () => ({
        tickets: [
          {
            ref: '1',
            id: 1,
            file: 'bug-1.md',
            tracker_id: '85',
            type: 'bug',
            title: 'Existing ticket',
            remote: 'https://github.com/acme/other/issues/85',
          },
        ],
      }),
      add: () => {
        throw new Error('must not add');
      },
      mirror: () => {
        throw new Error('must not mirror');
      },
    };
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      backlogPath: backlog,
      issue,
      comments: issue.comments,
      issueRepo: 'acme/planning',
      sourceRepo: 'acme/planning',
      policy,
      bmad,
      github: fakeGithub,
      requestedType: 'bug',
      commandCommentId: 851,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result).toMatchObject({
      ok: false,
      status: 'rejected',
      reason: 'source_repo_mismatch',
    });
    expect(writes).toEqual([]);
  });

  it('rejects existing acceptance markers that belong to another source repository', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-feedback-accept-marker-conflict-'));
    cleanup.push(root);
    const outputFolder = join(root, '_bmad-output');
    const backlog = join(outputFolder, 'backlog');
    mkdirSync(backlog, { recursive: true });
    writeFileSync(join(backlog, 'tickets.toml'), '');
    const issue = crossRepoIssue(86, { labels: [{ name: 'feedback:proposed' }], comments: [] });
    const policy = resolvedPolicy();
    const proposal = writeProposalFor({ issue, sourceRepo: 'acme/planning', policy });
    issue.comments = [
      {
        id: 860,
        body: proposalApi.renderFeedbackProposalComment(proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
      {
        id: 861,
        body: '/bmad accept-feedback bug',
        author: { login: 'maintainer' },
        authorAssociation: 'OWNER',
      },
      {
        id: 862,
        body: '<!-- bmad-gh-feedback:accept {"source_repo":"acme/other","source_issue":86,"requested_type":"bug"} -->',
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
    ];
    const writes = [];
    const fakeGithub = {
      listIssues: () => [],
      issueAuthorAssociation: () => 'NONE',
      issueAuthorPermission: () => 'none',
      editIssue: async (...args) => writes.push(args),
      comment: async (...args) => writes.push(args),
    };
    const bmad = {
      outputFolder: () => outputFolder,
      status: () => ({ tickets: [] }),
      add: () => {
        throw new Error('must not add');
      },
      mirror: () => {
        throw new Error('must not mirror');
      },
    };
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      backlogPath: backlog,
      issue,
      comments: issue.comments,
      issueRepo: 'acme/planning',
      sourceRepo: 'acme/planning',
      policy,
      bmad,
      github: fakeGithub,
      requestedType: 'bug',
      commandCommentId: 861,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result).toMatchObject({
      ok: false,
      status: 'rejected',
      reason: 'source_repo_mismatch',
    });
    expect(writes).toEqual([]);
  });

  it('rejects a ticket dependency mapped to another issue repository', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-feedback-dependency-conflict-'));
    cleanup.push(root);
    const outputFolder = join(root, '_bmad-output');
    const backlog = join(outputFolder, 'backlog');
    const initiative = join(outputFolder, 'initiative-demo');
    const epic = join(initiative, 'tickets/epic-demo');
    mkdirSync(backlog, { recursive: true });
    mkdirSync(join(epic, 'tickets'), { recursive: true });
    writeFileSync(join(backlog, 'tickets.toml'), '');
    writeFileSync(
      join(initiative, 'initiative-demo.md'),
      '---\ntype: initiative\ntitle: "Demo"\n---\n',
    );
    writeFileSync(
      join(initiative, 'tickets/tickets.toml'),
      '[[epic]]\nid = 1\nslug = "epic-demo"\ntitle = "Demo Epic"\ncovers = []\n',
    );
    writeFileSync(
      join(epic, 'epic-demo.md'),
      '---\ntype: epic\ntitle: "Demo Epic"\nparent: initiative-demo\ncovers: []\n---\n',
    );
    writeFileSync(
      join(epic, 'tickets/tickets.toml'),
      '[[entry]]\nid = 1\ntype = "story"\ntitle = "Dependency"\n',
    );
    writeFileSync(
      join(epic, 'tickets/story-dependency.md'),
      '---\nid: 1\ntype: story\ntitle: "Dependency"\nparent: epic-demo\ntracker_id: "99"\nremote: "https://github.com/acme/other/issues/99"\n---\n',
    );
    const issue = crossRepoIssue(87, {
      labels: [{ name: 'feedback:proposed' }],
      comments: [],
    });
    const policy = resolvedPolicy();
    const sourceHash = proposalApi.computeFeedbackSourceHash(issue, [], {
      viewerLogin: 'github-actions[bot]',
      sourceRepo: 'acme/planning',
    });
    const built = proposalApi.buildFeedbackProposal({
      semantic: semantic({
        dependencies: [{ kind: 'ticket', ref: '1.1', reason: '依赖前置工单' }],
      }),
      issue,
      sourceHash,
      policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
      sourceRepo: 'acme/planning',
      remote: issue.url,
    });
    expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
    issue.comments = [
      {
        id: 870,
        body: proposalApi.renderFeedbackProposalComment(built.proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
      {
        id: 871,
        body: '/bmad accept-feedback bug',
        author: { login: 'maintainer' },
        authorAssociation: 'OWNER',
      },
    ];
    const writes = [];
    const fakeGithub = {
      listIssues: () => [],
      issueAuthorAssociation: () => 'NONE',
      issueAuthorPermission: () => 'none',
      editIssue: async (...args) => writes.push(args),
      comment: async (...args) => writes.push(args),
    };
    const bmad = {
      outputFolder: () => outputFolder,
      status: () => ({ tickets: [] }),
      add: () => {
        throw new Error('must not add');
      },
      mirror: () => {
        throw new Error('must not mirror');
      },
    };
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      backlogPath: backlog,
      issue,
      comments: issue.comments,
      issueRepo: 'acme/planning',
      sourceRepo: 'acme/planning',
      policy,
      bmad,
      github: fakeGithub,
      requestedType: 'bug',
      commandCommentId: 871,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result).toMatchObject({
      ok: false,
      status: 'rejected',
      reason: 'dependency_repo_mismatch',
    });
    expect(writes).toEqual([]);
  });
});
