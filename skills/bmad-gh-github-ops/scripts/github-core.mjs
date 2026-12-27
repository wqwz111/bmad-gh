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

export function parseRepo(repo) {
  const parts = String(repo ?? '')
    .trim()
    .split('/');
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !part)) return null;
  const [name, owner, host = ''] = parts.reverse();
  return { host, owner, name };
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

export function repoMatchesResolved(requested, resolved) {
  const [requestedRepo, resolvedRepo] = [parseRepo(requested), parseRepo(resolved)];
  if (!requestedRepo || !resolvedRepo || !sameRepo(requested, resolved)) return false;
  if (!requestedRepo.host) return true;
  if (!resolvedRepo.host) return requestedRepo.host.toLowerCase() === 'github.com';
  return requestedRepo.host.toLowerCase() === resolvedRepo.host.toLowerCase();
}

export function canonicalRepo(repo) {
  const parsed = parseRepo(repo);
  if (!parsed) return String(repo ?? '').trim();
  return `${parsed.host ? `${parsed.host}/` : ''}${parsed.owner}/${parsed.name}`;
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
      { exitCode: 1, details: { command: cmd } },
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


def merge(base, over):
    out = dict(base)
    for key, value in over.items():
        both = isinstance(value, dict) and isinstance(out.get(key), dict)
        out[key] = merge(out[key], value) if both else value
    return out


tickets = {}
for folder in find_bmad_roots(root) or (root,):
    path = folder / "_bmad" / "custom" / "ticketing-store-config.toml"
    if path.is_file():
        table = tomllib.loads(path.read_text(encoding="utf-8-sig")).get("tickets", {})
        if isinstance(table, dict):
            tickets = merge(tickets, table)
print(json.dumps({"tickets": tickets}, default=str))
`;

export function readStoreConfig(projectRoot, options = {}) {
  const python = ['run', '--no-project', '--python', '>=3.11', 'python'];
  const out = runCommand('uv', [...python, '-c', STORE_CONFIG_PY, projectRoot], {
    cwd: projectRoot,
    ...options,
  });
  return storeConfigFrom(parseJson(out, 'ticketing-store-config.toml'));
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
  const tickets = join(projectRoot, '_bmad/method/scripts/tickets.py');
  const out = runCommand('uv', ['run', tickets, '--project-root', projectRoot, ...args], {
    input,
    cwd,
    ...options,
  });
  return parseJson(out, `tickets.py ${args[0] ?? ''}`.trim());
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
      let defaultBranch = 'main';
      try {
        defaultBranch =
          runGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd })
            .trim()
            .replace(/^origin\//, '') || 'main';
      } catch {
        defaultBranch = 'main';
      }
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
    if (!parsed.host) {
      try {
        const checkout = resolveCheckoutRepo({ ...options, cwd: projectRoot });
        if (checkout.host) {
          return canonicalRepo(`${checkout.host}/${parsed.owner}/${parsed.name}`);
        }
      } catch {
        // An explicit hostless store repo remains usable when checkout discovery is unavailable.
      }
    }
    return canonicalRepo(config.repo);
  }
  return resolveCheckoutRepo({ ...options, cwd: projectRoot }).repo;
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

export function readFileIfExists(path) {
  try {
    return statSync(path).isFile() ? readFileSync(path, 'utf-8') : null;
  } catch {
    return null;
  }
}
