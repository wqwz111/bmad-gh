import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  branchPatterns,
  buildWorkflowEventPlan,
  DEFAULT_STATUS_LABELS,
  listContainers,
  parseRepo,
  parseRepositoryDispatchPayload,
  planAdoption,
  planSync,
  planV2Labels,
  sameRepo,
  statusLabelsOn,
  storeConfigFrom,
  ticketFilePath,
  trackerStatusFor,
  v2KeyToRef,
  withLabelEdit,
} from '../../skills/bmad-gh-story-sync/scripts/sync-github-status.mjs';

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../.github/scripts/bmad-story-sync.mjs',
);

const labels = (...names) => names.map((name) => ({ name }));
const openIssue = (number, ...names) => ({ number, state: 'OPEN', labels: labels(...names) });
const closedIssue = (number, stateReason = 'COMPLETED', ...names) => ({
  number,
  state: 'CLOSED',
  stateReason,
  labels: labels(...names),
});

// ---------------------------------------------------------------------------
// storeConfigFrom / parseRepo / sameRepo
// ---------------------------------------------------------------------------

describe('storeConfigFrom', () => {
  it('defaults to the repo store and Sofia status labels when there is no file', () => {
    expect(storeConfigFrom({})).toEqual({
      store: 'repo',
      repo: '',
      statusLabels: DEFAULT_STATUS_LABELS,
      storyTypeLabel: 'story',
    });
  });

  it('reads store and repo from [tickets]', () => {
    const config = storeConfigFrom({ tickets: { store: 'github', repo: 'acme/shop' } });
    expect(config.store).toBe('github');
    expect(config.repo).toBe('acme/shop');
  });

  it('overrides status labels from [tickets.status], keeping the rest', () => {
    const config = storeConfigFrom({ tickets: { status: { review: 'status: review' } } });
    expect(config.statusLabels).toEqual({ ...DEFAULT_STATUS_LABELS, review: 'status: review' });
  });

  it('ignores done and dropped, which are closed states rather than labels', () => {
    const config = storeConfigFrom({
      tickets: { status: { done: 'closed', dropped: 'closed: not planned' } },
    });
    expect(config.statusLabels).toEqual(DEFAULT_STATUS_LABELS);
  });

  it('reads the story type label from [tickets.types]', () => {
    expect(storeConfigFrom({ tickets: { types: { story: 'type: story' } } }).storyTypeLabel).toBe(
      'type: story',
    );
  });

  it('keeps the default for an empty or non-string value', () => {
    const config = storeConfigFrom({ tickets: { store: '', repo: 7, status: { review: '' } } });
    expect(config).toMatchObject({ store: 'repo', repo: '' });
    expect(config.statusLabels.review).toBe('review');
  });
});

