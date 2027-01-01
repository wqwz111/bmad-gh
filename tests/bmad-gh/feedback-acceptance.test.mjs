import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanup,
  core,
  feedbackIssue,
  proposalApi,
  resolvedPolicy,
  semantic,
} from './feedback-pipeline-fixtures.mjs';

const ACCEPTANCE_PATH = join(
  process.cwd(),
  'skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs',
);
const AUTOPILOT_PATH = join(process.cwd(), 'skills/bmad-gh-autopilot/scripts/autopilot.mjs');
const TICKETS_PY = join(process.cwd(), '_bmad/method/scripts/tickets.py');
const acceptanceApi = existsSync(ACCEPTANCE_PATH)
  ? await import(pathToFileURL(ACCEPTANCE_PATH).href)
  : null;
const { executePlan, loadPolicy, parseBmadCommand } = await import(
  pathToFileURL(AUTOPILOT_PATH).href
);

afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop(), { recursive: true, force: true });
});

function makeTree() {
  const root = mkdtempSync(join(tmpdir(), 'bmad-feedback-acceptance-'));
  cleanup.push(root);
  const outputFolder = join(root, '_bmad-output');
  const backlog = join(outputFolder, 'backlog');
  mkdirSync(backlog, { recursive: true });
  writeFileSync(join(backlog, 'tickets.toml'), '');
  return { root, outputFolder, backlog };
}

