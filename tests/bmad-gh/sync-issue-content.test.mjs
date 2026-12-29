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
const SCRIPT = join(REPO_ROOT, 'skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs');
const MODULE = await import(SCRIPT);

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

const FAKE_UV = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const config = JSON.parse(fs.readFileSync(process.env.FAKE_SYNC_CONTENT_UV, 'utf8'));
const args = process.argv.slice(2);
if (config.logPath) fs.appendFileSync(config.logPath, JSON.stringify(args) + '\n');
const out = (value) => process.stdout.write(JSON.stringify(value));
if (args.includes('--no-project')) {
  out({ tickets: config.store });
  process.exit(0);
}
if (args.some((arg) => arg.endsWith('resolve_config.py'))) {
  out({ 'core.output_folder': config.outputFolder });
  process.exit(0);
}
const at = args.findIndex((arg) => arg.endsWith('tickets.py'));
if (at >= 0) {
  const rest = args.slice(at + 1);
  const command = rest.find((arg) => ['status', 'find', 'body'].includes(arg));
  if (command === 'status') {
    out(config.status);
    process.exit(0);
  }
  if (command === 'find') {
    const ref = rest.at(-1);
    const row = config.tickets?.[ref];
    if (!row) process.exit(1);
    out(row);
    process.exit(0);
  }
  if (command === 'body') {
    const ref = rest.at(-1);
    const bodyRef = config.fileRefs?.[ref] ?? ref;
    const body = config.bodies?.[bodyRef];
    if (!body) process.stderr.write('missing body ' + ref + '\n'), process.exit(1);
    out(body);
    process.exit(0);
  }
}
process.stderr.write('unexpected uv call: ' + args.join(' ') + '\n');
process.exit(1);
`;

const FAKE_GH = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const configPath = process.env.FAKE_SYNC_CONTENT_GH;
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const args = process.argv.slice(2);
if (config.logPath) fs.appendFileSync(config.logPath, JSON.stringify(args) + '\n');
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : null;
};
const save = () => fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
if (args[0] === 'repo' && args[1] === 'view') {
  const checkoutUrl = config.checkoutUrl || 'https://github.com/acme/demo';
  process.stdout.write(
    JSON.stringify({
      owner: { login: config.checkoutOwner || 'acme' },
      name: config.checkoutName || 'demo',
      defaultBranchRef: { name: config.defaultBranch || 'main' },
      url: checkoutUrl,
    }),
  );
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'view') {
  const number = String(args[2]);
  const issue = config.issues?.[number];
  if (!issue) {
    process.stderr.write('Could not resolve to an issue or pull request with the number of ' + number + '.\n');
    process.exit(1);
  }
  const countPath = configPath + '.views';
  const counts = fs.existsSync(countPath) ? JSON.parse(fs.readFileSync(countPath, 'utf8')) : {};
  counts[number] = (counts[number] ?? 0) + 1;
  fs.writeFileSync(countPath, JSON.stringify(counts));
  const mutation = config.mutateOnView?.[number]?.[String(counts[number])];
  if (mutation) {
    Object.assign(issue, mutation);
    save();
  }
  process.stdout.write(JSON.stringify({ ...issue, labels: (issue.labels ?? []).map((name) => ({ name })) }));
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'edit') {
  const number = String(args[2]);
  const issue = config.issues?.[number];
  if (!issue) process.exit(1);
  if (config.failIssueEdit?.[number]) {
    process.stderr.write('HTTP 500: simulated edit failure for issue #' + number + '\n');
    process.exit(1);
  }
  if (option('--title') !== null) issue.title = option('--title');
  if (args.includes('--body-file')) {
    issue.body = option('--body-file') === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(option('--body-file'), 'utf8');
  } else if (option('--body') !== null) {
    issue.body = option('--body');
  }
  save();
  process.stdout.write(issue.url + '\n');
  process.exit(0);
}
process.stderr.write('unexpected gh call: ' + args.join(' ') + '\n');
process.exit(1);
`;

