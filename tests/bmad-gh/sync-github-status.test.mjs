import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  branchPatterns,
  DEFAULT_STATUS_LABELS,
  listContainers,
  parseRepo,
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
  '../../skills/bmad-gh-story-sync/scripts/sync-github-status.mjs',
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

const FAKE_UV = [
  '#!/usr/bin/env node',
  "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
  'const configPath = process.env.FAKE_SYNC_CONFIG;',
  "const config = JSON.parse(readFileSync(configPath, 'utf8'));",
  'const args = process.argv.slice(2);',
  "const log = (entry) => appendFileSync(config.logPath, JSON.stringify(entry) + '\\n');",
  "if (args.includes('--no-project')) {",
  '  process.stdout.write(JSON.stringify({ tickets: config.store }));',
  '  process.exit(0);',
  '}',
  "if (args.some((arg) => arg.endsWith('resolve_config.py'))) {",
  "  process.stdout.write(JSON.stringify({ 'core.output_folder': config.outputFolder }));",
  '  process.exit(0);',
  '}',
  "const ticketsAt = args.findIndex((arg) => arg.endsWith('tickets.py'));",
  'if (ticketsAt >= 0) {',
  '  const rest = args.slice(ticketsAt + 1);',
  "  const statusAt = rest.indexOf('status');",
  "  const mirrorAt = rest.indexOf('mirror');",
  '  if (statusAt >= 0) {',
  '    const container = rest[statusAt + 1];',
  "    log({ cmd: 'tickets.py', args: rest.slice(statusAt) });",
  '    process.stdout.write(JSON.stringify(container ? { tickets: config.tickets[container] ?? [] } : config.active));',
  '    process.exit(0);',
  '  }',
  '  if (mirrorAt >= 0) {',
  '    const container = rest[mirrorAt + 1];',
  "    const items = JSON.parse(readFileSync(0, 'utf8'));",
  "    log({ cmd: 'tickets.py', args: rest.slice(mirrorAt), items });",
  '    const rows = config.tickets[container] ?? config.active.tickets ?? [];',
  '    const mirrored = [];',
  '    for (const item of items) {',
  '      const row = rows.find((candidate) => candidate.ref === item.ref) ??',
  "        rows.find((candidate) => String(candidate.tracker_id ?? '') === String(item.tracker_id ?? ''));",
  '      if (!row) continue;',
  '      if (item.tracker_id !== undefined) row.tracker_id = item.tracker_id;',
  '      if (item.remote !== undefined) row.remote = item.remote;',
  '      if (item.tracker_status !== undefined) {',
  '        row.tracker_status = item.tracker_status;',
  '        row.state = item.tracker_status;',
  '      }',
  '      if (item.assignee !== undefined) row.assignee = item.assignee;',
  '      mirrored.push({ ref: row.ref, file: row.file });',
  '    }',
  '    writeFileSync(configPath, JSON.stringify(config, null, 2));',
  '    process.stdout.write(JSON.stringify({ mirrored }));',
  '    process.exit(0);',
  '  }',
  '}',
  "process.stderr.write('unexpected fake uv invocation: ' + JSON.stringify(args) + '\\n');",
  'process.exit(1);',
].join('\n');

const FAKE_GH = [
  '#!/usr/bin/env node',
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const config = JSON.parse(readFileSync(process.env.FAKE_SYNC_CONFIG, 'utf8'));",
  'const args = process.argv.slice(2);',
  "const log = (entry) => appendFileSync(config.logPath, JSON.stringify(entry) + '\\n');",
  "if (args[0] === 'issue' && args[1] === 'list') {",
  "  log({ cmd: 'gh', args });",
  '  process.stdout.write(JSON.stringify(config.issues));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'issue' && args[1] === 'view') {",
  '  const number = Number(args[2]);',
  "  log({ cmd: 'gh', args });",
  '  const issue = config.issues.find((entry) => entry.number === number);',
  '  if (!issue) {',
  "    const failure = config.issueViewError ?? 'GraphQL: Could not resolve to an Issue with the number of ' + number + '. (repository.issue)';",
  '    process.stderr.write(failure + String.fromCharCode(10));',
  '    process.exit(1);',
  '  }',
  '  process.stdout.write(JSON.stringify(issue));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'issue' && args[1] === 'edit') {",
  "  log({ cmd: 'gh', args });",
  '  process.exit(0);',
  '}',
  "if (args[0] === 'repo' && args[1] === 'view') {",
  "  log({ cmd: 'gh', args });",
  '  process.stdout.write(JSON.stringify(config.repo));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'api' && args[1] === 'graphql') {",
  "  log({ cmd: 'gh', args });",
  "  const at = args.indexOf('-F');",
  "  const number = at >= 0 ? args[at + 1].replace(/^num=/, '') : '';",
  '  const pr = config.mergedPrs?.[number];',
  "  process.stdout.write(pr ? String(pr) + '\\n' : '');",
  '  process.exit(0);',
  '}',
  "if (args[0] === 'label' && args[1] === 'list') {",
  "  log({ cmd: 'gh', args });",
  '  process.stdout.write(JSON.stringify((config.labels ?? []).map((name) => ({ name }))));',
  '  process.exit(0);',
  '}',
  "if (args[0] === 'label' && args[1] === 'create') {",
  "  log({ cmd: 'gh', args });",
  '  process.exit(0);',
  '}',
  "process.stderr.write('unexpected fake gh invocation: ' + JSON.stringify(args) + '\\n');",
  'process.exit(1);',
].join('\n');

