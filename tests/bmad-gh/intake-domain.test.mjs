import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const INTAKE_CORE_PATH = join(REPO_ROOT, 'skills/bmad-gh-autopilot/scripts/intake-core.mjs');
const INSTALLED_INTAKE_CORE_PATH = join(REPO_ROOT, '.github/scripts/intake-core.mjs');
const api = await import(INTAKE_CORE_PATH);

const cleanup = [];
afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

const ISSUE_REPO = 'acme/planning';
const NOW = '2027-01-01T00:00:00.000Z';

function liveIssue(overrides = {}) {
  return {
    number: 77,
    title: 'Unified intake identity',
    body: 'Issue body',
    state: 'OPEN',
    labels: [{ name: 'story' }, { name: 'backlog' }],
    url: 'https://github.com/acme/planning/issues/77',
    ...overrides,
  };
}

const pythonHasYaml =
  spawnSync('python3', ['-c', 'import yaml'], { encoding: 'utf8' }).status === 0;

function runTickets(projectRoot, args, { input } = {}) {
  const ticketsPy = join(projectRoot, '_bmad/method/scripts/tickets.py');
  const command = pythonHasYaml ? 'python3' : 'uv';
  const commandArgs = pythonHasYaml ? [ticketsPy, ...args] : ['run', ticketsPy, ...args];
  return spawnSync(command, commandArgs, {
    cwd: projectRoot,
    input,
    encoding: 'utf8',
    env: { ...process.env, UV_CACHE_DIR: '/tmp/uv-cache' },
  });
}

function setupTicketsProject({ repo = 'acme/demo', originRemote = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bmad-intake-domain-'));
  cleanup.push(root);
  mkdirSync(join(root, '_bmad/scripts'), { recursive: true });
  mkdirSync(join(root, '_bmad/method/scripts'), { recursive: true });
  mkdirSync(join(root, '_bmad/custom'), { recursive: true });
  const backlog = join(root, '_bmad-output/backlog');
  mkdirSync(backlog, { recursive: true });
  for (const rel of [
    '_bmad/scripts/resolve_config.py',
    '_bmad/scripts/config_utils.py',
    '_bmad/method/scripts/tickets.py',
    '_bmad/method/scripts/frontmatter.py',
  ]) {
    copyFileSync(join(REPO_ROOT, rel), join(root, rel));
  }
  writeFileSync(
    join(root, '_bmad/config.toml'),
    '[core]\nproject_name = "demo"\noutput_folder = "{project-root}/_bmad-output"\n',
  );
  writeFileSync(
    join(root, '_bmad/custom/ticketing-store-config.toml'),
    `[tickets]\nstore = "github"\nrepo = ${JSON.stringify(repo)}\n`,
  );
  writeFileSync(join(backlog, 'tickets.toml'), '');
  if (originRemote) {
    spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' });
    spawnSync('git', ['remote', 'add', 'origin', originRemote], {
      cwd: root,
      encoding: 'utf8',
    });
  }
  return { root, backlog };
}

function writeTicket(folder, name, frontmatter) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(frontmatter)) {
    if (typeof value === 'boolean') lines.push(`${key}: ${value}`);
    else if (typeof value === 'number') lines.push(`${key}: ${value}`);
    else lines.push(`${key}: ${JSON.stringify(String(value))}`);
  }
  lines.push('---', `# ${frontmatter.title ?? name}`, '');
  writeFileSync(join(folder, name), lines.join('\n'));
}