function writeExecutable(path, content) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function fixture({
  local = {},
  remote = {},
  storeRepo = 'acme/planning',
  remoteUrl,
  checkoutUrl = 'https://github.com/acme/demo',
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-content-sync-'));
  cleanup.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(root, '_bmad', 'method', 'scripts'), { recursive: true });
  writeExecutable(join(bin, 'uv'), FAKE_UV);
  writeExecutable(join(bin, 'gh'), FAKE_GH);
  const outputFolder = join(root, '_bmad-output');
  const storyFile = join(root, 'story-content.md');
  const issueNumber = '38';
  const includeRemote = remoteUrl !== null;
  const remoteIssueUrl = includeRemote
    ? (remoteUrl ?? `https://github.com/${storeRepo}/issues/${issueNumber}`)
    : '';
  const frontmatter = ['---', `tracker_id: "${issueNumber}"`];
  if (includeRemote) frontmatter.push(`remote: "${remoteIssueUrl}"`);
  frontmatter.push('---', '# Demo', '');
  writeFileSync(storyFile, frontmatter.join('\n'));
  const uvConfigPath = join(root, 'uv.json');
  const ghConfigPath = join(root, 'gh.json');
  const uvLogPath = join(root, 'uv.log');
  const ghLogPath = join(root, 'gh.log');
  const body = {
    file: storyFile,
    title: local.title ?? 'Local title',
    body: local.body ?? 'Local body\n',
  };
  const row = {
    ref: '1.1',
    epic: 'epic-demo',
    file: 'story-demo.md',
    story_file: storyFile,
    tracker_id: issueNumber,
    title: body.title,
    status: 'built',
  };
  const uvConfig = {
    outputFolder,
    logPath: uvLogPath,
    store: { store: 'github', repo: storeRepo },
    status: { folder: 'initiative-demo', tickets: [row] },
    tickets: { 1.1: row },
    bodies: { 1.1: body },
    fileRefs: { [storyFile]: '1.1' },
  };
  const ghConfig = {
    logPath: ghLogPath,
    checkoutUrl,
    issues: {
      [issueNumber]: {
        number: Number(issueNumber),
        title: remote.title ?? body.title,
        body: remote.body ?? body.body,
        state: 'OPEN',
        labels: ['story', 'review'],
        url: remoteIssueUrl,
      },
    },
  };
  writeFileSync(uvConfigPath, JSON.stringify(uvConfig, null, 2));
  writeFileSync(ghConfigPath, JSON.stringify(ghConfig, null, 2));
  return { root, uvConfigPath, ghConfigPath, uvLogPath, ghLogPath, outputFolder, storyFile };
}

