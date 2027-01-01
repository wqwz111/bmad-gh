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
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const CORE_PATH = join(REPO_ROOT, 'skills/bmad-gh-github-ops/scripts/github-core.mjs');
const OPS_PATH = join(REPO_ROOT, 'skills/bmad-gh-github-ops/scripts/github-ops.mjs');
const PR_CHECK_PATH = join(REPO_ROOT, 'skills/bmad-gh-story-pr-check/scripts/pr-check.mjs');
const RESOLVE_REPO_PATH = join(REPO_ROOT, 'skills/bmad-gh-story-context/scripts/resolve-repo.mjs');

const core = await import(CORE_PATH);

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

const FAKE_UV = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const raw = JSON.parse(fs.readFileSync(process.env.FAKE_UV_CONFIG, 'utf8'));
const args = process.argv.slice(2);
const out = (value) => process.stdout.write(JSON.stringify(value));
if (raw.logPath) fs.appendFileSync(raw.logPath, JSON.stringify(args) + '\n');
if (args.includes('--no-project')) {
  out({ tickets: raw.store });
  process.exit(0);
}
if (args.some((arg) => arg.endsWith('resolve_config.py'))) {
  out({ 'core.output_folder': raw.outputFolder });
  process.exit(0);
}
const ticketsAt = args.findIndex((arg) => arg.endsWith('tickets.py'));
if (ticketsAt >= 0) {
  const rest = args.slice(ticketsAt + 1).filter((arg) => !['--project-root', raw.projectRoot].includes(arg));
  const commandAt = rest.findIndex((arg) => ['find', 'body', 'status'].includes(arg));
  const command = commandAt >= 0 ? rest[commandAt] : '';
  const tail = commandAt >= 0 ? rest.slice(commandAt + 1) : rest;
  if (command === 'find') {
    const ref = tail.at(-1);
    if (raw.failFind) {
      process.stderr.write(JSON.stringify({ error: 'simulated tickets.py find failure' }) + '\n');
      process.exit(1);
    }
    const row = raw.tickets?.[ref];
    if (!row) {
      process.stderr.write(JSON.stringify({ error: 'no ticket matches ' + ref, code: 'no_match' }) + '\n');
      process.exit(1);
    }
    out(row);
    process.exit(0);
  }
  if (command === 'body') {
    const ref = tail.at(-1);
    const body = raw.bodies?.[ref];
    if (!body) {
      process.stderr.write('no ticket body ' + ref + '\n');
      process.exit(1);
    }
    out(body);
    process.exit(0);
  }
  if (command === 'status') {
    out(raw.status ?? { tickets: [] });
    process.exit(0);
  }
}
process.stderr.write('unexpected uv call: ' + args.join(' ') + '\n');
process.exit(1);
`;

const FAKE_GH = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const configPath = process.env.FAKE_GH_CONFIG;
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const args = process.argv.slice(2);
if (config.logPath) fs.appendFileSync(config.logPath, JSON.stringify(args) + '\n');
if (config.envLog && (process.env.GH_REPO || process.env.GH_HOST)) {
  fs.appendFileSync(config.envLog, JSON.stringify({ GH_REPO: process.env.GH_REPO || null, GH_HOST: process.env.GH_HOST || null }) + '\n');
}
const out = (value) => process.stdout.write(JSON.stringify(value));
const save = () => fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : null;
};
const options = (name) => {
  const values = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === name && args[i + 1]) values.push(args[i + 1]);
  return values;
};
const labelsOf = (issue) => (issue.labels ?? []).map((label) => (typeof label === 'string' ? { name: label } : label));
const assigneesOf = (issue) => (issue.assignees ?? []).map((login) => (typeof login === 'string' ? { login } : login));
const exportIssue = (issue) => ({ ...issue, labels: labelsOf(issue), assignees: assigneesOf(issue) });
const exportPr = (pr) => ({
  ...pr,
  isCrossRepository: pr.isCrossRepository ?? false,
  headRepositoryOwner: pr.headRepositoryOwner ?? { login: config.owner || 'acme' },
  headRepository: pr.headRepository ?? {
    nameWithOwner: (config.owner || 'acme') + '/' + (config.repoName || 'demo'),
  },
});
const bodyInput = () => (option('--body-file') === '-' ? fs.readFileSync(0, 'utf8') : option('--body') || '');

if (args[0] === 'repo' && args[1] === 'view') {
  if (config.cwdLog) fs.appendFileSync(config.cwdLog, process.cwd() + '\n');
  out({
    owner: { login: config.owner || 'acme' },
    name: config.repoName || 'demo',
    defaultBranchRef: { name: config.defaultBranch || 'main' },
    url: config.checkoutUrl || 'https://github.com/acme/demo',
  });
  process.exit(0);
}
if (args[0] === 'api' && args[1] === 'user') {
  process.stdout.write((config.viewer || 'tester') + '\n');
  process.exit(0);
}
if (args[0] === 'api' && args[1] === 'graphql') {
  out({ data: { repository: { pullRequest: { statusCheckRollup: { contexts: { nodes: config.prCheckContexts || [] } } } } } });
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'view') {
  const number = String(args[2]);
  const issue = config.issues?.[number];
  if (!issue) {
    process.stderr.write('Could not resolve to an issue or pull request with the number of ' + number + '.\n');
    process.exit(1);
  }
  out(exportIssue(issue));
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'edit') {
  const number = String(args[2]);
  const issue = config.issues?.[number];
  if (!issue) process.exit(1);
  const removed = new Set(options('--remove-label').map((name) => name.toLowerCase()));
  let labels = labelsOf(issue).filter((label) => !removed.has(label.name.toLowerCase()));
  for (const name of options('--add-label')) {
    if (!labels.some((label) => label.name.toLowerCase() === name.toLowerCase())) labels.push({ name });
  }
  const removedAssignees = new Set(options('--remove-assignee').map((name) => name.toLowerCase()));
  let assignees = assigneesOf(issue).filter((a) => !removedAssignees.has(a.login.toLowerCase()));
  for (const login of options('--add-assignee')) {
    const resolved = login === '@me' ? config.viewer || 'tester' : login;
    if (!assignees.some((a) => a.login.toLowerCase() === resolved.toLowerCase())) assignees.push({ login: resolved });
  }
  issue.labels = labels.map((label) => label.name);
  issue.assignees = assignees.map((assignee) => assignee.login);
  if (option('--title') !== null) issue.title = option('--title');
  if (args.includes('--body-file') || args.includes('--body')) issue.body = bodyInput();
  save();
  process.stdout.write(issue.url + '\n');
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'comment') {
  const number = String(args[2]);
  if (!config.issues?.[number]) process.exit(1);
  config.comments = config.comments || [];
  config.comments.push({ target: 'issue', number: Number(number), body: bodyInput(), repo: option('-R') || option('--repo') });
  save();
  process.stdout.write('https://github.com/' + (option('-R') || 'acme/demo') + '/issues/' + number + '#issuecomment-1\n');
  process.exit(0);
}
if (args[0] === 'pr' && args[1] === 'view') {
  const target = args[2];
  const pr = config.prs?.[target] || config.prs?.[config.prByBranch?.[target]];
  if (!pr) {
    process.stderr.write(
      /^\d+$/.test(target)
        ? 'Could not resolve to a PullRequest with the number of ' + target + '.\n'
        : 'no pull requests found for branch ' + target + '\n',
    );
    process.exit(1);
  }
  out(exportPr(pr));
  process.exit(0);
}
if (args[0] === 'pr' && args[1] === 'comment') {
  const number = String(args[2]);
  if (!config.prs?.[number]) process.exit(1);
  config.comments = config.comments || [];
  config.comments.push({ target: 'pr', number: Number(number), body: bodyInput(), repo: option('-R') || option('--repo') });
  save();
  process.stdout.write('https://github.com/' + (option('-R') || 'acme/demo') + '/pull/' + number + '#issuecomment-1\n');
  process.exit(0);
}
process.stderr.write('unexpected gh call: ' + args.join(' ') + '\n');
process.exit(1);
`;