function cliFixture({
  tickets,
  issues = [],
  mergedPrs = {},
  store = { store: 'github' },
  labels = [],
}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-gh-cli-'));
  const project = join(root, 'project');
  const bin = join(root, 'bin');
  const output = join(project, '_bmad-output');
  const container = join(output, 'initiative-shop');
  const ticketDir = join(container, 'tickets', 'epic-cart', 'tickets');

  mkdirSync(join(project, '_bmad/scripts'), { recursive: true });
  mkdirSync(join(project, '_bmad/method/scripts'), { recursive: true });
  mkdirSync(ticketDir, { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(project, '_bmad/scripts/resolve_config.py'), '');
  writeFileSync(join(project, '_bmad/method/scripts/tickets.py'), '');
  writeFileSync(join(container, 'initiative-shop.md'), '---\ntype: initiative\n---\n');

  const rows = tickets.map((ticket) => {
    writeFileSync(join(ticketDir, ticket.file), '---\ntype: story\n---\n');
    return { container, epic: 'epic-cart', assignee: '', ...ticket };
  });

  const configPath = join(root, 'fixture.json');
  const logPath = join(root, 'calls.jsonl');
  const config = {
    outputFolder: output,
    store,
    active: { folder: 'initiative-shop', tickets: rows },
    tickets: { [container]: rows },
    issues,
    mergedPrs,
    labels,
    repo: { owner: { login: 'acme' }, name: 'shop' },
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
  const run = (args) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: project,
      env: {
        ...process.env,
        PATH: [bin, process.env.PATH].join(delimiter),
        FAKE_SYNC_CONFIG: configPath,
      },
      encoding: 'utf-8',
    });

  return { root, project, output, container, configPath, readConfig, calls, run };
}

describe('sync CLI', () => {
  const cleanup = [];
  const make = (options) => {
    const fixture = cliFixture(options);
    cleanup.push(fixture.root);
    return fixture;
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
    expect(fixture.calls()).toEqual([]);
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

  it('fails clearly when BMad v7 is not installed', () => {
    const root = mkdtempSync(join(tmpdir(), 'bmad-gh-no-v7-'));
    cleanup.push(root);

    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: root,
      encoding: 'utf-8',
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
    expect(failed.stdout).toBe('');
    expect(failed.stderr).toContain('HTTP 401: Bad credentials');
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
        },
      ],
      issues: [closedIssue(11, 'COMPLETED', 'review')],
      mergedPrs: { 11: 88 },
      store: { store: 'github', repo: 'acme/planning' },
    });

    const result = fixture.run(['--issue', '11', '--event-repo', 'acme/planning']);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).synced[0]).toMatchObject({ to: 'done', pr: '88' });

    const calls = fixture.calls();
    const view = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'view',
    );
    expect(view.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));

    const graphql = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'api' && call.args[1] === 'graphql',
    );
    expect(graphql.args).toEqual(
      expect.arrayContaining(['-f', 'owner=acme', '-f', 'repo=planning', '-F', 'num=11', '--jq']),
    );
    expect(graphql.args.join(' ')).toContain('itemTypes: [CLOSED_EVENT]');

    const edit = calls.find(
      (call) => call.cmd === 'gh' && call.args[0] === 'issue' && call.args[1] === 'edit',
    );
    expect(edit.args).toEqual(expect.arrayContaining(['-R', 'acme/planning']));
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
});