function runCli(fx, args) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: fx.root,
    encoding: 'utf-8',
    env: {
      ...process.env,
      PATH: [join(fx.root, 'bin'), process.env.PATH].join(delimiter),
      FAKE_SYNC_CONTENT_UV: fx.uvConfigPath,
      FAKE_SYNC_CONTENT_GH: fx.ghConfigPath,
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

function calls(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf-8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function mutateJson(path, fn) {
  const value = JSON.parse(readFileSync(path, 'utf8'));
  fn(value);
  writeFileSync(path, JSON.stringify(value, null, 2));
}

describe('planIssueContentSync', () => {
  const base = { title: 'Title', body: 'Body\n' };
  const changedLocal = { title: 'Title', body: 'Body changed\n' };
  const changedRemote = { title: 'Remote title', body: 'Body\n' };
  const baseHash = { content_sha256: 'base' };

  it('returns noop when local and remote match, with or without a baseline', () => {
    const noBaseline = MODULE.planIssueContentSync({ local: base, remote: base, baseline: null });
    expect(noBaseline).toMatchObject({
      action: 'noop',
      conflict: null,
      changes: { title: false, body: false },
    });
    const sameBaseline = MODULE.planIssueContentSync({
      local: base,
      remote: base,
      baseline: { ...baseHash, title_sha256: 't', body_sha256: 'b' },
    });
    expect(sameBaseline.action).toBe('noop');
  });

  it('updates only when local changed and remote still matches the baseline', () => {
    const result = MODULE.planIssueContentSync({
      local: changedLocal,
      remote: base,
      baseline: {
        title_sha256: MODULE.contentSnapshot(base.title, base.body).title_sha256,
        body_sha256: MODULE.contentSnapshot(base.title, base.body).body_sha256,
        content_sha256: MODULE.contentSnapshot(base.title, base.body).content_sha256,
      },
    });
    expect(result.action).toBe('update');
    expect(result.changes).toEqual({ title: false, body: true });
  });

  it('reports remote edits, simultaneous changes, and missing baselines as conflicts', () => {
    const snapshot = MODULE.contentSnapshot(base.title, base.body);
    const remoteEdited = MODULE.planIssueContentSync({
      local: base,
      remote: changedRemote,
      baseline: snapshot,
    });
    expect(remoteEdited.action).toBe('conflict');
    expect(remoteEdited.conflict.code).toBe('remote_edited');

    const both = MODULE.planIssueContentSync({
      local: changedLocal,
      remote: changedRemote,
      baseline: snapshot,
    });
    expect(both.action).toBe('conflict');
    expect(both.conflict.code).toBe('both_changed');

    const missing = MODULE.planIssueContentSync({
      local: changedLocal,
      remote: base,
      baseline: null,
    });
    expect(missing.action).toBe('conflict');
    expect(missing.conflict.code).toBe('baseline_missing');
  });

  it('keeps an accepted external source issue isolated until an explicit override', () => {
    const snapshot = MODULE.contentSnapshot(base.title, base.body);
    const isolated = MODULE.planIssueContentSync({
      local: changedLocal,
      remote: base,
      baseline: snapshot,
      externalSource: true,
    });
    expect(isolated.action).toBe('conflict');
    expect(isolated.conflict.code).toBe('external_feedback_source_isolated');

    const explicit = MODULE.planIssueContentSync({
      local: changedLocal,
      remote: base,
      baseline: snapshot,
      externalSource: true,
      allowExternalUpdate: true,
    });
    expect(explicit.action).toBe('update');
  });
});

describe('sync-issue-content CLI', () => {
  it('detects accepted external feedback leaves and requires an explicit update override', () => {
    const fx = fixture();
    writeFileSync(
      fx.storyFile,
      readFileSync(fx.storyFile, 'utf8').replace('---\n', '---\nfeedback_accepted: true\n'),
    );
    const isolated = runCli(fx, ['--ticket', '1.1']);
    expect(isolated.status).toBe(1);
    expect(isolated.json.items[0]).toMatchObject({
      action: 'conflict',
      conflict: { code: 'external_feedback_source_isolated' },
    });
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );

    const explicit = runCli(fx, ['--ticket', '1.1', '--allow-external-update']);
    expect(explicit.status, explicit.stderr).toBe(0);
    expect(explicit.json.ok).toBe(true);
    expect(explicit.json.items[0].conflict).toBeNull();

    const notesOnly = fixture();
    writeFileSync(
      notesOnly.storyFile,
      readFileSync(notesOnly.storyFile, 'utf8') +
        '\n## Notes\n\n- bmad-gh-feedback:accept {"source_issue":38,"requested_type":"bug"}\n',
    );
    const notesIsolated = runCli(notesOnly, ['--ticket', '1.1']);
    expect(notesIsolated.status).toBe(1);
    expect(notesIsolated.json.items[0]).toMatchObject({
      action: 'conflict',
      conflict: { code: 'external_feedback_source_isolated' },
    });
  });

  it('records a baseline, previews with dry-run, then writes the exact tickets.py body to the external store repo', () => {
    const fx = fixture();
    const initial = runCli(fx, ['--ticket', '1.1']);
    expect(initial.status, initial.stderr).toBe(0);
    expect(initial.json).toMatchObject({ ok: true, dry_run: false, repo: 'acme/planning' });
    expect(initial.json.items[0].action).toBe('noop');
    expect(existsSync(initial.json.state_file)).toBe(true);
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
    expect(calls(fx.uvLogPath).some((call) => call.includes('body'))).toBe(true);

    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].title = 'New local title';
      config.bodies['1.1'].body = '## Requirements\n\n- Updated body\n';
    });
    const preview = runCli(fx, ['--ticket', '1.1', '--dry-run']);
    expect(preview.status, preview.stderr).toBe(0);
    expect(preview.json.items[0]).toMatchObject({
      action: 'update',
      executed: false,
      changes: { title: true, body: true },
    });
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );

    const applied = runCli(fx, ['--ticket', '1.1']);
    expect(applied.status, applied.stderr).toBe(0);
    expect(applied.json.items[0]).toMatchObject({ action: 'update', executed: true });
    const edits = calls(fx.ghLogPath).filter((call) => call[0] === 'issue' && call[1] === 'edit');
    expect(edits).toHaveLength(1);
    expect(edits[0]).toEqual(
      expect.arrayContaining([
        'issue',
        'edit',
        '38',
        '-R',
        'acme/planning',
        '--title',
        'New local title',
        '--body-file',
        '-',
      ]),
    );
    const savedIssue = JSON.parse(readFileSync(fx.ghConfigPath, 'utf8')).issues['38'];
    expect(savedIssue.title).toBe('New local title');
    expect(savedIssue.body).toBe('## Requirements\n\n- Updated body\n');
    const state = readFileSync(applied.json.state_file, 'utf8');
    expect(state).not.toContain('New local title');
    expect(state).not.toContain('Updated body');
    expect(state).toContain('acme/planning#38');
  });

  it('keeps an already-recorded baseline unchanged when content sync is a pure no-op', () => {
    const fx = fixture();
    const initial = runCli(fx, ['--ticket', '1.1']);
    expect(initial.status, initial.stderr).toBe(0);

    const state = JSON.parse(readFileSync(initial.json.state_file, 'utf8'));
    state.issues['acme/planning#38'].synced_at = '2000-01-01T00:00:00.000Z';
    writeFileSync(initial.json.state_file, `${JSON.stringify(state, null, 2)}\n`);
    const before = readFileSync(initial.json.state_file, 'utf8');

    const noop = runCli(fx, ['--ticket', '1.1']);
    expect(noop.status, noop.stderr).toBe(0);
    expect(noop.json.items[0].action).toBe('noop');
    expect(readFileSync(initial.json.state_file, 'utf8')).toBe(before);
  });

  it('stops without writing on remote edits and both-sided changes', () => {
    const fx = fixture({
      local: { title: 'Base title', body: 'Base body\n' },
      remote: { title: 'Base title', body: 'Base body\n' },
    });
    expect(runCli(fx, ['--ticket', '1.1']).status).toBe(0);

    mutateJson(fx.ghConfigPath, (config) => {
      config.issues['38'].body = 'Remote manual edit\n';
    });
    const remoteOnly = runCli(fx, ['--ticket', '1.1']);
    expect(remoteOnly.status).toBe(1);
    expect(remoteOnly.json.items[0].conflict.code).toBe('remote_edited');
    expect(remoteOnly.json.items[0].executed).toBe(false);
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );

    const previewConflict = runCli(fx, ['--ticket', '1.1', '--dry-run']);
    expect(previewConflict.status, previewConflict.stderr).toBe(0);
    expect(previewConflict.json.items[0].conflict.code).toBe('remote_edited');

    mutateJson(fx.ghConfigPath, (config) => {
      config.issues['38'].body = 'Base body\n';
    });
    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'Local body two\n';
    });
    mutateJson(fx.ghConfigPath, (config) => {
      config.issues['38'].body = 'Remote manual edit\n';
    });
    const both = runCli(fx, ['--ticket', '1.1']);
    expect(both.status).toBe(1);
    expect(both.json.items[0].conflict.code).toBe('both_changed');
    expect(both.json.items[0].executed).toBe(false);
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
  });

  it('aborts the write batch when remote content changes between planning and the pre-write reread', () => {
    const fx = fixture();
    expect(runCli(fx, ['--ticket', '1.1']).status).toBe(0);
    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'Local body after baseline\n';
    });
    mutateJson(fx.ghConfigPath, (config) => {
      config.mutateOnView = { 38: { 3: { body: 'Concurrent remote edit\n' } } };
    });

    const result = runCli(fx, ['--ticket', '1.1']);
    expect(result.status).toBe(1);
    expect(result.json.items[0]).toMatchObject({
      action: 'conflict',
      executed: false,
      conflict: { code: 'remote_changed' },
    });
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
    expect(JSON.parse(readFileSync(fx.ghConfigPath, 'utf8')).issues['38'].body).toBe(
      'Concurrent remote edit\n',
    );
  });

  it('rejects a missing baseline and --check reports drift without writing', () => {
    const fx = fixture({
      local: { title: 'Local only', body: 'Local body\n' },
      remote: { title: 'Remote only', body: 'Remote body\n' },
    });
    const missing = runCli(fx, ['--ticket', '1.1']);
    expect(missing.status).toBe(1);
    expect(missing.json.items[0].conflict.code).toBe('baseline_missing');

    const clean = fixture();
    expect(runCli(clean, ['--ticket', '1.1']).status).toBe(0);
    expect(runCli(clean, ['--ticket', '1.1', '--check']).status).toBe(0);
    mutateJson(clean.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'Changed body\n';
    });
    const check = runCli(clean, ['--ticket', '1.1', '--check']);
    expect(check.status).toBe(1);
    expect(check.json.check).toBe(true);
    expect(check.json.items[0].action).toBe('update');
    expect(calls(clean.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
  });

  it('supports the default container scope and rejects a remote that points at another repository', () => {
    const ok = fixture();
    const scoped = runCli(ok, []);
    expect(scoped.status, scoped.stderr).toBe(0);
    expect(scoped.json.scope.container).toBe('initiative-demo');
    expect(scoped.json.items).toHaveLength(1);

    const mismatch = fixture({ remoteUrl: 'https://github.com/acme/demo/issues/38' });
    const result = runCli(mismatch, ['--ticket', '1.1']);
    expect(result.status).toBe(2);
    expect(result.json.error.code).toBe('remote_repo_mismatch');
  });

  it('reports both repositories and writes only to the configured issue repo', () => {
    const fx = fixture();
    expect(runCli(fx, ['--ticket', '1.1']).status).toBe(0);
    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'Cross-repo local body\n';
    });
    const result = runCli(fx, ['--ticket', '1.1', '--dry-run']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      ok: true,
      repo: 'acme/planning',
      issue_repo: 'acme/planning',
      code_repo: 'acme/demo',
      same_repo: false,
    });
    expect(result.json.items[0]).toMatchObject({ action: 'update', executed: false });
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
  });

  it('requires a remote when syncing a published ticket from an external issue repo', () => {
    const fx = fixture({ remoteUrl: null });
    const result = runCli(fx, ['--ticket', '1.1']);
    expect(result.status).toBe(2);
    expect(result.json.error.code).toBe('remote_missing');
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
  });

  it('uses host-qualified GHE repositories for issue writes', () => {
    const fx = fixture({
      storeRepo: 'ghe.example/acme/planning',
      checkoutUrl: 'https://ghe.example/acme/demo',
      remoteUrl: 'https://ghe.example/acme/planning/issues/38',
    });
    expect(runCli(fx, ['--ticket', '1.1']).status).toBe(0);
    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'GHE local body\n';
    });
    const result = runCli(fx, ['--ticket', '1.1']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      repo: 'ghe.example/acme/planning',
      issue_repo: 'ghe.example/acme/planning',
      code_repo: 'ghe.example/acme/demo',
      same_repo: false,
    });
    const edit = calls(fx.ghLogPath).find((call) => call[0] === 'issue' && call[1] === 'edit');
    expect(edit).toEqual(
      expect.arrayContaining([
        'issue',
        'edit',
        '38',
        '-R',
        'ghe.example/acme/planning',
        '--body-file',
        '-',
      ]),
    );
  });

  it('keeps explicit same-repository configuration compatible', () => {
    const fx = fixture({
      storeRepo: 'acme/demo',
      remoteUrl: 'https://github.com/acme/demo/issues/38',
    });
    const result = runCli(fx, ['--ticket', '1.1']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      repo: 'acme/demo',
      issue_repo: 'acme/demo',
      code_repo: 'acme/demo',
      same_repo: true,
    });
  });

  it('keeps an existing baseline keyed by an explicit github.com repository url', () => {
    const fx = fixture({
      storeRepo: 'github.com/acme/demo',
      remoteUrl: 'https://github.com/acme/demo/issues/38',
      local: { title: 'Base title', body: 'Base body\n' },
      remote: { title: 'Base title', body: 'Base body\n' },
    });
    const stateFile = join(fx.outputFolder, '.bmad-gh', 'issue-content-state.json');
    mkdirSync(join(fx.outputFolder, '.bmad-gh'), { recursive: true });
    writeFileSync(
      stateFile,
      JSON.stringify({
        schema_version: 1,
        issues: {
          'github.com/acme/demo#38': {
            ...MODULE.contentSnapshot('Base title', 'Base body\n'),
            synced_at: '2026-12-28T00:00:00.000Z',
          },
        },
      }),
    );
    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'Local updated body\n';
    });

    const result = runCli(fx, ['--ticket', '1.1']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json.items[0]).toMatchObject({
      action: 'update',
      executed: true,
    });
  });

  it('fails for an explicit unpublished ticket while skipping it in container scope', () => {
    const fx = fixture();
    mutateJson(fx.uvConfigPath, (config) => {
      config.tickets['1.1'].tracker_id = '';
      config.status.tickets[0].tracker_id = '';
    });
    const explicit = runCli(fx, ['--ticket', '1.1']);
    expect(explicit.status).toBe(2);
    expect(explicit.json.error.code).toBe('ticket_not_published');

    const scoped = runCli(fx, []);
    expect(scoped.status, scoped.stderr).toBe(0);
    expect(scoped.json.items[0]).toMatchObject({ action: 'skipped', reason: 'unpublished' });
  });

  it('persists the first issue baseline before a later batch edit fails', () => {
    const fx = fixture();
    const storyFile2 = join(fx.root, 'story-two.md');
    writeFileSync(
      storyFile2,
      '---\ntracker_id: "41"\nremote: "https://github.com/acme/planning/issues/41"\n---\n',
    );
    mutateJson(fx.uvConfigPath, (config) => {
      config.tickets['1.2'] = {
        ref: '1.2',
        epic: 'epic-demo',
        file: 'story-two.md',
        story_file: storyFile2,
        tracker_id: '41',
        title: 'Second title',
      };
      config.status.tickets.push({ ref: '1.2', tracker_id: '41' });
      config.bodies['1.2'] = {
        file: storyFile2,
        title: 'Second title',
        body: 'Second body\n',
      };
      config.fileRefs[storyFile2] = '1.2';
    });
    mutateJson(fx.ghConfigPath, (config) => {
      config.issues['41'] = {
        number: 41,
        title: 'Second title',
        body: 'Second body\n',
        state: 'OPEN',
        labels: ['story', 'backlog'],
        url: 'https://github.com/acme/planning/issues/41',
      };
    });
    expect(runCli(fx, []).status).toBe(0);

    mutateJson(fx.uvConfigPath, (config) => {
      config.bodies['1.1'].body = 'First updated body\n';
      config.bodies['1.2'].body = 'Second updated body\n';
    });
    mutateJson(fx.ghConfigPath, (config) => {
      config.failIssueEdit = { 41: true };
    });
    const result = runCli(fx, []);
    expect(result.status).toBe(1);
    expect(result.json.error.code).toBe('command_failed');

    const stateFile = join(fx.outputFolder, '.bmad-gh', 'issue-content-state.json');
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    expect(state.issues['acme/planning#38'].body_sha256).toBe(
      MODULE.contentSnapshot('Local title', 'First updated body\n').body_sha256,
    );
    expect(JSON.parse(readFileSync(fx.ghConfigPath, 'utf8')).issues['41'].body).toBe(
      'Second body\n',
    );
  });

  it('fails closed before writing when two tickets share one tracker_id', () => {
    const fx = fixture();
    mutateJson(fx.uvConfigPath, (config) => {
      config.tickets['1.2'] = {
        ...config.tickets['1.1'],
        ref: '1.2',
        file: 'story-duplicate.md',
      };
      config.status.tickets.push({ ref: '1.2', tracker_id: '38' });
      config.bodies['1.2'] = {
        ...config.bodies['1.1'],
        body: 'Duplicate tracker local body\n',
      };
    });
    const result = runCli(fx, []);
    expect(result.status).toBe(2);
    expect(result.json.error.code).toBe('duplicate_tracker_id');
    expect(calls(fx.ghLogPath).some((call) => call[0] === 'issue' && call[1] === 'edit')).toBe(
      false,
    );
  });

  it('fails explicitly instead of reporting a false clean for a parent container', () => {
    const fx = fixture();
    mutateJson(fx.uvConfigPath, (config) => {
      config.status = {
        folder: 'program-demo',
        initiatives: [{ slug: 'initiative-demo', folder: 'initiative-demo' }],
      };
    });
    const result = runCli(fx, []);
    expect(result.status).toBe(2);
    expect(result.json.error.code).toBe('parent_container_unsupported');
  });
});