function makeEpicTree() {
  const { root, outputFolder, backlog } = makeTree();
  mkdirSync(join(root, '_bmad/custom'), { recursive: true });
  writeFileSync(
    join(root, '_bmad/config.toml'),
    '[core]\nproject_name = "demo"\noutput_folder = "{project-root}/_bmad-output"\n',
  );
  writeFileSync(
    join(root, '_bmad/custom/ticketing-store-config.toml'),
    '[tickets]\nstore = "github"\nrepo = "acme/demo"\n',
  );
  const initiative = join(outputFolder, 'initiative-demo');
  const epic = join(initiative, 'tickets/epic-demo');
  mkdirSync(join(epic, 'tickets'), { recursive: true });
  writeFileSync(
    join(initiative, 'initiative-demo.md'),
    '---\ntype: initiative\ntitle: "演示 Initiative"\n---\n# 演示 Initiative\n',
  );
  writeFileSync(
    join(initiative, 'tickets/tickets.toml'),
    '[[epic]]\nid = 8\nslug = "epic-demo"\ntitle = "演示 Epic"\ncovers = ["CAP-8", "E08-REQ-05"]\n',
  );
  writeFileSync(
    join(epic, 'epic-demo.md'),
    '---\ntype: epic\ntracker_id: "44"\ntitle: "演示 Epic"\nparent: initiative-demo\ncovers: ["CAP-8", "E08-REQ-05"]\n---\n# 演示 Epic\n\n## Requirements\n\n- **E08-REQ-05 — 归属：** test\n',
  );
  writeFileSync(
    join(epic, 'tickets/tickets.toml'),
    [
      '[[entry]]',
      'id = 1',
      'type = "story"',
      'title = "前置工单"',
      'covers = ["E08-REQ-05"]',
      '',
      '[[entry]]',
      'id = 2',
      'type = "story"',
      'title = "未细化工单"',
      'refine = true',
      '',
      '[[entry]]',
      'id = 3',
      'type = "story"',
      'title = "阻塞工单"',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(epic, 'tickets/story-prerequisite.md'),
    '---\nid: 1\ntype: story\ntitle: "前置工单"\nparent: epic-demo\ncovers: ["E08-REQ-05"]\nrefined: true\ntracker_id: "999"\ntracker_status: done\n---\n\n# 前置工单\n',
  );
  writeFileSync(
    join(epic, 'tickets/story-unrefined.md'),
    '---\nid: 2\ntype: story\ntitle: "未细化工单"\nparent: epic-demo\nrefined: false\ntracker_id: "2"\ntracker_status: backlog\n---\n\n# 未细化工单\n',
  );
  writeFileSync(
    join(epic, 'tickets/story-blocked.md'),
    '---\nid: 3\ntype: story\ntitle: "阻塞工单"\nparent: epic-demo\nblocked_at: "2026-12-28"\nblocked_reason: "等待外部依赖"\ntracker_id: "3"\ntracker_status: backlog\n---\n\n# 阻塞工单\n',
  );
  return { root, outputFolder, backlog, initiative, epic };
}

function fakeGithub(issue, options = {}) {
  const state = {
    ...issue,
    labels: [...(issue.labels ?? [])],
    comments: issue.comments ?? [],
    parent: null,
    blockedBy: [],
  };
  const calls = [];
  return {
    calls,
    state,
    listIssues: () => [
      {
        ...state,
        labels: [...state.labels],
        comments: state.comments,
      },
    ],
    issue: () => state,
    viewerLogin: () => 'github-actions[bot]',
    issueAuthorAssociation: () => state.authorAssociation ?? 'NONE',
    issueAuthorPermission: () => options.permission ?? state.authorPermission ?? 'none',
    issueReopenedAt: () => options.reopenedAt ?? null,
    mergedPrForIssue: () => options.mergedPr ?? null,
    editIssue(number, changes) {
      calls.push(['editIssue', number, changes]);
      if (options.failLabelOnce) {
        options.failLabelOnce = false;
        throw new Error('label write failed');
      }
      const remove = new Set((changes.removeLabels ?? []).map((item) => item.toLowerCase()));
      state.labels = state.labels.filter((item) => !remove.has(item.name.toLowerCase()));
      for (const name of changes.addLabels ?? []) {
        if (!state.labels.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
          state.labels.push({ name });
        }
      }
      if (changes.parent) state.parent = { number: Number(changes.parent) };
      if (changes.milestone) state.milestone = { title: changes.milestone };
      for (const blocked of changes.addBlockedBy ?? []) {
        if (!state.blockedBy.includes(Number(blocked))) state.blockedBy.push(Number(blocked));
      }
    },
    comment(number, body) {
      calls.push(['comment', number, body]);
      if (options.failCommentOnce) {
        options.failCommentOnce = false;
        throw new Error('audit comment failed');
      }
      state.comments.push({
        id: 900 + state.comments.length,
        body,
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      });
    },
  };
}

function fakeBmad(outputFolder, options = {}) {
  const entries = [];
  const files = new Map();
  let mirrorCalls = 0;
  const serialize = () => ({
    tickets: entries.map((entry) => ({ ...entry })),
    files: Object.fromEntries(files),
  });
  return {
    entries,
    files,
    outputFolder: () => outputFolder,
    status: () => {
      for (const entry of entries) {
        const path = [...files.keys()].find((file) => file.endsWith(`/${entry.file}`));
        if (path && existsSync(path)) {
          entry.refined = /^refined:\s*true$/m.test(readFileSync(path, 'utf8'));
        }
      }
      return { folder: 'backlog', tickets: entries.map((entry) => ({ ...entry })) };
    },
    next: () => ({
      folder: 'backlog',
      ready_to_start: [],
      ready_to_refine: entries.filter((e) => !e.refined),
      in_progress: [],
      blocked: [],
    }),
    add(container, item) {
      if (options.failAdd) throw new Error('add failed');
      const id = entries.length + 1;
      const row = {
        id,
        ref: String(id),
        file: `${item.type}-${id}.md`,
        tracker_id: '',
        tracker_status: 'backlog',
        assignee: '',
        state: 'backlog',
        refined: false,
        ...item,
      };
      entries.push(row);
      writeFileSync(join(container, 'tickets.toml'), `${JSON.stringify(row, null, 2)}\n`);
      return { folder: 'backlog', id, ref: row.ref, entry: row };
    },
    mirror(container, items) {
      mirrorCalls += 1;
      if (options.failMirrorOnce) {
        options.failMirrorOnce = false;
        throw new Error('mirror failed');
      }
      const mirrored = [];
      for (const item of items) {
        const row = entries.find((candidate) => candidate.ref === item.ref);
        if (!row) continue;
        Object.assign(row, item, { refined: false });
        const path = join(container, row.file);
        const notes = (row.notes ?? []).map((note) => `- ${note}`).join('\n');
        const body = `---\nid: ${row.id}\ntype: ${row.type}\ntitle: ${JSON.stringify(row.title)}\nrefined: false\ntracker_id: "${row.tracker_id}"\nremote: "${row.remote ?? ''}"\ntracker_status: backlog\n---\n\n# ${row.title}\n\n## Description\n\n${row.description ?? ''}\n\n## Requirements\n\nVerify: ${row.verify ?? ''}\n\n## Notes\n\n${notes}\n`;
        files.set(path, body);
        writeFileSync(path, body);
        mirrored.push({ ref: row.ref, file: row.file });
      }
      return { mirrored };
    },
    snapshot: serialize,
    mirrorCalls: () => mirrorCalls,
  };
}

function proposalFor(issue, comments = [], semanticOverrides = {}, wrapper = {}) {
  const sourceHash = proposalApi.computeFeedbackSourceHash(issue, comments, {
    viewerLogin: 'github-actions[bot]',
    sourceRepo: wrapper.sourceRepo,
  });
  const built = proposalApi.buildFeedbackProposal({
    semantic: semantic(semanticOverrides),
    issue,
    sourceHash,
    policyHash: proposalApi.hashFeedbackPolicy(resolvedPolicy().external_feedback),
    modelProfile: 'feedback',
    modelRole: 'feedback_analysis',
    ...wrapper,
  });
  expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
  return built.proposal;
}

function setup(overrides = {}) {
  const { root, outputFolder, backlog } = makeTree();
  const issue = feedbackIssue(120, {
    labels: [{ name: 'feedback:proposed' }],
    authorAssociation: 'NONE',
    authorPermission: 'none',
    comments: [],
    ...(overrides.issue ?? {}),
  });
  const proposal = proposalFor(
    issue,
    issue.comments,
    overrides.semantic ?? {},
    overrides.wrapper ?? {},
  );
  const proposalComment = {
    id: 501,
    body: proposalApi.renderFeedbackProposalComment(proposal),
    author: { login: 'github-actions[bot]' },
    authorAssociation: 'NONE',
    createdAt: '2026-12-28T00:00:01Z',
  };
  const commandComment = {
    id: 502,
    body: `/bmad accept-feedback ${overrides.requestedType ?? 'bug'}`,
    author: { login: overrides.actor ?? 'maintainer' },
    authorAssociation: overrides.association ?? 'OWNER',
    createdAt: '2026-12-28T00:00:02Z',
  };
  issue.comments = [proposalComment, commandComment, ...(overrides.extraComments ?? [])];
  const github = fakeGithub(issue, overrides.githubOptions ?? {});
  const bmad = fakeBmad(outputFolder, overrides.bmadOptions ?? {});
  const policy = overrides.policy ?? resolvedPolicy(overrides.externalFeedback ?? {});
  return {
    root,
    outputFolder,
    backlog,
    issue,
    proposal,
    proposalComment,
    commandComment,
    github,
    bmad,
    policy,
    run: () =>
      acceptanceApi.acceptFeedbackProposal({
        projectRoot: root,
        outputFolder,
        issue,
        comments: issue.comments,
        policy,
        bmad,
        github,
        requestedType: overrides.requestedType ?? 'bug',
        commandCommentId: overrides.commandCommentId ?? commandComment.id,
        now: '2026-12-28T00:00:03Z',
        viewerLogin: 'github-actions[bot]',
        storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
        ...(overrides.options ?? {}),
      }),
  };
}

describe('Story 8.1 feedback acceptance', () => {
  it('parses /bmad accept-feedback while preserving /bmad accept', () => {
    expect(parseBmadCommand('/bmad accept-feedback bug')).toEqual({
      command: 'accept-feedback',
      argument: 'bug',
    });
    expect(parseBmadCommand('/bmad accept')).toEqual({ command: 'accept' });
  });

  it('accepts authorized maintainer commands and materializes a typed bug ticket transactionally', () => {
    expect(acceptanceApi).toBeTruthy();
    const ctx = setup();
    const result = ctx.run();
    expect(result).toMatchObject({ ok: true, status: 'accepted', reason: null });
    expect(ctx.bmad.entries).toHaveLength(1);
    const ticket = ctx.bmad.entries[0];
    expect(ticket).toMatchObject({
      type: 'bug',
      tracker_id: '120',
      tracker_status: 'backlog',
      hitl: true,
      risk: 'high',
    });
    expect(result.ticket).toMatchObject({ refined: true, ref: '1' });
    expect(ticket.description).toContain('打开页面');
    expect(ticket.description).toContain('保存成功');
    expect(ticket.description).toContain('页面报错');
    expect(ticket.description).toContain('Node.js 22 / Linux');
    expect(ticket.description).toContain('TypeError: failed');
    expect(ticket.description).toContain('可能导致数据丢失');
    expect(ticket.verify).toContain('保存失败路径被自动化测试覆盖');
    const leaf = readFileSync([...ctx.bmad.files.keys()][0], 'utf8');
    expect(leaf).toContain('refined: true');
    expect(leaf).toContain('bmad-gh-feedback:accept');
    expect(ctx.github.state.labels.map((item) => item.name)).toContain('bug');
    expect(ctx.github.state.labels.map((item) => item.name)).toContain('backlog');
    expect(ctx.github.state.labels.map((item) => item.name)).not.toContain('feedback:proposed');
    const auditComment = ctx.github.state.comments.at(-1).body;
    expect(auditComment).toContain('<!-- bmad-gh-intake:feedback ');
    expect(auditComment).toContain('bmad-gh-intake:accept');
    expect(result.audit).toMatchObject({
      actor: 'maintainer',
      author_association: 'OWNER',
      source: 'github',
      source_issue: 120,
      proposal_hash: ctx.proposal.proposal_hash,
      proposal_version: ctx.proposal.proposal_version,
      schema_version: ctx.proposal.schema_version,
      model_profile: 'feedback',
      model_role: 'feedback_analysis',
      requested_type: 'bug',
      target: 'backlog',
      ticket_ref: '1',
    });
    const replay = ctx.run();
    expect(replay).toMatchObject({ ok: true, status: 'noop', reason: 'already_materialized' });
    expect(ctx.bmad.entries).toHaveLength(1);
  });

  it('accepts feedback from an independent issueRepo and rejects a source repository mismatch', () => {
    const planningUrl = 'https://github.com/acme/planning/issues/120';
    const crossRepo = setup({
      issue: { url: planningUrl },
      options: { issueRepo: 'acme/planning' },
      wrapper: { sourceRepo: 'acme/planning', remote: planningUrl },
    });
    const accepted = crossRepo.run();
    expect(accepted, JSON.stringify(accepted)).toMatchObject({
      ok: true,
      status: 'accepted',
      audit: {
        source_repo: 'acme/planning',
        source_ref: 'acme/planning#120',
        remote: planningUrl,
      },
      ticket: { refined: true },
    });
    expect(crossRepo.bmad.entries[0]).toMatchObject({
      tracker_id: '120',
      remote: planningUrl,
    });
    const auditComment = crossRepo.github.state.comments.at(-1).body;
    const feedbackMarkerLine = auditComment
      .split('\n')
      .find((line) => line.startsWith('<!-- bmad-gh-intake:feedback '));
    const acceptMarkerLine = auditComment
      .split('\n')
      .find((line) => line.startsWith('<!-- bmad-gh-intake:accept '));
    expect(feedbackMarkerLine).toContain('"source_repo":"acme/planning"');
    expect(feedbackMarkerLine).toContain(`"remote":"${planningUrl}"`);
    expect(acceptMarkerLine).toContain('"source_repo":"acme/planning"');
    const unchanged = acceptanceApi.evaluateAcceptedFeedbackChange({
      issue: crossRepo.issue,
      comments: crossRepo.github.state.comments,
      options: {
        policy: crossRepo.policy,
        viewerLogin: 'github-actions[bot]',
        issueRepo: 'acme/planning',
        sourceRepo: 'acme/planning',
        remote: planningUrl,
      },
    });
    expect(unchanged).toMatchObject({
      accepted: true,
      changed: false,
      source_repo: 'acme/planning',
    });

    const wrongRepo = setup({
      issue: { url: 'https://github.com/acme/other/issues/120' },
      options: { issueRepo: 'acme/planning' },
      wrapper: { sourceRepo: 'acme/planning', remote: planningUrl },
    });
    const rejected = wrongRepo.run();
    expect(rejected).toMatchObject({
      ok: false,
      status: 'rejected',
      reason: 'source_repo_mismatch',
    });
    expect(wrongRepo.bmad.entries).toEqual([]);
  });

  it('accepts legacy source-less proposals without reporting a false change conflict', () => {
    const { root, outputFolder, backlog } = makeTree();
    const issue = feedbackIssue(125, {
      url: 'https://github.com/acme/planning/issues/125',
      labels: [{ name: 'feedback:proposed' }],
      authorAssociation: 'NONE',
      authorPermission: 'none',
      comments: [],
    });
    const policy = resolvedPolicy();
    const built = proposalApi.buildFeedbackProposal({
      semantic: semantic(),
      issue: issue.number,
      sourceHash: core.feedbackSourceHash(issue, []),
      policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
    });
    expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
    issue.comments = [
      {
        id: 1250,
        body: proposalApi.renderFeedbackProposalComment(built.proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
      {
        id: 1251,
        body: '/bmad accept-feedback bug',
        author: { login: 'maintainer' },
        authorAssociation: 'OWNER',
      },
    ];
    const github = fakeGithub(issue);
    const bmad = fakeBmad(outputFolder);
    const accepted = acceptanceApi.acceptFeedbackProposal({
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
      commandCommentId: 1251,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(accepted).toMatchObject({ ok: true, status: 'accepted' });
    const unchanged = acceptanceApi.evaluateAcceptedFeedbackChange({
      issue,
      comments: github.state.comments,
      options: {
        policy,
        viewerLogin: 'github-actions[bot]',
        issueRepo: 'acme/planning',
        sourceRepo: 'acme/planning',
        remote: issue.url,
      },
    });
    expect(unchanged).toMatchObject({
      accepted: true,
      changed: false,
      source_repo: 'acme/planning',
    });
  });

  it('rejects a cross-repo epic target without a matching remote', () => {
    const { root, outputFolder } = makeEpicTree();
    const issue = feedbackIssue(132, {
      url: 'https://github.com/acme/planning/issues/132',
      labels: [{ name: 'feedback:proposed' }],
      authorAssociation: 'NONE',
      authorPermission: 'none',
      comments: [],
    });
    const policy = resolvedPolicy();
    const built = proposalApi.buildFeedbackProposal({
      semantic: semantic({
        target: {
          kind: 'epic',
          ref: 'epic-demo',
          covers: ['E08-REQ-05'],
          reason: '属于既有 Epic。',
        },
      }),
      issue,
      sourceRepo: 'acme/planning',
      remote: issue.url,
      sourceHash: proposalApi.computeFeedbackSourceHash(issue, [], {
        sourceRepo: 'acme/planning',
      }),
      policyHash: proposalApi.hashFeedbackPolicy(policy.external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
    });
    expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
    issue.comments = [
      {
        id: 1320,
        body: proposalApi.renderFeedbackProposalComment(built.proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
      {
        id: 1321,
        body: '/bmad accept-feedback bug',
        author: { login: 'maintainer' },
        authorAssociation: 'OWNER',
      },
    ];
    const github = fakeGithub(issue);
    const bmad = fakeBmad(outputFolder);
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      issue,
      comments: issue.comments,
      issueRepo: 'acme/planning',
      sourceRepo: 'acme/planning',
      policy,
      bmad,
      github,
      requestedType: 'bug',
      commandCommentId: 1321,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result).toMatchObject({
      ok: false,
      status: 'rejected',
      reason: 'target_epic_repo_mismatch',
    });
    expect(bmad.entries).toEqual([]);
  });

  it('renders spike and story fields from the validated proposal without regenerating them', () => {
    const spike = setup({
      requestedType: 'spike',
      semantic: {
        classification: 'spike',
        bug: null,
        summary: '评估导出实现方案',
        scope: ['时间盒：2 天', '比较 JSON 与 CSV 两种实现'],
        non_goals: ['不实现 UI'],
        acceptance_criteria: ['形成采用方案与风险记录的决策产出'],
      },
    });
    const spikeResult = spike.run();
    expect(spikeResult).toMatchObject({ ok: true, status: 'accepted' });
    const spikeTicket = spike.bmad.entries[0];
    expect(spikeTicket.type).toBe('spike');
    expect(spikeTicket.description).toContain('评估导出实现方案');
    expect(spikeTicket.description).toContain('时间盒：2 天');
    expect(spikeTicket.description).toContain('比较 JSON 与 CSV 两种实现');
    expect(spikeTicket.verify).toContain('形成采用方案与风险记录的决策产出');

    const story = setup({
      requestedType: 'story',
      semantic: {
        classification: 'story',
        bug: null,
        summary: '支持导出审计日志',
        scope: ['新增导出命令', '保留现有日志格式'],
        non_goals: ['不修改历史日志'],
        acceptance_criteria: ['WHEN 维护者执行导出 THEN 输出包含全部审计字段的 JSON'],
      },
    });
    const storyResult = story.run();
    expect(storyResult).toMatchObject({ ok: true, status: 'accepted' });
    const storyTicket = story.bmad.entries[0];
    expect(storyTicket.type).toBe('story');
    expect(storyTicket.description).toContain('新增导出命令');
    expect(storyTicket.description).toContain('不修改历史日志');
    expect(storyTicket.verify).toContain('WHEN 维护者执行导出 THEN');
  });

  it('rejects unauthorized, missing, edited, stale, mismatched and ambiguous proposals with zero writes', () => {
    const unauthorized = setup({ association: 'COLLABORATOR' });
    expect(unauthorized.run()).toMatchObject({ ok: false, reason: 'unauthorized' });
    expect(unauthorized.bmad.entries).toEqual([]);
    expect(unauthorized.github.calls).toEqual([]);

    const external = setup({ association: 'NONE', actor: 'external-user' });
    expect(external.run()).toMatchObject({ ok: false, reason: 'unauthorized' });

    const missing = setup();
    missing.issue.comments = missing.issue.comments.filter((item) => item.id !== 501);
    expect(missing.run()).toMatchObject({ ok: false, reason: 'proposal_missing' });

    const edited = setup();
    edited.issue.comments[0].body = edited.issue.comments[0].body.replace(
      '保存操作点击后报错',
      '已人工改名',
    );
    expect(edited.run()).toMatchObject({ ok: false, reason: 'manual_edit_conflict' });

    const stale = setup();
    stale.issue.body = `${stale.issue.body}\n\n外部新增内容`;
    expect(stale.run()).toMatchObject({ ok: false, reason: 'source_hash_mismatch' });

    const policyMismatch = setup({
      wrapper: { policyHash: 'f'.repeat(64) },
    });
    expect(policyMismatch.run()).toMatchObject({ ok: false, reason: 'policy_hash_mismatch' });

    const mismatch = setup({ requestedType: 'story' });
    expect(mismatch.run()).toMatchObject({ ok: false, reason: 'proposal_type_mismatch' });

    const target = setup({
      semantic: {
        target: { kind: 'epic', ref: 'epic-demo', covers: ['E08-REQ-01'], reason: '进入 epic' },
      },
    });
    expect(target.run()).toMatchObject({ ok: false, reason: 'reference_invalid' });

    const duplicate = setup({
      semantic: {
        duplicate_candidates: [{ kind: 'issue', ref: '#999', reason: '相同问题', confidence: 0.9 }],
      },
    });
    duplicate.github.listIssues = () => [
      { number: duplicate.issue.number, title: duplicate.issue.title },
      { number: 999, title: 'Existing duplicate' },
    ];
    expect(duplicate.run()).toMatchObject({ ok: false, reason: 'unresolved_duplicate_candidate' });

    const modelMissingPolicy = resolvedPolicy();
    modelMissingPolicy.external_feedback = {
      ...modelMissingPolicy.external_feedback,
      analysis: { ...modelMissingPolicy.external_feedback.analysis, model_profile: null },
    };
    const modelMissing = setup({ policy: modelMissingPolicy });
    expect(modelMissing.run()).toMatchObject({ ok: false, reason: 'model_not_configured' });

    for (const ctx of [
      unauthorized,
      external,
      missing,
      edited,
      stale,
      policyMismatch,
      mismatch,
      target,
      duplicate,
      modelMissing,
    ]) {
      expect(ctx.bmad.entries).toEqual([]);
      expect(ctx.github.calls.some(([kind]) => kind === 'editIssue' || kind === 'comment')).toBe(
        false,
      );
    }
  });

  it('keeps a staged ticket non-executable when mirror or label writes fail and succeeds on retry', () => {
    const mirrorFailure = setup({ bmadOptions: { failMirrorOnce: true } });
    expect(mirrorFailure.run()).toMatchObject({ ok: false, reason: 'mirror_failed' });
    expect(mirrorFailure.bmad.entries).toHaveLength(1);
    expect(mirrorFailure.bmad.entries[0].refined).toBe(false);
    expect(mirrorFailure.github.calls.some(([kind]) => kind === 'comment')).toBe(false);
    const retriedMirror = mirrorFailure.run();
    expect(retriedMirror).toMatchObject({
      ok: true,
      status: 'accepted',
      ticket: { refined: true },
    });
    expect(mirrorFailure.bmad.entries).toHaveLength(1);

    const labelFailure = setup({ githubOptions: { failLabelOnce: true } });
    expect(labelFailure.run()).toMatchObject({ ok: false, reason: 'github_label_failed' });
    expect(labelFailure.bmad.entries[0].refined).toBe(false);
    expect(
      labelFailure.github.state.comments.some((item) =>
        item.body.includes('bmad-gh-intake:accept'),
      ),
    ).toBe(false);
    const retriedLabel = labelFailure.run();
    expect(retriedLabel).toMatchObject({ ok: true, status: 'accepted', ticket: { refined: true } });
  });

  it('passes real tickets.py add/mirror/status/trace on a temporary backlog tree', () => {
    const { root, outputFolder, backlog } = makeTree();
    mkdirSync(join(root, '_bmad/custom'), { recursive: true });
    writeFileSync(
      join(root, '_bmad/config.toml'),
      '[core]\nproject_name = "demo"\noutput_folder = "{project-root}/_bmad-output"\n',
    );
    writeFileSync(
      join(root, '_bmad/custom/ticketing-store-config.toml'),
      '[tickets]\nstore = "github"\nrepo = "acme/demo"\n',
    );
    const issue = feedbackIssue(121, {
      labels: [{ name: 'feedback:proposed' }],
      authorAssociation: 'NONE',
      authorPermission: 'none',
      comments: [],
    });
    const proposal = proposalFor(issue, issue.comments);
    issue.comments = [
      {
        id: 601,
        body: proposalApi.renderFeedbackProposalComment(proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
        createdAt: '2026-12-28T00:00:01Z',
      },
      {
        id: 602,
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
      next: () => ({
        folder: 'backlog',
        ready_to_start: [],
        ready_to_refine: [],
        in_progress: [],
        blocked: [],
      }),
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
    const github = fakeGithub(issue);
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      backlogPath: backlog,
      issue,
      comments: issue.comments,
      policy: resolvedPolicy(),
      bmad,
      github,
      requestedType: 'bug',
      commandCommentId: 602,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      status: 'accepted',
      ticket: { refined: true },
    });
    const status = runTickets(['status', backlog]);
    expect(status.tickets).toHaveLength(1);
    expect(status.tickets[0]).toMatchObject({
      type: 'bug',
      tracker_id: '121',
      refined: true,
      tracker_status: 'backlog',
      hitl: true,
      risk: 'high',
    });
    const trace = runTickets(['trace', backlog]);
    expect(trace.clean, JSON.stringify(trace)).toBe(true);
    const leaf = join(backlog, result.ticket.file);
    const leafText = readFileSync(leaf, 'utf8');
    expect(leafText).toContain('refined: true');
    expect(leafText).toContain('bmad-gh-feedback:accept');
  });

  it('places an accepted ticket in an existing epic with covers, blocked-by, milestone, labels, and no duplicate issue', () => {
    const { root, outputFolder, epic } = makeEpicTree();
    const issue = feedbackIssue(130, {
      labels: [{ name: 'feedback:proposed' }, { name: 'human-note' }],
      authorAssociation: 'NONE',
      authorPermission: 'none',
      assignees: [{ login: 'maintainer' }],
      comments: [],
    });
    const built = proposalApi.buildFeedbackProposal({
      semantic: semantic({
        hitl: false,
        risk: { level: 'medium', reason: '中等风险。' },
        dependencies: [{ kind: 'issue', ref: '#999', reason: '依赖前置修复。' }],
        target: {
          kind: 'epic',
          ref: 'epic-demo',
          covers: ['E08-REQ-05'],
          reason: '属于既有 Epic。',
        },
      }),
      issue,
      sourceHash: proposalApi.computeFeedbackSourceHash(issue, [], {
        viewerLogin: 'github-actions[bot]',
      }),
      policyHash: proposalApi.hashFeedbackPolicy(resolvedPolicy().external_feedback),
      modelProfile: 'feedback',
      modelRole: 'feedback_analysis',
    });
    expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
    issue.comments = [
      {
        id: 701,
        body: proposalApi.renderFeedbackProposalComment(built.proposal),
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
        createdAt: '2026-12-28T00:00:01Z',
      },
      {
        id: 702,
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
    const github = fakeGithub(issue);
    github.listIssues = () => [
      { ...issue },
      { number: 999, title: '前置工单', body: '前置', state: 'OPEN' },
    ];
    const result = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      issue,
      comments: issue.comments,
      policy: resolvedPolicy(),
      bmad,
      github,
      requestedType: 'bug',
      commandCommentId: 702,
      now: '2026-12-28T00:00:03Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      status: 'accepted',
      audit: {
        target: 'epic',
        target_ref: 'epic-demo',
        parent: '44',
        covers: ['E08-REQ-05'],
        after: ['999'],
        blocked_by: ['999'],
        milestone: '演示 Initiative',
        assignee: 'maintainer',
      },
      ticket: { refined: true },
    });
    const status = runTickets(['status', epic]);
    const accepted = status.tickets.find((ticket) => String(ticket.tracker_id) === '130');
    expect(accepted).toMatchObject({
      type: 'bug',
      tracker_id: '130',
      tracker_status: 'backlog',
      assignee: 'maintainer',
      refined: true,
      hitl: false,
      risk: 'medium',
      covers: ['E08-REQ-05'],
      after: expect.arrayContaining([1]),
    });
    expect(status.tickets.filter((ticket) => String(ticket.tracker_id) === '130')).toHaveLength(1);
    const next = runTickets(['next', '--synced', epic]);
    expect(next.ready_to_start.map((row) => String(row.tracker_id))).toContain('130');
    expect(next.ready_to_start.map((row) => row.title)).not.toContain('未细化工单');
    expect(next.ready_to_start.map((row) => row.title)).not.toContain('阻塞工单');
    expect(next.ready_to_refine.map((row) => row.title)).toContain('未细化工单');
    expect(next.blocked.map((row) => row.title)).toContain('阻塞工单');
    expect(github.state.parent).toEqual({ number: 44 });
    expect(github.state.milestone).toEqual({ title: '演示 Initiative' });
    expect(github.state.blockedBy).toEqual([999]);
    const labels = github.state.labels.map((label) => label.name);
    expect(labels).toEqual(expect.arrayContaining(['bug', 'backlog', 'risk:medium']));
    expect(labels).not.toEqual(expect.arrayContaining(['feedback:proposed']));
    expect(labels).not.toContain('hitl');
    const leaf = readFileSync(join(epic, 'tickets', result.ticket.file), 'utf8');
    expect(leaf).toContain('parent: epic-demo');
    expect(leaf).toContain('feedback_accepted: true');
    expect(leaf).toContain('tracker_id: "130"');
    const replay = acceptanceApi.acceptFeedbackProposal({
      projectRoot: root,
      outputFolder,
      issue,
      comments: issue.comments,
      policy: resolvedPolicy(),
      bmad,
      github,
      requestedType: 'bug',
      commandCommentId: 702,
      now: '2026-12-28T00:00:04Z',
      viewerLogin: 'github-actions[bot]',
      storeStatusLabels: { backlog: 'backlog', 'in-progress': 'in-progress', review: 'review' },
    });
    expect(replay).toMatchObject({ ok: true, status: 'noop', reason: 'already_materialized' });
    expect(
      runTickets(['status', epic]).tickets.filter((ticket) => String(ticket.tracker_id) === '130'),
    ).toHaveLength(1);
  });

  it('isolates accepted external content changes and requires a fresh proposal after reopen', () => {
    const ctx = setup();
    expect(ctx.run()).toMatchObject({ ok: true, status: 'accepted' });
    const before = readFileSync([...ctx.bmad.files.keys()][0], 'utf8');
    const unchanged = acceptanceApi.evaluateAcceptedFeedbackChange({
      issue: ctx.issue,
      comments: ctx.issue.comments,
      options: { policy: ctx.policy, viewerLogin: 'github-actions[bot]' },
    });
    expect(unchanged).toMatchObject({ accepted: true, changed: false, ticket_ref: '1' });

    ctx.issue.body = `${ctx.issue.body}\n\n### 环境 / 版本\nWindows 11`;
    const changed = acceptanceApi.evaluateAcceptedFeedbackChange({
      issue: ctx.issue,
      comments: ctx.issue.comments,
      options: { policy: ctx.policy, viewerLogin: 'github-actions[bot]' },
    });
    expect(changed).toMatchObject({ accepted: true, changed: true, ticket_ref: '1' });
    expect(readFileSync([...ctx.bmad.files.keys()][0], 'utf8')).toBe(before);

    ctx.issue.body = ctx.issue.body.replace('\n\n### 环境 / 版本\nWindows 11', '');
    ctx.issue.comments.push({
      id: 880,
      body: '<!-- bmad-gh-autopilot:audit {"kind":"reopened","issue":120,"at":"2026-12-28T00:05:00Z"} -->',
      author: { login: 'github-actions[bot]' },
      authorAssociation: 'NONE',
      createdAt: '2026-12-28T00:05:00Z',
    });
    expect(ctx.run()).toMatchObject({ ok: false, reason: 'proposal_requires_reanalysis' });
    ctx.issue.comments.push({
      id: 881,
      body: ctx.proposalComment.body,
      author: { login: 'github-actions[bot]' },
      authorAssociation: 'NONE',
      createdAt: '2026-12-28T00:06:00Z',
    });
    expect(ctx.run()).toMatchObject({ ok: true, status: 'noop', reason: 'already_materialized' });
  });

  it('wires /bmad accept-feedback through Autopilot plan and reports changed files', () => {
    const ctx = setup();
    mkdirSync(join(ctx.root, '_bmad/custom'), { recursive: true });
    writeFileSync(
      join(ctx.root, '_bmad/custom/ticketing-store-config.toml'),
      '[tickets]\nstore = "github"\nrepo = "acme/demo"\n',
    );
    const policyText = readFileSync(join(process.cwd(), '_bmad/custom/gh-intake.toml'), 'utf8')
      .replace(/(\[intake\.external_feedback\][\s\S]*?enabled = )false/, '$1true')
      .replace(/^auto_merge = true$/m, 'auto_merge = false');
    const policyPath = join(ctx.root, '_bmad/custom/acceptance.toml');
    writeFileSync(policyPath, policyText);
    const loaded = loadPolicy(policyPath, { projectRoot: ctx.root }).policy;
    const built = proposalApi.buildFeedbackProposal({
      semantic: semantic(),
      issue: ctx.issue,
      sourceHash: core.feedbackSourceHash(ctx.issue, []),
      policyHash: proposalApi.hashFeedbackPolicy(loaded.external_feedback),
      modelProfile: loaded.external_feedback.analysis.model_profile,
      modelRole: loaded.external_feedback.analysis.model_role,
    });
    expect(built.ok, JSON.stringify(built.errors ?? built.error)).toBe(true);
    ctx.issue.comments[0].body = proposalApi.renderFeedbackProposalComment(built.proposal);
    const github = {
      ...ctx.github,
      checkoutRepository: () => 'acme/demo',
      defaultBranch: () => 'main',
      comments: () => ctx.github.state.comments,
      issue: () => ctx.github.state,
      blockedBy: () => [],
      listPrs: () => [],
    };
    const report = executePlan({
      projectRoot: ctx.root,
      policyPath,
      bmad: ctx.bmad,
      github,
      now: '2026-12-24T19:00:00Z',
      select: false,
    });
    expect(
      report.external_feedback.acceptance.accepted,
      JSON.stringify({
        acceptance: report.external_feedback.acceptance,
        actions: report.actions,
        warnings: report.warnings,
      }),
    ).toEqual([
      expect.objectContaining({
        issue: 120,
        status: 'accepted',
        reason: null,
        ticket_ref: '1',
        applied: true,
      }),
    ]);
    expect(report.actions).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'feedback_acceptance_accepted' })]),
    );
    expect(report.sync.changed_files.some((file) => file.includes('_bmad-output/backlog/'))).toBe(
      true,
    );
    expect(ctx.bmad.entries).toHaveLength(1);
  });

  it('serializes concurrent callers through the shared physical store lock', async () => {
    const { backlog } = makeTree();
    const overlapFile = join(backlog, 'overlap.txt');
    const script = `
      import { withStoreLock } from ${JSON.stringify(pathToFileURL(ACCEPTANCE_PATH).href)};
      import { readFileSync, writeFileSync } from 'node:fs';
      const lock = ${JSON.stringify(backlog)};
      withStoreLock(lock, () => {
        let active = false;
        try { active = readFileSync(${JSON.stringify(overlapFile)}, 'utf8') === 'active'; } catch {}
        if (active) writeFileSync(${JSON.stringify(overlapFile)}, 'overlap');
        else writeFileSync(${JSON.stringify(overlapFile)}, 'active');
        const until = Date.now() + 150;
        while (Date.now() < until) {}
        writeFileSync(${JSON.stringify(overlapFile)}, active ? 'overlap' : 'idle');
      }, { timeoutMs: 5000 });
    `;
    const runOne = () =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
          stdio: 'ignore',
        });
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
      });
    await Promise.all([runOne(), runOne()]);
    expect(readFileSync(overlapFile, 'utf8')).not.toBe('overlap');
  });

  it('honors explicit independent duplicate resolutions and ignores forged accept markers', () => {
    const duplicate = setup({
      semantic: {
        duplicate_candidates: [
          { kind: 'issue', ref: '#999', reason: '相同问题', confidence: 0.95 },
        ],
      },
    });
    duplicate.github.listIssues = () => [
      { number: duplicate.issue.number, title: duplicate.issue.title },
      { number: 999, title: 'Existing issue' },
    ];
    duplicate.issue.comments.push({
      id: 778,
      body: `<!-- bmad-gh-feedback:duplicate-resolution ${JSON.stringify({
        issue: 120,
        kind: 'issue',
        ref: '#999',
        decision: 'independent',
        actor: 'maintainer',
      })} -->`,
      author: { login: 'maintainer' },
      authorAssociation: 'OWNER',
    });
    const resolved = duplicate.run();
    expect(resolved, JSON.stringify(resolved)).toMatchObject({
      ok: true,
      status: 'accepted',
      audit: {
        duplicate_resolutions: [expect.objectContaining({ ref: '#999', decision: 'independent' })],
      },
    });

    const forged = [
      {
        id: 1,
        body: '<!-- bmad-gh-feedback:accept {"source_issue":120,"requested_type":"bug","actor":"external"} -->',
        author: { login: 'external-user' },
        authorAssociation: 'NONE',
      },
      {
        id: 2,
        body: '<!-- bmad-gh-feedback:accept {"source_issue":120,"requested_type":"bug","actor":"github-actions[bot]"} -->',
        author: { login: 'github-actions[bot]' },
        authorAssociation: 'NONE',
      },
    ];
    const parsed = acceptanceApi.parseFeedbackAcceptanceMarkers(forged, {
      policy: resolvedPolicy(),
    });
    expect(parsed.accepted).toHaveLength(1);
    expect(parsed.accepted[0]).toMatchObject({ source_issue: 120, requested_type: 'bug' });
    expect(parsed.ignored).toEqual([
      expect.objectContaining({ comment_id: 1, reason: 'untrusted_author' }),
    ]);
  });
});