function writeExecutable(path, content) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf-8' });
  if (result.status !== 0) throw new Error(result.stderr || 'git failed');
  return result.stdout.trim();
}

function fixture({
  head = '1'.repeat(40),
  prOverrides = {},
  issueOverrides = {},
  prCheckContexts = [],
  storeRepo = 'acme/planning',
  checkoutUrl = 'https://github.com/acme/demo',
  issueRemote = 'https://github.com/acme/planning/issues/38',
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-github-ops-'));
  cleanup.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(root, '_bmad', 'method', 'scripts'), { recursive: true });
  writeExecutable(join(bin, 'uv'), FAKE_UV);
  writeExecutable(join(bin, 'gh'), FAKE_GH);

  git(root, ['init', '-b', 'story/6.1-demo']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'Test']);
  writeFileSync(join(root, 'README.md'), '# demo\n');
  git(root, ['add', 'README.md']);
  git(root, ['commit', '-m', 'initial']);
  const actualHead = git(root, ['rev-parse', 'HEAD']);

  const uvConfigPath = join(root, 'uv-config.json');
  const ghConfigPath = join(root, 'gh-config.json');
  const uvLogPath = join(root, 'uv.log');
  const ghLogPath = join(root, 'gh.log');
  const outputFolder = join(root, '_bmad-output');
  const storyFile = join(root, 'story.md');
  writeFileSync(storyFile, `---\ntracker_id: "38"\nremote: "${issueRemote}"\n---\n`);
  const uvConfig = {
    projectRoot: root,
    outputFolder,
    logPath: uvLogPath,
    store: { store: 'github', repo: storeRepo },
    tickets: {
      6.1: {
        ref: '6.1',
        tracker_id: '38',
        remote: issueRemote,
        story_file: storyFile,
        title: '共享 GitHub 原子 CLI 与手动 PR CI 检查',
      },
    },
    bodies: {
      6.1: {
        file: storyFile,
        title: '共享 GitHub 原子 CLI 与手动 PR CI 检查',
        body: '## Requirements\n\n- Example\n',
      },
    },
    status: { folder: 'initiative-bmad-gh', tickets: [{ ref: '6.1', tracker_id: '38' }] },
  };
  const ghConfig = {
    owner: 'acme',
    repoName: 'demo',
    checkoutUrl,
    viewer: 'tester',
    logPath: ghLogPath,
    issues: {
      38: {
        number: 38,
        title: '共享 GitHub 原子 CLI 与手动 PR CI 检查',
        body: 'Body 38',
        state: 'OPEN',
        stateReason: null,
        labels: ['story', 'backlog', 'hitl', 'risk:high'],
        assignees: [],
        url: issueRemote,
        updatedAt: '2026-12-27T00:00:00Z',
        ...issueOverrides,
      },
    },
    prs: {
      38: {
        number: 38,
        title: 'Story 6.1',
        state: 'OPEN',
        isCrossRepository: false,
        headRepositoryOwner: { login: 'acme' },
        headRefName: 'story/6.1-demo',
        headRefOid: head === '1'.repeat(40) ? actualHead : head,
        baseRefName: 'main',
        statusCheckRollup: [
          {
            __typename: 'CheckRun',
            name: 'unit-tests',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
          },
        ],
        url: `${checkoutUrl.replace(/\/$/, '')}/pull/38`,
        updatedAt: '2026-12-27T00:00:00Z',
        ...prOverrides,
      },
    },
    prByBranch: { 'story/6.1-demo': '38' },
    prCheckContexts,
  };
  writeFileSync(uvConfigPath, JSON.stringify(uvConfig, null, 2));
  writeFileSync(ghConfigPath, JSON.stringify(ghConfig, null, 2));
  return {
    root,
    actualHead,
    storyFile,
    uvConfigPath,
    ghConfigPath,
    uvLogPath,
    ghLogPath,
    outputFolder,
  };
}

