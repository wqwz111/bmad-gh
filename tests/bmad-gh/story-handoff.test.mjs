import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO_ROOT, 'skills/bmad-gh-story-build/scripts/story-handoff.mjs');

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf-8' });
  if (result.status !== 0) throw new Error(result.stderr || 'git failed');
  return result.stdout.trim();
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'bmad-story-handoff-'));
  cleanup.push(root);
  git(root, ['init', '-b', 'story/6.2-demo']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'Test']);
  writeFileSync(join(root, 'README.md'), '# demo\n');
  git(root, ['add', 'README.md']);
  git(root, ['commit', '-m', 'initial']);
  return { root, head: git(root, ['rev-parse', 'HEAD']) };
}

function runHandoff(fx, args) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: fx.root,
    encoding: 'utf-8',
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { ...result, json };
}

const baseArgs = (fx) => [
  '--ticket',
  '6.2',
  '--issue',
  '39',
  '--branch',
  'story/6.2-demo',
  '--worktree',
  fx.root,
];

describe('Story Build handoff contract', () => {
  it('preserves the default full Story Build flow and reports post-PR lifecycle as unexecuted', () => {
    const fx = fixture();
    const result = runHandoff(fx, baseArgs(fx));
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      schema_version: 1,
      kind: 'story-build-handoff',
      ok: true,
      ownership: 'bmad-gh',
      stop_after: null,
      branch: 'story/6.2-demo',
      head: fx.head,
      status: 'complete',
      next_owner: 'maintainer-or-autopilot',
      ticket: { ref: '6.2', issue: 39 },
    });
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual([
      'claim-issue',
      'prepare-worktree',
      'build',
      'push-branch',
      'open-pr',
      'mark-issue-review',
    ]);
    expect(result.json.side_effects.unexecuted).toEqual([
      { id: 'ci-check', stage: 'post-pr', owner: 'maintainer-or-autopilot' },
      { id: 'merge-pr', stage: 'post-pr', owner: 'maintainer-or-autopilot' },
      { id: 'sync-status', stage: 'post-pr', owner: 'maintainer-or-autopilot' },
    ]);
    expect(result.json.caller_actions).toEqual([]);
  });

  it('hands build completion to an external caller with explicit ownership and stop_after', () => {
    const fx = fixture();
    const result = runHandoff(fx, [
      ...baseArgs(fx),
      '--ownership',
      'caller',
      '--stop-after',
      'build',
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      ownership: 'caller',
      stop_after: 'build',
      status: 'handoff',
      next_owner: 'caller',
    });
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual([
      'claim-issue',
      'prepare-worktree',
      'build',
    ]);
    expect(result.json.side_effects.unexecuted.map((effect) => [effect.id, effect.owner])).toEqual([
      ['push-branch', 'caller'],
      ['open-pr', 'caller'],
      ['mark-issue-review', 'caller'],
      ['ci-check', 'caller'],
      ['merge-pr', 'caller'],
      ['sync-status', 'caller'],
    ]);
    expect(result.json.caller_actions).toEqual([
      'push-branch',
      'open-pr',
      'mark-issue-review',
      'ci-check',
      'merge-pr',
      'sync-status',
    ]);
  });

  it('defaults caller ownership to stop_after=build', () => {
    const fx = fixture();
    const result = runHandoff(fx, [...baseArgs(fx), '--ownership', 'caller']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json.stop_after).toBe('build');
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual([
      'claim-issue',
      'prepare-worktree',
      'build',
    ]);
  });

  it('pauses a bmad-gh-owned run at an explicit stop point without handing it to the caller', () => {
    const fx = fixture();
    const result = runHandoff(fx, [
      ...baseArgs(fx),
      '--ownership',
      'bmad-gh',
      '--stop-after',
      'worktree',
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({ status: 'paused', next_owner: 'bmad-gh' });
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual([
      'claim-issue',
      'prepare-worktree',
    ]);
    expect(result.json.side_effects.unexecuted.find((effect) => effect.id === 'build').owner).toBe(
      'bmad-gh',
    );
    expect(result.json.caller_actions).toEqual([]);
  });

  it('rejects invalid enum values, out-of-order completed work, and a forged head without writing marker files', () => {
    const fx = fixture();
    const before = readdirSync(fx.root).sort();
    const invalidOwnership = runHandoff(fx, [...baseArgs(fx), '--ownership', 'other']);
    expect(invalidOwnership.status).toBe(2);
    expect(invalidOwnership.json.error.code).toBe('invalid_ownership');

    const invalidStop = runHandoff(fx, [...baseArgs(fx), '--stop-after', 'review']);
    expect(invalidStop.status).toBe(2);
    expect(invalidStop.json.error.code).toBe('invalid_stop_after');

    const badCompleted = runHandoff(fx, [
      ...baseArgs(fx),
      '--ownership',
      'caller',
      '--stop-after',
      'build',
      '--completed',
      'claim-issue,open-pr',
    ]);
    expect(badCompleted.status).toBe(2);
    expect(badCompleted.json.error.code).toBe('invalid_completed');

    const forgedHead = runHandoff(fx, [...baseArgs(fx), '--head', 'f'.repeat(40)]);
    expect(forgedHead.status).toBe(2);
    expect(forgedHead.json.error.code).toBe('head_mismatch');

    expect(readdirSync(fx.root).sort()).toEqual(before);
    expect(readdirSync(fx.root).some((name) => /marker|handled/i.test(name))).toBe(false);
  });

  it('accepts a truthful partial completed prefix at a stop point', () => {
    const fx = fixture();
    const result = runHandoff(fx, [
      ...baseArgs(fx),
      '--ownership',
      'caller',
      '--stop-after',
      'worktree',
      '--completed',
      'claim-issue',
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json.status).toBe('partial');
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual(['claim-issue']);
    expect(result.json.side_effects.unexecuted[0]).toEqual({
      id: 'prepare-worktree',
      stage: 'worktree',
      owner: 'caller',
    });
  });

  it('does not report a partial completed prefix as a completed default flow', () => {
    const fx = fixture();
    const result = runHandoff(fx, [...baseArgs(fx), '--completed', 'claim-issue']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      status: 'partial',
      next_owner: 'bmad-gh',
    });
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual(['claim-issue']);
  });

  it('supports a claim-only planned branch handoff before the worktree exists', () => {
    const fx = fixture();
    const plannedWorktree = join(fx.root, 'not-created-yet');
    const result = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'claim',
      '--branch',
      'story/6.2-planned',
      '--worktree',
      plannedWorktree,
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      status: 'handoff',
      branch: 'story/6.2-planned',
      branch_source: 'planned',
      worktree_ready: false,
      head: fx.head,
    });
    expect(result.json.side_effects.executed.map((effect) => effect.id)).toEqual(['claim-issue']);
    expect(result.json.caller_actions[0]).toBe('prepare-worktree');
  });

  it('does not report the main checkout as a ready worktree at claim stop without a path', () => {
    const fx = fixture();
    const result = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'claim',
      '--branch',
      'story/6.2-demo',
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      stop_after: 'claim',
      branch: 'story/6.2-demo',
      worktree: null,
      worktree_ready: false,
    });
    expect(result.json.side_effects.unexecuted[0]).toEqual({
      id: 'prepare-worktree',
      stage: 'worktree',
      owner: 'caller',
    });
  });

  it('rejects a malformed SHA, missing worktree, and non-story branch beyond claim', () => {
    const fx = fixture();
    const badSha = runHandoff(fx, [...baseArgs(fx), '--head', 'not-a-sha']);
    expect(badSha.status).toBe(2);
    expect(badSha.json.error.code).toBe('invalid_head');

    const missingWorktree = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'build',
      '--worktree',
      join(fx.root, 'missing-worktree'),
    ]);
    expect(missingWorktree.status).toBe(2);
    expect(missingWorktree.json.error.code).toBe('worktree_missing');

    const subdirectory = join(fx.root, 'subdir');
    mkdirSync(subdirectory);
    const notRoot = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'build',
      '--branch',
      'story/6.2-demo',
      '--worktree',
      subdirectory,
    ]);
    expect(notRoot.status).toBe(2);
    expect(notRoot.json.error.code).toBe('worktree_not_root');

    const wrongBranch = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'build',
      '--branch',
      'story/6.2-other',
      '--worktree',
      fx.root,
    ]);
    expect(wrongBranch.status).toBe(2);
    expect(wrongBranch.json.error.code).toBe('branch_mismatch');
  });

  it('requires a ticket and rejects a branch that belongs to another ticket', () => {
    const fx = fixture();
    const missingTicket = runHandoff(fx, [
      '--ownership',
      'caller',
      '--stop-after',
      'claim',
      '--branch',
      'story/6.2-demo',
    ]);
    expect(missingTicket.status).toBe(2);
    expect(missingTicket.json.error.code).toBe('ticket_required');

    git(fx.root, ['checkout', '-b', 'story/9.9-other']);
    const foreignBranch = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'build',
      '--branch',
      'story/9.9-other',
      '--worktree',
      fx.root,
    ]);
    expect(foreignBranch.status).toBe(2);
    expect(foreignBranch.json.error.code).toBe('ticket_branch_mismatch');
  });

  it('accepts an existing legacy v2 branch for the same ticket beyond claim', () => {
    const fx = fixture();
    git(fx.root, ['checkout', '-b', 'story/6-2-legacy']);
    const result = runHandoff(fx, [
      '--ticket',
      '6.2',
      '--ownership',
      'caller',
      '--stop-after',
      'build',
      '--branch',
      'story/6-2-legacy',
      '--worktree',
      fx.root,
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      branch: 'story/6-2-legacy',
      status: 'handoff',
      ownership: 'caller',
    });
  });
});