describe('intake domain model and invariants', () => {
  it('ships the shared intake module as the source and installed copy byte-for-byte', () => {
    expect(readFileSync(INSTALLED_INTAKE_CORE_PATH).equals(readFileSync(INTAKE_CORE_PATH))).toBe(
      true,
    );
  });

  it('normalizes repository-qualified identities and parses issue URLs', () => {
    expect(api.normalizeRepoIdentity('ACME/Planning')).toMatchObject({
      host: 'github.com',
      owner: 'ACME',
      name: 'Planning',
      repo: 'acme/planning',
      key: 'acme/planning',
    });
    expect(api.normalizeRepoIdentity('ghe.example/ACME/Planning')).toMatchObject({
      host: 'ghe.example',
      repo: 'ghe.example/acme/planning',
      key: 'ghe.example/acme/planning',
    });
    expect(
      api.normalizeRepoIdentity('github.com/ACME/Planning', { defaultHost: 'ghe.example' }),
    ).toMatchObject({
      host: 'github.com',
      repo: 'acme/planning',
      key: 'acme/planning',
    });
    expect(
      api.normalizeRepoIdentity('ACME/Planning', { defaultHost: 'ghe.example' }),
    ).toMatchObject({
      host: 'ghe.example',
      repo: 'ghe.example/acme/planning',
      key: 'ghe.example/acme/planning',
    });
    expect(
      api.normalizeRepoIdentity('https://github.com/ACME/Planning', {
        defaultHost: 'ghe.example',
      }),
    ).toMatchObject({
      host: 'github.com',
      key: 'acme/planning',
    });
    for (const invalid of [
      'acme',
      'acme//planning',
      'acme/planning/extra/more',
      'bad host/acme/demo',
      'https://user:pass@github.com/acme/demo',
      'https://github.com:443/acme/demo',
      'https://github.com/acme/demo?tab=issues',
      'https://github.com/acme/demo#readme',
    ]) {
      expect(api.normalizeRepoIdentity(invalid), invalid).toBeNull();
    }

    expect(api.parseIssueUrlIdentity('https://github.com/ACME/Planning/issues/77/')).toMatchObject({
      host: 'github.com',
      owner: 'ACME',
      name: 'Planning',
      number: 77,
      issueKey: 'acme/planning#77',
      url: 'https://github.com/ACME/Planning/issues/77',
    });
    expect(api.parseIssueUrlIdentity('https://ghe.example/acme/demo/issues/12')).toMatchObject({
      issueKey: 'ghe.example/acme/demo#12',
      number: 12,
    });
    for (const invalid of [
      'https://github.com/acme/demo/pull/77',
      'https://github.com/acme/demo/issues/0',
      'https://user:pass@github.com/acme/demo/issues/77',
      'git@github.com:acme/demo/issues/77',
      'https://github.com/acme/demo/issues/abc',
      'https://github.com:443/acme/demo/issues/77',
      'https://github.com/acme/demo/issues/77?view=1',
      'https://github.com/acme/demo/issues/77#issuecomment-1',
      'https://github.com/acme/demo/issues/77?',
      'https://github.com/acme/demo/issues/77#',
    ]) {
      expect(api.parseIssueUrlIdentity(invalid), invalid).toBeNull();
    }
  });

  it('evaluates live issue identity against configured repo and number', () => {
    const issue = liveIssue();
    expect(api.issueIdentity(issue, { issueRepo: ISSUE_REPO, expectedNumber: 77 })).toMatchObject({
      ok: true,
      repo: ISSUE_REPO,
      key: `${ISSUE_REPO}#77`,
      number: 77,
    });
    expect(
      api.issueIdentity(liveIssue({ url: 'https://github.com/acme/other/issues/77' }), {
        issueRepo: ISSUE_REPO,
        expectedNumber: 77,
      }),
    ).toMatchObject({ ok: false, code: 'remote_repo_mismatch' });
    expect(
      api.issueIdentity(liveIssue({ url: 'https://github.com/acme/planning/issues/78' }), {
        issueRepo: ISSUE_REPO,
        expectedNumber: 77,
      }),
    ).toMatchObject({ ok: false, code: 'issue_number_mismatch' });
    expect(
      api.issueIdentity(liveIssue({ number: 78 }), {
        issueRepo: ISSUE_REPO,
        expectedNumber: 77,
      }),
    ).toMatchObject({ ok: false, code: 'issue_number_mismatch' });
    expect(
      api.issueIdentity(
        { number: 77, title: 'Source repo only', source_repo: ISSUE_REPO },
        { issueRepo: ISSUE_REPO },
      ),
    ).toMatchObject({
      ok: true,
      key: `${ISSUE_REPO}#77`,
      url: 'https://github.com/acme/planning/issues/77',
    });
    expect(
      api.issueIdentity(
        {
          number: 77,
          url: 'https://github.com/acme/planning/pull/77',
          remote: issue.url,
        },
        { issueRepo: ISSUE_REPO },
      ),
    ).toMatchObject({ ok: false, code: 'invalid_issue_url' });
    expect(
      api.issueIdentity({ number: 77, title: 'No URL' }, { issueRepo: ISSUE_REPO }),
    ).toMatchObject({
      ok: false,
      code: 'remote_missing',
    });
    expect(
      api.validateLiveIssue(issue, {
        issueRepo: ISSUE_REPO,
        issueNumber: 77,
        expectedType: 'story',
      }),
    ).toMatchObject({ ok: true, type: 'story' });
    expect(
      api.validateLiveIssue(liveIssue({ labels: [{ name: 'story' }, { name: 'bug' }] }), {
        issueRepo: ISSUE_REPO,
        issueNumber: 77,
      }),
    ).toMatchObject({ ok: false, code: 'type_conflict' });
  });

  it('builds admission provenance and enforces ticket -> live issue identity', () => {
    const issue = liveIssue();
    const metadata = api.admissionMetadata({
      liveIssue: issue,
      source: 'external_feedback',
      issueRepo: ISSUE_REPO,
      admittedAt: NOW,
      proposalHash: 'a'.repeat(64),
    });
    expect(metadata).toMatchObject({
      ok: true,
      tracker_id: '77',
      remote: issue.url,
      origin: 'external_feedback',
      admitted_at: NOW,
      admitted_from_hash: `sha256:${'a'.repeat(64)}`,
      issue_repo: ISSUE_REPO,
    });
    expect(api.admissionMetadata({ liveIssue: issue, source: 'unknown' })).toMatchObject({
      ok: false,
      code: 'invalid_admission_origin',
    });
    expect(
      api.admissionMetadata({
        liveIssue: liveIssue({ url: 'https://ghe.example/acme/planning/issues/77' }),
        source: 'planned_issue',
        issueRepo: ISSUE_REPO,
        defaultHost: 'ghe.example',
      }),
    ).toMatchObject({ ok: true, issue_repo: 'ghe.example/acme/planning' });
    expect(
      api.admissionMetadata({
        liveIssue: issue,
        source: 'planned_issue',
        admittedAt: 'not-a-timestamp',
      }),
    ).toMatchObject({ ok: false, code: 'invalid_admitted_at' });
    expect(
      api.admissionMetadata({
        liveIssue: issue,
        source: 'planned_issue',
        admittedFromHash: 'sha256:not-a-hash',
      }),
    ).toMatchObject({ ok: false, code: 'invalid_admitted_from_hash' });
    expect(
      api.admissionMetadata({
        liveIssue: issue,
        source: 'planned_issue',
        proposalHash: 'not-a-hash',
      }),
    ).toMatchObject({ ok: false, code: 'invalid_proposal_hash' });
    expect(api.admissionMetadata({ liveIssue: issue, source: 'planned_issue' })).toMatchObject({
      ok: true,
      admitted_from_hash: `sha256:${api.computeIssueSourceHash(issue)}`,
    });

    const ticket = { tracker_id: '77', remote: issue.url, type: 'story' };
    expect(
      api.assertAdmittedTicket(ticket, { issueRepo: ISSUE_REPO, liveIssue: issue }),
    ).toMatchObject({ ok: true, tracker_id: '77', identity: { key: `${ISSUE_REPO}#77` } });
    for (const [candidate, code] of [
      [{ tracker_id: '', remote: issue.url }, 'missing_tracker_id'],
      [{ tracker_id: '77', remote: '' }, 'missing_remote'],
      [{ tracker_id: '77', remote: 'https://github.com/acme/planning/pull/77' }, 'invalid_remote'],
      [{ tracker_id: '78', remote: issue.url }, 'tracker_remote_mismatch'],
      [
        { tracker_id: '77', remote: 'https://github.com/acme/other/issues/77' },
        'remote_repo_mismatch',
      ],
      [{ tracker_id: '77', remote: issue.url }, 'live_issue_missing'],
    ]) {
      const options =
        code === 'live_issue_missing'
          ? { issueRepo: ISSUE_REPO }
          : { issueRepo: ISSUE_REPO, liveIssue: issue };
      expect(api.evaluateAdmittedTicket(candidate, options), code).toMatchObject({
        ok: false,
        code,
      });
      expect(() => api.assertAdmittedTicket(candidate, options)).toThrow(/issue-first/i);
    }
    expect(
      api.evaluateAdmittedTicket(ticket, {
        issueRepo: ISSUE_REPO,
        liveIssue: liveIssue({ labels: [{ name: 'bug' }] }),
      }),
    ).toMatchObject({ ok: false, code: 'type_mismatch' });
  });

  it('classifies scratch drafts separately from formal tickets', () => {
    expect(api.isScratchDraft({ type: 'story', scratch: true, status: 'draft' })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', origin: 'planning' })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', status: 'draft' })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', status: 'planning' })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', status: 'scratch' })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', formal: false })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', formal: 'false' })).toBe(true);
    expect(api.isScratchDraft({ type: 'story', formal: '' })).toBe(false);
    expect(api.isScratchDraft({ type: 'story', formal: 'no' })).toBe(false);
    expect(api.isScratchDraft({ type: 'story', status: 'ready-for-dev' })).toBe(false);
    expect(
      api.isScratchDraft({
        type: 'story',
        status: 'draft',
        tracker_id: '77',
        remote: 'https://github.com/acme/planning/issues/77',
      }),
    ).toBe(false);
    expect(api.isFormalTicket({ type: 'story', status: 'ready-for-dev' })).toBe(true);
    expect(api.isFormalTicket({ type: 'story', scratch: true })).toBe(false);
    expect(api.isFormalTicket({ type: 'story', origin: 'local_scratch' })).toBe(false);
  });

  it('audits formal tickets strictly while excluding pure local drafts', () => {
    const issue = liveIssue();
    const valid = {
      ref: '10.1',
      type: 'story',
      tracker_id: '77',
      remote: issue.url,
    };
    const audit = api.auditIssueFirstTickets(
      [
        valid,
        { ref: '10.2', type: 'story', tracker_id: '', remote: '' },
        { ref: '10.3', type: 'story', tracker_id: '77', remote: issue.url },
        {
          ref: '10.4',
          type: 'story',
          tracker_id: '78',
          remote: 'https://github.com/acme/other/issues/78',
        },
        { ref: 'draft-1', type: 'story', scratch: true, status: 'draft' },
        { ref: 'draft-2', type: 'story', origin: 'planning' },
      ],
      { issueRepo: ISSUE_REPO, liveIssues: [issue] },
    );
    expect(audit.ok).toBe(false);
    expect(audit.scratch.map((row) => row.ref)).toEqual(['draft-1', 'draft-2']);
    expect(audit.violations.map((row) => [row.ref, row.code])).toEqual(
      expect.arrayContaining([
        ['10.2', 'missing_tracker_id'],
        ['10.2', 'missing_remote'],
        ['10.3', 'duplicate_tracker_id'],
        ['10.4', 'remote_repo_mismatch'],
      ]),
    );
    expect(audit.violations.some((row) => row.ref === 'draft-1' || row.ref === 'draft-2')).toBe(
      false,
    );
    expect(
      api.auditIssueFirstTickets([valid], {
        issueRepo: ISSUE_REPO,
        liveIssues: [issue],
      }),
    ).toMatchObject({ ok: true, violations: [] });

    const strict = api.auditIssueFirstTickets([valid], {
      issueRepo: ISSUE_REPO,
      liveIssues: [issue],
      strict: true,
    });
    expect(strict.ok).toBe(false);
    expect(strict.violations.map((row) => row.code)).toEqual(
      expect.arrayContaining([
        'missing_admission_origin',
        'missing_admitted_at',
        'missing_admitted_from_hash',
      ]),
    );
    const strictValid = api.auditIssueFirstTickets(
      [
        {
          ...valid,
          origin: 'planned_issue',
          admitted_at: NOW,
          admitted_from_hash: `sha256:${api.computeIssueSourceHash(issue)}`,
        },
      ],
      { issueRepo: ISSUE_REPO, liveIssues: [issue], strict: true },
    );
    expect(strictValid).toMatchObject({ ok: true, violations: [] });

    expect(api.auditIssueFirstTickets([], { issueRepo: 'acme/planning/extra/more' })).toMatchObject({
      ok: false,
      violations: expect.arrayContaining([
        expect.objectContaining({ code: 'invalid_issue_repo' }),
      ]),
    });
    expect(
      api.auditIssueFirstTickets([{ ...valid, origin: 'fabricated' }], {
        issueRepo: ISSUE_REPO,
        liveIssues: [issue],
      }),
    ).toMatchObject({
      ok: false,
      violations: expect.arrayContaining([
        expect.objectContaining({ code: 'invalid_admission_origin' }),
      ]),
    });
    expect(
      api.auditIssueFirstTickets([valid], {
        issueRepo: ISSUE_REPO,
        liveIssues: [liveIssue({ title: '   ' })],
      }),
    ).toMatchObject({
      ok: false,
      violations: expect.arrayContaining([
        expect.objectContaining({ code: 'live_issue_invalid' }),
      ]),
    });
    expect(
      api.auditIssueFirstTickets([valid], {
        issueRepo: ISSUE_REPO,
        liveIssues: [liveIssue({ labels: [{ name: 'story' }, { name: 'bug' }] })],
      }),
    ).toMatchObject({
      ok: false,
      violations: expect.arrayContaining([expect.objectContaining({ code: 'type_conflict' })]),
    });
    expect(
      api.auditIssueFirstTickets(
        [
          {
            ...valid,
            origin: 'planned_issue',
            admitted_at: 'not-a-timestamp',
            admitted_from_hash: 'sha256:abc',
          },
        ],
        { issueRepo: ISSUE_REPO, liveIssues: [issue], strict: true },
      ).violations.map((row) => row.code),
    ).toEqual(
      expect.arrayContaining(['invalid_admitted_at', 'invalid_admitted_from_hash']),
    );
    expect(
      api.auditIssueFirstTickets(
        [
          {
            ...valid,
            origin: 'planned_issue',
            admitted_at: NOW,
            admitted_from_hash: 'b'.repeat(64),
          },
        ],
        { issueRepo: ISSUE_REPO, liveIssues: [issue], strict: true },
      ),
    ).toMatchObject({
      ok: false,
      violations: expect.arrayContaining([
        expect.objectContaining({ code: 'admitted_from_hash_mismatch' }),
      ]),
    });
    expect(
      api.auditIssueFirstTickets(
        [
          {
            ...valid,
            origin: 'planned_issue',
            admitted_at: NOW,
            admitted_from_hash: api.computeIssueSourceHash(issue).toUpperCase(),
          },
        ],
        { issueRepo: ISSUE_REPO, liveIssues: [issue], strict: true },
      ),
    ).toMatchObject({ ok: true, violations: [] });
  });

  it('defines provenance, lifecycle evidence, and the entry-point inventory', () => {
    expect(api.ADMISSION_ORIGINS).toEqual([
      'planned_issue',
      'external_feedback',
      'legacy_backfill',
    ]);
    expect(Object.isFrozen(api.ADMISSION_ORIGINS)).toBe(true);
    expect(api.TICKET_LIFECYCLE_STATES).toEqual(
      expect.arrayContaining([
        'draft',
        'planned',
        'admitted',
        'ready',
        'in_progress',
        'review',
        'blocked',
        'done',
        'dropped',
      ]),
    );
    for (const origin of api.ADMISSION_ORIGINS) {
      expect(api.ADMISSION_EVIDENCE_TABLE[origin]).toMatchObject({
        origin,
        required_fields: expect.arrayContaining([
          'tracker_id',
          'remote',
          'origin',
          'admitted_at',
          'admitted_from_hash',
        ]),
      });
    }
    expect(Object.isFrozen(api.ENTRY_POINT_INVENTORY)).toBe(true);
    const entries = api.ENTRY_POINT_INVENTORY.map((entry) => ({
      phase: entry.phase,
      path: entry.path,
    }));
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ phase: 'create', path: '_bmad/method/scripts/tickets.py' }),
        expect.objectContaining({
          phase: 'create',
          path: 'skills/bmad-gh-autopilot/scripts/autopilot.mjs',
        }),
        expect.objectContaining({
          phase: 'consume',
          path: 'skills/bmad-gh-story-sync/scripts/sync-github-status.mjs',
        }),
        expect.objectContaining({
          phase: 'consume',
          path: 'skills/bmad-gh-github-ops/scripts/github-ops.mjs',
        }),
      ]),
    );
    expect(new Set(api.ENTRY_POINT_INVENTORY.map((entry) => entry.id)).size).toBe(
      api.ENTRY_POINT_INVENTORY.length,
    );
    expect(api.ENTRY_POINT_INVENTORY.map((entry) => entry.id).sort()).toEqual([
      'autopilot-intake',
      'feedback-acceptance',
      'github-ops',
      'story-ready',
      'story-sync',
      'tickets-add',
    ]);
    expect(
      api.ENTRY_POINT_INVENTORY.find((entry) => entry.id === 'tickets-add')?.invariant,
    ).toContain('暂存入口');
  });
});

