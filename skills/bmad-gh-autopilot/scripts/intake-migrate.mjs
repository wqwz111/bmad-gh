#!/usr/bin/env node

/**
 * Explicit migration helpers for retired internal labels and historical
 * local-only tickets. Both paths are dry-run by default and never rewrite or
 * delete historical comments.
 */

import {
  admissionMetadata,
  INTAKE_MARKER_PREFIX,
  isRetiredInternalLabel,
  RETIRED_INTERNAL_LABELS,
} from './intake-core.mjs';

function issueLabels(issue) {
  return (issue?.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter(Boolean);
}

function marker(kind, data) {
  return `${INTAKE_MARKER_PREFIX}${kind} ${JSON.stringify(data)} -->`;
}

function migrationComment(issue, retiredLabels, at) {
  const markers = [
    marker('legacy_label_converted', {
      version: 1,
      issue: issue.number,
      labels: retiredLabels,
      converted_at: at,
    }),
  ];
  const visible = [
    '### 旧自动化状态标签已迁移',
    '',
    `已将历史标签 ${retiredLabels.map((label) => `\`${label}\``).join('、')} 转换为评论控制事件；原有历史评论与审计记录保持不变。`,
  ];
  if (retiredLabels.some((label) => label.toLowerCase() === 'autopilot:paused')) {
    markers.push(
      marker('pause', {
        version: 1,
        issue: issue.number,
        converted_from: 'autopilot:paused',
        converted_at: at,
      }),
    );
    visible.push('', '状态已迁移为暂停控制事件；需要恢复时请由维护者评论 `/bmad resume`。');
  }
  if (retiredLabels.some((label) => label.toLowerCase() === 'autopilot:failed')) {
    markers.push(
      marker('failure', {
        version: 1,
        issue: issue.number,
        converted_from: 'autopilot:failed',
        terminal: false,
        reason: 'legacy_label_migrated',
        converted_at: at,
      }),
    );
    visible.push('', '失败状态已迁移为事件记录；确认根因后可评论 `/bmad retry`。');
  }
  return [...markers, '', ...visible].join('\n');
}

export function planLegacyLabelMigration({
  issues = [],
  labels = [],
  at = new Date().toISOString(),
  noComment = false,
} = {}) {
  const commentsSkipped = noComment === true;
  const planned = [];
  const labelNames = new Set();
  for (const issue of issues ?? []) {
    const present = issueLabels(issue);
    const retired = present.filter((label) => isRetiredInternalLabel(label));
    if (retired.length === 0) continue;
    for (const label of retired) labelNames.add(label);
    planned.push({
      issue: Number(issue.number),
      title: issue.title ?? '',
      state: issue.state ?? 'OPEN',
      labels_to_remove: retired,
      ...(commentsSkipped ? {} : { comment: migrationComment(issue, retired, at) }),
    });
  }
  for (const label of labels ?? []) {
    if (isRetiredInternalLabel(label))
      labelNames.add(typeof label === 'string' ? label : label?.name);
  }
  const labelsToRemove = [...labelNames].sort();
  return {
    schema_version: 1,
    dry_run: true,
    issues: planned,
    labels_to_remove: labelsToRemove,
    labels_to_delete: labelsToRemove,
    definitions_delete_ready: labelsToRemove.length > 0 && planned.length === 0,
    historical_comments: 'unchanged',
    ...(commentsSkipped ? { comments_skipped: true } : {}),
  };
}

export function applyLegacyLabelMigration({
  issues = [],
  labels = [],
  github = null,
  dryRun = false,
  confirm = false,
  deleteLabels = false,
  noComment = false,
  at = new Date().toISOString(),
} = {}) {
  const commentsSkipped = noComment === true;
  const plan = planLegacyLabelMigration({ issues, labels, at, noComment: commentsSkipped });
  if (dryRun) return { ...plan, confirmed: confirm === true };
  if (!confirm) throw new Error('legacy label migration requires explicit confirm');
  if (!github) throw new Error('legacy label migration requires a GitHub adapter');
  if (plan.issues.length > 0 && typeof github.editIssue !== 'function') {
    throw new Error('legacy label migration requires a GitHub adapter with editIssue');
  }
  if (!commentsSkipped && plan.issues.length > 0 && typeof github.comment !== 'function') {
    throw new Error('legacy label migration requires a GitHub adapter with comment');
  }
  const needsReferenceCheck = deleteLabels && plan.labels_to_delete.length > 0;
  if (
    needsReferenceCheck &&
    (typeof github.listIssues !== 'function' || typeof github.deleteLabel !== 'function')
  ) {
    throw new Error(
      'legacy label deletion requires a GitHub adapter with listIssues and deleteLabel',
    );
  }
  const commentsAdded = [];
  const labelsRemoved = [];
  for (const item of plan.issues) {
    if (!commentsSkipped) {
      github.comment(item.issue, item.comment);
      commentsAdded.push(item.issue);
    }
    github.editIssue(item.issue, { removeLabels: item.labels_to_remove });
    labelsRemoved.push({ issue: item.issue, labels: item.labels_to_remove });
  }
  let refreshedIssues = issues;
  let refreshError = null;
  if (typeof github.listIssues === 'function') {
    try {
      refreshedIssues = needsReferenceCheck
        ? github.listIssues({ refresh: true })
        : github.listIssues();
      if (!Array.isArray(refreshedIssues)) {
        throw new Error('GitHub issue list refresh must return an array');
      }
    } catch (error) {
      refreshedIssues = issues;
      if (needsReferenceCheck) refreshError = error;
    }
  }
  const remaining = [];
  for (const issue of refreshedIssues ?? []) {
    const retired = issueLabels(issue).filter((label) => isRetiredInternalLabel(label));
    if (retired.length > 0) remaining.push({ issue: Number(issue.number), labels: retired });
  }
  if (needsReferenceCheck && refreshError) {
    return {
      schema_version: 1,
      ok: false,
      dry_run: false,
      reason: 'reference_check_failed',
      comments_added: commentsAdded,
      labels_removed: labelsRemoved,
      labels_deleted: [],
      remaining_references: remaining,
      historical_comments: 'unchanged',
      ...(commentsSkipped ? { comments_skipped: true } : {}),
    };
  }
  const deleted = [];
  if (deleteLabels && remaining.length === 0 && typeof github.deleteLabel === 'function') {
    for (const label of plan.labels_to_delete) {
      github.deleteLabel(label);
      deleted.push(label);
    }
  } else if (deleteLabels && remaining.length > 0) {
    return {
      schema_version: 1,
      ok: false,
      dry_run: false,
      reason: 'label_references_remaining',
      comments_added: commentsAdded,
      labels_removed: labelsRemoved,
      labels_deleted: [],
      remaining_references: remaining,
      historical_comments: 'unchanged',
      ...(commentsSkipped ? { comments_skipped: true } : {}),
    };
  }
  return {
    schema_version: 1,
    ok: !deleteLabels || remaining.length === 0,
    dry_run: false,
    comments_added: commentsAdded,
    labels_removed: labelsRemoved,
    labels_deleted: deleted,
    remaining_references: remaining,
    historical_comments: 'unchanged',
    ...(commentsSkipped ? { comments_skipped: true } : {}),
  };
}

export function planLegacyBackfill({ tickets = [] } = {}) {
  const candidates = [];
  const mapped = [];
  const violations = [];
  for (const ticket of tickets ?? []) {
    const ref = ticket.ref ?? ticket.id ?? ticket.title ?? null;
    const trackerId = String(ticket.tracker_id ?? '').trim();
    const remote = String(ticket.remote ?? '').trim();
    const origin = String(ticket.origin ?? '').trim();
    if (trackerId && remote) {
      mapped.push({ ref, tracker_id: trackerId, remote });
      continue;
    }
    if (trackerId || remote) {
      violations.push({
        ref,
        code: 'incomplete_issue_mapping',
        message: 'ticket must have both tracker_id and remote',
      });
      continue;
    }
    if (origin && origin !== 'legacy_local' && origin !== 'legacy_backfill') {
      violations.push({
        ref,
        code: 'new_ticket_missing_issue',
        message: 'new formal tickets cannot be created local-first',
      });
      continue;
    }
    candidates.push({
      ref,
      type: ticket.type ?? 'story',
      title: ticket.title ?? '',
      description: ticket.description ?? ticket.body ?? ticket.title ?? '',
      container: ticket.container ?? null,
      container_path: ticket.container_path ?? ticket.folder ?? null,
      after: Array.isArray(ticket.after) ? [...ticket.after] : [],
    });
  }
  return {
    schema_version: 1,
    dry_run: true,
    ok: violations.length === 0,
    candidates,
    mapped,
    violations,
    migration_closed: candidates.length === 0 && violations.length === 0,
  };
}

export function backfillLegacyIssues({
  tickets = [],
  github = null,
  dryRun = false,
  confirm = false,
  completed = false,
  legacyBackfill = 'open',
  issueRepo = '',
  now = new Date().toISOString(),
} = {}) {
  if (completed || legacyBackfill === 'closed') {
    if (dryRun) {
      const plan = planLegacyBackfill({ tickets });
      return {
        schema_version: 1,
        dry_run: true,
        ok: true,
        closed: true,
        plan,
        candidates: plan.candidates,
        violations: plan.violations,
      };
    }
    throw new Error(
      'legacy backfill capability is closed/completed; it cannot be used for new tickets',
    );
  }
  const plan = planLegacyBackfill({ tickets });
  if (dryRun) {
    return {
      schema_version: 1,
      dry_run: true,
      ok: true,
      plan,
      candidates: plan.candidates,
      violations: plan.violations,
    };
  }
  if (!confirm) throw new Error('legacy backfill requires explicit confirm');
  if (plan.violations.length > 0) {
    return {
      schema_version: 1,
      ok: false,
      status: 'blocked',
      reason: plan.violations[0].code,
      violations: plan.violations,
      dry_run: false,
      created: [],
    };
  }
  if (!github || typeof github.createIssue !== 'function') {
    throw new Error('legacy backfill requires a GitHub adapter with createIssue');
  }
  const created = [];
  for (const candidate of plan.candidates) {
    const typeLabel = ['story', 'spike', 'bug', 'epic'].includes(candidate.type)
      ? candidate.type
      : 'story';
    const issue = github.createIssue({
      title: candidate.title,
      body: candidate.description,
      labels: [typeLabel, 'backlog'],
      origin: 'legacy_backfill',
    });
    if (!issue?.number) {
      return {
        schema_version: 1,
        ok: false,
        status: 'blocked',
        reason: 'legacy_issue_create_failed',
        created,
        dry_run: false,
      };
    }
    const admission = admissionMetadata({
      liveIssue: issue,
      issueRepo,
      source: 'legacy_backfill',
      admittedAt: now,
    });
    if (!admission.ok) {
      return {
        schema_version: 1,
        ok: false,
        status: 'blocked',
        reason: admission.code,
        created,
        dry_run: false,
      };
    }
    created.push({
      ref: candidate.ref,
      issue: issue.number,
      remote: issue.url,
      origin: 'legacy_backfill',
      admitted_at: admission.admitted_at,
      admitted_from_hash: admission.admitted_from_hash,
      issue_repo: admission.issue_repo,
    });
  }
  return {
    schema_version: 1,
    ok: true,
    dry_run: false,
    created,
    migration_closed: false,
    next_step: 'set intake.legacy_backfill = "closed" after verifying all backfilled mappings',
  };
}

export function retiredLabelDefinitions(labels = []) {
  return (labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((label) => isRetiredInternalLabel(label))
    .sort();
}

export { RETIRED_INTERNAL_LABELS };
