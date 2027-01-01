#!/usr/bin/env node

/**
 * Shared GitHub/CI primitives for bmad-gh skills, Autopilot and external orchestrators.
 *
 * This module owns only low-level parsing, sanitization, CI evaluation and command execution.
 * Higher-level decisions (which issue to edit, whether to write, how to merge) stay in their
 * callers so every entry point keeps the same primitive semantics without sharing policy.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

export const DEFAULT_STATUS_LABELS = {
  backlog: 'backlog',
  'in-progress': 'in-progress',
  review: 'review',
};
export const DEFAULT_STORY_TYPE_LABEL = 'story';
export const CI_STATUSES = Object.freeze(['green', 'pending', 'failed', 'timeout', 'no-checks']);
export const FAILED_CI_CONCLUSIONS = new Set([
  'FAILURE',
  'ERROR',
  'CANCELLED',
  'TIMED_OUT',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
]);

export class CliError extends Error {
  constructor(code, message, { exitCode = 2, details = {} } = {}) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
    this.details = details;
  }
}

export function parseJson(text, what = 'JSON') {
  try {
    return JSON.parse(String(text ?? ''));
  } catch (error) {
    throw new CliError('invalid_json', `${what} returned invalid JSON: ${error.message}`, {
      exitCode: 1,
    });
  }
}

export function truncateText(value, limit = 160) {
  const chars = Array.from(String(value ?? ''));
  if (limit <= 0) return '';
  if (chars.length <= limit) return chars.join('');
  const keep = Math.max(1, limit - 1);
  return `${chars.slice(0, keep).join('').trimEnd()}…`;
}

export function sanitizeCiText(value, limit = 160) {
  const normalized = Array.from(String(value ?? ''), (char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f ? ' ' : char;
  })
    .join('')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized ? truncateText(normalized, limit) : '';
}

export function decodeHtmlEntities(value) {
  return String(value ?? '').replace(
    /&(amp|lt|gt|quot|#39|#x[0-9a-f]+|#\d+);/gi,
    (match, entity) => {
      const lower = entity.toLowerCase();
      if (lower === 'amp') return '&';
      if (lower === 'lt') return '<';
      if (lower === 'gt') return '>';
      if (lower === 'quot') return '"';
      if (lower === '#39') return "'";
      if (lower.startsWith('#x') || lower.startsWith('#')) {
        const codePoint = Number.parseInt(
          lower.startsWith('#x') ? lower.slice(2) : lower.slice(1),
          lower.startsWith('#x') ? 16 : 10,
        );
        if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return match;
        return String.fromCodePoint(codePoint);
      }
      return match;
    },
  );
}

export function extractFailureTechnicalSummary(body, limit = 900) {
  const details = String(body ?? '').match(/<details\b[^>]*>([\s\S]*?)<\/details>/i);
  if (!details) return null;
  const pre = details[1].match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i);
  if (!pre) return null;
  return sanitizeCiText(decodeHtmlEntities(pre[1]), limit) || null;
}

export function sanitizeCiLink(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href.replaceAll('(', '%28').replaceAll(')', '%29').slice(0, 500);
  } catch {
    return null;
  }
}

export function normalizeText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

export function sha256Text(value) {
  return createHash('sha256')
    .update(String(value ?? ''), 'utf8')
    .digest('hex');
}

export function contentSnapshot(title, body) {
  const normalizedTitle = normalizeText(title);
  const normalizedBody = normalizeText(body);
  return {
    title_sha256: sha256Text(normalizedTitle),
    body_sha256: sha256Text(normalizedBody),
    content_sha256: sha256Text(JSON.stringify({ title: normalizedTitle, body: normalizedBody })),
  };
}

export function storeConfigFrom(toml) {
  const tickets = toml?.tickets ?? {};
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const statusLabels = { ...DEFAULT_STATUS_LABELS };
  for (const state of Object.keys(statusLabels)) {
    statusLabels[state] = text(tickets.status?.[state]) || statusLabels[state];
  }
  return {
    store: text(tickets.store) || 'repo',
    repo: text(tickets.repo),
    statusLabels,
    storyTypeLabel: text(tickets.types?.story) || DEFAULT_STORY_TYPE_LABEL,
  };
}

function mergeConfigObjects(base, over) {
  const out = { ...base };
  for (const [key, value] of Object.entries(over ?? {})) {
    const both =
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      out[key] &&
      typeof out[key] === 'object' &&
      !Array.isArray(out[key]);
    out[key] = both ? mergeConfigObjects(out[key], value) : value;
  }
  return out;
}

export function mergeStoreConfigLayers(layers = []) {
  let tickets = {};
  for (const layer of layers ?? []) {
    const table = layer?.tickets;
    if (table && typeof table === 'object' && !Array.isArray(table)) {
      tickets = mergeConfigObjects(tickets, table);
    }
  }
  return storeConfigFrom({ tickets });
}

export function parseRepo(repo) {
  const text = String(repo ?? '').trim();
  if (!text || /[\s@]/.test(text) || text.includes('://')) return null;
  const parts = text.split('/');
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !part)) return null;
  const [name, owner, host = ''] = parts.reverse();
  const safeSegment = (value) => /^[A-Za-z0-9._-]+$/.test(value) && value !== '.' && value !== '..';
  if (!safeSegment(owner) || !safeSegment(name)) return null;
  if (host && (!/^[A-Za-z0-9.-]+$/.test(host) || host === '.' || host === '..')) return null;
  return { host, owner, name };
}

function effectiveHost(host, defaultHost = 'github.com') {
  return String(host || defaultHost).toLowerCase();
}

export function sameRepo(a, b) {
  const [x, y] = [parseRepo(a), parseRepo(b)];
  if (!x || !y) return false;
  const sameHost = !x.host || !y.host || x.host.toLowerCase() === y.host.toLowerCase();
  return (
    sameHost &&
    x.owner.toLowerCase() === y.owner.toLowerCase() &&
    x.name.toLowerCase() === y.name.toLowerCase()
  );
}

export function sameResolvedRepo(a, b, { defaultHost = 'github.com' } = {}) {
  const [x, y] = [parseRepo(a), parseRepo(b)];
  if (!x || !y) return false;
  const sameHost = effectiveHost(x.host, defaultHost) === effectiveHost(y.host, defaultHost);
  return (
    sameHost &&
    x.owner.toLowerCase() === y.owner.toLowerCase() &&
    x.name.toLowerCase() === y.name.toLowerCase()
  );
}

export function repoMatchesResolved(requested, resolved, { defaultHost = 'github.com' } = {}) {
  const [requestedRepo, resolvedRepo] = [parseRepo(requested), parseRepo(resolved)];
  if (!requestedRepo || !resolvedRepo || !sameRepo(requested, resolved)) return false;
  if (!requestedRepo.host) return true;
  if (!resolvedRepo.host) {
    return requestedRepo.host.toLowerCase() === effectiveHost(defaultHost);
  }
  return requestedRepo.host.toLowerCase() === resolvedRepo.host.toLowerCase();
}

export function canonicalRepo(repo) {
  const parsed = parseRepo(repo);
  if (!parsed) return String(repo ?? '').trim();
  return `${parsed.host ? `${parsed.host}/` : ''}${parsed.owner}/${parsed.name}`;
}

export function repoReference(repo, { defaultHost = 'github.com' } = {}) {
  const parsed = parseRepo(repo);
  if (!parsed) return String(repo ?? '').trim();
  const host = effectiveHost(parsed.host, defaultHost);
  const keepHost = parsed.host && host !== effectiveHost(defaultHost, 'github.com');
  return `${keepHost ? `${host}/` : ''}${parsed.owner}/${parsed.name}`;
}

function repoDisplayReference(repo, codeRepo = '') {
  const parsed = parseRepo(repo);
  if (!parsed) return String(repo ?? '').trim();
  const codeHost = effectiveHost(parseRepo(codeRepo)?.host);
  const host = parsed.host ? parsed.host.toLowerCase() : '';
  if (!host || (host === 'github.com' && codeHost === 'github.com')) {
    return `${parsed.owner}/${parsed.name}`;
  }
  return `${host}/${parsed.owner}/${parsed.name}`;
}

export function repoKey(repo) {
  const parsed = parseRepo(repo);
  if (!parsed) throw new CliError('invalid_repo', `Invalid repository ${JSON.stringify(repo)}`);
  return [parsed.host, parsed.owner, parsed.name].filter(Boolean).join('/').toLowerCase();
}

export function parseIssueUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 4 || parts[2] !== 'issues') return null;
    const number = Number(parts[3]);
    if (!Number.isInteger(number) || number <= 0) return null;
    return { host: url.hostname, owner: parts[0], name: parts[1], number, url: url.href };
  } catch {
    return null;
  }
}

export function parsePullRequestUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 4 || parts[2] !== 'pull') return null;
    const number = Number(parts[3]);
    if (!Number.isInteger(number) || number <= 0) return null;
    return { host: url.hostname, owner: parts[0], name: parts[1], number, url: url.href };
  } catch {
    return null;
  }
}

export function remoteMatchesRepo(remote, repo, expectedNumber = null) {
  if (!remote) return true;
  const parsed = parseIssueUrl(remote);
  if (!parsed) return false;
  const configured = parseRepo(repo);
  if (!configured) return false;
  if (configured.host) {
    if (configured.host.toLowerCase() !== parsed.host.toLowerCase()) return false;
  } else if (parsed.host.toLowerCase() !== 'github.com') {
    return false;
  }
  if (
    configured.owner.toLowerCase() !== parsed.owner.toLowerCase() ||
    configured.name.toLowerCase() !== parsed.name.toLowerCase()
  ) {
    return false;
  }
  if (expectedNumber !== null && Number(parsed.number) !== Number(expectedNumber)) return false;
  return true;
}

export function frontmatterStringField(text, key) {
  const normalized = normalizeText(text).replace(/^\uFEFF/, '');
  if (!normalized.startsWith('---\n')) return '';
  const end = normalized.indexOf('\n---', 4);
  if (end < 0) return '';
  const line = normalized
    .slice(4, end)
    .split('\n')
    .find((entry) => entry.startsWith(`${key}:`));
  if (!line) return '';
  const raw = line.slice(key.length + 1).trim();
  if (!raw) return '';
  if (raw.startsWith('"')) {
    try {
      return String(JSON.parse(raw));
    } catch {
      return '';
    }
  }
  if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replaceAll("''", "'");
  return raw.replace(/\s+#.*$/, '').trim();
}

export function trackerStatusForIssue(issue, statusLabels = DEFAULT_STATUS_LABELS) {
  if (issue?.state === 'CLOSED') {
    return ['NOT_PLANNED', 'DUPLICATE'].includes(String(issue.stateReason ?? '').toUpperCase())
      ? 'dropped'
      : 'done';
  }
  const names = new Set(
    (issue?.labels ?? []).map((label) =>
      String(typeof label === 'string' ? label : (label?.name ?? '')).toLowerCase(),
    ),
  );
  for (const state of ['review', 'in-progress']) {
    if (names.has(String(statusLabels[state]).toLowerCase())) return state;
  }
  return 'backlog';
}

export function statusLabelsOn(issue, statusLabels = DEFAULT_STATUS_LABELS) {
  const wanted = new Set(Object.values(statusLabels).map((name) => name.toLowerCase()));
  return (issue?.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((name) => name && wanted.has(String(name).toLowerCase()));
}

function statusCheckContext(check) {
  return check?.__typename === 'StatusContext' || Object.hasOwn(check ?? {}, 'state');
}

function checkConclusion(check) {
  return String(
    statusCheckContext(check) ? (check?.state ?? '') : (check?.conclusion ?? ''),
  ).toUpperCase();
}

function checkSummary(check, limit = 240) {
  const candidates = [
    check?.output?.summary,
    check?.summary,
    check?.output?.title,
    check?.title,
    check?.output?.text
      ? (extractFailureTechnicalSummary(check.output.text, limit) ?? check.output.text)
      : '',
    check?.text ? (extractFailureTechnicalSummary(check.text, limit) ?? check.text) : '',
    check?.description,
  ];
  for (const candidate of candidates) {
    const safe = sanitizeCiText(candidate, limit);
    if (safe) return safe;
  }
  return null;
}

export function failedCiChecksDetailed(prOrRollup, { max = 20, summaryLimit = 240 } = {}) {
  const checks = Array.isArray(prOrRollup) ? prOrRollup : (prOrRollup?.statusCheckRollup ?? []);
  const failed = [];
  const seen = new Set();
  let total = 0;
  let truncated = false;
  for (const check of checks) {
    if (!check || typeof check !== 'object') continue;
    const statusContext = statusCheckContext(check);
    const conclusion = checkConclusion(check);
    if (!FAILED_CI_CONCLUSIONS.has(conclusion)) continue;
    const rawName = statusContext
      ? (check.context ?? check.name ?? 'status')
      : (check.name ?? check.workflowName ?? 'check');
    const name = sanitizeCiText(rawName, 160) || 'unnamed-check';
    const link = sanitizeCiLink(check.detailsUrl ?? check.targetUrl ?? check.url);
    const key = `${name}\u0000${conclusion}\u0000${link ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    total += 1;
    if (failed.length >= max) {
      truncated = true;
      continue;
    }
    failed.push({ name, conclusion, link, summary: checkSummary(check, summaryLimit) });
  }
  return { failed_checks: failed, total, truncated };
}

export function failedCiChecks(prOrRollup, options = {}) {
  return failedCiChecksDetailed(prOrRollup, options).failed_checks;
}

export function enrichFailedChecks(failedChecks, contexts = []) {
  const byLink = new Map();
  const byName = new Map();
  for (const context of contexts) {
    if (!context || typeof context !== 'object') continue;
    const link = sanitizeCiLink(context.detailsUrl ?? context.targetUrl ?? context.url);
    const name = sanitizeCiText(context.name ?? context.context ?? '', 160);
    const conclusion = String(context.conclusion ?? context.state ?? '').toUpperCase();
    if (link) byLink.set(link, context);
    if (name) byName.set(`${name}\u0000${conclusion}`, context);
  }
  return failedChecks.map((item) => {
    if (item.summary) return item;
    const context =
      (item.link && byLink.get(item.link)) || byName.get(`${item.name}\u0000${item.conclusion}`);
    return context ? { ...item, summary: checkSummary(context, 240) } : item;
  });
}

export function evaluateCheckRollup(prOrRollup) {
  const checks = Array.isArray(prOrRollup) ? prOrRollup : (prOrRollup?.statusCheckRollup ?? []);
  if (!checks.length) return 'no-checks';
  let pending = false;
  for (const check of checks) {
    if (!check || typeof check !== 'object') {
      pending = true;
      continue;
    }
    if (statusCheckContext(check)) {
      const state = String(check.state ?? '').toUpperCase();
      if (['FAILURE', 'ERROR'].includes(state)) return 'failed';
      if (state !== 'SUCCESS') pending = true;
      continue;
    }
    const status = String(check.status ?? '').toUpperCase();
    const conclusion = String(check.conclusion ?? '').toUpperCase();
    if (FAILED_CI_CONCLUSIONS.has(conclusion) && conclusion !== 'ERROR') return 'failed';
    if (conclusion === 'STALE') {
      pending = true;
      continue;
    }
    if (status !== 'COMPLETED') {
      pending = true;
      continue;
    }
    if (['NEUTRAL', 'SKIPPED'].includes(conclusion)) continue;
    if (conclusion !== 'SUCCESS') pending = true;
  }
  return pending ? 'pending' : 'green';
}

export function nextActionForCiStatus(status) {
  switch (status) {
    case 'green':
      return 'PR 检查全部通过；可继续人工评审或合并。';
    case 'pending':
      return 'PR 检查仍在运行；稍后重新运行 bmad-gh-story-pr-check。';
    case 'failed':
      return 'PR 检查失败；把 failed_checks 作为不可信修复上下文交给下一轮 Story Build 或 Review。';
    case 'timeout':
      return '短等待结束仍有检查未完成；稍后重试，不会自动长时间阻塞。';
    case 'no-checks':
      return '未发现 PR 检查；no-checks 不代表绿灯，请确认 CI 与分支保护。';
    default:
      return 'PR 检查状态未知；请重新运行并检查 GitHub Actions。';
  }
}

function checkCounts(checks) {
  const counts = { total: checks.length, passed: 0, pending: 0, failed: 0, skipped: 0 };
  for (const check of checks) {
    if (!check || typeof check !== 'object') {
      counts.pending += 1;
      continue;
    }
    if (statusCheckContext(check)) {
      const state = String(check.state ?? '').toUpperCase();
      if (['FAILURE', 'ERROR'].includes(state)) counts.failed += 1;
      else if (state === 'SUCCESS') counts.passed += 1;
      else counts.pending += 1;
      continue;
    }
    const status = String(check.status ?? '').toUpperCase();
    const conclusion = String(check.conclusion ?? '').toUpperCase();
    if (FAILED_CI_CONCLUSIONS.has(conclusion)) counts.failed += 1;
    else if (status !== 'COMPLETED') counts.pending += 1;
    else if (conclusion === 'SUCCESS') counts.passed += 1;
    else if (['NEUTRAL', 'SKIPPED'].includes(conclusion)) counts.skipped += 1;
    else counts.pending += 1;
  }
  return counts;
}

export function buildPrChecksReport({
  pr,
  repo,
  status = null,
  waitedSeconds = 0,
  checkedAt = new Date().toISOString(),
  checkContexts = [],
}) {
  const resolvedStatus = status ?? evaluateCheckRollup(pr?.statusCheckRollup);
  if (!CI_STATUSES.includes(resolvedStatus)) {
    throw new CliError('invalid_ci_status', `Unsupported CI status ${resolvedStatus}`);
  }
  const detailed = failedCiChecksDetailed(pr?.statusCheckRollup ?? []);
  const failedChecks = enrichFailedChecks(detailed.failed_checks, checkContexts).map((item) => ({
    ...item,
    summary: item.summary || 'GitHub 未提供失败摘要',
  }));
  const checks = checkCounts(pr?.statusCheckRollup ?? []);
  return {
    schema_version: 1,
    ok: true,
    action: 'pr-checks',
    dry_run: false,
    status: resolvedStatus,
    repo: canonicalRepo(repo),
    pr: {
      number: Number(pr?.number),
      url: sanitizeCiLink(pr?.url),
      state: String(pr?.state ?? '').toUpperCase(),
      title: sanitizeCiText(pr?.title, 160),
      base: sanitizeCiText(pr?.baseRefName, 200),
    },
    branch: sanitizeCiText(pr?.headRefName, 200),
    head: String(pr?.headRefOid ?? ''),
    checked_at: checkedAt,
    waited_seconds: Number(waitedSeconds) || 0,
    checks,
    failed_checks: failedChecks,
    failed_checks_truncated: detailed.truncated,
    next_action: nextActionForCiStatus(resolvedStatus),
  };
}

export function sanitizeCommentBody(value, limit = 60_000) {
  const cleaned = Array.from(normalizeText(value), (char) => {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0) return '';
    if (code < 0x20 && char !== '\n' && char !== '\t') return '';
    if (code === 0x7f) return '';
    return char;
  }).join('');
  const trimmed = cleaned.trim();
  if (!trimmed) {
    throw new CliError('empty_comment', 'Comment body is empty after sanitization.');
  }
  const chars = Array.from(trimmed);
  const originalLength = chars.length;
  if (originalLength > limit) {
    const suffix = '\n\n…（评论已截断）';
    const keep = Math.max(1, limit - Array.from(suffix).length);
    return {
      body: `${chars.slice(0, keep).join('').trimEnd()}${suffix}\n`,
      truncated: true,
      original_length: originalLength,
    };
  }
  return { body: `${trimmed}\n`, truncated: false, original_length: originalLength };
}

export function runCommand(
  cmd,
  args,
  { input, notFound = null, ignoreError = false, cwd, env, timeoutMs = null } = {},
) {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf-8',
      input,
      cwd,
      ...(env ? { env } : {}),
      ...(timeoutMs ? { timeout: timeoutMs } : {}),
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (error.code === 'ETIMEDOUT') {
      throw new CliError('command_timeout', `${cmd} timed out after ${timeoutMs}ms.`, {
        exitCode: 1,
      });
    }
    if (error.code === 'ENOENT') {
      const hint = cmd === 'uv' ? 'https://docs.astral.sh/uv/' : 'https://cli.github.com/';
      throw new CliError(
        'command_missing',
        `\`${cmd}\` is not installed. Install it from ${hint}`,
        {
          exitCode: 1,
        },
      );
    }
    const detail = truncateText(String(error.stderr || error.message || '').trim(), 1200);
    if (ignoreError) return null;
    if (notFound?.test(detail)) return null;
    throw new CliError(
      'command_failed',
      `${cmd} ${args.join(' ')} failed: ${detail || 'unknown error'}`,
      { exitCode: 1, details: { command: cmd, stderr: detail } },
    );
  }
}

export function runGh(args, options = {}) {
  const env = { ...process.env };
  delete env.GH_REPO;
  delete env.GH_HOST;
  return runCommand('gh', args, { ...options, env: { ...env, ...(options.env ?? {}) } });
}

export function runGit(args, { cwd, ...options } = {}) {
  return runCommand('git', args, { ...options, cwd });
}

export function findProjectRoot(start = process.cwd()) {
  let current = resolve(start);
  for (let depth = 0; depth < 64; depth += 1) {
    if (existsSync(join(current, '_bmad'))) return current;
    const parent = resolve(current, '..');
    if (parent === current) break;
    current = parent;
  }
  try {
    const commonDir = runGit(['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: start,
    }).trim();
    const mainCheckout = dirname(commonDir);
    if (existsSync(join(mainCheckout, '_bmad'))) return mainCheckout;
  } catch {
    // Fall through to the explicit project-root error below.
  }
  throw new CliError(
    'project_root_not_found',
    `No _bmad directory found from ${resolve(start)} upward.`,
  );
}

const STORE_CONFIG_PY = `
import json, sys, tomllib
from pathlib import Path

sys.dont_write_bytecode = True
root = Path(sys.argv[1])
sys.path.insert(0, str(root / "_bmad" / "scripts"))
from config_utils import find_bmad_roots


layers = []
for folder in find_bmad_roots(root) or (root,):
    path = folder / "_bmad" / "custom" / "ticketing-store-config.toml"
    if path.is_file():
        table = tomllib.loads(path.read_text(encoding="utf-8-sig")).get("tickets", {})
        if isinstance(table, dict):
            layers.append({"tickets": table})
print(json.dumps({"layers": layers}, default=str))
`;

export function readStoreConfig(projectRoot, options = {}) {
  const python = ['run', '--no-project', '--python', '>=3.11', 'python'];
  const out = runCommand('uv', [...python, '-c', STORE_CONFIG_PY, projectRoot], {
    cwd: projectRoot,
    ...options,
  });
  const parsed = parseJson(out, 'ticketing-store-config.toml');
  if (Array.isArray(parsed?.layers)) return mergeStoreConfigLayers(parsed.layers);
  return storeConfigFrom(parsed);
}

export function resolveOutputFolder(projectRoot, options = {}) {
  const resolver = join(projectRoot, '_bmad/scripts/resolve_config.py');
  const out = runCommand(
    'uv',
    ['run', resolver, '--project-root', projectRoot, '--key', 'core.output_folder'],
    { cwd: projectRoot, ...options },
  );
  const value =
    parseJson(out, 'resolve_config.py')['core.output_folder'] || '{project-root}/_bmad-output';
  const path = String(value).replaceAll('{project-root}', projectRoot);
  return isAbsolute(path) ? path : join(projectRoot, path);
}

export function runTickets(projectRoot, args, { input, cwd = projectRoot, ...options } = {}) {
  const { allowNoMatch = false, ...commandOptions } = options;
  const tickets = join(projectRoot, '_bmad/method/scripts/tickets.py');
  let out;
  try {
    out = runCommand('uv', ['run', tickets, '--project-root', projectRoot, ...args], {
      input,
      cwd,
      ...commandOptions,
    });
  } catch (error) {
    if (allowNoMatch && isTicketNoMatch(error)) return null;
    throw error;
  }
  return parseJson(out, `tickets.py ${args[0] ?? ''}`.trim());
}

function isTicketNoMatch(error) {
  if (error?.code !== 'command_failed') return false;
  const raw = String(error.details?.stderr ?? '').trim();
  if (!raw) return false;
  for (const line of raw.split('\n').reverse()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed?.code === 'no_match') return true;
    } catch {
      // Not a structured error line; keep looking.
    }
  }
  return false;
}

function parseGitRemoteUrl(remote) {
  const raw = String(remote ?? '').trim();
  if (!raw) return null;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      const url = new URL(raw);
      if (!['http:', 'https:', 'ssh:'].includes(url.protocol)) return null;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length < 2) return null;
      const owner = parts.at(-2);
      const name = parts.at(-1).replace(/\.git$/i, '');
      if (!owner || !name) return null;
      const hostname = url.hostname.toLowerCase();
      return { host: hostname === 'github.com' ? '' : hostname, owner, name };
    }
    const match = raw.match(/^(?:[^@\s]+@)?([^:\s]+):([^/\s]+)\/(.+)$/);
    if (!match) return null;
    const name = match[3].replace(/\.git$/i, '');
    if (!name || name.includes('/')) return null;
    const hostname = match[1].toLowerCase();
    return { host: hostname === 'github.com' ? '' : hostname, owner: match[2], name };
  } catch {
    return null;
  }
}

export function resolveCheckoutRepo(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  try {
    const remote = runGit(['remote', 'get-url', 'origin'], { cwd }).trim();
    const parsed = parseGitRemoteUrl(remote);
    if (parsed) {
      let defaultBranch = '';
      try {
        defaultBranch = runGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd })
          .trim()
          .replace(/^origin\//, '');
      } catch {
        defaultBranch = '';
      }
      if (!defaultBranch) {
        try {
          const data = parseJson(
            runGh(['repo', 'view', '--json', 'defaultBranchRef'], {
              ...options,
              cwd,
              timeoutMs: options.timeoutMs ?? 5000,
            }),
            'gh repo view',
          );
          defaultBranch = data.defaultBranchRef?.name || '';
        } catch {
          defaultBranch = '';
        }
      }
      defaultBranch ||= 'main';
      return {
        repo: `${parsed.host ? `${parsed.host}/` : ''}${parsed.owner}/${parsed.name}`,
        host: parsed.host,
        owner: parsed.owner,
        name: parsed.name,
        defaultBranch,
      };
    }
  } catch {
    // Fall back to gh repo view for non-Git workspaces and test fixtures.
  }
  const data = parseJson(
    runGh(['repo', 'view', '--json', 'owner,name,defaultBranchRef,url'], options),
    'gh repo view',
  );
  const owner = data.owner?.login ?? data.owner?.name;
  if (!owner || !data.name) {
    throw new CliError('checkout_repo_unavailable', 'gh repo view did not return owner and name.');
  }
  let host = '';
  try {
    const hostname = data.url ? new URL(data.url).hostname.toLowerCase() : '';
    if (hostname && hostname !== 'github.com') host = hostname;
  } catch {
    host = '';
  }
  return {
    repo: `${host ? `${host}/` : ''}${owner}/${data.name}`,
    host,
    owner,
    name: data.name,
    defaultBranch: data.defaultBranchRef?.name ?? 'main',
  };
}

function normalizeConfiguredRepo(repo, checkoutHost = '') {
  const parsed = parseRepo(repo);
  if (!parsed) return null;
  const codeHost = String(checkoutHost || '').toLowerCase();
  if (parsed.host) {
    const host = parsed.host.toLowerCase();
    return `${host}/${parsed.owner}/${parsed.name}`;
  }
  if (codeHost && codeHost !== 'github.com') {
    return `${codeHost}/${parsed.owner}/${parsed.name}`;
  }
  return `${parsed.owner}/${parsed.name}`;
}

export function resolveIssueRepo(projectRoot, config, options = {}) {
  if (config?.store !== 'github') {
    throw new CliError(
      'unsupported_store',
      `BMad ticketing store is ${JSON.stringify(config?.store ?? 'repo')}, expected "github".`,
    );
  }
  if (config.repo) {
    const parsed = parseRepo(config.repo);
    if (!parsed) {
      throw new CliError('invalid_repo', `Configured issue store repo ${config.repo} is invalid.`);
    }
    if (parsed.host) {
      return canonicalRepo(config.repo);
    }
    const checkout = resolveCheckoutRepo({
      ...options,
      cwd: options.cwd ?? projectRoot,
    });
    return normalizeConfiguredRepo(config.repo, checkout.host);
  }
  return resolveCheckoutRepo({ ...options, cwd: options.cwd ?? projectRoot }).repo;
}

export function resolveRepositoryBoundary(projectRoot, config, options = {}) {
  const storeSupported = config?.store === 'github';
  if (!storeSupported && !options.allowUnconfiguredStore) {
    throw new CliError(
      'unsupported_store',
      `BMad ticketing store is ${JSON.stringify(config?.store ?? 'repo')}, expected "github".`,
    );
  }
  let configured = null;
  if (storeSupported && config.repo) {
    configured = parseRepo(config.repo);
    if (!configured) {
      throw new CliError('invalid_repo', `Configured issue store repo ${config.repo} is invalid.`);
    }
  }
  const checkout =
    options.checkout ??
    resolveCheckoutRepo({
      ...options,
      cwd: options.cwd ?? projectRoot,
    });
  const codeRepo = repoReference(checkout.repo);
  if (!parseRepo(codeRepo)) {
    throw new CliError(
      'checkout_repo_unavailable',
      `Could not resolve the checkout repository from ${checkout.repo}.`,
    );
  }
  let issueRepo = codeRepo;
  if (configured) {
    issueRepo = normalizeConfiguredRepo(config.repo, checkout.host);
  }
  const issueParsed = parseRepo(issueRepo);
  if (!issueParsed) {
    throw new CliError('invalid_repo', `Resolved issue repository ${issueRepo} is invalid.`);
  }
  const same = sameResolvedRepo(codeRepo, issueRepo);
  const sameHost = effectiveHost(parseRepo(codeRepo)?.host) === effectiveHost(issueParsed.host);
  const issueRepoQualified = repoDisplayReference(issueRepo, codeRepo);
  const issuePrefix = sameHost && !same ? `${issueParsed.owner}/${issueParsed.name}` : '';
  const defaultBranch = checkout.defaultBranch || 'main';
  return {
    storeConfigured: storeSupported,
    codeRepo,
    issueRepo,
    issueRepoQualified,
    sameRepo: same,
    issuePrefix,
    closingReferenceSupported: sameHost,
    repoFlag: `-R ${issueRepo}`,
    defaultBranch,
    code: parseRepo(codeRepo),
    issue: issueParsed,
  };
}

export function validateRequestedRepo(requested, resolved) {
  if (!requested) return canonicalRepo(resolved);
  if (!parseRepo(requested)) {
    throw new CliError('invalid_repo', `Invalid --repo value ${JSON.stringify(requested)}.`);
  }
  if (!repoMatchesResolved(requested, resolved)) {
    throw new CliError('repo_mismatch', `Requested repo ${requested} does not match ${resolved}.`, {
      details: { requested, resolved: canonicalRepo(resolved) },
    });
  }
  return canonicalRepo(resolved);
}

export function ticketRefCandidates(branch) {
  const value = String(branch ?? '').trim();
  if (!value.startsWith('story/')) return [];
  const key = value.slice('story/'.length);
  if (!key) return [];
  if (/^(?:story|spike|bug)-/.test(key)) return [key];
  const dotted = /^(\d+)\.(\d+[a-z]?)(?:-|$)/i.exec(key);
  if (dotted) return [`${dotted[1]}.${dotted[2]}`];
  const legacy = /^(\d+)-(\d+[a-z]?)(?:-|$)/i.exec(key);
  if (legacy) return [`${legacy[1]}.${legacy[2]}`, legacy[1]];
  const bare = /^(\d+)(?:-|$)/.exec(key);
  if (bare) return [bare[1]];
  return [key];
}

export function formatIssueReference(issueNumber, { issueRepo } = {}) {
  const number = Number(issueNumber);
  if (!Number.isInteger(number) || number <= 0) {
    throw new CliError(
      'invalid_issue_number',
      `Invalid issue number ${JSON.stringify(issueNumber)}.`,
    );
  }
  const repo = repoReference(issueRepo);
  if (!parseRepo(issueRepo)) {
    throw new CliError('invalid_repo', `Invalid issue repository ${JSON.stringify(issueRepo)}.`);
  }
  return `${repo}#${number}`;
}

export function closingReferencePrefix({ issueRepo, codeRepo = issueRepo } = {}) {
  const issueParsed = parseRepo(issueRepo);
  const codeParsed = parseRepo(codeRepo);
  if (!issueParsed || !codeParsed) {
    throw new CliError(
      'invalid_repo',
      'A closing reference requires valid issueRepo and codeRepo values.',
    );
  }
  const codeHost = effectiveHost(codeParsed.host);
  const issueHost = issueParsed.host ? effectiveHost(issueParsed.host) : codeHost;
  if (issueHost !== codeHost) {
    throw new CliError(
      'cross_host_closing_unsupported',
      `GitHub closing keywords cannot close ${issueRepo} from ${codeRepo} across hosts.`,
      { details: { issueRepo, codeRepo } },
    );
  }
  if (
    issueParsed.owner.toLowerCase() === codeParsed.owner.toLowerCase() &&
    issueParsed.name.toLowerCase() === codeParsed.name.toLowerCase()
  ) {
    return '#';
  }
  return `${issueParsed.owner}/${issueParsed.name}#`;
}

export function formatClosingReference(issueNumber, { issueRepo, codeRepo = issueRepo } = {}) {
  const number = Number(issueNumber);
  if (!Number.isInteger(number) || number <= 0) {
    throw new CliError(
      'invalid_issue_number',
      `Invalid issue number ${JSON.stringify(issueNumber)}.`,
    );
  }
  const prefix = closingReferencePrefix({ issueRepo, codeRepo });
  return `Closes ${prefix}${number}`;
}

export function parseClosingReferences(body, { issueRepo, codeRepo = issueRepo } = {}) {
  const issueParsed = parseRepo(issueRepo);
  const codeParsed = parseRepo(codeRepo);
  if (!issueParsed || !codeParsed) {
    throw new CliError(
      'invalid_repo',
      'Parsing closing references requires valid issueRepo and codeRepo values.',
    );
  }
  const codeHost = effectiveHost(codeParsed.host);
  const issueHost = issueParsed.host ? effectiveHost(issueParsed.host) : codeHost;
  const same = sameResolvedRepo(issueRepo, codeRepo, { defaultHost: codeHost });
  const targets = [];
  const matches = new Set();
  const mismatches = [];
  const pattern =
    /\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?:\s*:\s*|\s+)((?:[A-Za-z0-9._-]+\/){1,2}[A-Za-z0-9._-]+)?#(\d+)\b/gi;
  for (const match of String(body ?? '').matchAll(pattern)) {
    const reference = match[0].trim();
    const qualifier = match[2] ?? '';
    const number = Number(match[3]);
    if (!Number.isInteger(number) || number <= 0) continue;
    let repo = '';
    let reason = '';
    let matched = false;
    if (!qualifier) {
      repo = repoReference(codeRepo);
      if (same) matched = true;
      else reason = 'unqualified_reference_in_cross_repo_pr';
    } else {
      const parsedQualifier = parseRepo(qualifier);
      if (!parsedQualifier) {
        repo = qualifier;
        reason = 'invalid_repository';
      } else if (parsedQualifier.host) {
        repo = `${parsedQualifier.host.toLowerCase()}/${parsedQualifier.owner}/${parsedQualifier.name}`;
        reason = 'host_qualified_reference_unsupported';
      } else {
        repo = `${parsedQualifier.owner}/${parsedQualifier.name}`;
        matched =
          codeHost === issueHost &&
          parsedQualifier.owner.toLowerCase() === issueParsed.owner.toLowerCase() &&
          parsedQualifier.name.toLowerCase() === issueParsed.name.toLowerCase();
        if (!matched) reason = 'closing_reference_repo_mismatch';
      }
    }
    const target = {
      number,
      repo,
      reference,
      matched,
      ...(reason ? { reason } : {}),
    };
    targets.push(target);
    if (matched) matches.add(number);
    else mismatches.push(target);
  }
  return { targets, matches: [...matches], mismatches };
}

function closingIssueRefs(pullRequest) {
  const raw = pullRequest?.closingIssuesReferences;
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw?.nodes)) return raw.nodes;
  return null;
}

function closingIssueRefRepo(ref) {
  const repository = ref?.repository;
  if (repository?.nameWithOwner) return repository.nameWithOwner;
  if (repository?.owner?.login && repository?.name) {
    return `${repository.owner.login}/${repository.name}`;
  }
  if (ref?.url) {
    const parsed = parseIssueUrl(ref.url);
    if (parsed) {
      return `${parsed.host === 'github.com' ? '' : `${parsed.host}/`}${parsed.owner}/${parsed.name}`;
    }
  }
  return '';
}

export function verifyMergedPrProof({
  issueNumber,
  issueRepo,
  codeRepo,
  defaultBranch = 'main',
  issueClose,
  pullRequest,
  issueCloseIsMinimal = false,
} = {}) {
  const fail = (reason, details = {}) => ({ ok: false, reason, details });
  const targetIssue = Number(issueNumber);
  if (!Number.isInteger(targetIssue) || targetIssue <= 0) {
    return fail('invalid_issue_number');
  }
  const codeParsed = parseRepo(codeRepo);
  const issueParsed = parseRepo(issueRepo);
  if (!codeParsed || !issueParsed) return fail('invalid_repo');
  const codeHost = effectiveHost(codeParsed.host);
  const issueHost = issueParsed.host ? effectiveHost(issueParsed.host) : codeHost;
  if (codeHost !== issueHost) return fail('cross_host_closing_unsupported');
  if (!pullRequest || typeof pullRequest !== 'object') return fail('pr_not_found');
  if (!issueClose || typeof issueClose !== 'object') return fail('no_merged_pr_closer');
  if (Number(issueClose.number) !== Number(pullRequest.number)) {
    return fail('pr_number_mismatch');
  }
  if (issueClose.state === undefined) {
    if (!issueCloseIsMinimal) return fail('no_merged_pr_closer');
  } else if (String(issueClose.state ?? '').toUpperCase() !== 'MERGED') {
    return fail('closer_not_merged');
  }
  if (issueClose.merged !== undefined && issueClose.merged !== true) {
    return fail('closer_not_merged');
  }
  if (
    String(pullRequest.state ?? '').toUpperCase() !== 'MERGED' ||
    !String(pullRequest.mergedAt ?? '').trim()
  ) {
    return fail('pr_not_merged');
  }
  if (pullRequest.isCrossRepository !== false) return fail('pr_cross_repository');
  if (pullRequest.url) {
    const parsedUrl = parsePullRequestUrl(pullRequest.url);
    if (
      !parsedUrl ||
      effectiveHost(parsedUrl.host) !== codeHost ||
      parsedUrl.owner.toLowerCase() !== codeParsed.owner.toLowerCase() ||
      parsedUrl.name.toLowerCase() !== codeParsed.name.toLowerCase()
    ) {
      return fail('pr_repo_mismatch', { url: pullRequest.url });
    }
  }
  const headRepoName = pullRequest.headRepository?.nameWithOwner;
  const headOwner = pullRequest.headRepositoryOwner?.login ?? pullRequest.headRepositoryOwner?.name;
  if (headRepoName) {
    if (!sameResolvedRepo(headRepoName, codeRepo, { defaultHost: codeHost })) {
      return fail('pr_repo_mismatch', { head_repository: headRepoName });
    }
  } else if (!headOwner || String(headOwner).toLowerCase() !== codeParsed.owner.toLowerCase()) {
    return fail('pr_repo_mismatch');
  }
  const expectedBase = String(defaultBranch || '').trim();
  if (!expectedBase || String(pullRequest.baseRefName ?? '') !== expectedBase) {
    return fail('pr_base_branch_mismatch');
  }
  if (issueClose.baseRefName && String(issueClose.baseRefName) !== expectedBase) {
    return fail('pr_base_branch_mismatch');
  }
  const headRefName = String(pullRequest.headRefName ?? '').trim();
  if (!headRefName) return fail('pr_head_branch_mismatch');
  if (issueClose.headRefName && String(issueClose.headRefName) !== headRefName) {
    return fail('pr_head_branch_mismatch');
  }
  const headRefOid = String(pullRequest.headRefOid ?? '').toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(headRefOid)) return fail('pr_head_commit_mismatch');
  if (issueClose.headRefOid && String(issueClose.headRefOid).toLowerCase() !== headRefOid) {
    return fail('pr_head_commit_mismatch');
  }

  const parsedBody = parseClosingReferences(pullRequest.body, { issueRepo, codeRepo });
  if (parsedBody.mismatches.some((item) => Number(item.number) === targetIssue)) {
    return fail('closing_reference_repo_mismatch');
  }
  if (!parsedBody.matches.includes(targetIssue)) {
    return fail('closing_reference_missing');
  }

  const statementRefs = closingIssueRefs(pullRequest);
  if (statementRefs) {
    const sameRepoClose = sameResolvedRepo(issueRepo, codeRepo, { defaultHost: codeHost });
    let matched = false;
    for (const ref of statementRefs) {
      if (Number(ref?.number) !== targetIssue) continue;
      const refRepo = closingIssueRefRepo(ref);
      if (refRepo) {
        if (
          !sameResolvedRepo(refRepo, issueRepo, {
            defaultHost: issueHost,
          })
        ) {
          return fail('closing_reference_repo_mismatch', { closing_reference: refRepo });
        }
        matched = true;
      } else if (sameRepoClose) {
        matched = true;
      }
    }
    if (!matched) return fail('closing_reference_missing');
  }
  return { ok: true, pr: String(pullRequest.number) };
}

export function readFileIfExists(path) {
  try {
    return statSync(path).isFile() ? readFileSync(path, 'utf-8') : null;
  } catch {
    return null;
  }
}