describe('tickets.py issue-first readiness', () => {
  it('hides formal tickets missing live issue identity while keeping scratch drafts out of formal reporting', () => {
    const { root, backlog } = setupTicketsProject();
    writeTicket(backlog, 'story-local.md', {
      id: 1,
      type: 'story',
      title: 'Local formal story',
      refined: true,
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-scratch.md', {
      id: 2,
      type: 'story',
      title: 'Pure planning scratch',
      refined: true,
      status: 'draft',
      scratch: true,
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-valid.md', {
      id: 3,
      type: 'story',
      title: 'Admitted story',
      refined: true,
      tracker_id: '77',
      remote: 'https://github.com/acme/demo/issues/77',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-wrong-repo.md', {
      id: 4,
      type: 'story',
      title: 'Wrong repository story',
      refined: true,
      tracker_id: '78',
      remote: 'https://github.com/acme/other/issues/78',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-missing-remote.md', {
      id: 5,
      type: 'story',
      title: 'Missing remote story',
      refined: true,
      tracker_id: '79',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-unrefined.md', {
      id: 6,
      type: 'story',
      title: 'Unrefined formal story',
      refined: false,
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-blocked.md', {
      id: 7,
      type: 'story',
      title: 'Blocked formal story',
      refined: true,
      status: 'blocked',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-in-progress.md', {
      id: 8,
      type: 'story',
      title: 'In-progress missing identity',
      refined: true,
      tracker_id: '80',
      tracker_status: 'in-progress',
    });
    writeTicket(backlog, 'story-valid-in-progress.md', {
      id: 9,
      type: 'story',
      title: 'Valid in-progress story',
      refined: true,
      tracker_id: '81',
      remote: 'https://github.com/acme/demo/issues/81',
      tracker_status: 'in-progress',
    });
    writeTicket(backlog, 'story-only-remote.md', {
      id: 10,
      type: 'story',
      title: 'Only remote',
      refined: true,
      remote: 'https://github.com/acme/demo/issues/82',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-invalid-remote.md', {
      id: 11,
      type: 'story',
      title: 'Invalid remote variants',
      refined: true,
      tracker_id: '83',
      remote: 'https://github.com:443/acme/demo/issues/83?view=1',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-formal-false.md', {
      id: 12,
      type: 'story',
      title: 'Explicit formal false draft',
      refined: true,
      formal: false,
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-formal-empty.md', {
      id: 13,
      type: 'story',
      title: 'Empty formal is still formal',
      refined: true,
      formal: '',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-formal-no.md', {
      id: 14,
      type: 'story',
      title: 'String no formal is still formal',
      refined: true,
      formal: 'no',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-formal-zero.md', {
      id: 15,
      type: 'story',
      title: 'Numeric zero formal is still formal',
      refined: true,
      formal: 0,
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-status-planning.md', {
      id: 16,
      type: 'story',
      title: 'Planning status draft',
      refined: true,
      status: 'planning',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-status-scratch.md', {
      id: 17,
      type: 'story',
      title: 'Scratch status draft',
      refined: true,
      status: 'scratch',
      tracker_status: 'backlog',
    });
    writeTicket(backlog, 'story-origin-draft.md', {
      id: 18,
      type: 'story',
      title: 'Origin draft',
      refined: true,
      origin: 'draft',
      tracker_status: 'backlog',
    });

    const result = runTickets(root, ['--project-root', root, 'next', '--synced', backlog]);
    expect(result.status, result.stderr).toBe(0);
    const view = JSON.parse(result.stdout);
    expect(view.ready_to_start.map((row) => row.title)).toEqual(['Admitted story']);
    expect(view.in_progress.map((row) => row.title)).toEqual(['Valid in-progress story']);
    expect(view.ready_to_refine.map((row) => row.title)).not.toContain('Local formal story');
    expect(view.ready_to_refine.map((row) => row.title)).not.toContain('Unrefined formal story');
    expect(view.blocked.map((row) => row.title)).not.toContain('Blocked formal story');
    expect(view.missing_issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ref: '1', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '4', reason: 'remote_repo_mismatch' }),
        expect.objectContaining({ ref: '5', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '6', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '7', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '8', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '10', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '11', reason: 'invalid_remote' }),
        expect.objectContaining({ ref: '13', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '14', reason: 'issue_first_required' }),
        expect.objectContaining({ ref: '15', reason: 'issue_first_required' }),
      ]),
    );
    for (const scratchRef of ['2', '12', '16', '17', '18']) {
      expect(view.missing_issues.some((row) => String(row.ref) === scratchRef), scratchRef).toBe(
        false,
      );
    }
  });

  it('resolves a hostless repository configuration against a GHE checkout and fails closed on empty or invalid config', () => {
    const ghe = setupTicketsProject({
      repo: 'acme/demo',
      originRemote: 'git@ghe.example:acme/demo.git',
    });
    writeTicket(ghe.backlog, 'story-ghe.md', {
      id: 1,
      type: 'story',
      title: 'GHE issue',
      refined: true,
      tracker_id: '77',
      remote: 'https://ghe.example/acme/demo/issues/77',
      tracker_status: 'backlog',
    });
    writeTicket(ghe.backlog, 'story-github.md', {
      id: 2,
      type: 'story',
      title: 'Wrong host issue',
      refined: true,
      tracker_id: '78',
      remote: 'https://github.com/acme/demo/issues/78',
      tracker_status: 'backlog',
    });
    const gheResult = runTickets(ghe.root, [
      '--project-root',
      ghe.root,
      'next',
      '--synced',
      ghe.backlog,
    ]);
    expect(gheResult.status, gheResult.stderr).toBe(0);
    const gheView = JSON.parse(gheResult.stdout);
    expect(gheView.ready_to_start.map((row) => row.title)).toEqual(['GHE issue']);
    expect(gheView.missing_issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ref: '2', reason: 'remote_repo_mismatch' }),
      ]),
    );

    const derived = setupTicketsProject({
      repo: '',
      originRemote: 'https://ghe.example/acme/demo.git',
    });
    writeTicket(derived.backlog, 'story-derived.md', {
      id: 1,
      type: 'story',
      title: 'Checkout-derived issue',
      refined: true,
      tracker_id: '77',
      remote: 'https://ghe.example/acme/demo/issues/77',
      tracker_status: 'backlog',
    });
    const derivedResult = runTickets(derived.root, [
      '--project-root',
      derived.root,
      'next',
      '--synced',
      derived.backlog,
    ]);
    expect(derivedResult.status, derivedResult.stderr).toBe(0);
    expect(JSON.parse(derivedResult.stdout).ready_to_start.map((row) => row.title)).toEqual([
      'Checkout-derived issue',
    ]);

    const missing = setupTicketsProject({ repo: '' });
    const missingResult = runTickets(missing.root, [
      '--project-root',
      missing.root,
      'next',
      '--synced',
      missing.backlog,
    ]);
    expect(missingResult.status).not.toBe(0);

    const invalid = setupTicketsProject({ repo: 'acme//demo' });
    const invalidResult = runTickets(invalid.root, [
      '--project-root',
      invalid.root,
      'next',
      '--synced',
      invalid.backlog,
    ]);
    expect(invalidResult.status).not.toBe(0);
  });

  it('keeps tickets.py add as a staging entry and mirrors legacy admission provenance', () => {
    const { root, backlog } = setupTicketsProject();
    const added = runTickets(root, ['--project-root', root, 'add', backlog], {
      input: JSON.stringify({ type: 'story', title: 'Staged addition' }),
    });
    expect(added.status, added.stderr).toBe(0);
    const staged = runTickets(root, ['--project-root', root, 'next', '--synced', backlog]);
    expect(staged.status, staged.stderr).toBe(0);
    expect(JSON.parse(staged.stdout)).toMatchObject({
      ready_to_start: [],
      missing_issues: [expect.objectContaining({ ref: '1', reason: 'issue_first_required' })],
    });

    const hash = 'a'.repeat(64);
    const mirrored = runTickets(root, ['--project-root', root, 'mirror', backlog], {
      input: JSON.stringify([
        {
          ref: '1',
          tracker_id: '77',
          remote: 'https://github.com/acme/demo/issues/77',
          origin: 'legacy_backfill',
          admitted_at: NOW,
          admitted_from_hash: `sha256:${hash}`,
        },
      ]),
    });
    expect(mirrored.status, mirrored.stderr).toBe(0);
    const found = runTickets(root, ['--project-root', root, 'find', backlog, '1']);
    expect(found.status, found.stderr).toBe(0);
    expect(JSON.parse(found.stdout)).toMatchObject({
      tracker_id: '77',
      remote: 'https://github.com/acme/demo/issues/77',
      origin: 'legacy_backfill',
      admitted_at: NOW,
      admitted_from_hash: `sha256:${hash}`,
    });
    const ready = runTickets(root, ['--project-root', root, 'next', '--synced', backlog]);
    expect(ready.status, ready.stderr).toBe(0);
    expect(JSON.parse(ready.stdout).ready_to_start.map((row) => row.title)).toEqual([
      'Staged addition',
    ]);
  });

  it('keeps JavaScript and Python issue identity and URL parsing in parity', () => {
    const script = [
      'import importlib.util, json, sys',
      'spec = importlib.util.spec_from_file_location("tickets_under_test", sys.argv[1])',
      'mod = importlib.util.module_from_spec(spec)',
      'spec.loader.exec_module(mod)',
      'payload = json.loads(sys.stdin.read())',
      'print(json.dumps({',
      '  "normalize": [mod._normalize_repo_identity(v["raw"], default_host=v["host"]) for v in payload["normalize"]],',
      '  "urls": [mod._parse_issue_url_identity(v) for v in payload["urls"]],',
      '}))',
    ].join('\n');
    const cases = {
      normalize: [
        { raw: 'github.com/ACME/Planning', host: 'ghe.example' },
        { raw: 'ACME/Planning', host: 'ghe.example' },
        { raw: 'https://github.com/ACME/Planning', host: 'ghe.example' },
        { raw: 'https://github.com:443/acme/demo', host: 'github.com' },
        { raw: 'https://github.com/acme/demo?tab=issues', host: 'github.com' },
      ],
      urls: [
        'https://ghe.example/acme/demo/issues/12',
        'https://github.com:443/acme/demo/issues/77',
        'https://github.com/acme/demo/issues/77?view=1',
        'https://github.com/acme/demo/issues/77#issuecomment-1',
        'https://github.com/acme/demo/pull/77',
      ],
    };
    const py = spawnSync(
      'python3',
      ['-c', script, join(REPO_ROOT, '_bmad/method/scripts/tickets.py')],
      { input: JSON.stringify(cases), encoding: 'utf8' },
    );
    expect(py.status, py.stderr).toBe(0);
    const actual = JSON.parse(py.stdout);
    expect(actual.normalize).toEqual(
      cases.normalize.map(({ raw, host }) =>
        api.normalizeRepoIdentity(raw, { defaultHost: host }),
      ),
    );
    expect(actual.urls).toEqual(
      cases.urls.map((url) => {
        const parsed = api.parseIssueUrlIdentity(url);
        return parsed
          ? {
              host: parsed.host,
              owner: parsed.owner,
              name: parsed.name,
              number: parsed.number,
              key: parsed.issueKey.slice(0, -`#${parsed.number}`.length),
            }
          : null;
      }),
    );
  });
});