describe('parseRepo / sameRepo', () => {
  it('splits OWNER/REPO, with an optional host', () => {
    expect(parseRepo('acme/shop')).toEqual({ host: '', owner: 'acme', name: 'shop' });
    expect(parseRepo('ghe.acme.com/acme/shop')).toEqual({
      host: 'ghe.acme.com',
      owner: 'acme',
      name: 'shop',
    });
  });

  it('returns null for anything else', () => {
    expect(parseRepo('')).toBeNull();
    expect(parseRepo('shop')).toBeNull();
    expect(parseRepo('acme//shop')).toBeNull();
  });

  it('compares repositories ignoring case and host', () => {
    expect(sameRepo('Acme/Shop', 'acme/shop')).toBe(true);
    expect(sameRepo('github.com/acme/shop', 'acme/shop')).toBe(true);
    expect(sameRepo('acme/planning', 'acme/shop')).toBe(false);
    expect(sameRepo('acme/shop', 'ghe.example/acme/shop')).toBe(true);
    expect(sameRepo('', 'acme/shop')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// trackerStatusFor / statusLabelsOn
// ---------------------------------------------------------------------------

describe('trackerStatusFor', () => {
  it('maps an open issue with no status label to backlog', () => {
    expect(trackerStatusFor(openIssue(1, 'story'))).toBe('backlog');
  });

  it('maps status labels on open issues', () => {
    expect(trackerStatusFor(openIssue(1, 'in-progress'))).toBe('in-progress');
    expect(trackerStatusFor(openIssue(1, 'review'))).toBe('review');
  });

  it('prefers the most advanced status when several labels remain', () => {
    expect(trackerStatusFor(openIssue(1, 'backlog', 'review', 'in-progress'))).toBe('review');
  });

  it('matches labels case-insensitively', () => {
    expect(trackerStatusFor(openIssue(1, 'In-Progress'))).toBe('in-progress');
  });

  it('honours custom status label names', () => {
    const custom = { ...DEFAULT_STATUS_LABELS, review: 'needs review' };
    expect(trackerStatusFor(openIssue(1, 'needs review'), custom)).toBe('review');
    expect(trackerStatusFor(openIssue(1, 'review'), custom)).toBe('backlog');
  });

  it('maps closed issues: completed is done, not planned and duplicate are dropped', () => {
    expect(trackerStatusFor(closedIssue(1, 'COMPLETED'))).toBe('done');
    expect(trackerStatusFor(closedIssue(1, null))).toBe('done');
    expect(trackerStatusFor(closedIssue(1, 'NOT_PLANNED'))).toBe('dropped');
    expect(trackerStatusFor(closedIssue(1, 'DUPLICATE'))).toBe('dropped');
  });
});

describe('statusLabelsOn', () => {
  it('returns only status labels, spelled as on the issue', () => {
    expect(statusLabelsOn(openIssue(1, 'story', 'Review', 'P1'))).toEqual(['Review']);
  });
});

// ---------------------------------------------------------------------------
// listContainers
// ---------------------------------------------------------------------------

describe('listContainers', () => {
  let out;
  const container = (...parts) => {
    const dir = join(out, ...parts);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${parts.at(-1)}.md`), '---\ntype: x\n---\n');
    return dir;
  };

  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'bmad-out-'));
  });
  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
  });

  it('returns nothing for a missing output folder', () => {
    expect(listContainers(join(out, 'nope'))).toEqual([]);
  });

  it('lists top-level initiatives and standalone epics, then backlog', () => {
    const shop = container('initiative-shop');
    const fix = container('epic-quick-fix');
    mkdirSync(join(out, 'backlog'));
    expect(listContainers(out)).toEqual([fix, shop, join(out, 'backlog')]);
  });

  it('skips folders without their own <name>.md and non-container folders', () => {
    mkdirSync(join(out, 'initiative-half'));
    mkdirSync(join(out, 'archive-old'));
    container('initiative-real');
    expect(listContainers(out)).toEqual([join(out, 'initiative-real')]);
  });

  it('descends into the initiatives of a program and skips the program itself', () => {
    container('program-retail');
    const a = container('program-retail', 'tickets', 'initiative-a');
    const b = container('program-retail', 'tickets', 'initiative-b');
    expect(listContainers(out)).toEqual([a, b]);
  });

  it('skips a program with no initiatives yet', () => {
    container('program-empty');
    expect(listContainers(out)).toEqual([]);
  });

  describe('ticketFilePath', () => {
    it('finds a leaf in an epic of an initiative', () => {
      const shop = container('initiative-shop');
      const cart = container('initiative-shop', 'tickets', 'epic-cart');
      expect(ticketFilePath(shop, 'epic-cart', 'story-a.md')).toBe(
        join(cart, 'tickets', 'story-a.md'),
      );
    });

    it('finds a leaf directly under its container', () => {
      const fix = container('epic-quick-fix');
      expect(ticketFilePath(fix, 'epic-quick-fix', 'story-a.md')).toBe(
        join(fix, 'tickets', 'story-a.md'),
      );
      expect(ticketFilePath(fix, undefined, 'story-a.md')).toBe(join(fix, 'tickets', 'story-a.md'));
    });

    it('finds a backlog leaf in the backlog folder itself', () => {
      const backlog = join(out, 'backlog');
      mkdirSync(backlog);
      expect(ticketFilePath(backlog, 'backlog', 'bug-x.md')).toBe(join(backlog, 'bug-x.md'));
    });
  });
});

// ---------------------------------------------------------------------------
// branchPatterns
// ---------------------------------------------------------------------------

describe('branchPatterns', () => {
  const ticket = (over) => ({ container: '/out/initiative-shop', ref: '1.2', file: null, ...over });

  it('matches the current branch of a ticket ref, and its legacy v2 form', () => {
    expect(branchPatterns(ticket())).toEqual(['story/1.2-*', 'story/1-2-*']);
    expect(branchPatterns(ticket({ ref: '2.6a' }))).toEqual(['story/2.6a-*', 'story/2-6a-*']);
  });

  it('matches a bare id, the ref in a standalone epic or an initiative without epics', () => {
    expect(branchPatterns(ticket({ container: '/out/epic-quick-fix', ref: '3' }))).toEqual([
      'story/3-*',
    ]);
  });

  it('names a backlog ticket by its file, whatever id it carries', () => {
    expect(
      branchPatterns(ticket({ container: '/out/backlog', ref: '2', file: 'bug-login-crash.md' })),
    ).toEqual(['story/bug-login-crash']);
  });

  it('names a ticket whose ref is its file by that file', () => {
    expect(branchPatterns(ticket({ ref: 'story-loose.md', file: 'story-loose.md' }))).toEqual([
      'story/story-loose',
    ]);
  });
});

// ---------------------------------------------------------------------------
// planSync
// ---------------------------------------------------------------------------

describe('planSync', () => {
  const ticket = (over) => ({
    container: '/out/initiative-shop',
    epic: 'epic-cart',
    ref: '1.1',
    title: 'Add to cart',
    tracker_id: '11',
    tracker_status: 'backlog',
    state: 'backlog',
    assignee: '',
    ...over,
  });
  const issuesOf = (...list) => new Map(list.map((i) => [i.number, i]));
  const options = (over = {}) => ({
    statusLabels: DEFAULT_STATUS_LABELS,
    mergedPrFor: vi.fn(() => '42'),
    ...over,
  });

  it('does nothing when the tree already matches GitHub', () => {
    const plan = planSync([ticket()], issuesOf(openIssue(11, 'backlog')), options());
    expect(plan.mirror.size).toBe(0);
    expect(plan.synced).toEqual([]);
  });

  it('mirrors a status label change', () => {
    const plan = planSync([ticket()], issuesOf(openIssue(11, 'in-progress')), options());
    expect(plan.mirror.get('/out/initiative-shop')).toEqual([
      { tracker_id: '11', tracker_status: 'in-progress' },
    ]);
    expect(plan.synced).toEqual([
      { ref: '1.1', title: 'Add to cart', tracker_id: '11', from: 'backlog', to: 'in-progress' },
    ]);
  });

  it('mirrors the first assignee, and clears one that GitHub no longer shows', () => {
    const assigned = { ...openIssue(11, 'backlog'), assignees: [{ login: 'ada' }] };
    expect(
      planSync([ticket()], issuesOf(assigned), options()).mirror.get('/out/initiative-shop'),
    ).toEqual([{ tracker_id: '11', assignee: 'ada' }]);
    const cleared = planSync(
      [ticket({ assignee: 'ada' })],
      issuesOf(openIssue(11, 'backlog')),
      options(),
    );
    expect(cleared.mirror.get('/out/initiative-shop')).toEqual([
      { tracker_id: '11', assignee: '' },
    ]);
  });

  it('marks a ticket done only when a merged PR closed its issue', () => {
    const opts = options();
    const plan = planSync(
      [ticket({ tracker_status: 'review' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      opts,
    );
    expect(opts.mergedPrFor).toHaveBeenCalledWith(11);
    expect(plan.synced).toEqual([
      { ref: '1.1', title: 'Add to cart', tracker_id: '11', from: 'review', to: 'done', pr: '42' },
    ]);
    expect(plan.labelRemovals).toEqual([{ number: 11, labels: ['review'] }]);
  });

  it('asks the user about an issue closed without a merged PR, and writes nothing for it', () => {
    const plan = planSync(
      [ticket({ tracker_status: 'review', assignee: 'ada' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      options({ mergedPrFor: () => null }),
    );
    expect(plan.needsDecision).toEqual([{ ref: '1.1', title: 'Add to cart', tracker_id: '11' }]);
    expect(plan.synced).toEqual([]);
    expect(plan.mirror.size).toBe(0);
    expect(plan.labelRemovals).toEqual([]);
  });

  it('marks a close the user accepted as done without looking for a PR', () => {
    const opts = options({ mergedPrFor: vi.fn(() => null), accepted: new Set([11]) });
    const plan = planSync([ticket()], issuesOf(closedIssue(11)), opts);
    expect(opts.mergedPrFor).not.toHaveBeenCalled();
    expect(plan.synced[0]).toMatchObject({ to: 'done', pr: 'manual-close' });
  });

  it('does not look for a PR again once the ticket is done, but still cleans its labels', () => {
    const opts = options();
    const plan = planSync(
      [ticket({ tracker_status: 'done', state: 'done' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      opts,
    );
    expect(opts.mergedPrFor).not.toHaveBeenCalled();
    expect(plan.synced).toEqual([]);
    expect(plan.labelRemovals).toEqual([{ number: 11, labels: ['review'] }]);
  });

  it('mirrors dropped for an issue closed as not planned, without a PR check', () => {
    const opts = options();
    const plan = planSync([ticket()], issuesOf(closedIssue(11, 'NOT_PLANNED')), opts);
    expect(opts.mergedPrFor).not.toHaveBeenCalled();
    expect(plan.synced[0]).toMatchObject({ to: 'dropped' });
  });

  it('reopens: a done ticket whose issue is open again goes back to its label', () => {
    const plan = planSync(
      [ticket({ tracker_status: 'done', state: 'done' })],
      issuesOf(openIssue(11, 'in-progress')),
      options(),
    );
    expect(plan.synced[0]).toMatchObject({ from: 'done', to: 'in-progress' });
  });

  it('keeps accepted external feedback local state unchanged on remote label edits and reopens', () => {
    const openEdit = planSync(
      [ticket({ accepted_feedback: true })],
      issuesOf(openIssue(11, 'in-progress')),
      options(),
    );
    expect(openEdit.mirror.size).toBe(0);
    expect(openEdit.synced).toEqual([]);

    const reopened = planSync(
      [ticket({ accepted_feedback: true, tracker_status: 'done', state: 'done' })],
      issuesOf(openIssue(11, 'backlog')),
      options(),
    );
    expect(reopened.mirror.size).toBe(0);
    expect(reopened.needsDecision).toEqual([
      {
        ref: '1.1',
        title: 'Add to cart',
        tracker_id: '11',
        reason: 'external_feedback_reopen_conflict',
      },
    ]);
  });

  it('requires merged PR or explicit acceptance before completing accepted external feedback', () => {
    const notPlanned = planSync(
      [ticket({ accepted_feedback: true })],
      issuesOf(closedIssue(11, 'NOT_PLANNED')),
      options(),
    );
    expect(notPlanned.mirror.size).toBe(0);
    expect(notPlanned.needsDecision[0]).toMatchObject({
      reason: 'external_feedback_not_planned_close',
    });

    const unmerged = planSync(
      [ticket({ accepted_feedback: true, tracker_status: 'review' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      options({ mergedPrFor: () => null }),
    );
    expect(unmerged.mirror.size).toBe(0);
    expect(unmerged.needsDecision[0]).toMatchObject({ reason: 'external_feedback_unmerged_close' });

    const accepted = planSync(
      [ticket({ accepted_feedback: true, tracker_status: 'review' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      options({ mergedPrFor: () => null, accepted: new Set([11]) }),
    );
    expect(accepted.synced[0]).toMatchObject({ to: 'done', pr: 'manual-close' });

    const merged = planSync(
      [ticket({ accepted_feedback: true, tracker_status: 'review' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      options({ mergedPrFor: () => '42' }),
    );
    expect(merged.synced[0]).toMatchObject({ to: 'done', pr: '42' });
    expect(merged.labelRemovals).toEqual([{ number: 11, labels: ['review'] }]);
  });

  it('skips unpublished tickets and reports issues that no longer exist', () => {
    const plan = planSync(
      [ticket({ tracker_id: '' }), ticket({ ref: '1.2', tracker_id: '99' })],
      issuesOf(),
      options(),
    );
    expect(plan.missing).toEqual([{ ref: '1.2', title: 'Add to cart', tracker_id: '99' }]);
    expect(plan.mirror.size).toBe(0);
  });

  it('groups mirror items by container', () => {
    const plan = planSync(
      [
        ticket(),
        ticket({ container: '/out/backlog', epic: 'backlog', ref: 'bug-x.md', tracker_id: '12' }),
      ],
      issuesOf(openIssue(11, 'review'), openIssue(12, 'review')),
      options(),
    );
    expect([...plan.mirror.keys()]).toEqual(['/out/initiative-shop', '/out/backlog']);
  });

  it('reports an epic this sync finished, counting dropped tickets as finished', () => {
    const plan = planSync(
      [
        ticket({ tracker_status: 'review' }),
        ticket({ ref: '1.2', tracker_id: '12', tracker_status: 'dropped', state: 'dropped' }),
      ],
      issuesOf(closedIssue(11), closedIssue(12, 'NOT_PLANNED')),
      options(),
    );
    expect(plan.epicsComplete).toEqual([{ container: 'initiative-shop', epic: 'epic-cart' }]);
  });

  it('reports an epic when its final open ticket becomes dropped', () => {
    const plan = planSync(
      [
        ticket({ tracker_status: 'done', state: 'done' }),
        ticket({ ref: '1.2', tracker_id: '12', tracker_status: 'review', state: 'review' }),
      ],
      issuesOf(closedIssue(11), closedIssue(12, 'NOT_PLANNED')),
      options(),
    );
    expect(plan.epicsComplete).toEqual([{ container: 'initiative-shop', epic: 'epic-cart' }]);
  });

  it('does not report an epic again once it was already finished', () => {
    const plan = planSync(
      [ticket({ tracker_status: 'done', state: 'done' })],
      issuesOf(closedIssue(11)),
      options(),
    );
    expect(plan.epicsComplete).toEqual([]);
  });

  it('does not report an epic with a ticket still open', () => {
    const plan = planSync(
      [ticket({ tracker_status: 'review' }), ticket({ ref: '1.2', tracker_id: '12' })],
      issuesOf(closedIssue(11), openIssue(12, 'backlog')),
      options(),
    );
    expect(plan.epicsComplete).toEqual([]);
  });

  it('does not report the backlog, or an initiative without epics, as a finished epic', () => {
    const plan = planSync(
      [
        ticket({ container: '/out/backlog', epic: 'backlog', ref: 'bug-x.md' }),
        ticket({ container: '/out/initiative-flat', epic: 'initiative-flat', tracker_id: '12' }),
      ],
      issuesOf(closedIssue(11), closedIssue(12)),
      options(),
    );
    expect(plan.synced.map((s) => s.to)).toEqual(['done', 'done']);
    expect(plan.epicsComplete).toEqual([]);
  });

  it('reports a finished standalone epic', () => {
    const plan = planSync(
      [ticket({ container: '/out/epic-quick-fix', epic: 'epic-quick-fix', ref: '3' })],
      issuesOf(closedIssue(11)),
      options(),
    );
    expect(plan.epicsComplete).toEqual([{ container: 'epic-quick-fix', epic: 'epic-quick-fix' }]);
  });

  it('lists every done ticket with its container and branch patterns, for worktree cleanup', () => {
    const plan = planSync(
      [
        ticket({ tracker_status: 'review' }),
        ticket({ ref: '1.2', tracker_id: '12', tracker_status: 'done', state: 'done' }),
        ticket({ ref: '1.3', tracker_id: '13' }),
        ticket({
          container: '/out/backlog',
          epic: 'backlog',
          ref: '2',
          file: 'bug-x.md',
          tracker_id: '14',
          title: 'X',
        }),
      ],
      issuesOf(closedIssue(11), closedIssue(12), openIssue(13), closedIssue(14)),
      options(),
    );
    expect(plan.doneTickets).toEqual([
      {
        container: 'initiative-shop',
        ref: '1.1',
        title: 'Add to cart',
        branches: ['story/1.1-*', 'story/1-1-*'],
      },
      {
        container: 'initiative-shop',
        ref: '1.2',
        title: 'Add to cart',
        branches: ['story/1.2-*', 'story/1-2-*'],
      },
      { container: 'backlog', ref: '2', title: 'X', branches: ['story/bug-x'] },
    ]);
  });

  it('removes stale status labels from closed issues that are not tickets', () => {
    const plan = planSync(
      [ticket()],
      issuesOf(
        openIssue(11, 'backlog'),
        closedIssue(40, 'COMPLETED', 'in-progress', 'bug'),
        closedIssue(41, 'NOT_PLANNED', 'Review'),
        closedIssue(42, 'COMPLETED', 'bug'),
        openIssue(43, 'in-progress'),
      ),
      options(),
    );
    expect(plan.labelRemovals).toEqual([
      { number: 40, labels: ['in-progress'] },
      { number: 41, labels: ['Review'] },
    ]);
    expect(plan.synced).toEqual([]);
  });

  it('keeps the labels of a ticket issue that waits for the user, even though it is closed', () => {
    const plan = planSync(
      [ticket({ tracker_status: 'review' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      options({ mergedPrFor: () => null }),
    );
    expect(plan.labelRemovals).toEqual([]);
  });

  it('syncs only the named issue, without reporting the others as missing', () => {
    const plan = planSync(
      [ticket({ tracker_status: 'review' }), ticket({ ref: '1.2', tracker_id: '12' })],
      issuesOf(closedIssue(11, 'COMPLETED', 'review')),
      options({ only: new Set([11]) }),
    );
    expect(plan.synced.map((s) => s.ref)).toEqual(['1.1']);
    expect(plan.missing).toEqual([]);
    // 1.2 is still open in the tree, so the epic is not finished.
    expect(plan.epicsComplete).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Adopting legacy v2 issues
// ---------------------------------------------------------------------------

describe('v2KeyToRef', () => {
  it('turns a 2.x story id into the migrated ticket ref', () => {
    expect(v2KeyToRef('1-2')).toBe('1.2');
    expect(v2KeyToRef('12-10')).toBe('12.10');
    expect(v2KeyToRef('2-6a')).toBe('2.6a');
  });

  it('rejects anything else', () => {
    expect(v2KeyToRef('1-2-slug')).toBeNull();
    expect(v2KeyToRef('epic-1')).toBeNull();
    expect(v2KeyToRef('12')).toBeNull();
  });
});

describe('planAdoption', () => {
  const refs = new Set(['1.1', '1.2']);

  it('links each issue to its ticket by ref, with its url as remote', () => {
    const { items, unmatched, invalid } = planAdoption(
      {
        '1-1': { number: 4, url: 'https://github.com/a/b/issues/4' },
        '1-2': { number: 5 },
      },
      refs,
    );
    expect(items).toEqual([
      { ref: '1.1', tracker_id: '4', remote: 'https://github.com/a/b/issues/4' },
      { ref: '1.2', tracker_id: '5' },
    ]);
    expect(unmatched).toEqual([]);
    expect(invalid).toEqual([]);
  });

  it('reports a story with no ticket as unmatched, and never sends it to mirror', () => {
    const { items, unmatched } = planAdoption(
      { '1-1': { number: 4 }, '3-4': { number: 9, url: 'u' } },
      refs,
    );
    expect(items).toEqual([{ ref: '1.1', tracker_id: '4' }]);
    expect(unmatched).toEqual([{ ref: '3.4', tracker_id: '9' }]);
  });

  it('reports keys it cannot adopt, including dry-run and failed entries', () => {
    const { items, invalid } = planAdoption(
      {
        'bad-key-x': { number: 4 },
        '1-3': { number: 0, url: 'dry-run' },
        '1-4': { number: null, url: 'x', error: 'unparseable-url' },
      },
      refs,
    );
    expect(items).toEqual([]);
    expect(invalid).toEqual(['bad-key-x', '1-3', '1-4']);
  });
});

describe('planV2Labels', () => {
  it('swaps a 2.x status label for Sofia’s and adds the story type', () => {
    expect(planV2Labels(openIssue(4, 'enhancement', 'status:in-progress'))).toEqual({
      number: 4,
      add: ['story', 'in-progress'],
      remove: ['status:in-progress'],
    });
  });

  it('puts status:ready stories in backlog, as BMad v7 has no ready label', () => {
    expect(planV2Labels(openIssue(4, 'status:ready')).add).toEqual(['story', 'backlog']);
  });

  it('gives an open issue with no status label the backlog label', () => {
    expect(planV2Labels(openIssue(4, 'story'))).toEqual({
      number: 4,
      add: ['backlog'],
      remove: [],
    });
  });

  it('removes status labels from closed issues without adding one', () => {
    expect(planV2Labels(closedIssue(4, 'COMPLETED', 'status:done'))).toEqual({
      number: 4,
      add: ['story'],
      remove: ['status:done'],
    });
  });

  it('uses the store’s label names', () => {
    const edit = planV2Labels(openIssue(4, 'status:review'), {
      statusLabels: { ...DEFAULT_STATUS_LABELS, review: 'needs review' },
      storyTypeLabel: 'type: story',
    });
    expect(edit.add).toEqual(['type: story', 'needs review']);
  });

  it('returns null when the issue already carries Sofia’s labels', () => {
    expect(planV2Labels(openIssue(4, 'story', 'review'))).toBeNull();
  });

  it('treats Object prototype names as ordinary non-status labels', () => {
    expect(planV2Labels(openIssue(4, 'constructor'))).toEqual({
      number: 4,
      add: ['story', 'backlog'],
      remove: [],
    });
    expect(planV2Labels(closedIssue(4, 'COMPLETED', 'toString'))).toEqual({
      number: 4,
      add: ['story'],
      remove: [],
    });
  });
});

describe('withLabelEdit', () => {
  it('shows an issue as it reads after a label edit, matching removals case-insensitively', () => {
    const issue = openIssue(4, 'enhancement', 'Status:In-Progress');
    const edited = withLabelEdit(issue, {
      add: ['story', 'in-progress'],
      remove: ['status:in-progress'],
    });
    expect(edited.labels.map((l) => l.name)).toEqual(['enhancement', 'story', 'in-progress']);
    expect(trackerStatusFor(edited)).toBe('in-progress');
    expect(issue.labels).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// CLI modes (fake uv and gh executables)
// ---------------------------------------------------------------------------

const FAKE_UV = String.raw`#!/usr/bin/env node
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { basename } from 'node:path';

const configPath = process.env.FAKE_SYNC_CONFIG;
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const args = process.argv.slice(2);
const SECRET_ENV_NAMES = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'TICKET_ISSUE_TOKEN', 'TICKET_BRIDGE_TOKEN', 'TICKET_SYNC_DEPLOY_KEY', 'AUTOPILOT_GITHUB_TOKEN'];
const secretEnv = () => Object.fromEntries(SECRET_ENV_NAMES.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
const log = (entry) => appendFileSync(config.logPath, JSON.stringify({ ...entry, secretEnv: secretEnv() }) + '\n');
const FRONTMATTER_FIELDS = [
  'tracker_id',
  'remote',
  'origin',
  'admitted_at',
  'admitted_from_hash',
  'tracker_status',
  'assignee',
];
const out = (text) => writeSync(1, text);
const fail = (text) => writeSync(2, text);

function renderValue(key, value) {
  if (value === '' || value === undefined || value === null) return null;
  if (key === 'tracker_status') return key + ': ' + String(value);
  return key + ': ' + JSON.stringify(String(value));
}

function ticketText(row) {
  const lines = ['---'];
  if (row.id !== undefined) lines.push('id: ' + row.id);
  lines.push('type: ' + (row.type ?? 'story'));
  lines.push('title: ' + JSON.stringify(String(row.title ?? row.file ?? row.ref)));
  for (const key of FRONTMATTER_FIELDS) {
    const rendered = renderValue(key, key === 'tracker_status' ? row[key] || '' : row[key]);
    if (rendered) lines.push(rendered);
  }
  lines.push('---', '# ' + String(row.title ?? row.file ?? row.ref), '');
  return lines.join('\n');
}

function editFrontmatter(path, values) {
  const raw = readFileSync(path, 'utf8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) throw new Error('ticket has no frontmatter: ' + path);
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = match[1].split(/\r?\n/);
  for (const key of FRONTMATTER_FIELDS) {
    if (!(key in values)) continue;
    const rendered = renderValue(key, values[key]);
    const at = lines.findIndex((line) => line.startsWith(key + ':'));
    if (rendered === null) {
      if (at >= 0) lines.splice(at, 1);
    } else if (at >= 0) {
      lines[at] = rendered;
    } else {
      lines.push(rendered);
    }
  }
  const next =
    raw.slice(0, match.index) +
    '---' +
    newline +
    lines.join(newline) +
    newline +
    '---' +
    raw.slice(match.index + match[0].length);
  writeFileSync(path, next);
}

if (args.includes('--no-project')) {
  config.storeConfigSecretEnv = [...(config.storeConfigSecretEnv ?? []), secretEnv()];
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  out(JSON.stringify({ tickets: config.store }));
  process.exit(0);
}
if (args.some((arg) => arg.endsWith('resolve_config.py'))) {
  out(JSON.stringify({ 'core.output_folder': config.outputFolder }));
  process.exit(0);
}
const ticketsAt = args.findIndex((arg) => arg.endsWith('tickets.py'));
if (ticketsAt >= 0) {
  const rest = args.slice(ticketsAt + 1);
  const statusAt = rest.indexOf('status');
  const mirrorAt = rest.indexOf('mirror');
  if (statusAt >= 0) {
    const container = rest[statusAt + 1];
    log({ cmd: 'tickets.py', args: rest.slice(statusAt) });
    if (config.failStatus) {
      fail('simulated tickets.py status failure\n');
      process.exit(1);
    }
    out(JSON.stringify(container ? { tickets: config.tickets[container] ?? [] } : config.active));
    process.exit(0);
  }
  if (mirrorAt >= 0) {
    const container = rest[mirrorAt + 1];
    const items = JSON.parse(readFileSync(0, 'utf8'));
    log({ cmd: 'tickets.py', args: rest.slice(mirrorAt), items });
    const containerName = basename(container);
    if (
      (config.failMirrorContainers ?? []).some(
        (name) => name === containerName || name === container,
      )
    ) {
      fail('simulated tickets.py mirror failure for ' + containerName + '\n');
      process.exit(1);
    }
    const rows = config.tickets[container] ?? config.active.tickets ?? [];
    const mirrored = [];
    for (const item of items) {
      const row =
        rows.find((candidate) => candidate.ref === item.ref) ??
        rows.find((candidate) => String(candidate.tracker_id ?? '') === String(item.tracker_id ?? ''));
      if (!row) continue;
      const path = config.filePaths?.[container + '\u0000' + row.ref];
      if (!path) {
        fail('missing fixture path for ' + containerName + '/' + row.ref + '\n');
        process.exit(1);
      }
      const pulled = !row.file;
      const values = {};
      for (const key of FRONTMATTER_FIELDS) {
        if (item[key] !== undefined) {
          values[key] = item[key];
          row[key] = item[key];
        }
      }
      if (item.tracker_status !== undefined) row.state = item.tracker_status;
      if (pulled) {
        writeFileSync(path, ticketText(row));
        row.file = basename(path);
      } else {
        editFrontmatter(path, values);
      }
      if (config.mirrorChmod !== null && config.mirrorChmod !== undefined) {
        chmodSync(path, config.mirrorChmod);
      }
      mirrored.push({ ref: row.ref, file: row.file, pulled });
    }
    if (config.failMirrorAfterWrite) {
      fail('simulated partial tickets.py mirror failure for ' + containerName + '\n');
      process.exit(1);
    }
    for (const [file, text] of Object.entries(config.mirrorExtraWrites ?? {})) {
      writeFileSync(file, text);
    }
    for (const file of config.replaceWithDirectory ?? []) {
      unlinkSync(file);
      mkdirSync(file, { recursive: true });
    }
    for (const [file, target] of Object.entries(config.replaceWithSymlink ?? {})) {
      unlinkSync(file);
      symlinkSync(target, file);
    }
    if (config.active && basename(container) === config.active.folder) {
      config.active.tickets = rows;
    }
    writeFileSync(configPath, JSON.stringify(config, null, 2));
    out(JSON.stringify({ mirrored }));
    process.exit(0);
  }
}
fail('unexpected fake uv invocation: ' + JSON.stringify(args) + '\n');
process.exit(1);
`;

const FAKE_GH = String.raw`#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync, writeSync } from 'node:fs';

const configPath = process.env.FAKE_SYNC_CONFIG;
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const args = process.argv.slice(2);
const SECRET_ENV_NAMES = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'TICKET_ISSUE_TOKEN', 'TICKET_BRIDGE_TOKEN', 'TICKET_SYNC_DEPLOY_KEY', 'AUTOPILOT_GITHUB_TOKEN'];
const secretEnv = () => Object.fromEntries(SECRET_ENV_NAMES.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
const log = (entry) => appendFileSync(config.logPath, JSON.stringify({ ...entry, ghRepo: process.env.GH_REPO || null, ghHost: process.env.GH_HOST || null, secretEnv: secretEnv() }) + '\n');
const persist = () => writeFileSync(configPath, JSON.stringify(config, null, 2));
const out = (text) => writeSync(1, text);
const fail = (text) => writeSync(2, text);

function flagValues(flag) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === flag && args[index + 1] !== undefined) values.push(args[index + 1]);
  }
  return values;
}

if (args[0] === 'issue' && args[1] === 'list') {
  log({ cmd: 'gh', args });
  out(JSON.stringify(config.issues));
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'view') {
  const number = Number(args[2]);
  log({ cmd: 'gh', args });
  const issue = config.issues.find((entry) => entry.number === number);
  if (!issue) {
    const failure = config.issueViewError ?? 'GraphQL: Could not resolve to an Issue with the number of ' + number + '. (repository.issue)';
    fail(failure + String.fromCharCode(10));
    process.exit(1);
  }
  out(JSON.stringify(issue));
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'edit') {
  const number = Number(args[2]);
  const shouldFail =
    config.failLabelEdit === true ||
    (config.failLabelEdits ?? []).some((entry) => Number(entry) === number);
  log({ cmd: 'gh', args });
  if (shouldFail) {
    const failure =
      config.labelEditError ?? 'HTTP 500: simulated label edit failure for #' + number;
    fail(failure + String.fromCharCode(10));
    process.exit(1);
  }
  const issue = config.issues.find((entry) => entry.number === number);
  if (issue) {
    const removed = new Set(flagValues('--remove-label').map((name) => name.toLowerCase()));
    const kept = (issue.labels ?? []).filter((label) => !removed.has(label.name.toLowerCase()));
    for (const name of flagValues('--add-label')) {
      if (!kept.some((label) => label.name.toLowerCase() === name.toLowerCase())) {
        kept.push({ name });
      }
    }
    issue.labels = kept;
    persist();
  }
  process.exit(0);
}
if (args[0] === 'repo' && args[1] === 'view') {
  log({ cmd: 'gh', args });
  out(JSON.stringify(config.repo));
  process.exit(0);
}
if (args[0] === 'pr' && args[1] === 'view') {
  const number = String(args[2]);
  log({ cmd: 'gh', args });
  const pr = config.prs?.[number];
  if (!pr) {
    fail('Could not resolve to a pull request with the number of ' + number + String.fromCharCode(10));
    process.exit(1);
  }
  out(JSON.stringify(pr));
  process.exit(0);
}
if (args[0] === 'pr' && args[1] === 'list') {
  log({ cmd: 'gh', args });
  out(JSON.stringify(Object.values(config.prs ?? {}).filter((pr) => pr?.state === 'MERGED')));
  process.exit(0);
}
if (args[0] === 'api' && args[1] === 'graphql') {
  log({ cmd: 'gh', args });
  const forbiddenToken = process.env.FAKE_ISSUE_TOKEN_FORBID_CODE_FIELDS;
  const query = args.find((arg) => String(arg).startsWith('query=')) || '';
  if (
    forbiddenToken &&
    process.env.GH_TOKEN === forbiddenToken &&
    /(?:merged|baseRefName|headRefName|headRefOid)/.test(query)
  ) {
    fail('GraphQL: Resource not accessible by integration' + String.fromCharCode(10));
    process.exit(1);
  }
  const at = args.indexOf('-F');
  const number = at >= 0 ? args[at + 1].replace(/^num=/, '') : '';
  let closer = null;
  if (config.closers && Object.hasOwn(config.closers, number)) {
    closer = config.closers[number];
  } else if (config.mergedPrs?.[number]) {
    const prNumber = String(config.mergedPrs[number]);
    const pr = config.timelinePrs?.[prNumber] ?? config.prs?.[prNumber] ?? {};
    closer = {
      __typename: 'PullRequest',
      number: Number(prNumber),
      state: pr.state ?? 'MERGED',
      merged: pr.merged ?? true,
      baseRefName: pr.baseRefName ?? 'main',
      headRefName: pr.headRefName ?? '',
      headRefOid: pr.headRefOid ?? '',
    };
  }
  out(
    JSON.stringify({
      data: {
        repository: {
          issue: { timelineItems: { nodes: closer ? [{ closer }] : [] } },
        },
      },
    }),
  );
  process.exit(0);
}
if (args[0] === 'label' && args[1] === 'list') {
  log({ cmd: 'gh', args });
  out(JSON.stringify((config.labels ?? []).map((name) => ({ name }))));
  process.exit(0);
}
if (args[0] === 'label' && args[1] === 'create') {
  const name = args[2];
  log({ cmd: 'gh', args });
  if (name && !(config.labels ?? []).some((label) => label.toLowerCase() === name.toLowerCase())) {
    config.labels = [...(config.labels ?? []), name];
    persist();
  }
  process.exit(0);
}
fail('unexpected fake gh invocation: ' + JSON.stringify(args) + '\n');
process.exit(1);
`;

function spawnCaptured(command, args, { cwd, env = process.env, captureDir = cwd }) {
  const tag = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const outPath = join(captureDir, `.capture-${tag}.out`);
  const errPath = join(captureDir, `.capture-${tag}.err`);
  const outFd = openSync(outPath, 'w');
  const errFd = openSync(errPath, 'w');
  try {
    const result = spawnSync(command, args, {
      cwd,
      env,
      stdio: ['ignore', outFd, errFd],
    });
    return {
      status: result.status,
      signal: result.signal,
      stdout: readFileSync(outPath, 'utf-8'),
      stderr: readFileSync(errPath, 'utf-8'),
    };
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }
}

function fixtureTicketText(row) {
  const lines = ['---'];
  if (row.id !== undefined) lines.push(`id: ${row.id}`);
  lines.push(`type: ${row.type ?? 'story'}`);
  lines.push(`title: ${JSON.stringify(String(row.title ?? row.file ?? row.ref))}`);
  lines.push(`tracker_id: ${JSON.stringify(String(row.tracker_id ?? ''))}`);
  lines.push(`tracker_status: ${row.tracker_status || '""'}`);
  lines.push(`assignee: ${JSON.stringify(String(row.assignee ?? ''))}`);
  if (row.remote) lines.push(`remote: ${JSON.stringify(String(row.remote))}`);
  lines.push('---', `# ${row.title ?? row.file ?? row.ref}`, '');
  return lines.join('\n');
}

function cliFixture({
  tickets,
  containers,
  issues = [],
  mergedPrs = {},
  prs = {},
  closers = {},
  store = { store: 'github' },
  checkoutUrl = 'https://github.com/acme/shop',
  defaultBranch = 'main',
  labels = [],
  failMirrorContainers = [],
  failLabelEdit = false,
  failLabelEdits = [],
  mirrorChmod = null,
  failStatus = false,
}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-gh-cli-'));
  const project = join(root, 'project');
  const bin = join(root, 'bin');
  const output = join(project, '_bmad-output');

  mkdirSync(join(project, '_bmad/scripts'), { recursive: true });
  mkdirSync(join(project, '_bmad/method/scripts'), { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(project, '_bmad/scripts/resolve_config.py'), '');
  writeFileSync(join(project, '_bmad/method/scripts/tickets.py'), '');

  const specs = containers ?? [{ name: 'initiative-shop', epic: 'epic-cart', tickets }];
  const ticketPaths = {};
  const containerDirs = {};
  const rowsByContainer = {};
  const filePaths = {};
  const allTicketRows = [];
  let active = null;
  let defaultContainer = null;

  const checkout = new URL(checkoutUrl);
  const checkoutHost = checkout.hostname.toLowerCase() === 'github.com' ? '' : checkout.hostname;
  const checkoutRepo = `${checkoutHost ? `${checkoutHost}/` : ''}acme/shop`;
  const storeRepoRaw = String(store.repo ?? '').trim();
  let issueRepo = checkoutRepo;
  let issueOwner = 'acme';
  let issueName = 'shop';
  if (storeRepoRaw) {
    const parts = storeRepoRaw.split('/');
    const [owner, name] = parts.length === 3 ? parts.slice(1) : parts;
    issueOwner = owner;
    issueName = name;
    const storeHost = parts.length === 3 ? parts[0] : '';
    const issueHost =
      storeHost && storeHost.toLowerCase() !== 'github.com'
        ? storeHost
        : storeHost
          ? ''
          : checkoutHost;
    issueRepo = `${issueHost ? `${issueHost}/` : ''}${owner}/${name}`;
  }
  const defaultIssueHost =
    storeRepoRaw && storeRepoRaw.split('/').length === 3
      ? storeRepoRaw.split('/')[0].toLowerCase()
      : checkoutHost || 'github.com';
  const defaultIssueRemote = (number) =>
    `https://${defaultIssueHost}/${issueOwner}/${issueName}/issues/${String(number).trim()}`;

  for (const spec of specs) {
    const name = spec.name;
    const isBacklog = name === 'backlog';
    const containerDir = join(output, name);
    const epic = isBacklog ? 'backlog' : (spec.epic ?? name);
    const ticketDir = isBacklog
      ? containerDir
      : spec.epic
        ? join(containerDir, 'tickets', spec.epic, 'tickets')
        : join(containerDir, 'tickets');
    mkdirSync(containerDir, { recursive: true });
    if (!isBacklog) {
      writeFileSync(
        join(containerDir, `${name}.md`),
        `---\ntype: ${name.startsWith('epic-') ? 'epic' : 'initiative'}\n---\n`,
      );
    }
    mkdirSync(ticketDir, { recursive: true });
    containerDirs[name] = containerDir;
    defaultContainer ??= containerDir;
    const rows = (spec.tickets ?? []).map((ticket) => {
      const { pullFile, ...rest } = ticket;
      const row = { container: containerDir, epic, assignee: '', ...rest };
      if (row.remote === undefined && row.tracker_id) {
        row.remote = defaultIssueRemote(row.tracker_id);
      }
      const pulled = ticket.file === null && pullFile;
      const fileName = pulled ? pullFile : (ticket.file ?? `story-${ticket.ref}.md`);
      const path = join(ticketDir, fileName);
      row.file = pulled ? null : fileName;
      filePaths[`${containerDir}\u0000${ticket.ref}`] = path;
      allTicketRows.push(row);
      ticketPaths[name] ??= {};
      ticketPaths[name][ticket.ref] = path;
      ticketPaths[name][fileName] = path;
      if (!pulled) writeFileSync(path, fixtureTicketText(row));
      return row;
    });
    rowsByContainer[containerDir] = rows;
    if (!active && !isBacklog) active = { folder: name, tickets: rows };
  }

  const configPath = join(root, 'fixture.json');
  const logPath = join(root, 'calls.jsonl');
  const generatedPrs = {};
  const issuesByPr = new Map();
  for (const [issueNumber, prNumber] of Object.entries(mergedPrs)) {
    const key = String(prNumber);
    if (!issuesByPr.has(key)) issuesByPr.set(key, []);
    issuesByPr.get(key).push(Number(issueNumber));
  }
  for (const [prNumber, issueNumbers] of issuesByPr) {
    const first = issueNumbers[0];
    const row = allTicketRows.find((candidate) => Number(candidate.tracker_id) === first);
    const branch = `story/${row?.ref ?? first}-fixture`;
    const closeLines = issueNumbers.map((issueNumber) =>
      issueRepo === checkoutRepo
        ? `Closes #${issueNumber}`
        : `Closes ${issueOwner}/${issueName}#${issueNumber}`,
    );
    generatedPrs[prNumber] = {
      number: Number(prNumber),
      url: `${checkoutUrl.replace(/\/$/, '')}/pull/${prNumber}`,
      state: 'MERGED',
      mergedAt: '2026-12-29T00:00:00Z',
      isCrossRepository: false,
      headRepository: { nameWithOwner: 'acme/shop' },
      headRepositoryOwner: { login: 'acme' },
      headRefName: branch,
      headRefOid: 'a'.repeat(40),
      baseRefName: defaultBranch,
      body: closeLines.join('\n'),
      closingIssuesReferences: issueNumbers.map((issueNumber) => ({
        number: issueNumber,
        repository: {
          name: issueName,
          nameWithOwner: `${issueOwner}/${issueName}`,
          owner: { login: issueOwner },
        },
      })),
    };
  }
  const allPrs = {
    ...generatedPrs,
    ...Object.fromEntries(
      Object.entries(prs).map(([number, override]) => [
        String(number),
        { ...(generatedPrs[number] ?? {}), ...override },
      ]),
    ),
  };
  const config = {
    outputFolder: output,
    store,
    active: active ?? { folder: specs[0]?.name ?? 'initiative-shop', tickets: [] },
    tickets: rowsByContainer,
    filePaths,
    issues,
    mergedPrs,
    prs: allPrs,
    timelinePrs: generatedPrs,
    closers,
    labels,
    failMirrorContainers,
    failLabelEdit,
    failLabelEdits,
    mirrorChmod,
    failStatus,
    repo: {
      owner: { login: 'acme' },
      name: 'shop',
      defaultBranchRef: { name: defaultBranch },
      url: checkoutUrl,
    },
    logPath,
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  writeFileSync(join(bin, 'uv'), FAKE_UV, { mode: 0o755 });
  writeFileSync(join(bin, 'gh'), FAKE_GH, { mode: 0o755 });
  chmodSync(join(bin, 'uv'), 0o755);
  chmodSync(join(bin, 'gh'), 0o755);

  const readConfig = () => JSON.parse(readFileSync(configPath, 'utf8'));
  const calls = () => {
    try {
      return readFileSync(logPath, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    } catch {
      return [];
    }
  };
  const run = (args, extraEnv = {}) =>
    spawnCaptured(process.execPath, [SCRIPT, ...args], {
      cwd: project,
      env: {
        ...process.env,
        PATH: [bin, process.env.PATH].join(delimiter),
        FAKE_SYNC_CONFIG: configPath,
        GH_TOKEN: '',
        GITHUB_TOKEN: '',
        GH_ENTERPRISE_TOKEN: '',
        TICKET_ISSUE_TOKEN: '',
        TICKET_BRIDGE_TOKEN: '',
        TICKET_SYNC_DEPLOY_KEY: '',
        AUTOPILOT_GITHUB_TOKEN: '',
        GITHUB_ACTIONS: '',
        GITHUB_REPOSITORY: '',
        GITHUB_SERVER_URL: '',
        GITHUB_EVENT_NAME: '',
        GITHUB_EVENT_PATH: '',
        DEFAULT_BRANCH: '',
        ...extraEnv,
      },
      captureDir: root,
    });
  const ticketPath = (containerName, key) => ticketPaths[containerName]?.[key];

  return {
    root,
    project,
    output,
    container: defaultContainer,
    containers: containerDirs,
    configPath,
    readConfig,
    calls,
    run,
    ticketPath,
  };
}

describe('sync CLI', () => {
  const cleanup = [];
  const PLAN_FIELDS = ['synced', 'needs_decision', 'missing_issues', 'changed_files'];
  const make = (options) => {
    const fixture = cliFixture(options);
    cleanup.push(fixture.root);
    return fixture;
  };
  const git = (fixture, args) =>
    spawnCaptured('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      cwd: fixture.project,
      captureDir: fixture.root,
    });
  const initGit = (fixture) => {
    expect(git(fixture, ['init', '-q']).status, fixture.root).toBe(0);
    expect(git(fixture, ['add', '-A']).status, fixture.root).toBe(0);
    expect(git(fixture, ['commit', '-qm', 'baseline']).status, fixture.root).toBe(0);
  };
  const expectPlanContract = (report) => {
    for (const key of PLAN_FIELDS) {
      expect(report, key).toHaveProperty(key);
      expect(Array.isArray(report[key]), key).toBe(true);
    }
  };

  afterEach(() => {
    while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
  });

  it('--dry-run reports changes without writing to tickets.py or editing GitHub labels', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '12',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [openIssue(11, 'in-progress'), closedIssue(12, 'COMPLETED', 'review')],
    });

    const result = fixture.run(['--dry-run']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.dry_run).toBe(true);
    expect(report.synced).toEqual([
      {
        ref: '1.1',
        title: 'Add to cart',
        tracker_id: '11',
        from: 'backlog',
        to: 'in-progress',
      },
    ]);
    expect(report.needs_decision).toEqual([{ ref: '1.2', title: 'Checkout', tracker_id: '12' }]);
    expect(report.labels_cleaned).toEqual([]);
    expect(report.changed_files).toEqual([]);
    const calls = fixture.calls();
    expect(calls.some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')).toBe(
      false,
    );
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(false);
  });

  it('fails closed on formal tickets without live issue identity and skips scratch drafts', () => {
    const missing = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Local formal story',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
          type: 'story',
        },
      ],
      issues: [],
    });
    const refused = missing.run([]);
    expect(refused.status).toBe(1);
    const failure = JSON.parse(refused.stdout);
    expect(failure.status).toBe('failed');
    expect(failure.error).toMatchObject({
      phase: 'read_tickets',
      code: 'issue_first_required',
    });
    expect(
      missing.calls().some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror'),
    ).toBe(false);

    const scratch = make({
      tickets: [
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Pure planning scratch',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
          type: 'story',
          scratch: true,
          status: 'draft',
        },
      ],
      issues: [],
    });
    const skipped = scratch.run([]);
    expect(skipped.status, skipped.stderr).toBe(0);
    const report = JSON.parse(skipped.stdout);
    expect(report.changed_files).toEqual([]);
    expect(report.synced).toEqual([]);
    expect(report.missing_issues).toEqual([]);
  });

  it('ignores ambient GH_REPO and GH_HOST for every gh call', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'in-progress',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'in-progress')],
      store: { store: 'github', repo: 'acme/shop' },
    });
    const result = fixture.run(['--dry-run'], {
      GH_REPO: 'other/repo',
      GH_HOST: 'other.example',
    });
    expect(result.status, result.stderr).toBe(0);
    const ghCalls = fixture.calls().filter((call) => call.cmd === 'gh');
    expect(ghCalls.length).toBeGreaterThan(0);
    expect(ghCalls.every((call) => call.ghRepo === null && call.ghHost === null)).toBe(true);
  });

  it('--issue syncs one merged close, removes its status label, and lists the changed file', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '12',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [openIssue(11, 'in-progress'), closedIssue(12, 'COMPLETED', 'review')],
      mergedPrs: { 12: 77 },
    });

    const result = fixture.run(['--issue', '12']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.issue).toBe(12);
    expect(report.synced).toEqual([
      {
        ref: '1.2',
        title: 'Checkout',
        tracker_id: '12',
        from: 'review',
        to: 'done',
        pr: '77',
      },
    ]);
    expect(report.labels_cleaned).toEqual([12]);
    expect(report.missing_issues).toEqual([]);
    expect(report.changed_files).toEqual([
      '_bmad-output/initiative-shop/tickets/epic-cart/tickets/story-1-2.md',
    ]);
    const calls = fixture.calls();
    expect(
      calls.some(
        (call) =>
          call.cmd === 'gh' &&
          call.args[0] === 'issue' &&
          call.args[1] === 'view' &&
          call.args[2] === '12',
      ),
    ).toBe(true);
    expect(
      calls.some(
        (call) =>
          call.cmd === 'gh' &&
          call.args[0] === 'issue' &&
          call.args[1] === 'edit' &&
          call.args[2] === '12' &&
          call.args.includes('--remove-label') &&
          call.args.includes('review'),
      ),
    ).toBe(true);
    for (const edit of calls.filter(
      (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
    )) {
      expect(edit.args).not.toContain('--title');
      expect(edit.args).not.toContain('--body');
      expect(edit.args).not.toContain('--body-file');
    }
  });

  it('--issue --event-repo skips an event for a different issue repository', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      store: { store: 'github', repo: 'acme/planning' },
    });

    const result = fixture.run(['--issue', '11', '--event-repo', 'acme/shop']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.issue).toBe(11);
    expect(report.skipped).toContain('acme/planning');
    expectPlanContract(report);
    expect(fixture.calls()).toEqual([]);
  });

  it('--issue --event-repo rejects an explicit foreign host for a hostless store repo', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      store: { store: 'github', repo: 'acme/planning' },
    });

    const result = fixture.run(['--issue', '11', '--event-repo', 'ghe.example/acme/planning']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.skipped).toContain('acme/planning');
    expectPlanContract(report);
    expect(fixture.calls().some((call) => call.cmd === 'gh' && call.args.includes('issue'))).toBe(
      false,
    );
  });

  it('--issue --event-repo skips a mismatch against the resolved default code repo', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: '' },
    });

    const result = fixture.run(['--issue', '11', '--event-repo', 'acme/planning']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.skipped).toContain('acme/shop');
    expectPlanContract(report);
    expect(fixture.calls().some((call) => call.cmd === 'gh' && call.args.includes('issue'))).toBe(
      false,
    );
  });

  it('rejects a mismatched remote before syncing a cross-repo ticket', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/old/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/planning' },
    });

    const result = fixture.run(['--issue', '11']);
    expect(result.status).not.toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({
      status: 'failed',
      retryable: true,
      error: { code: 'remote_repo_mismatch' },
    });
    expect(
      fixture.calls().some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror'),
    ).toBe(false);
    expect(
      fixture
        .calls()
        .some((call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit'),
    ).toBe(false);
  });

  it('requires a local remote for published tickets in a cross-repo store', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: '',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/planning' },
    });

    const result = fixture.run(['--issue', '11']);
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'failed',
      error: { code: 'remote_missing' },
    });
  });

  it('fails closed on same-repo missing, invalid, and mismatched remote identities', () => {
    const missing = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: '',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/shop' },
    });
    const missingResult = missing.run(['--issue', '11']);
    expect(missingResult.status).not.toBe(0);
    expect(JSON.parse(missingResult.stdout)).toMatchObject({
      status: 'failed',
      error: { code: 'remote_missing' },
    });

    const invalid = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/shop/issues/11?view=1',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/shop' },
    });
    const invalidResult = invalid.run(['--issue', '11']);
    expect(invalidResult.status).not.toBe(0);
    expect(JSON.parse(invalidResult.stdout)).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_remote' },
    });

    const wrongNumber = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/shop/issues/12',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/shop' },
    });
    const wrongNumberResult = wrongNumber.run(['--issue', '11']);
    expect(wrongNumberResult.status).not.toBe(0);
    expect(JSON.parse(wrongNumberResult.stdout)).toMatchObject({
      status: 'failed',
      error: { code: 'tracker_remote_mismatch' },
    });
  });

  it('targeted sync validates only the selected ticket and ignores unrelated invalid tickets', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Unrelated missing remote',
          tracker_id: '12',
          tracker_status: 'backlog',
          state: 'backlog',
          remote: '',
        },
      ],
      issues: [openIssue(11, 'in-progress')],
      labels: ['story'],
    });
    const result = fixture.run(['--issue', '11']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.issue).toBe(11);
    expect(report.synced).toEqual([
      {
        ref: '1.1',
        title: 'Add to cart',
        tracker_id: '11',
        from: 'backlog',
        to: 'in-progress',
      },
    ]);
  });

  it('rejects invalid issue repository configuration with a structured error before writes', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      store: { store: 'github', repo: 'https://github.com/acme/planning' },
    });

    const result = fixture.run(['--issue', '11']);
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_repo' },
    });
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
  });

  it('--accept-closed marks a manual close done without checking for a merged PR', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
    });

    const result = fixture.run(['--accept-closed', '11']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.synced).toEqual([
      {
        ref: '1.1',
        title: 'Add to cart',
        tracker_id: '11',
        from: 'review',
        to: 'done',
        pr: 'manual-close',
      },
    ]);
    expect(report.labels_cleaned).toEqual([11]);
    const calls = fixture.calls();
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'api' && call.args[1] === 'graphql',
      ),
    ).toBe(false);
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(true);
  });

  it('--adopt-v2 --dry-run previews legacy links and label moves without writing', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'enhancement', 'status:in-progress')],
    });
    const mapPath = join(fixture.root, 'github-issue-map.json');
    writeFileSync(
      mapPath,
      JSON.stringify({
        '1-1': { number: 11, url: 'https://github.com/acme/shop/issues/11' },
        '9-9': { number: 99 },
      }),
    );

    const result = fixture.run(['--adopt-v2', mapPath, '--dry-run']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.adopted).toEqual({
      map: mapPath,
      initiative: 'initiative-shop',
      linked: [{ ref: '1.1', tracker_id: '11' }],
      unmatched: [{ ref: '9.9', tracker_id: '99' }],
      invalid: [],
      labels_moved: 1,
    });
    expect(report.synced).toEqual([
      {
        ref: '1.1',
        title: 'Add to cart',
        tracker_id: '11',
        from: 'backlog',
        to: 'in-progress',
      },
    ]);
    expect(report.changed_files).toEqual([]);
    expect(result.stderr).toContain('[dry-run] #11: +story,in-progress -status:in-progress');
    const calls = fixture.calls();
    expect(calls.some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')).toBe(
      false,
    );
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(false);
  });

  it('--adopt-v2 rejects a mismatched cross-repo URL before mirroring or editing labels', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [
        {
          ...openIssue(11, 'enhancement', 'status:in-progress'),
          url: 'https://github.com/acme/planning/issues/11',
        },
      ],
      labels: ['story'],
      store: { store: 'github', repo: 'acme/planning' },
    });
    const mapPath = join(fixture.root, 'github-issue-map.json');
    writeFileSync(
      mapPath,
      JSON.stringify({
        '1-1': { number: 11, url: 'https://github.com/acme/old/issues/11' },
      }),
    );

    const result = fixture.run(['--adopt-v2', mapPath]);
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: 'failed',
      error: { code: 'remote_repo_mismatch' },
    });
    const calls = fixture.calls();
    expect(calls.some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')).toBe(
      false,
    );
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(false);
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'label' && call.args[1] === 'create',
      ),
    ).toBe(false);
  });

  it('--adopt-v2 derives a missing cross-repo remote from the configured issue URL', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [
        {
          ...openIssue(11, 'enhancement', 'status:in-progress'),
          url: 'https://github.com/acme/planning/issues/11',
        },
      ],
      labels: ['story'],
      store: { store: 'github', repo: 'acme/planning' },
    });
    const mapPath = join(fixture.root, 'github-issue-map.json');
    writeFileSync(mapPath, JSON.stringify({ '1-1': { number: 11 } }));

    const result = fixture.run(['--adopt-v2', mapPath]);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).adopted).toMatchObject({
      linked: [{ ref: '1.1', tracker_id: '11' }],
      labels_moved: 1,
    });
    expect(fixture.readConfig().tickets[fixture.container][0]).toMatchObject({
      tracker_id: '11',
      remote: 'https://github.com/acme/planning/issues/11',
    });
  });

  it('--adopt-v2 links tickets and moves labels on a real run', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'enhancement', 'status:in-progress')],
      labels: ['story'],
    });
    const mapPath = join(fixture.root, 'github-issue-map.json');
    writeFileSync(
      mapPath,
      JSON.stringify({
        '1-1': { number: 11, url: 'https://github.com/acme/shop/issues/11' },
      }),
    );

    const result = fixture.run(['--adopt-v2', mapPath]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.adopted.linked).toEqual([{ ref: '1.1', tracker_id: '11' }]);
    expect(report.adopted.labels_moved).toBe(1);
    expect(report.synced).toEqual([
      {
        ref: '1.1',
        title: 'Add to cart',
        tracker_id: '11',
        from: 'backlog',
        to: 'in-progress',
      },
    ]);
    expect(report.changed_files).toEqual([
      '_bmad-output/initiative-shop/tickets/epic-cart/tickets/story-1-1.md',
    ]);
    expect(fixture.readConfig().tickets[fixture.container][0]).toMatchObject({
      tracker_id: '11',
      remote: 'https://github.com/acme/shop/issues/11',
      tracker_status: 'in-progress',
    });
    const calls = fixture.calls();
    expect(
      calls.some(
        (call) =>
          call.cmd === 'gh' &&
          call.args[0] === 'label' &&
          call.args[1] === 'create' &&
          call.args[2] === 'in-progress',
      ),
    ).toBe(true);
    expect(
      calls.some(
        (call) =>
          call.cmd === 'gh' &&
          call.args[0] === 'issue' &&
          call.args[1] === 'edit' &&
          call.args[2] === '11' &&
          call.args.includes('--remove-label') &&
          call.args.includes('status:in-progress'),
      ),
    ).toBe(true);
  });

  it('--adopt-v2 writes legacy admission provenance and canonical remote', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [
        {
          ...openIssue(11, 'enhancement', 'status:in-progress'),
          title: 'Add to cart',
          body: 'Issue body',
        },
      ],
      labels: ['story'],
    });
    const mapPath = join(fixture.root, 'github-issue-map.json');
    writeFileSync(mapPath, JSON.stringify({ '1-1': { number: 11 } }));
    const expectedHash = `sha256:${createHash('sha256')
      .update(JSON.stringify({ title: 'Add to cart', body: 'Issue body' }))
      .digest('hex')}`;

    const result = fixture.run(['--adopt-v2', mapPath]);
    expect(result.status, result.stderr).toBe(0);
    const mirrorCall = fixture
      .calls()
      .find((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror');
    expect(mirrorCall.items).toEqual([
      expect.objectContaining({
        ref: '1.1',
        tracker_id: '11',
        remote: 'https://github.com/acme/shop/issues/11',
        origin: 'legacy_backfill',
        admitted_from_hash: expectedHash,
        admitted_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      }),
    ]);
    expect(fixture.readConfig().tickets[fixture.container][0]).toMatchObject({
      tracker_id: '11',
      remote: 'https://github.com/acme/shop/issues/11',
      origin: 'legacy_backfill',
      admitted_from_hash: expectedHash,
    });
    const leaf = readFileSync(fixture.ticketPath('initiative-shop', '1.1'), 'utf-8');
    expect(leaf).toContain('origin: "legacy_backfill"');
    expect(leaf).toContain(`admitted_from_hash: ${JSON.stringify(expectedHash)}`);
    expect(leaf).toContain('admitted_at:');
  });

  it('--adopt-v2 rolls back adopted ticket bytes when the label edit fails', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'enhancement', 'status:in-progress')],
      labels: ['story'],
      failLabelEdits: [11],
    });
    const mapPath = join(fixture.root, 'github-issue-map.json');
    writeFileSync(
      mapPath,
      JSON.stringify({
        '1-1': { number: 11, url: 'https://github.com/acme/shop/issues/11' },
      }),
    );
    const file = fixture.ticketPath('initiative-shop', '1.1');
    const before = readFileSync(file);

    const result = fixture.run(['--adopt-v2', mapPath]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    const relativeFile = relative(fixture.project, file);
    expect(report.status).toBe('failed');
    expect(report.retryable).toBe(true);
    expect(report.error.phase).toBe('labels');
    expect(report.error.message).toContain('simulated label edit failure for #11');
    expect(report.error.rollback).toEqual({
      restored_files: [relativeFile],
      removed_files: [],
      unrestored_files: [],
      errors: [],
    });
    expect(report.changed_files).toEqual([]);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('fails clearly when BMad v7 is not installed', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-gh-no-v7-'));
    cleanup.push(root);

    const result = spawnCaptured(process.execPath, [SCRIPT], {
      cwd: root,
      captureDir: root,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/bmad-gh requires BMad v7/);
    expect(result.stderr).toMatch(/v7\.2\.1/);
  });

  it('refuses a non-GitHub store in full mode and skips it in single-issue mode', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'backlog')],
      store: { store: 'repo' },
    });

    const single = fixture.run(['--issue', '11']);
    expect(single.status, single.stderr).toBe(0);
    const report = JSON.parse(single.stdout);
    expect(report.store).toBe('repo');
    expect(report.skipped).toContain('not "github"');
    expectPlanContract(report);
    expect(fixture.calls()).toEqual([]);

    const full = fixture.run([]);
    expect(full.status).toBe(1);
    expect(full.stderr).toContain("bmad-gh builds on Sofia's GitHub store");
  });

  it('rejects unknown flags and missing option values before reading BMad or GitHub', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'backlog')],
    });

    for (const args of [
      ['--dry-rn'],
      ['--issue'],
      ['--adopt-v2'],
      ['--dry-run', '--dry-run'],
      ['--issue', '11', '--issue', '12'],
      ['--accept-closed', '11,oops'],
      ['--accept-closed', '11,,12'],
    ]) {
      const result = fixture.run(args);
      expect(result.status, `${args.join(' ')}: ${result.stderr}`).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(
        /Unknown argument|requires a value|takes an issue number|more than once/i,
      );
    }
    expect(fixture.calls()).toEqual([]);
  });

  it('distinguishes a missing issue from a GitHub transport failure', () => {
    const ticket = {
      ref: '1.1',
      file: 'story-1-1.md',
      title: 'Add to cart',
      tracker_id: '11',
      tracker_status: 'review',
      state: 'review',
    };
    const missingFixture = make({ tickets: [ticket], issues: [] });
    const missing = missingFixture.run(['--issue', '11']);
    expect(missing.status, missing.stderr).toBe(0);
    const missingReport = JSON.parse(missing.stdout);
    expect(missingReport.missing_issues).toEqual([
      { ref: '1.1', title: 'Add to cart', tracker_id: '11' },
    ]);
    expect(missingReport.synced).toEqual([]);

    const failingFixture = make({ tickets: [ticket], issues: [] });
    const config = failingFixture.readConfig();
    config.issueViewError = 'HTTP 401: Bad credentials (https://api.github.com/graphql)';
    writeFileSync(failingFixture.configPath, JSON.stringify(config, null, 2));
    const failed = failingFixture.run(['--issue', '11']);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('HTTP 401: Bad credentials');
    const failedReport = JSON.parse(failed.stdout);
    expect(failedReport.status).toBe('failed');
    expect(failedReport.retryable).toBe(true);
    expect(failedReport.error.phase).toBe('github');
    expect(failedReport.error.message).toContain('HTTP 401: Bad credentials');
    expect(failedReport.error.rollback).toEqual({
      restored_files: [],
      removed_files: [],
      unrestored_files: [],
      errors: [],
    });
    expectPlanContract(failedReport);
    expect(failedReport).toMatchObject({
      synced: [],
      needs_decision: [],
      missing_issues: [],
      changed_files: [],
    });
  });

  it('restores earlier container writes and removes pulled files when a later mirror fails', () => {
    const fixture = make({
      containers: [
        {
          name: 'initiative-alpha',
          epic: 'epic-alpha',
          tickets: [
            {
              ref: '1.1',
              file: 'story-1-1.md',
              title: 'Alpha one',
              tracker_id: '11',
              tracker_status: 'backlog',
              state: 'backlog',
            },
            {
              ref: '1.2',
              file: null,
              pullFile: 'story-1-2.md',
              title: 'Alpha two',
              tracker_id: '12',
              tracker_status: 'backlog',
              state: 'backlog',
            },
            {
              ref: '1.3',
              file: 'story-1-3.md',
              title: 'Alpha three',
              tracker_id: '13',
              tracker_status: 'backlog',
              state: 'backlog',
            },
          ],
        },
        {
          name: 'initiative-beta',
          epic: 'epic-beta',
          tickets: [
            {
              ref: '2.1',
              file: 'story-2-1.md',
              title: 'Beta one',
              tracker_id: '21',
              tracker_status: 'backlog',
              state: 'backlog',
            },
          ],
        },
      ],
      issues: [
        openIssue(11, 'in-progress'),
        openIssue(12, 'review'),
        openIssue(13, 'backlog'),
        openIssue(21, 'in-progress'),
      ],
      failMirrorContainers: ['initiative-beta'],
      mirrorChmod: 0o600,
    });
    const alphaFile = fixture.ticketPath('initiative-alpha', '1.1');
    const alphaPulled = fixture.ticketPath('initiative-alpha', '1.2');
    const alphaUnrelated = fixture.ticketPath('initiative-alpha', '1.3');
    const betaFile = fixture.ticketPath('initiative-beta', '2.1');
    const concurrent = '---\nconcurrent: edit\n---\n';
    const config = fixture.readConfig();
    config.mirrorExtraWrites = { [alphaUnrelated]: concurrent };
    writeFileSync(fixture.configPath, JSON.stringify(config, null, 2));
    chmodSync(alphaFile, 0o640);
    const alphaMode = statSync(alphaFile).mode & 0o777;
    const alphaBefore = readFileSync(alphaFile);
    const betaBefore = readFileSync(betaFile);
    expect(existsSync(alphaPulled)).toBe(false);

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe('failed');
    expect(report.retryable).toBe(true);
    expect(report.error.phase).toBe('write_files');
    expect(report.error.message).toContain('initiative-beta');
    expect(report.error.rollback).toEqual({
      restored_files: [relative(fixture.project, alphaFile)],
      removed_files: [relative(fixture.project, alphaPulled)],
      unrestored_files: [],
      errors: [],
    });
    expectPlanContract(report);
    expect(report.changed_files).toEqual([]);
    expect(readFileSync(alphaFile).equals(alphaBefore)).toBe(true);
    expect(statSync(alphaFile).mode & 0o777).toBe(alphaMode);
    expect(readFileSync(betaFile).equals(betaBefore)).toBe(true);
    expect(readFileSync(alphaUnrelated, 'utf8')).toBe(concurrent);
    expect(existsSync(alphaPulled)).toBe(false);
    expect(result.stderr).toContain('simulated tickets.py mirror failure for initiative-beta');

    const mirrorCalls = fixture
      .calls()
      .filter((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')
      .map((call) => call.args[1].split('/').pop());
    expect(mirrorCalls).toEqual(['initiative-alpha', 'initiative-beta']);
    expect(
      fixture
        .calls()
        .some((call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit'),
    ).toBe(false);
  });

  it('restores a targeted ticket when mirror fails after writing it', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'in-progress')],
      mirrorChmod: 0o600,
    });
    const file = fixture.ticketPath('initiative-shop', '1.1');
    chmodSync(file, 0o640);
    const before = readFileSync(file);
    const config = fixture.readConfig();
    config.failMirrorAfterWrite = true;
    writeFileSync(fixture.configPath, JSON.stringify(config, null, 2));

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe('failed');
    expect(report.error.phase).toBe('write_files');
    expect(report.error.rollback).toEqual({
      restored_files: [relative(fixture.project, file)],
      removed_files: [],
      unrestored_files: [],
      errors: [],
    });
    expect(report.changed_files).toEqual([]);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o640);
  });

  it('removes a pulled file when mirror fails after writing it', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: null,
          pullFile: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '12',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'in-progress'), openIssue(12, 'review')],
      mirrorChmod: 0o600,
    });
    const file = fixture.ticketPath('initiative-shop', '1.1');
    const pulled = fixture.ticketPath('initiative-shop', '1.2');
    const before = readFileSync(file);
    const config = fixture.readConfig();
    config.failMirrorAfterWrite = true;
    writeFileSync(fixture.configPath, JSON.stringify(config, null, 2));
    expect(existsSync(pulled)).toBe(false);

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe('failed');
    expect(report.retryable).toBe(true);
    expect(report.error.phase).toBe('write_files');
    expect(report.error.rollback).toEqual({
      restored_files: [relative(fixture.project, file)],
      removed_files: [relative(fixture.project, pulled)],
      unrestored_files: [],
      errors: [],
    });
    expectPlanContract(report);
    expect(report.changed_files).toEqual([]);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(existsSync(pulled)).toBe(false);
  });

  it('reports a retryable read_tickets failure when status cannot be read', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'in-progress')],
    });
    const file = fixture.ticketPath('initiative-shop', '1.1');
    const before = readFileSync(file);
    const config = fixture.readConfig();
    config.failStatus = true;
    writeFileSync(fixture.configPath, JSON.stringify(config, null, 2));

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe('failed');
    expect(report.retryable).toBe(true);
    expect(report.error.phase).toBe('read_tickets');
    expect(report.error.message).toContain('simulated tickets.py status failure');
    expect(report.error.rollback).toEqual({
      restored_files: [],
      removed_files: [],
      unrestored_files: [],
      errors: [],
    });
    expectPlanContract(report);
    expect(report.changed_files).toEqual([]);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('refuses to roll back a ticket path replaced by a symlink', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 42 },
      failLabelEdits: [11],
    });
    const file = fixture.ticketPath('initiative-shop', '1.1');
    const target = join(fixture.root, 'outside-target.txt');
    writeFileSync(target, 'outside target\n');
    chmodSync(target, 0o640);
    const targetBytes = readFileSync(target);
    const config = fixture.readConfig();
    config.replaceWithSymlink = { [file]: target };
    writeFileSync(fixture.configPath, JSON.stringify(config, null, 2));

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    const relativeFile = relative(fixture.project, file);
    expect(report.status).toBe('failed');
    expect(report.error.phase).toBe('labels');
    expect(lstatSync(file).isSymbolicLink()).toBe(true);
    expect(report.error.rollback.restored_files).toEqual([]);
    expect(report.error.rollback.removed_files).toEqual([]);
    expect(report.error.rollback.unrestored_files).toEqual([relativeFile]);
    expect(report.error.rollback.errors).toHaveLength(1);
    expect(report.error.rollback.errors[0]).toContain(relativeFile);
    expect(report.error.rollback.errors[0]).toMatch(/symlink/i);
    expect(report.retryable).toBe(false);
    expect(report.changed_files).toEqual([relativeFile]);
    expect(readFileSync(target).equals(targetBytes)).toBe(true);
    expect(statSync(target).mode & 0o777).toBe(0o640);
  });

  it('restores written ticket files when GitHub label cleanup fails', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 42 },
      failLabelEdits: [11],
    });
    const file = fixture.ticketPath('initiative-shop', '1.1');
    const before = readFileSync(file);

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe('failed');
    expect(report.retryable).toBe(true);
    expect(report.error.phase).toBe('labels');
    expect(report.error.message).toContain('simulated label edit failure for #11');
    expect(report.error.rollback).toEqual({
      restored_files: [relative(fixture.project, file)],
      removed_files: [],
      unrestored_files: [],
      errors: [],
    });
    expectPlanContract(report);
    expect(report.changed_files).toEqual([]);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(
      fixture
        .readConfig()
        .issues.find((issue) => issue.number === 11)
        .labels.map((label) => label.name),
    ).toContain('review');
    expect(result.stderr).toContain('simulated label edit failure for #11');
    const calls = fixture.calls();
    expect(calls.some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')).toBe(true);
    expect(
      calls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(true);
  });

  it('reports ticket files that rollback could not restore in changed_files', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 42 },
      failLabelEdits: [11],
    });
    const file = fixture.ticketPath('initiative-shop', '1.1');
    const config = fixture.readConfig();
    config.replaceWithDirectory = [file];
    writeFileSync(fixture.configPath, JSON.stringify(config, null, 2));

    const result = fixture.run([]);
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    const relativeFile = relative(fixture.project, file);
    expect(report.status).toBe('failed');
    expect(report.error.phase).toBe('labels');
    expect(report.retryable).toBe(false);
    expect(report.error.rollback.unrestored_files).toEqual([relativeFile]);
    expect(report.error.rollback.errors).toHaveLength(1);
    expect(report.error.rollback.errors[0]).toContain(relativeFile);
    expect(report.changed_files).toEqual([relativeFile]);
  });

  it('is idempotent on a second run with the same remote state', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '12',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [openIssue(11, 'in-progress'), closedIssue(12, 'COMPLETED', 'review')],
      mergedPrs: { 12: 77 },
    });
    const file11 = fixture.ticketPath('initiative-shop', '1.1');
    const file12 = fixture.ticketPath('initiative-shop', '1.2');

    const first = fixture.run([]);
    expect(first.status, first.stderr).toBe(0);
    const firstReport = JSON.parse(first.stdout);
    expect(firstReport.synced.map((entry) => entry.ref)).toEqual(['1.1', '1.2']);
    expect(firstReport.changed_files).toHaveLength(2);
    const bytes11 = readFileSync(file11);
    const bytes12 = readFileSync(file12);
    const callsAfterFirst = fixture.calls().length;

    const second = fixture.run([]);
    expect(second.status, second.stderr).toBe(0);
    const secondReport = JSON.parse(second.stdout);
    expect(secondReport.synced).toEqual([]);
    expect(secondReport.changed_files).toEqual([]);
    expect(secondReport.needs_decision).toEqual([]);
    expect(secondReport.missing_issues).toEqual([]);
    expect(secondReport.labels_cleaned).toEqual([]);
    expect(readFileSync(file11).equals(bytes11)).toBe(true);
    expect(readFileSync(file12).equals(bytes12)).toBe(true);

    const secondCalls = fixture.calls().slice(callsAfterFirst);
    expect(secondCalls.some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')).toBe(
      false,
    );
    expect(
      secondCalls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(false);
  });

  it('plans the same sync on dry-run and write-back without dry-run side effects', () => {
    const scenario = () => ({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Checkout',
          tracker_id: '12',
          tracker_status: 'review',
          state: 'review',
        },
        {
          ref: '1.3',
          file: 'story-1-3.md',
          title: 'Manual close',
          tracker_id: '13',
          tracker_status: 'review',
          state: 'review',
        },
        {
          ref: '1.4',
          file: 'story-1-4.md',
          title: 'Missing issue',
          tracker_id: '99',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [
        openIssue(11, 'in-progress'),
        closedIssue(12, 'COMPLETED', 'review'),
        closedIssue(13, 'COMPLETED', 'review'),
      ],
      mergedPrs: { 12: 55 },
    });
    const dryFixture = make(scenario());
    initGit(dryFixture);
    const refs = ['1.1', '1.2', '1.3', '1.4'];
    const beforeBytes = Object.fromEntries(
      refs.map((ref) => [ref, readFileSync(dryFixture.ticketPath('initiative-shop', ref))]),
    );
    const beforeHead = git(dryFixture, ['rev-parse', 'HEAD']).stdout.trim();
    const beforeIssues = dryFixture.readConfig().issues;

    const dry = dryFixture.run(['--dry-run']);
    expect(dry.status, dry.stderr).toBe(0);
    const dryReport = JSON.parse(dry.stdout);
    expect(git(dryFixture, ['status', '--porcelain']).stdout).toBe('');
    expect(git(dryFixture, ['rev-parse', 'HEAD']).stdout.trim()).toBe(beforeHead);
    for (const ref of refs) {
      expect(
        readFileSync(dryFixture.ticketPath('initiative-shop', ref)).equals(beforeBytes[ref]),
      ).toBe(true);
    }
    expect(dryFixture.readConfig().issues).toEqual(beforeIssues);
    const dryCalls = dryFixture.calls();
    expect(dryCalls.some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror')).toBe(
      false,
    );
    expect(
      dryCalls.some(
        (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
      ),
    ).toBe(false);

    const writeFixture = make(scenario());
    const write = writeFixture.run([]);
    expect(write.status, write.stderr).toBe(0);
    const writeReport = JSON.parse(write.stdout);
    for (const key of ['synced', 'needs_decision', 'missing_issues', 'labels_cleaned']) {
      expect(writeReport[key], key).toEqual(dryReport[key]);
    }
    expect(dryReport.synced.map((entry) => entry.ref)).toEqual(['1.1', '1.2']);
    expect(dryReport.needs_decision).toEqual([
      { ref: '1.3', title: 'Manual close', tracker_id: '13' },
    ]);
    expect(dryReport.missing_issues).toEqual([
      { ref: '1.4', title: 'Missing issue', tracker_id: '99' },
    ]);
    expect(dryReport.labels_cleaned).toEqual([12]);
    expect(dryReport.changed_files).toEqual([]);
    expect(writeReport.changed_files).toHaveLength(2);
  });

  it('keeps the four plan fields at the top level of dry-run and write-back reports', () => {
    const scenario = {
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
        {
          ref: '1.2',
          file: 'story-1-2.md',
          title: 'Manual close',
          tracker_id: '12',
          tracker_status: 'review',
          state: 'review',
        },
        {
          ref: '1.3',
          file: 'story-1-3.md',
          title: 'Missing issue',
          tracker_id: '99',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
      issues: [openIssue(11, 'in-progress'), closedIssue(12, 'COMPLETED', 'review')],
    };
    const dryFixture = make(scenario);
    const writeFixture = make(scenario);

    const dry = dryFixture.run(['--dry-run']);
    expect(dry.status, dry.stderr).toBe(0);
    const dryReport = JSON.parse(dry.stdout);
    const write = writeFixture.run([]);
    expect(write.status, write.stderr).toBe(0);
    const writeReport = JSON.parse(write.stdout);

    expectPlanContract(dryReport);
    expectPlanContract(writeReport);
    expect(dryReport.needs_decision).toHaveLength(1);
    expect(dryReport.missing_issues).toHaveLength(1);
    expect(dryReport.changed_files).toEqual([]);
    expect(writeReport.changed_files).toHaveLength(1);
  });

  it('passes the configured issues repository to gh and the GraphQL timeline lookup', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'acme/planning' },
    });

    const result = fixture.run(['--issue', '11', '--event-repo', 'acme/planning']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.synced[0]).toMatchObject({ to: 'done', pr: '88' });

    const calls = fixture.calls();
    const view = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'view',
    );
    expect(view.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));

    const graphql = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'api' && call.args[1] === 'graphql',
    );
    expect(graphql.args).toEqual(
      expect.arrayContaining(['-f', 'owner=acme', '-f', 'repo=planning', '-F', 'num=11']),
    );
    expect(graphql.args.join(' ')).toContain('itemTypes: [CLOSED_EVENT]');

    const pr = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'pr' && call.args[1] === 'view',
    );
    expect(pr.args).toEqual(expect.arrayContaining(['pr', 'view', '88', '-R', 'acme/shop']));
    expect(report).toMatchObject({
      issue_repo: 'acme/planning',
      code_repo: 'acme/shop',
      same_repo: false,
    });

    const edit = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
    );
    expect(edit.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));
  });

  it('accepts a cross-repo merged PR only when the close reference binds the issue repo', () => {
    const base = {
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'acme/planning' },
    };
    const valid = make(base);
    const synced = valid.run(['--issue', '11']);
    expect(synced.status, synced.stderr).toBe(0);
    expect(JSON.parse(synced.stdout).synced[0]).toMatchObject({
      to: 'done',
      pr: '88',
    });

    const invalidCases = [
      ['unqualified closing reference', { body: 'Closes #11' }],
      ['closing reference to another repo', { body: 'Closes acme/other#11' }],
      [
        'wrong closing issue metadata',
        {
          closingIssuesReferences: [{ number: 11, repository: { nameWithOwner: 'acme/other' } }],
        },
      ],
      ['wrong base branch', { baseRefName: 'release/next' }],
      ['cross-repository PR', { isCrossRepository: true }],
      ['wrong head branch', { headRefName: 'story/other' }],
      ['wrong head commit', { headRefOid: 'b'.repeat(40) }],
    ];
    for (const [label, override] of invalidCases) {
      const fixture = make({ ...base, prs: { 88: override } });
      const result = fixture.run(['--issue', '11']);
      expect(result.status, `${label}: ${result.stderr}`).toBe(0);
      const report = JSON.parse(result.stdout);
      expect(report.synced, label).toEqual([]);
      expect(report.needs_decision, label).toHaveLength(1);
      expect(report.needs_decision[0].reason, label).toBeTruthy();
      expect(report.changed_files, label).toEqual([]);
      expect(
        fixture.calls().some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror'),
        label,
      ).toBe(false);
    }
  }, 15_000);

  it('does not write done for a manual close even in a cross-repo store', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      closers: { 11: null },
      store: { store: 'github', repo: 'acme/planning' },
    });
    const result = fixture.run(['--issue', '11']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.synced).toEqual([]);
    expect(report.needs_decision[0]).toMatchObject({ tracker_id: '11' });
    expect(report.changed_files).toEqual([]);
  });

  it('uses GHE hosts for issue timelines and code-repo PR evidence', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://ghe.example/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'ghe.example/acme/planning' },
      checkoutUrl: 'https://ghe.example/acme/shop',
    });
    const result = fixture.run(['--issue', '11', '--event-repo', 'acme/planning']);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });
    const calls = fixture.calls();
    expect(
      calls.find(
        (call) => call.cmd === 'gh' && call.args[0] === 'api' && call.args[1] === 'graphql',
      ).args,
    ).toEqual(
      expect.arrayContaining([
        '--hostname',
        'ghe.example',
        '-f',
        'owner=acme',
        '-f',
        'repo=planning',
      ]),
    );
    expect(
      calls.find((call) => call.cmd === 'gh' && call.args[0] === 'pr' && call.args[1] === 'view')
        .args,
    ).toEqual(expect.arrayContaining(['-R', 'ghe.example/acme/shop']));
    expect(
      calls.find((call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit')
        .args,
    ).toEqual(expect.arrayContaining(['-R', 'ghe.example/acme/planning']));
  });

  it('uses the same cross-repo merge proof plan for dry-run and write-back', () => {
    const scenario = {
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'acme/planning' },
    };
    const dryFixture = make(scenario);
    const writeFixture = make(scenario);
    const dry = dryFixture.run(['--issue', '11', '--dry-run']);
    const write = writeFixture.run(['--issue', '11']);
    expect(dry.status, dry.stderr).toBe(0);
    expect(write.status, write.stderr).toBe(0);
    const dryReport = JSON.parse(dry.stdout);
    const writeReport = JSON.parse(write.stdout);
    expect(dryReport.synced).toEqual(writeReport.synced);
    expect(dryReport.needs_decision).toEqual(writeReport.needs_decision);
    expect(dryReport.changed_files).toEqual([]);
    expect(writeReport.changed_files).toHaveLength(1);
  });

  it('rejects --issue combined with --adopt-v2', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'backlog',
          state: 'backlog',
        },
      ],
    });

    const result = fixture.run(['--issue', '11', '--adopt-v2', 'map.json']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--issue cannot be combined with --adopt-v2');
  });

  const eventPath = (fixture, event) => {
    const path = join(
      fixture.root,
      `event-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
    );
    writeFileSync(path, JSON.stringify(event, null, 2));
    return path;
  };

  const sentinels = {
    GH_TOKEN: 'code-token-sentinel',
    GITHUB_TOKEN: 'github-token-sentinel',
    GH_ENTERPRISE_TOKEN: 'enterprise-token-sentinel',
    TICKET_ISSUE_TOKEN: 'issue-token-sentinel',
    TICKET_BRIDGE_TOKEN: 'bridge-token-sentinel',
    TICKET_SYNC_DEPLOY_KEY: 'deploy-key-sentinel',
    AUTOPILOT_GITHUB_TOKEN: 'autopilot-token-sentinel',
  };

  const expectNoSentinelInOutput = (...texts) => {
    for (const text of texts) {
      for (const sentinel of Object.values(sentinels)) {
        expect(String(text)).not.toContain(sentinel);
      }
    }
  };

  const crossRepoMergedPr = (overrides = {}) => ({
    number: 88,
    url: 'https://github.com/acme/shop/pull/88',
    state: 'MERGED',
    mergedAt: '2026-12-29T00:00:00Z',
    isCrossRepository: false,
    headRepository: { nameWithOwner: 'acme/shop' },
    headRepositoryOwner: { login: 'acme' },
    headRefName: 'story/1.1-fixture',
    headRefOid: 'a'.repeat(40),
    baseRefName: 'main',
    body: 'Closes acme/planning#11',
    closingIssuesReferences: [
      {
        number: 11,
        repository: {
          nameWithOwner: 'acme/planning',
          owner: { login: 'acme' },
          name: 'planning',
        },
      },
    ],
    ...overrides,
  });

  const dispatchFixture = (overrides = {}) =>
    make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://github.com/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/planning' },
      ...overrides,
    });

  const dispatchEvent = (payload = {}) => ({
    action: 'bmad-story-sync-closed',
    client_payload: {
      kind: 'story-sync',
      event_repo: 'acme/planning',
      issue: 11,
      state_reason: 'completed',
      ...payload,
    },
  });

  it('--workflow-plan supports cross-repo workflow_dispatch for full and single issue sync', () => {
    const fixture = dispatchFixture();
    const baseEnv = {
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    };
    const full = fixture.run(
      ['--workflow-plan', '--event-path', eventPath(fixture, { inputs: { issue: '' } })],
      baseEnv,
    );
    expect(full.status, full.stderr).toBe(0);
    expect(JSON.parse(full.stdout)).toMatchObject({
      event: 'workflow_dispatch',
      mode: 'full',
      same_repo: false,
      issue_repo: 'acme/planning',
      code_repo: 'acme/shop',
      issue: null,
      skip: false,
    });

    const single = fixture.run(
      ['--workflow-plan', '--event-path', eventPath(fixture, { inputs: { issue: '11' } })],
      baseEnv,
    );
    expect(single.status, single.stderr).toBe(0);
    expect(JSON.parse(single.stdout)).toMatchObject({ mode: 'issue', issue: 11, skip: false });
    expect(fixture.calls().some((call) => call.cmd === 'gh' || call.cmd === 'tickets.py')).toBe(
      false,
    );
  });

  it('--workflow-plan enables external schedule full sync and skips same-repo schedules', () => {
    const external = dispatchFixture();
    const schedule = external.run(['--workflow-plan'], {
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'schedule',
      GITHUB_EVENT_PATH: eventPath(external, {}),
    });
    expect(schedule.status, schedule.stderr).toBe(0);
    expect(JSON.parse(schedule.stdout)).toMatchObject({
      mode: 'full',
      same_repo: false,
      skip: false,
    });

    const same = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      store: { store: 'github', repo: 'acme/shop' },
    });
    const skipped = same.run(['--workflow-plan'], {
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'schedule',
      GITHUB_EVENT_PATH: eventPath(same, {}),
    });
    expect(skipped.status, skipped.stderr).toBe(0);
    expect(JSON.parse(skipped.stdout)).toMatchObject({
      skip: true,
      skip_reason: 'same_repo_schedule_disabled',
    });
  });

  it('--workflow-plan skips code-repo issue events when the store uses an external repo', () => {
    const fixture = dispatchFixture();
    const result = fixture.run(
      [
        '--workflow-plan',
        '--event-path',
        eventPath(fixture, {
          issue: { number: 11, state_reason: 'completed' },
        }),
      ],
      {
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'issues',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      skip: true,
      skip_reason: 'event_repo_mismatch',
    });
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
  });

  it('--workflow-plan validates a minimal repository_dispatch payload', () => {
    const fixture = dispatchFixture();
    const baseEnv = {
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'repository_dispatch',
    };
    const valid = fixture.run(
      ['--workflow-plan', '--event-path', eventPath(fixture, dispatchEvent())],
      baseEnv,
    );
    expect(valid.status, valid.stderr).toBe(0);
    expect(JSON.parse(valid.stdout)).toMatchObject({
      mode: 'dispatch',
      issue: 11,
      event_repo: 'acme/planning',
      skip: false,
    });

    const tampered = fixture.run(
      [
        '--workflow-plan',
        '--event-path',
        eventPath(fixture, dispatchEvent({ body: 'self-close' })),
      ],
      baseEnv,
    );
    expect(tampered.status, tampered.stderr).toBe(0);
    expect(JSON.parse(tampered.stdout)).toMatchObject({
      skip: true,
      skip_reason: 'invalid_dispatch_payload',
    });

    const wrongRepo = fixture.run(
      [
        '--workflow-plan',
        '--event-path',
        eventPath(fixture, dispatchEvent({ event_repo: 'acme/shop' })),
      ],
      baseEnv,
    );
    expect(wrongRepo.status, wrongRepo.stderr).toBe(0);
    expect(JSON.parse(wrongRepo.stdout)).toMatchObject({
      skip: true,
      skip_reason: 'event_repo_mismatch',
    });
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
  });

  it('--dispatch routes issue and code tokens separately and never leaks secrets', () => {
    const fixture = dispatchFixture();
    const result = fixture.run(
      ['--dispatch', '--event-path', eventPath(fixture, dispatchEvent())],
      {
        ...sentinels,
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'repository_dispatch',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.synced[0]).toMatchObject({ tracker_id: '11', to: 'done', pr: '77' });
    expect(report.changed_files).toEqual([
      '_bmad-output/initiative-shop/tickets/epic-cart/tickets/story-1-1.md',
    ]);
    expectNoSentinelInOutput(result.stdout, result.stderr);

    const ghCalls = fixture.calls().filter((call) => call.cmd === 'gh');
    const issueCalls = ghCalls.filter(
      (call) =>
        call.args[0] === 'issue' ||
        (call.args[0] === 'api' && call.args[1] === 'graphql') ||
        call.args[0] === 'label',
    );
    const codeCalls = ghCalls.filter((call) => call.args[0] === 'pr' || call.args[0] === 'repo');
    expect(issueCalls.length).toBeGreaterThan(0);
    expect(codeCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      expect(call.secretEnv).toEqual({ GH_TOKEN: sentinels.TICKET_ISSUE_TOKEN });
    }
    for (const call of codeCalls) {
      expect(call.secretEnv).toEqual({ GH_TOKEN: sentinels.GH_TOKEN });
    }
    for (const call of fixture.calls().filter((entry) => entry.cmd === 'tickets.py')) {
      expect(call.secretEnv).toEqual({});
    }
    expect(fixture.readConfig().storeConfigSecretEnv).toEqual([{}]);
  });

  it('--dispatch fails closed in Actions instead of falling back to GITHUB_TOKEN', () => {
    const fixture = dispatchFixture();
    const result = fixture.run(
      ['--dispatch', '--event-path', eventPath(fixture, dispatchEvent())],
      {
        GH_TOKEN: '',
        GITHUB_TOKEN: sentinels.GITHUB_TOKEN,
        TICKET_ISSUE_TOKEN: '',
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'repository_dispatch',
      },
    );
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe('failed');
    expect(report.error.code).toBe('issue_token_missing');
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('--dispatch never sends a code GITHUB_TOKEN to the external issue repository', () => {
    const fixture = dispatchFixture();
    const result = fixture.run(
      ['--dispatch', '--event-path', eventPath(fixture, dispatchEvent())],
      {
        GH_TOKEN: '',
        GITHUB_TOKEN: sentinels.GITHUB_TOKEN,
        TICKET_ISSUE_TOKEN: '',
        GITHUB_ACTIONS: '',
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'repository_dispatch',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    const ghCalls = fixture.calls().filter((call) => call.cmd === 'gh');
    const issueCalls = ghCalls.filter(
      (call) => call.args[0] === 'issue' || (call.args[0] === 'api' && call.args[1] === 'graphql'),
    );
    const codeCalls = ghCalls.filter((call) => call.args[0] === 'pr');
    expect(issueCalls.length).toBeGreaterThan(0);
    expect(codeCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) expect(call.secretEnv).toEqual({});
    for (const call of codeCalls) {
      expect(call.secretEnv).toEqual({ GH_TOKEN: sentinels.GITHUB_TOKEN });
    }
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('--dispatch re-reads live issue state and performs zero writes when it is not completed', () => {
    const fixture = dispatchFixture({ issues: [closedIssue(11, 'NOT_PLANNED', 'review')] });
    const result = fixture.run(
      ['--dispatch', '--event-path', eventPath(fixture, dispatchEvent())],
      {
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'repository_dispatch',
        TICKET_ISSUE_TOKEN: sentinels.TICKET_ISSUE_TOKEN,
        GH_TOKEN: sentinels.GH_TOKEN,
      },
    );
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.skipped).toContain('not closed as completed');
    expect(report.changed_files).toEqual([]);
    expect(
      fixture
        .calls()
        .some((call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit'),
    ).toBe(false);
    expect(
      fixture.calls().some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror'),
    ).toBe(false);
  });

  it('--dispatch skips invalid payloads and mismatched repositories before any gh call', () => {
    for (const [event, reason] of [
      [dispatchEvent({ extra: 'field' }), 'invalid_dispatch_payload'],
      [dispatchEvent({ state_reason: 'not_planned' }), 'dispatch_not_completed'],
      [dispatchEvent({ event_repo: 'acme/shop' }), 'event_repo_mismatch'],
    ]) {
      const fixture = dispatchFixture();
      const result = fixture.run(['--dispatch', '--event-path', eventPath(fixture, event)], {
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'repository_dispatch',
        TICKET_ISSUE_TOKEN: sentinels.TICKET_ISSUE_TOKEN,
        GH_TOKEN: sentinels.GH_TOKEN,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        skip: true,
        skip_reason: reason,
      });
      expect(fixture.calls()).toEqual([]);
    }
  });

  it('--workflow-plan accepts a completed same-repo issue event', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      store: { store: 'github', repo: 'acme/shop' },
    });
    const result = fixture.run(
      [
        '--workflow-plan',
        '--event-path',
        eventPath(fixture, { issue: { number: 11, state_reason: 'completed' } }),
      ],
      {
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'issues',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      mode: 'issue',
      same_repo: true,
      issue: 11,
      event_repo: 'acme/shop',
      skip: false,
    });
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
  });

  it('--workflow-plan rejects an invalid manual issue input without writes', () => {
    const fixture = dispatchFixture();
    const result = fixture.run(
      [
        '--workflow-plan',
        '--event-path',
        eventPath(fixture, { inputs: { issue: '11; echo injected' } }),
      ],
      {
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'workflow_dispatch',
      },
    );
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      status: 'failed',
      code: 'invalid_workflow_issue',
    });
    expect(fixture.calls()).toEqual([]);
  });

  it('--dispatch refuses a completed closed issue that is not a tracked ticket', () => {
    const fixture = dispatchFixture({
      issues: [closedIssue(12, 'COMPLETED', 'review')],
      mergedPrs: { 12: 78 },
    });
    const result = fixture.run(
      ['--dispatch', '--event-path', eventPath(fixture, dispatchEvent({ issue: 12 }))],
      {
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'acme/shop',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'repository_dispatch',
        TICKET_ISSUE_TOKEN: sentinels.TICKET_ISSUE_TOKEN,
        GH_TOKEN: sentinels.GH_TOKEN,
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      skip: true,
      skip_reason: 'issue_not_a_ticket',
      changed_files: [],
    });
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
    expect(
      fixture.calls().some((call) => call.cmd === 'tickets.py' && call.args[0] === 'mirror'),
    ).toBe(false);
  });

  it('same-repo sync keeps using only the code token when an issue token is also present', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 77 },
      store: { store: 'github', repo: 'acme/shop' },
    });
    const result = fixture.run(['--issue', '11'], {
      ...sentinels,
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'issues',
    });
    expect(result.status, result.stderr).toBe(0);
    const ghCalls = fixture.calls().filter((call) => call.cmd === 'gh');
    expect(ghCalls.length).toBeGreaterThan(0);
    for (const call of ghCalls) {
      expect(call.secretEnv).toEqual({ GH_TOKEN: sentinels.GH_TOKEN });
    }
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('cross-repo merge proof uses the issue token only for the PR locator and the code token for PR fields', () => {
    const fixture = dispatchFixture({
      mergedPrs: {},
      closers: { 11: { __typename: 'PullRequest', number: 88 } },
      prs: { 88: crossRepoMergedPr() },
    });
    const result = fixture.run(['--issue', '11'], {
      ...sentinels,
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'issues',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });
    const calls = fixture.calls();
    const graphql = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'api' && call.args[1] === 'graphql',
    );
    expect(graphql.secretEnv).toEqual({ GH_TOKEN: sentinels.TICKET_ISSUE_TOKEN });
    const prView = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'pr' && call.args[1] === 'view',
    );
    expect(prView.secretEnv).toEqual({ GH_TOKEN: sentinels.GH_TOKEN });
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('cross-repo merge proof falls back to code-repo closing references when the issue token cannot read code-repo PR fields', () => {
    const fixture = dispatchFixture({
      mergedPrs: {},
      closers: { 11: { __typename: 'PullRequest', number: 88 } },
      prs: { 88: crossRepoMergedPr() },
    });
    const result = fixture.run(['--issue', '11'], {
      ...sentinels,
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'issues',
      FAKE_ISSUE_TOKEN_FORBID_CODE_FIELDS: sentinels.TICKET_ISSUE_TOKEN,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });
    const calls = fixture.calls();
    const graphql = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'api' && call.args[1] === 'graphql',
    );
    expect(graphql.secretEnv).toEqual({ GH_TOKEN: sentinels.TICKET_ISSUE_TOKEN });
    const list = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'pr' && call.args[1] === 'list',
    );
    expect(list.secretEnv).toEqual({ GH_TOKEN: sentinels.GH_TOKEN });
    expect(
      calls.some((call) => call.cmd === 'gh' && call.args[0] === 'pr' && call.args[1] === 'view'),
    ).toBe(false);
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('cross-repo merge proof falls back to code-repo merged PR closing references when the issue timeline has no closer', () => {
    const fixture = dispatchFixture({
      mergedPrs: {},
      closers: { 11: null },
      prs: { 88: crossRepoMergedPr() },
    });
    const result = fixture.run(['--issue', '11'], {
      ...sentinels,
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'issues',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });
    const list = fixture
      .calls()
      .find((call) => call.cmd === 'gh' && call.args[0] === 'pr' && call.args[1] === 'list');
    expect(list.secretEnv).toEqual({ GH_TOKEN: sentinels.GH_TOKEN });
    expect(list.args).toEqual(expect.arrayContaining(['--state', 'merged', '--json']));
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('GHES cross-repo sync routes issue and code tokens through GH_ENTERPRISE_TOKEN and GH_HOST', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://ghe.example/acme/planning/issues/11',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'ghe.example/acme/planning' },
      checkoutUrl: 'https://ghe.example/acme/shop',
    });
    const result = fixture.run(['--issue', '11', '--event-repo', 'acme/planning'], {
      ...sentinels,
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://ghe.example',
      DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'issues',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });
    const ghCalls = fixture.calls().filter((call) => call.cmd === 'gh');
    const issueCalls = ghCalls.filter(
      (call) =>
        call.args[0] === 'issue' ||
        (call.args[0] === 'api' && call.args[1] === 'graphql') ||
        call.args[0] === 'label',
    );
    const codeCalls = ghCalls.filter((call) => call.args[0] === 'pr' || call.args[0] === 'repo');
    expect(issueCalls.length).toBeGreaterThan(0);
    expect(codeCalls.length).toBeGreaterThan(0);
    for (const call of issueCalls) {
      expect(call.secretEnv).toEqual({
        GH_ENTERPRISE_TOKEN: sentinels.TICKET_ISSUE_TOKEN,
      });
      expect(call.ghHost).toBe('ghe.example');
    }
    for (const call of codeCalls) {
      expect(call.secretEnv).toEqual({ GH_ENTERPRISE_TOKEN: sentinels.GH_TOKEN });
      expect(call.ghHost).toBe('ghe.example');
    }
    expectNoSentinelInOutput(result.stdout, result.stderr);
  });

  it('--workflow-plan rejects a hostless github.com event repo against a GHE issue repository', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
          remote: 'https://ghe.example/acme/planning/issues/11',
        },
      ],
      store: { store: 'github', repo: 'ghe.example/acme/planning' },
      checkoutUrl: 'https://github.com/acme/planning',
    });
    const result = fixture.run(
      [
        '--workflow-plan',
        '--event-path',
        eventPath(fixture, { issue: { number: 11, state_reason: 'completed' } }),
      ],
      {
        GITHUB_REPOSITORY: 'acme/planning',
        GITHUB_SERVER_URL: 'https://github.com',
        DEFAULT_BRANCH: 'main',
        GITHUB_EVENT_NAME: 'issues',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      skip: true,
      skip_reason: 'event_repo_mismatch',
    });
    expect(fixture.calls().some((call) => call.cmd === 'gh')).toBe(false);
  });

  it('honors the workflow default branch for merge proof', () => {
    const fixture = make({
      tickets: [
        {
          ref: '1.1',
          file: 'story-1-1.md',
          title: 'Add to cart',
          tracker_id: '11',
          tracker_status: 'review',
          state: 'review',
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'acme/shop' },
      defaultBranch: 'develop',
    });
    const result = fixture.run(['--issue', '11'], {
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'acme/shop',
      GITHUB_SERVER_URL: 'https://github.com',
      DEFAULT_BRANCH: 'develop',
      GITHUB_EVENT_NAME: 'issues',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });
  });
});

describe('workflow event planning', () => {
  const boundary = {
    sameRepo: false,
    issueRepo: 'acme/planning',
    codeRepo: 'acme/shop',
    issue: { host: '', owner: 'acme', name: 'planning' },
    code: { host: '', owner: 'acme', name: 'shop' },
  };

  it('accepts only the exact minimal completed repository_dispatch payload', () => {
    expect(
      parseRepositoryDispatchPayload({
        kind: 'story-sync',
        event_repo: 'acme/planning',
        issue: 11,
        state_reason: 'completed',
      }),
    ).toMatchObject({
      ok: true,
      kind: 'story-sync',
      eventRepo: 'acme/planning',
      issue: 11,
      stateReason: 'completed',
    });
    expect(
      parseRepositoryDispatchPayload({
        kind: 'story-sync',
        event_repo: 'acme/planning',
        issue: 11,
        state_reason: 'completed',
        body: 'untrusted',
      }),
    ).toEqual({ ok: false, reason: 'invalid_dispatch_payload' });
    expect(
      parseRepositoryDispatchPayload({
        kind: 'other',
        event_repo: 'acme/planning',
        issue: 11,
        state_reason: 'completed',
      }),
    ).toEqual({ ok: false, reason: 'invalid_dispatch_kind' });
    expect(
      parseRepositoryDispatchPayload({
        kind: 'story-sync',
        event_repo: 'acme/planning',
        issue: 11,
        state_reason: 'not_planned',
      }),
    ).toEqual({ ok: false, reason: 'dispatch_not_completed' });
    expect(
      parseRepositoryDispatchPayload({
        kind: 'story-sync',
        event_repo: 'acme/planning',
        issue: '11',
        state_reason: 'completed',
      }),
    ).toEqual({ ok: false, reason: 'invalid_dispatch_issue' });
  });

  it('builds skip decisions for wrong repo, non-completed issue, and same-repo schedule', () => {
    expect(
      buildWorkflowEventPlan({
        eventName: 'issues',
        event: { issue: { number: 11, state_reason: 'completed' } },
        repository: 'acme/shop',
        boundary,
      }),
    ).toMatchObject({ skip: true, skip_reason: 'event_repo_mismatch' });
    expect(
      buildWorkflowEventPlan({
        eventName: 'issues',
        event: { issue: { number: 11, state_reason: 'not_planned' } },
        repository: 'acme/planning',
        boundary,
      }),
    ).toMatchObject({ skip: true, skip_reason: 'issue_not_completed' });
    expect(
      buildWorkflowEventPlan({
        eventName: 'schedule',
        event: {},
        boundary: { ...boundary, sameRepo: true, issueRepo: 'acme/shop' },
      }),
    ).toMatchObject({ skip: true, skip_reason: 'same_repo_schedule_disabled' });
  });

  it('uses the code host when resolving a hostless event repository', () => {
    const gheBoundary = {
      sameRepo: false,
      issueRepo: 'ghe.example/acme/project',
      codeRepo: 'acme/project',
      issue: { host: 'ghe.example', owner: 'acme', name: 'project' },
      code: { host: '', owner: 'acme', name: 'project' },
    };
    expect(
      buildWorkflowEventPlan({
        eventName: 'issues',
        event: { issue: { number: 11, state_reason: 'completed' } },
        repository: 'acme/project',
        defaultHost: 'github.com',
        boundary: gheBoundary,
      }),
    ).toMatchObject({ skip: true, skip_reason: 'event_repo_mismatch' });
    expect(
      buildWorkflowEventPlan({
        eventName: 'repository_dispatch',
        event: {
          client_payload: {
            kind: 'story-sync',
            event_repo: 'acme/project',
            issue: 11,
            state_reason: 'completed',
          },
        },
        defaultHost: 'github.com',
        boundary: gheBoundary,
      }),
    ).toMatchObject({ skip: true, skip_reason: 'event_repo_mismatch' });
    expect(
      buildWorkflowEventPlan({
        eventName: 'repository_dispatch',
        event: {
          client_payload: {
            kind: 'story-sync',
            event_repo: 'ghe.example/acme/project',
            issue: 11,
            state_reason: 'completed',
          },
        },
        defaultHost: 'github.com',
        boundary: gheBoundary,
      }),
    ).toMatchObject({ mode: 'dispatch', skip: false, event_repo: 'ghe.example/acme/project' });
  });
});