function runCli(fx, args, { input, cwd = fx.root, env = {} } = {}) {
  const result = spawnSync(process.execPath, [OPS_PATH, ...args], {
    cwd,
    input,
    encoding: 'utf-8',
    env: {
      ...process.env,
      ...env,
      PATH: [join(fx.root, 'bin'), process.env.PATH].join(delimiter),
      FAKE_UV_CONFIG: fx.uvConfigPath,
      FAKE_GH_CONFIG: fx.ghConfigPath,
    },
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { ...result, json };
}

function runNode(fx, script, args, { cwd = fx.root } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf-8',
    env: {
      ...process.env,
      PATH: [join(fx.root, 'bin'), process.env.PATH].join(delimiter),
      FAKE_UV_CONFIG: fx.uvConfigPath,
      FAKE_GH_CONFIG: fx.ghConfigPath,
    },
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { ...result, json };
}

function logEntries(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf-8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe('shared github core', () => {
  it('parses and compares store and checkout repositories', () => {
    expect(core.parseRepo('acme/planning')).toEqual({ host: '', owner: 'acme', name: 'planning' });
    expect(core.sameRepo('acme/planning', 'ACME/Planning')).toBe(true);
    expect(core.sameRepo('acme/planning', 'acme/other')).toBe(false);
    expect(
      core.remoteMatchesRepo('https://github.com/acme/planning/issues/38', 'acme/planning', 38),
    ).toBe(true);
    expect(
      core.remoteMatchesRepo('https://github.com/acme/demo/issues/38', 'acme/planning', 38),
    ).toBe(false);
    expect(
      core.remoteMatchesRepo('https://gitlab.com/acme/planning/issues/38', 'acme/planning', 38),
    ).toBe(false);
    expect(
      core.remoteMatchesRepo('https://ghe.example/acme/planning/issues/38', 'acme/planning', 38),
    ).toBe(false);
    expect(
      core.remoteMatchesRepo(
        'https://ghe.example/acme/planning/issues/38',
        'ghe.example/acme/planning',
        38,
      ),
    ).toBe(true);
  });

  it('rejects ambiguous repository syntax and compares hosts by canonical identity', () => {
    expect(core.parseRepo('acme')).toBeNull();
    expect(core.parseRepo('acme//planning')).toBeNull();
    expect(core.parseRepo('https://github.com/acme/planning')).toBeNull();
    expect(core.parseRepo('acme planning')).toBeNull();
    expect(core.parseRepo('ghe.example/acme/planning')).toEqual({
      host: 'ghe.example',
      owner: 'acme',
      name: 'planning',
    });
    expect(core.sameRepo('github.com/acme/planning', 'acme/planning')).toBe(true);
    expect(core.sameRepo('acme/planning', 'ghe.example/acme/planning')).toBe(true);
    expect(core.sameResolvedRepo('acme/planning', 'ghe.example/acme/planning')).toBe(false);
    expect(core.repoMatchesResolved('acme/planning', 'ghe.example/acme/planning')).toBe(true);
    expect(core.repoReference('github.com/acme/planning')).toBe('acme/planning');
    expect(core.repoReference('ghe.example/acme/planning')).toBe('ghe.example/acme/planning');
  });

  it('merges workspace store config layers with project overrides', () => {
    const merged = core.mergeStoreConfigLayers([
      {
        tickets: {
          store: 'github',
          repo: 'workspace/planning',
          status: { review: 'workspace-review' },
        },
      },
      { tickets: { repo: 'project/planning' } },
    ]);
    expect(merged).toMatchObject({
      store: 'github',
      repo: 'project/planning',
      statusLabels: { review: 'workspace-review' },
    });
    expect(
      core.mergeStoreConfigLayers([
        { tickets: { store: 'github', repo: 'workspace/planning' } },
        { tickets: { repo: '' } },
      ]).repo,
    ).toBe('');
  });

  it('resolves code/issue repository boundaries without conflating equal names on other hosts', () => {
    const config = (repo) => core.storeConfigFrom({ tickets: { store: 'github', repo } });
    const checkout = {
      repo: 'acme/demo',
      host: '',
      owner: 'acme',
      name: 'demo',
      defaultBranch: 'main',
    };
    expect(core.resolveRepositoryBoundary('/project', config(''), { checkout })).toMatchObject({
      codeRepo: 'acme/demo',
      issueRepo: 'acme/demo',
      issueRepoQualified: 'acme/demo',
      sameRepo: true,
      issuePrefix: '',
      defaultBranch: 'main',
    });
    expect(
      core.resolveRepositoryBoundary('/project', config('acme/planning'), { checkout }),
    ).toMatchObject({
      codeRepo: 'acme/demo',
      issueRepo: 'acme/planning',
      issueRepoQualified: 'acme/planning',
      sameRepo: false,
      issuePrefix: 'acme/planning',
    });
    expect(
      core.resolveRepositoryBoundary('/project', config('ghe.example/acme/demo'), { checkout }),
    ).toMatchObject({
      codeRepo: 'acme/demo',
      issueRepo: 'ghe.example/acme/demo',
      issueRepoQualified: 'ghe.example/acme/demo',
      sameRepo: false,
      issuePrefix: '',
      closingReferenceSupported: false,
    });
    expect(
      core.resolveRepositoryBoundary('/project', config('github.com/acme/demo'), { checkout }),
    ).toMatchObject({
      codeRepo: 'acme/demo',
      issueRepo: 'github.com/acme/demo',
      issueRepoQualified: 'acme/demo',
      sameRepo: true,
      issuePrefix: '',
      closingReferenceSupported: true,
    });
    const gheCheckout = {
      repo: 'ghe.example/acme/demo',
      host: 'ghe.example',
      owner: 'acme',
      name: 'demo',
      defaultBranch: 'main',
    };
    expect(
      core.resolveRepositoryBoundary('/project', config('acme/planning'), {
        checkout: gheCheckout,
      }),
    ).toMatchObject({
      codeRepo: 'ghe.example/acme/demo',
      issueRepo: 'ghe.example/acme/planning',
      issueRepoQualified: 'ghe.example/acme/planning',
      sameRepo: false,
      issuePrefix: 'acme/planning',
      closingReferenceSupported: true,
    });
    expect(
      core.resolveRepositoryBoundary('/project', config('github.com/acme/planning'), {
        checkout: gheCheckout,
      }),
    ).toMatchObject({
      codeRepo: 'ghe.example/acme/demo',
      issueRepo: 'github.com/acme/planning',
      issueRepoQualified: 'github.com/acme/planning',
      sameRepo: false,
      issuePrefix: '',
      closingReferenceSupported: false,
    });
    expect(() =>
      core.formatClosingReference(62, {
        issueRepo: 'github.com/acme/planning',
        codeRepo: 'ghe.example/acme/demo',
      }),
    ).toThrow(expect.objectContaining({ code: 'cross_host_closing_unsupported' }));
    expect(() =>
      core.resolveRepositoryBoundary('/project', config('not-a-repo'), { checkout }),
    ).toThrow(expect.objectContaining({ code: 'invalid_repo' }));
  });

  it('formats and parses close references by repository identity', () => {
    expect(core.formatClosingReference(62, { issueRepo: 'acme/demo', codeRepo: 'acme/demo' })).toBe(
      'Closes #62',
    );
    expect(
      core.formatClosingReference(62, { issueRepo: 'acme/planning', codeRepo: 'acme/demo' }),
    ).toBe('Closes acme/planning#62');
    expect(
      core.formatClosingReference(62, {
        issueRepo: 'ghe.example/acme/planning',
        codeRepo: 'ghe.example/acme/demo',
      }),
    ).toBe('Closes acme/planning#62');
    expect(
      core.closingReferencePrefix({
        issueRepo: 'ghe.example/acme/planning',
        codeRepo: 'ghe.example/acme/demo',
      }),
    ).toBe('acme/planning#');
    expect(
      core.closingReferencePrefix({
        issueRepo: 'ghe.example/acme/demo',
        codeRepo: 'ghe.example/acme/demo',
      }),
    ).toBe('#');
    expect(() =>
      core.closingReferencePrefix({
        issueRepo: 'github.com/acme/planning',
        codeRepo: 'ghe.example/acme/demo',
      }),
    ).toThrow(expect.objectContaining({ code: 'cross_host_closing_unsupported' }));
    const cross = core.parseClosingReferences('Closes acme/planning#62\nFixes acme/other#62', {
      issueRepo: 'acme/planning',
      codeRepo: 'acme/demo',
    });
    expect(cross.matches).toEqual([62]);
    expect(cross.mismatches).toEqual([expect.objectContaining({ number: 62, repo: 'acme/other' })]);
    const unqualified = core.parseClosingReferences('Closes #62', {
      issueRepo: 'acme/planning',
      codeRepo: 'acme/demo',
    });
    expect(unqualified.matches).toEqual([]);
    expect(unqualified.mismatches[0]).toMatchObject({ number: 62, repo: 'acme/demo' });
    const gheShort = core.parseClosingReferences('Closes acme/planning#62', {
      issueRepo: 'ghe.example/acme/planning',
      codeRepo: 'ghe.example/acme/demo',
    });
    expect(gheShort.matches).toEqual([62]);
    const gheHosted = core.parseClosingReferences('Closes ghe.example/acme/planning#62', {
      issueRepo: 'ghe.example/acme/planning',
      codeRepo: 'ghe.example/acme/demo',
    });
    expect(gheHosted.matches).toEqual([]);
    expect(gheHosted.mismatches[0]).toMatchObject({
      number: 62,
      reason: 'host_qualified_reference_unsupported',
    });
  });

  it('verifies merged PR proof across repository, default branch, head and closing evidence', () => {
    const oid = 'a'.repeat(40);
    const issueClose = {
      number: 88,
      state: 'MERGED',
      merged: true,
      baseRefName: 'main',
      headRefName: 'story/9.1-demo',
      headRefOid: oid,
    };
    const pullRequest = {
      number: 88,
      url: 'https://github.com/acme/demo/pull/88',
      state: 'MERGED',
      mergedAt: '2026-12-29T00:00:00Z',
      isCrossRepository: false,
      headRepository: { nameWithOwner: 'acme/demo' },
      headRepositoryOwner: { login: 'acme' },
      headRefName: 'story/9.1-demo',
      headRefOid: oid,
      baseRefName: 'main',
      body: 'Closes acme/planning#62',
      closingIssuesReferences: [{ number: 62, repository: { nameWithOwner: 'acme/planning' } }],
    };
    const proof = (over = {}) =>
      core.verifyMergedPrProof({
        issueNumber: 62,
        issueRepo: 'acme/planning',
        codeRepo: 'acme/demo',
        defaultBranch: 'main',
        issueClose,
        pullRequest,
        ...over,
      });
    expect(proof()).toEqual({ ok: true, pr: '88' });
    expect(proof({ issueClose: { number: 88 }, issueCloseIsMinimal: true })).toEqual({
      ok: true,
      pr: '88',
    });
    expect(proof({ issueClose: { number: 88 } })).toMatchObject({
      ok: false,
      reason: 'no_merged_pr_closer',
    });
    expect(
      proof({
        issueClose: { number: 88, headRefName: 'story/other' },
        issueCloseIsMinimal: true,
      }),
    ).toMatchObject({ ok: false, reason: 'pr_head_branch_mismatch' });
    expect(proof({ pullRequest: { ...pullRequest, isCrossRepository: true } })).toMatchObject({
      ok: false,
      reason: 'pr_cross_repository',
    });
    expect(proof({ pullRequest: { ...pullRequest, baseRefName: 'develop' } })).toMatchObject({
      ok: false,
      reason: 'pr_base_branch_mismatch',
    });
    expect(proof({ pullRequest: { ...pullRequest, headRefName: 'story/other' } })).toMatchObject({
      ok: false,
      reason: 'pr_head_branch_mismatch',
    });
    expect(proof({ pullRequest: { ...pullRequest, headRefOid: 'b'.repeat(40) } })).toMatchObject({
      ok: false,
      reason: 'pr_head_commit_mismatch',
    });
    expect(proof({ pullRequest: { ...pullRequest, body: 'Closes #62' } })).toMatchObject({
      ok: false,
      reason: 'closing_reference_repo_mismatch',
    });
    expect(
      proof({
        pullRequest: {
          ...pullRequest,
          body: 'Closes acme/other#62',
          closingIssuesReferences: [{ number: 62, repository: { nameWithOwner: 'acme/other' } }],
        },
      }),
    ).toMatchObject({ ok: false, reason: 'closing_reference_repo_mismatch' });
  });

  it('derives ticket ref candidates from story, legacy and backlog branches', () => {
    expect(core.ticketRefCandidates('story/9.1-cross-repo')).toEqual(['9.1']);
    expect(core.ticketRefCandidates('story/1-2-legacy')).toEqual(['1.2', '1']);
    expect(core.ticketRefCandidates('story/bug-login-crash')).toEqual(['bug-login-crash']);
    expect(core.ticketRefCandidates('feature/other')).toEqual([]);
  });

  it('derives a GitHub Enterprise checkout repository from its origin remote', () => {
    const fx = fixture({ storeRepo: '' });
    git(fx.root, ['remote', 'add', 'origin', 'git@ghe.example:acme/demo.git']);
    const config = JSON.parse(readFileSync(fx.ghConfigPath, 'utf8'));
    config.defaultBranch = 'master';
    writeFileSync(fx.ghConfigPath, JSON.stringify(config));
    const env = {
      ...process.env,
      PATH: [join(fx.root, 'bin'), process.env.PATH].join(delimiter),
      FAKE_GH_CONFIG: fx.ghConfigPath,
    };
    expect(core.resolveCheckoutRepo({ cwd: fx.root, env })).toMatchObject({
      repo: 'ghe.example/acme/demo',
      host: 'ghe.example',
      owner: 'acme',
      name: 'demo',
      defaultBranch: 'master',
    });
  });

  it('keeps no-checks distinct from green and classifies status rollups', () => {
    expect(core.evaluateCheckRollup([])).toBe('no-checks');
    expect(core.evaluateCheckRollup([null])).toBe('pending');
    expect(
      core.evaluateCheckRollup([
        { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SKIPPED' },
      ]),
    ).toBe('green');
    expect(
      core.evaluateCheckRollup([{ __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: '' }]),
    ).toBe('pending');
    expect(
      core.evaluateCheckRollup([
        { __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: 'SKIPPED' },
      ]),
    ).toBe('pending');
    expect(
      core.evaluateCheckRollup([
        { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' },
      ]),
    ).toBe('failed');
    expect(core.evaluateCheckRollup([{ __typename: 'StatusContext', state: 'ERROR' }])).toBe(
      'failed',
    );
  });

  it('extracts sanitized, truncated failure details and safe links', () => {
    const rollup = [
      {
        __typename: 'CheckRun',
        name: `unit ${'x'.repeat(220)} <!-- ignore -->`,
        status: 'COMPLETED',
        conclusion: 'FAILURE',
        detailsUrl: 'https://github.com/acme/demo/actions/runs/1/job/2',
        output: { summary: `<script>alert(1)</script>${'long summary '.repeat(50)}` },
      },
      {
        __typename: 'StatusContext',
        context: 'lint',
        state: 'ERROR',
        targetUrl: 'javascript:alert(1)',
        description: 'broken <b>lint</b>',
      },
    ];
    const detailed = core.failedCiChecksDetailed(rollup);
    expect(detailed.total).toBe(2);
    expect(detailed.truncated).toBe(false);
    expect(detailed.failed_checks[0].name.length).toBeLessThanOrEqual(160);
    expect(detailed.failed_checks[0].summary.length).toBeLessThanOrEqual(240);
    expect(detailed.failed_checks[0].summary).not.toContain('<');
    expect(detailed.failed_checks[0].summary).not.toContain('script');
    expect(detailed.failed_checks[1].link).toBeNull();
    expect(detailed.failed_checks[1].summary).toBe('broken lint');
    const many = Array.from({ length: 25 }, (_, i) => ({
      __typename: 'CheckRun',
      name: `check-${i}`,
      status: 'COMPLETED',
      conclusion: 'FAILURE',
    }));
    const capped = core.failedCiChecksDetailed(many);
    expect(capped.failed_checks).toHaveLength(20);
    expect(capped.total).toBe(25);
    expect(capped.truncated).toBe(true);
    const duplicates = core.failedCiChecksDetailed([
      { __typename: 'CheckRun', name: 'same', status: 'COMPLETED', conclusion: 'FAILURE' },
      { __typename: 'CheckRun', name: 'same', status: 'COMPLETED', conclusion: 'FAILURE' },
    ]);
    expect(duplicates).toMatchObject({ total: 1, truncated: false });
    expect(() => core.decodeHtmlEntities('&#99999999;')).not.toThrow();
  });

  it('parses BOM-prefixed frontmatter fields like tickets.py does', () => {
    expect(
      core.frontmatterStringField(
        '\uFEFF---\ntracker_id: "38"\nremote: "https://github.com/acme/planning/issues/38"\n---\n',
        'remote',
      ),
    ).toBe('https://github.com/acme/planning/issues/38');
  });

  it('builds the exact five-state CI report contract', () => {
    const pr = {
      number: 38,
      url: 'https://github.com/acme/demo/pull/38',
      state: 'OPEN',
      headRefName: 'story/6.1-demo',
      headRefOid: 'a'.repeat(40),
      baseRefName: 'main',
      title: 'Story 6.1',
      statusCheckRollup: [],
    };
    const report = core.buildPrChecksReport({ pr, repo: 'acme/demo', waitedSeconds: 0 });
    expect(report.status).toBe('no-checks');
    expect(report.failed_checks).toEqual([]);
    expect(report.head).toBe('a'.repeat(40));
    expect(report.branch).toBe('story/6.1-demo');
    expect(report.next_action).not.toMatch(/全部通过|可以合并/);
    expect(['green', 'pending', 'failed', 'timeout', 'no-checks']).toContain(report.status);
    const failed = core.buildPrChecksReport({
      pr: {
        ...pr,
        statusCheckRollup: [
          {
            __typename: 'CheckRun',
            name: 'unreported',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
          },
        ],
      },
      repo: 'acme/demo',
    });
    expect(failed.failed_checks[0].summary).toBe('GitHub 未提供失败摘要');
  });

  it('turns a stalled external command into a non-green timeout error', () => {
    let caught = null;
    try {
      core.runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 2000)'], {
        timeoutMs: 50,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(core.CliError);
    expect(caught.code).toBe('command_timeout');
    expect(caught.exitCode).toBe(1);
  });
});

describe('github-ops atomic CLI', () => {
  it('finds and ensures an issue in the configured external store repo', () => {
    const fx = fixture();
    const found = runCli(fx, ['find-issue', '--ticket', '6.1']);
    expect(found.status, found.stderr).toBe(0);
    expect(found.json).toMatchObject({
      ok: true,
      dry_run: false,
      found: true,
      repo: 'acme/planning',
    });
    expect(logEntries(fx.ghLogPath)).toContainEqual(
      expect.arrayContaining(['issue', 'view', '38', '-R', 'acme/planning']),
    );

    const ensured = runCli(fx, ['ensure-issue-ref', '--ticket', '6.1', '--repo', 'acme/planning']);
    expect(ensured.status, ensured.stderr).toBe(0);
    expect(ensured.json).toMatchObject({
      ok: true,
      dry_run: false,
      action: 'ensure-issue-ref',
      verified: { issue_exists: true, remote_matches: true },
    });
    const mismatch = runCli(fx, ['ensure-issue-ref', '--ticket', '6.1', '--repo', 'acme/demo']);
    expect(mismatch.status).toBe(2);
    expect(mismatch.json.error.code).toBe('repo_mismatch');
  });

  it('routes PR checks to the code repo and reports a source-qualified issue reference', () => {
    const fx = fixture();
    const checked = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(checked.status, checked.stderr).toBe(0);
    expect(checked.json).toMatchObject({
      ok: true,
      repo: 'acme/demo',
      code_repo: 'acme/demo',
      issue_repo: 'acme/planning',
      same_repo: false,
      issue_ref: 'acme/planning#38',
      status: 'green',
    });
    const calls = logEntries(fx.ghLogPath);
    expect(calls).toContainEqual(
      expect.arrayContaining(['pr', 'view', 'story/6.1-demo', '-R', 'acme/demo']),
    );
    expect(calls.some((call) => call[0] === 'issue' && call[1] === 'view')).toBe(false);

    const storyCheck = runNode(fx, PR_CHECK_PATH, []);
    expect(storyCheck.status, storyCheck.stderr).toBe(0);
    expect(storyCheck.json).toMatchObject({
      ok: true,
      repo: 'acme/demo',
      issue_ref: 'acme/planning#38',
      code_repo: 'acme/demo',
      issue_repo: 'acme/planning',
    });
  });

  it('rejects PR evidence whose URL or head repository belongs to another repository', () => {
    const wrongUrl = fixture({
      prOverrides: { url: 'https://github.com/acme/planning/pull/38' },
    });
    const byUrl = runCli(wrongUrl, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      wrongUrl.actualHead,
    ]);
    expect(byUrl.status).toBe(2);
    expect(byUrl.json.error.code).toBe('pr_repo_mismatch');

    const wrongHead = fixture({
      prOverrides: { headRepository: { nameWithOwner: 'acme/planning' } },
    });
    const byHead = runCli(wrongHead, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      wrongHead.actualHead,
    ]);
    expect(byHead.status).toBe(2);
    expect(byHead.json.error.code).toBe('pr_repo_mismatch');

    const crossRepo = fixture({ prOverrides: { isCrossRepository: true } });
    const byCross = runCli(crossRepo, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      crossRepo.actualHead,
    ]);
    expect(byCross.status).toBe(2);
    expect(byCross.json.error.code).toBe('pr_repo_mismatch');
  });

  it('uses hostful GHE repositories for issue actions and keeps PR checks on the code repo', () => {
    const fx = fixture({
      storeRepo: 'ghe.example/acme/planning',
      checkoutUrl: 'https://ghe.example/acme/demo',
      issueRemote: 'https://ghe.example/acme/planning/issues/38',
    });
    const found = runCli(fx, ['find-issue', '--ticket', '6.1']);
    expect(found.status, found.stderr).toBe(0);
    expect(found.json).toMatchObject({
      repo: 'ghe.example/acme/planning',
      issue_repo: 'ghe.example/acme/planning',
      code_repo: 'ghe.example/acme/demo',
      same_repo: false,
    });
    const checked = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(checked.status, checked.stderr).toBe(0);
    expect(checked.json).toMatchObject({
      repo: 'ghe.example/acme/demo',
      code_repo: 'ghe.example/acme/demo',
      issue_repo: 'ghe.example/acme/planning',
      same_repo: false,
      issue_ref: 'ghe.example/acme/planning#38',
      status: 'green',
    });
    const calls = logEntries(fx.ghLogPath);
    expect(calls).toContainEqual(
      expect.arrayContaining(['issue', 'view', '38', '-R', 'ghe.example/acme/planning']),
    );
    expect(calls).toContainEqual(
      expect.arrayContaining(['pr', 'view', 'story/6.1-demo', '-R', 'ghe.example/acme/demo']),
    );
  });

  it('requires remote identity for cross-repo tickets and prevents status writes on mismatch', () => {
    const missing = fixture();
    writeFileSync(missing.storyFile, '---\ntracker_id: "38"\n---\n');
    const missingResult = runCli(missing, ['find-issue', '--ticket', '6.1']);
    expect(missingResult.status).toBe(2);
    expect(missingResult.json.error.code).toBe('remote_missing');

    const wrong = fixture({
      issueRemote: 'https://github.com/acme/old/issues/38',
    });
    const mismatch = runCli(wrong, ['update-status', '--ticket', '6.1', '--to', 'in-progress']);
    expect(mismatch.status).toBe(2);
    expect(mismatch.json.error.code).toBe('remote_repo_mismatch');
    expect(logEntries(wrong.ghLogPath).some((call) => call[1] === 'edit')).toBe(false);
  });

  it('exposes normalized repository context through the story-context helper', () => {
    const cross = fixture();
    const resolved = runNode(cross, RESOLVE_REPO_PATH, ['--project-root', cross.root]);
    expect(resolved.status, resolved.stderr).toBe(0);
    expect(resolved.json).toMatchObject({
      ok: true,
      store: 'github',
      code_repo: 'acme/demo',
      issue_repo: 'acme/planning',
      issue_repo_qualified: 'acme/planning',
      same_repo: false,
      issue_prefix: 'acme/planning',
      closing_reference_supported: true,
      repo_flag: '-R acme/planning',
    });

    const ghe = fixture({
      storeRepo: 'ghe.example/acme/planning',
      checkoutUrl: 'https://ghe.example/acme/demo',
      issueRemote: 'https://ghe.example/acme/planning/issues/38',
    });
    const gheResolved = runNode(ghe, RESOLVE_REPO_PATH, ['--project-root', ghe.root]);
    expect(gheResolved.status, gheResolved.stderr).toBe(0);
    expect(gheResolved.json).toMatchObject({
      code_repo: 'ghe.example/acme/demo',
      issue_repo: 'ghe.example/acme/planning',
      issue_repo_qualified: 'ghe.example/acme/planning',
      same_repo: false,
      issue_prefix: 'acme/planning',
      closing_reference_supported: true,
      repo_flag: '-R ghe.example/acme/planning',
    });

    const invalid = fixture({ storeRepo: 'https://github.com/acme/planning' });
    const invalidResult = runNode(invalid, RESOLVE_REPO_PATH, ['--project-root', invalid.root]);
    expect(invalidResult.status).not.toBe(0);
    expect(invalidResult.json).toMatchObject({
      ok: false,
      error: { code: 'invalid_repo' },
    });

    const unconfigured = fixture({ storeRepo: '' });
    const uvConfig = JSON.parse(readFileSync(unconfigured.uvConfigPath, 'utf8'));
    uvConfig.store = { store: 'repo' };
    writeFileSync(unconfigured.uvConfigPath, JSON.stringify(uvConfig, null, 2));
    const blocked = runNode(unconfigured, RESOLVE_REPO_PATH, ['--project-root', unconfigured.root]);
    expect(blocked.status).not.toBe(0);
    expect(blocked.json).toMatchObject({
      ok: false,
      error: { code: 'unsupported_store' },
    });
    const bootstrap = runNode(unconfigured, RESOLVE_REPO_PATH, [
      '--project-root',
      unconfigured.root,
      '--allow-unconfigured',
    ]);
    expect(bootstrap.status, bootstrap.stderr).toBe(0);
    expect(bootstrap.json).toMatchObject({
      ok: true,
      store: 'repo',
      needs_store_setup: true,
      code_repo: 'acme/demo',
      issue_repo: 'acme/demo',
      same_repo: true,
      closing_reference_supported: true,
    });
  });

  it('requires a local remote when ensuring a ticket issue reference', () => {
    const fx = fixture();
    writeFileSync(fx.storyFile, '---\ntracker_id: "38"\n---\n');
    const result = runCli(fx, ['ensure-issue-ref', '--ticket', '6.1']);
    expect(result.status).toBe(2);
    expect(result.json.error.code).toBe('remote_missing');
  });

  it('retains repository hosts for assertions and resolves @me on the issue store host', () => {
    const ghe = fixture({
      checkoutUrl: 'https://ghe.example/acme/demo',
      issueRemote: 'https://ghe.example/acme/planning/issues/38',
    });
    const rejected = runCli(ghe, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      ghe.actualHead,
      '--repo',
      'github.com/acme/demo',
    ]);
    expect(rejected.status).toBe(2);
    expect(rejected.json.error.code).toBe('repo_mismatch');

    const accepted = runCli(ghe, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      ghe.actualHead,
      '--repo',
      'ghe.example/acme/demo',
    ]);
    expect(accepted.status, accepted.stderr).toBe(0);
    expect(accepted.json.repo).toBe('ghe.example/acme/demo');

    const external = fixture({
      storeRepo: 'ghe.example/acme/planning',
      issueRemote: 'https://ghe.example/acme/planning/issues/38',
    });
    const update = runCli(external, [
      'update-status',
      '--ticket',
      '6.1',
      '--to',
      'in-progress',
      '--assignee',
      '@me',
      '--dry-run',
    ]);
    expect(update.status, update.stderr).toBe(0);
    expect(update.json.plan.add_assignee).toBe('@me');
    expect(logEntries(external.ghLogPath)).toContainEqual(
      expect.arrayContaining(['api', 'user', '--hostname', 'ghe.example', '--jq', '.login']),
    );
  });

  it('rejects an explicit foreign host when checkout and store resolve to GitHub.com', () => {
    const fx = fixture();
    const prRejected = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
      '--repo',
      'ghe.example/acme/demo',
    ]);
    expect(prRejected.status).toBe(2);
    expect(prRejected.json.error.code).toBe('repo_mismatch');

    const issueRejected = runCli(fx, [
      'find-issue',
      '--issue',
      '38',
      '--repo',
      'ghe.example/acme/planning',
    ]);
    expect(issueRejected.status).toBe(2);
    expect(issueRejected.json.error.code).toBe('repo_mismatch');
  });

  it('reports a missing issue as a normal not-found result for find-issue', () => {
    const fx = fixture();
    const result = runCli(fx, ['find-issue', '--issue', '999']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      ok: true,
      dry_run: false,
      found: false,
      repo: 'acme/planning',
      issue_number: 999,
    });
  });

  it('resolves a hostless issue store repo from --project-root instead of the caller cwd', () => {
    const fx = fixture({ storeRepo: '' });
    const other = mkdtempSync(join(tmpdir(), 'bmad-github-ops-cwd-'));
    cleanup.push(other);
    const cwdLog = join(fx.root, 'repo-view-cwd.log');
    const config = JSON.parse(readFileSync(fx.ghConfigPath, 'utf8'));
    config.cwdLog = cwdLog;
    writeFileSync(fx.ghConfigPath, JSON.stringify(config));

    const result = runCli(fx, ['find-issue', '--issue', '38', '--project-root', fx.root], {
      cwd: other,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({ ok: true, found: true, repo: 'acme/demo' });
    expect(readFileSync(cwdLog, 'utf8').trim().split('\n').at(-1)).toBe(fx.root);
  });

  it('ignores ambient GH_REPO and GH_HOST when resolving checkout ownership', () => {
    const fx = fixture({ storeRepo: '' });
    const envLog = join(fx.root, 'gh-env.log');
    const config = JSON.parse(readFileSync(fx.ghConfigPath, 'utf8'));
    config.envLog = envLog;
    writeFileSync(fx.ghConfigPath, JSON.stringify(config));
    const result = runCli(fx, ['find-issue', '--issue', '38'], {
      env: { GH_REPO: 'other/repo', GH_HOST: 'ghe.example' },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(envLog)).toBe(false);
  });

  it('uses the same dry-run and write plan for status-only updates without touching title or body', () => {
    const fx = fixture();
    const dry = runCli(fx, [
      'update-status',
      '--ticket',
      '6.1',
      '--to',
      'in-progress',
      '--from',
      'backlog',
      '--assignee',
      '@me',
      '--dry-run',
    ]);
    expect(dry.status, dry.stderr).toBe(0);
    expect(dry.json).toMatchObject({
      ok: true,
      executed: false,
      changed: true,
      dry_run: true,
      from: 'backlog',
      to: 'in-progress',
      plan: { add_labels: ['in-progress'], remove_labels: ['backlog'], add_assignee: '@me' },
    });
    expect(logEntries(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );

    const write = runCli(fx, [
      'update-status',
      '--ticket',
      '6.1',
      '--to',
      'in-progress',
      '--from',
      'backlog',
      '--assignee',
      '@me',
    ]);
    expect(write.status, write.stderr).toBe(0);
    expect(write.json.plan).toEqual(dry.json.plan);
    expect(write.json).toMatchObject({ executed: true, changed: true, dry_run: false });
    const editCalls = logEntries(fx.ghLogPath).filter(
      (call) => call[0] === 'issue' && call[1] === 'edit',
    );
    expect(editCalls).toHaveLength(1);
    expect(editCalls[0]).toContain('--add-label');
    expect(editCalls[0]).toContain('--remove-label');
    expect(editCalls[0]).not.toContain('--title');
    expect(editCalls[0]).not.toContain('--body');
    expect(editCalls[0]).not.toContain('--body-file');

    const stale = runCli(fx, [
      'update-status',
      '--ticket',
      '6.1',
      '--to',
      'review',
      '--from',
      'backlog',
    ]);
    expect(stale.status).toBe(2);
    expect(stale.json.error.code).toBe('status_mismatch');
  });

  it('checks PR status against checkout repo and exact head, with short wait and no-checks isolation', () => {
    const fx = fixture();
    const green = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(green.status, green.stderr).toBe(0);
    expect(green.json).toMatchObject({
      ok: true,
      dry_run: false,
      status: 'green',
      repo: 'acme/demo',
      head: fx.actualHead,
      branch: 'story/6.1-demo',
    });

    const config = JSON.parse(readFileSync(fx.ghConfigPath, 'utf8'));
    config.prs[38].headRefOid = 'b'.repeat(40);
    writeFileSync(fx.ghConfigPath, JSON.stringify(config));
    const mismatch = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(mismatch.status).toBe(2);
    expect(mismatch.json.error.code).toBe('pr_head_mismatch');

    const repoMismatch = runCli(fx, [
      'pr-checks',
      '--pr',
      '38',
      '--expected-head',
      'b'.repeat(40),
      '--repo',
      'acme/planning',
    ]);
    expect(repoMismatch.status).toBe(2);
    expect(repoMismatch.json.error.code).toBe('repo_mismatch');
  });

  it('uses the real missing-PR messages for number and branch lookups', () => {
    const fx = fixture();
    const byNumber = runCli(fx, ['pr-checks', '--pr', '999', '--expected-head', fx.actualHead]);
    expect(byNumber.status).toBe(2);
    expect(byNumber.json.error.code).toBe('pr_not_found');

    const byBranch = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/missing',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(byBranch.status).toBe(2);
    expect(byBranch.json.error.code).toBe('pr_not_found');
  });

  it('enriches failed CheckRun summaries through the read-only GraphQL check contexts', () => {
    const detailsUrl = 'https://github.com/acme/demo/actions/runs/1/job/2';
    const fx = fixture({
      prOverrides: {
        statusCheckRollup: [
          {
            __typename: 'CheckRun',
            name: 'unit-tests',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
            detailsUrl,
          },
        ],
      },
      prCheckContexts: [
        {
          __typename: 'CheckRun',
          name: 'unit-tests',
          conclusion: 'FAILURE',
          detailsUrl,
          title: 'Unit tests failed',
          summary: '<b>2 tests failed</b>',
          text: 'stack trace',
        },
      ],
    });
    const result = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json.status).toBe('failed');
    expect(result.json.failed_checks[0]).toMatchObject({
      name: 'unit-tests',
      link: detailsUrl,
      summary: '2 tests failed',
    });
    expect(logEntries(fx.ghLogPath)).toContainEqual(
      expect.arrayContaining(['api', 'graphql', '-f', expect.stringContaining('owner=acme')]),
    );
  });

  it('returns no-checks rather than green and turns pending into timeout only after a short wait', () => {
    const empty = fixture({ prOverrides: { statusCheckRollup: [] } });
    const noChecks = runCli(empty, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      empty.actualHead,
    ]);
    expect(noChecks.status, noChecks.stderr).toBe(0);
    expect(noChecks.json.status).toBe('no-checks');
    expect(noChecks.json.next_action).not.toMatch(/通过|合并/);

    const pending = fixture({
      prOverrides: {
        statusCheckRollup: [
          { __typename: 'CheckRun', name: 'ci', status: 'IN_PROGRESS', conclusion: '' },
        ],
      },
    });
    const single = runCli(pending, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      pending.actualHead,
    ]);
    expect(single.status, single.stderr).toBe(0);
    expect(single.json).toMatchObject({ status: 'pending', waited_seconds: 0 });
    expect(
      logEntries(pending.ghLogPath).filter((call) => call[0] === 'pr' && call[1] === 'view'),
    ).toHaveLength(1);

    const tooLong = runCli(pending, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      pending.actualHead,
      '--wait-seconds',
      '61',
    ]);
    expect(tooLong.status).toBe(2);
    expect(tooLong.json.error.code).toBe('invalid_number');

    const started = Date.now();
    const timedOut = runCli(pending, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      pending.actualHead,
      '--wait-seconds',
      '1',
      '--poll-ms',
      '50',
    ]);
    expect(timedOut.status, timedOut.stderr).toBe(0);
    expect(timedOut.json.status).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('returns sanitized failed checks and untrusted-context guidance for a failed PR', () => {
    const fx = fixture({
      prOverrides: {
        statusCheckRollup: [
          {
            __typename: 'CheckRun',
            name: '<b>unit tests</b>',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
            detailsUrl: 'javascript:alert(1)',
            output: { summary: '<script>alert(1)</script> broken <i>fixture</i>' },
          },
        ],
      },
    });
    const failed = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(failed.status, failed.stderr).toBe(0);
    expect(failed.json).toMatchObject({
      status: 'failed',
      failed_checks_truncated: false,
      failed_checks: [
        {
          name: 'unit tests',
          conclusion: 'FAILURE',
          link: null,
          summary: 'alert(1) broken fixture',
        },
      ],
    });
    expect(failed.json.next_action).toContain('不可信');
  });

  it('rejects a closed PR and never treats it as green', () => {
    const fx = fixture({ prOverrides: { state: 'CLOSED' } });
    const result = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(result.status).toBe(2);
    expect(result.json.ok).toBe(false);
    expect(result.json.error.code).toBe('pr_not_open');
  });

  it('validates PR head before commenting and keeps dry-run identical to write', () => {
    const fx = fixture();
    const missingHead = runCli(fx, ['comment', '--pr', '38', '--body', 'CI summary']);
    expect(missingHead.status).toBe(2);
    expect(missingHead.json.error.code).toBe('expected_head_required');

    const dry = runCli(
      fx,
      ['comment', '--pr', '38', '--expected-head', fx.actualHead, '--body-file', '-', '--dry-run'],
      { input: 'line 1\u0000\nline 2' },
    );
    expect(dry.status, dry.stderr).toBe(0);
    expect(dry.json).toMatchObject({ ok: true, executed: false, dry_run: true });
    expect(dry.json.plan.target_type).toBe('pr');
    expect(dry.json.plan.body_length).toBeGreaterThan(0);
    expect(readFileSync(fx.ghConfigPath, 'utf8')).not.toContain('line 1');

    const write = runCli(
      fx,
      ['comment', '--pr', '38', '--expected-head', fx.actualHead, '--body-file', '-'],
      { input: 'line 1\u0000\nline 2' },
    );
    expect(write.status, write.stderr).toBe(0);
    expect(write.json).toMatchObject({ executed: true, dry_run: false });
    expect(write.json.plan).toEqual(dry.json.plan);
    const saved = JSON.parse(readFileSync(fx.ghConfigPath, 'utf8'));
    expect(saved.comments.at(-1).body).toContain('line 1');
    expect(saved.comments.at(-1).body).not.toContain('\u0000');
  });

  it('comments on an issue in the configured store repo and rejects a false PR head', () => {
    const fx = fixture();
    const dry = runCli(fx, ['comment', '--issue', '38', '--body', 'Issue note', '--dry-run']);
    expect(dry.status, dry.stderr).toBe(0);
    expect(dry.json.plan).toMatchObject({
      target_type: 'issue',
      repo: 'acme/planning',
      number: 38,
    });
    expect(dry.json.executed).toBe(false);

    const write = runCli(fx, ['comment', '--issue', '38', '--body', 'Issue note']);
    expect(write.status, write.stderr).toBe(0);
    expect(write.json.executed).toBe(true);
    expect(logEntries(fx.ghLogPath)).toContainEqual(
      expect.arrayContaining(['issue', 'comment', '38', '-R', 'acme/planning', '--body-file', '-']),
    );

    const wrongHead = runCli(fx, [
      'comment',
      '--pr',
      '38',
      '--expected-head',
      'f'.repeat(40),
      '--body',
      'stale head',
    ]);
    expect(wrongHead.status).toBe(2);
    expect(wrongHead.json.error.code).toBe('pr_head_mismatch');
  });

  it('exposes the manual story PR check entry with no long wait and a story-branch guard', () => {
    const fx = fixture();
    const run = (args) => {
      const result = spawnSync(process.execPath, [PR_CHECK_PATH, ...args], {
        cwd: fx.root,
        encoding: 'utf-8',
        env: {
          ...process.env,
          PATH: [join(fx.root, 'bin'), process.env.PATH].join(delimiter),
          FAKE_UV_CONFIG: fx.uvConfigPath,
          FAKE_GH_CONFIG: fx.ghConfigPath,
        },
      });
      return { ...result, json: JSON.parse(result.stdout) };
    };
    const ok = run([]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.json).toMatchObject({ status: 'green', branch: 'story/6.1-demo', repo: 'acme/demo' });
    expect(ok.json.waited_seconds).toBe(0);

    const foreignHead = run(['--expected-head', 'f'.repeat(40)]);
    expect(foreignHead.status).toBe(2);
    expect(foreignHead.json.error.code).toBe('local_head_mismatch');

    git(fx.root, ['checkout', '-b', 'feature/other']);
    const blocked = run([]);
    expect(blocked.status).toBe(2);
    expect(blocked.json.error.code).toBe('story_branch_required');
  });

  it('fails closed on PR checks when a formal branch ticket lacks live issue identity', () => {
    const missingTracker = fixture();
    writeFileSync(missingTracker.storyFile, '---\ntracker_id: ""\n---\n');
    const missingCfg = JSON.parse(readFileSync(missingTracker.uvConfigPath, 'utf8'));
    missingCfg.tickets['6.1'].tracker_id = '';
    writeFileSync(missingTracker.uvConfigPath, JSON.stringify(missingCfg, null, 2));
    const refused = runCli(missingTracker, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      missingTracker.actualHead,
    ]);
    expect(refused.status).toBe(2);
    expect(refused.json.error.code).toBe('ticket_not_published');

    const missingRemote = fixture({
      storeRepo: 'acme/demo',
      issueRemote: 'https://github.com/acme/demo/issues/38',
    });
    writeFileSync(missingRemote.storyFile, '---\ntracker_id: "38"\n---\n');
    const remoteRefused = runCli(missingRemote, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      missingRemote.actualHead,
    ]);
    expect(remoteRefused.status).toBe(2);
    expect(remoteRefused.json.error.code).toBe('remote_missing');

    const scratch = fixture({
      storeRepo: 'acme/demo',
      issueRemote: 'https://github.com/acme/demo/issues/38',
    });
    writeFileSync(
      scratch.storyFile,
      '---\ntracker_id: ""\nscratch: true\norigin: local_scratch\n---\n',
    );
    const scratchCfg = JSON.parse(readFileSync(scratch.uvConfigPath, 'utf8'));
    scratchCfg.tickets['6.1'].tracker_id = '';
    scratchCfg.tickets['6.1'].scratch = true;
    scratchCfg.tickets['6.1'].origin = 'local_scratch';
    writeFileSync(scratch.uvConfigPath, JSON.stringify(scratchCfg, null, 2));
    const allowed = runCli(scratch, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      scratch.actualHead,
    ]);
    expect(allowed.status, allowed.stderr).toBe(0);
    expect(allowed.json.issue_ref).toBeUndefined();
  });

  it('validates ticket remotes strictly and rejects number, URL, and tracker id drift', () => {
    const wrongNumber = fixture({ issueRemote: 'https://github.com/acme/planning/issues/39' });
    const numberResult = runCli(wrongNumber, ['find-issue', '--ticket', '6.1']);
    expect(numberResult.status).toBe(2);
    expect(numberResult.json.error.code).toBe('tracker_remote_mismatch');

    const invalid = fixture({
      issueRemote: 'https://github.com/acme/planning/issues/38?view=1',
    });
    const invalidResult = runCli(invalid, ['find-issue', '--ticket', '6.1']);
    expect(invalidResult.status).toBe(2);
    expect(invalidResult.json.error.code).toBe('invalid_remote');

    const leadingZero = fixture();
    writeFileSync(
      leadingZero.storyFile,
      '---\ntracker_id: "038"\nremote: "https://github.com/acme/planning/issues/38"\n---\n',
    );
    const leadingCfg = JSON.parse(readFileSync(leadingZero.uvConfigPath, 'utf8'));
    leadingCfg.tickets['6.1'].tracker_id = '038';
    writeFileSync(leadingZero.uvConfigPath, JSON.stringify(leadingCfg, null, 2));
    const leadingResult = runCli(leadingZero, ['find-issue', '--ticket', '6.1']);
    expect(leadingResult.status).toBe(2);
    expect(leadingResult.json.error.code).toBe('invalid_number');
  });

  it('keeps repo-store PR checks issue-first-free and ignores fuzzy find candidates', () => {
    const repoStore = fixture();
    writeFileSync(repoStore.storyFile, '---\ntracker_id: ""\n---\n');
    const repoCfg = JSON.parse(readFileSync(repoStore.uvConfigPath, 'utf8'));
    repoCfg.store = { store: 'repo' };
    repoCfg.tickets['6.1'].tracker_id = '';
    writeFileSync(repoStore.uvConfigPath, JSON.stringify(repoCfg, null, 2));
    const ok = runCli(repoStore, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      repoStore.actualHead,
    ]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.json.issue_ref).toBeUndefined();

    const fuzzy = fixture();
    writeFileSync(fuzzy.storyFile, '---\ntracker_id: ""\n---\n');
    const fuzzyCfg = JSON.parse(readFileSync(fuzzy.uvConfigPath, 'utf8'));
    fuzzyCfg.tickets['6'] = {
      ref: '6.1',
      file: 'story-6-1.md',
      tracker_id: '',
      story_file: fuzzy.storyFile,
      title: 'Fuzzy candidate',
    };
    delete fuzzyCfg.tickets['6.1'];
    writeFileSync(fuzzy.uvConfigPath, JSON.stringify(fuzzyCfg, null, 2));
    const ghCfg = JSON.parse(readFileSync(fuzzy.ghConfigPath, 'utf8'));
    ghCfg.prs['38'].headRefName = 'story/6-demo';
    ghCfg.prByBranch = { 'story/6-demo': '38' };
    writeFileSync(fuzzy.ghConfigPath, JSON.stringify(ghCfg, null, 2));
    const result = runCli(fuzzy, [
      'pr-checks',
      '--branch',
      'story/6-demo',
      '--expected-head',
      fuzzy.actualHead,
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json.issue_ref).toBeUndefined();
  });

  it('propagates real tickets.py find failures during PR checks', () => {
    const fx = fixture();
    const cfg = JSON.parse(readFileSync(fx.uvConfigPath, 'utf8'));
    cfg.failFind = true;
    writeFileSync(fx.uvConfigPath, JSON.stringify(cfg, null, 2));
    const result = runCli(fx, [
      'pr-checks',
      '--branch',
      'story/6.1-demo',
      '--expected-head',
      fx.actualHead,
    ]);
    expect(result.status).toBe(1);
    expect(result.json.error.code).toBe('command_failed');
    expect(result.json.error.message).toContain('simulated tickets.py find failure');
  });
});
