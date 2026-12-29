#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_TIMEOUT_MS = 300000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const GIT_TIMEOUT_MS = 30000;
const TIMEOUT_ENV = 'RELEASE_CHECK_TIMEOUT_MS';
const MAX_CAPTURE = 64 * 1024;
const MAX_ERROR_LENGTH = 500;
const SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const AUTHORIZATION = Object.freeze({
  push: 'maintainer',
  tag: 'maintainer',
  github_release: 'maintainer',
});

export const REQUIRED_RELEASE_CHECKS = Object.freeze([
  Object.freeze({
    id: 'npm-check',
    command: 'npm run check',
    executable: 'npm',
    args: Object.freeze(['run', 'check']),
  }),
  Object.freeze({
    id: 'npm-test',
    command: 'npm test',
    executable: 'npm',
    args: Object.freeze(['test']),
  }),
  Object.freeze({
    id: 'bmad-config',
    command: 'uv run _bmad/scripts/resolve_config.py --project-root . --check',
    executable: 'uv',
    args: Object.freeze([
      'run',
      '_bmad/scripts/resolve_config.py',
      '--project-root',
      '.',
      '--check',
    ]),
  }),
  Object.freeze({
    id: 'autopilot-check',
    command: 'node .github/scripts/bmad-gh-autopilot.mjs --check',
    executable: 'node',
    args: Object.freeze(['.github/scripts/bmad-gh-autopilot.mjs', '--check']),
  }),
]);

const VERSION_SPECS = [
  {
    file: '.codex-plugin/plugin.json',
    field: 'version',
    format: 'json',
    select: (document) => document?.version,
  },
  {
    file: '.agents/plugins/marketplace.json',
    field: 'plugins[0].version',
    format: 'json',
    select: (document) => document?.plugins?.[0]?.version,
  },
  {
    file: 'package.json',
    field: 'version',
    format: 'json',
    select: (document) => document?.version,
  },
  {
    file: 'package-lock.json',
    field: 'version',
    format: 'json',
    select: (document) => document?.version,
  },
  {
    file: 'package-lock.json',
    field: 'packages[""].version',
    format: 'json',
    select: (document) => document?.packages?.['']?.version,
  },
  {
    file: 'skills/bmod-bmad-gh/bmod.toml',
    field: 'bmod.version',
    format: 'toml',
    select: (source) => readBmodVersion(source),
  },
];

const activeChildren = new Set();

export class ReleaseCheckArgumentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReleaseCheckArgumentError';
    this.code = 'invalid_arguments';
  }
}

function writeText(fd, text) {
  const buffer = Buffer.from(String(text), 'utf8');
  let offset = 0;
  let eagainRetries = 0;
  while (offset < buffer.length) {
    try {
      offset += writeSync(fd, buffer, offset, buffer.length - offset);
      eagainRetries = 0;
    } catch (error) {
      if (error.code === 'EPIPE') return;
      if (error.code === 'EAGAIN') {
        eagainRetries += 1;
        if (eagainRetries > 10) throw error;
        continue;
      }
      throw error;
    }
  }
}

function redactSensitive(text, env) {
  let output = String(text ?? '');
  for (const [key, value] of Object.entries(env ?? {})) {
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      !/(?:TOKEN|SECRET|PASSWORD|PASSPHRASE|CREDENTIAL|PAT|_KEY$|^KEY$|_ID$)/i.test(key)
    ) {
      continue;
    }
    output = output.split(value).join('[redacted]');
  }
  return output
    .replace(/server password \S+/g, 'server password [redacted]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted-token]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-token]')
    .replace(/\bsk-[A-Za-z0-9]{20,}\b/g, '[redacted-token]')
    .replace(/\bAKIA[A-Z0-9]{16,}\b/g, '[redacted-token]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]');
}

function sanitizeSingleLine(text, env) {
  return Array.from(redactSensitive(String(text ?? ''), env), (char) => {
    const code = char.codePointAt(0);
    if (code === 0x09 || code === 0x0a || code === 0x0d) return ' ';
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? '?' : char;
  })
    .join('')
    .trim()
    .replace(/\s+/g, ' ');
}

function truncate(text, limit = MAX_ERROR_LENGTH) {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}...`;
}

function parseCommitSha(output) {
  const candidate =
    String(output ?? '')
      .trim()
      .split(/\r?\n/)
      .at(-1) ?? '';
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(candidate) ? candidate : null;
}

function errorMessage(error, env) {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  return sanitizeSingleLine(raw, env) || 'unknown error';
}

function lastNonEmptyLine(text, env) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => sanitizeSingleLine(line, env))
    .filter(Boolean);
  return lines.at(-1) ?? '';
}

function commandFailure(result, env) {
  if (!result) return 'command did not run';
  if (result.error) {
    const code = result.error.code ? `${result.error.code}: ` : '';
    return truncate(sanitizeSingleLine(`${code}${result.error.message}`, env));
  }
  const stderrLine = lastNonEmptyLine(result.stderr, env);
  if (stderrLine) return truncate(stderrLine);
  const stdoutLine = lastNonEmptyLine(result.stdout, env);
  if (stdoutLine) return truncate(stdoutLine);
  if (result.signal) return `terminated by signal ${result.signal}`;
  if (Number.isInteger(result.status)) return `exit status ${result.status}`;
  return 'command failed';
}

function isProcessGroupAlive(pid) {
  if (!pid || process.platform === 'win32') return false;
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function killProcessTree(child, signal) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    child.kill(signal);
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function appendCapture(current, chunk) {
  return `${current}${chunk}`.slice(-MAX_CAPTURE);
}

function runSubprocess(
  command,
  args,
  { cwd, env = process.env, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
  return new Promise((resolveCommand) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd,
        env,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolveCommand({ status: null, signal: null, stdout: '', stderr: '', error });
      return;
    }
    activeChildren.add(child);
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let leaderClosed = false;
    let closeStatus = null;
    let closeSignal = null;
    let forceTimer = null;
    let hardTimer = null;
    const finish = (status, signal, error) => {
      if (settled) return;
      settled = true;
      activeChildren.delete(child);
      clearTimeout(timer);
      clearTimeout(forceTimer);
      clearTimeout(hardTimer);
      let finalError = error;
      if (timedOut) {
        finalError = new Error(`command timed out after ${timeoutMs}ms`);
        finalError.code = 'ETIMEDOUT';
      }
      resolveCommand({ status, signal, stdout, stderr, error: finalError });
    };
    const finishAfterTimeout = () => {
      if (settled) return;
      finish(leaderClosed ? closeStatus : null, leaderClosed ? closeSignal : 'SIGKILL', null);
    };
    const onLeaderClose = (code, signal) => {
      leaderClosed = true;
      closeStatus = code ?? null;
      closeSignal = signal ?? null;
      if (!timedOut) {
        finish(code, signal, null);
        return;
      }
      if (!isProcessGroupAlive(child.pid)) finishAfterTimeout();
    };
    child.stdout.on('data', (chunk) => {
      stdout = appendCapture(stdout, chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = appendCapture(stderr, chunk);
    });
    child.once('error', (error) => finish(null, null, error));
    child.once('close', onLeaderClose);
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child, 'SIGTERM');
      forceTimer = setTimeout(() => {
        killProcessTree(child, 'SIGKILL');
        if (leaderClosed && !isProcessGroupAlive(child.pid)) {
          finishAfterTimeout();
          return;
        }
        hardTimer = setTimeout(finishAfterTimeout, 500);
      }, 1000);
    }, timeoutMs);
  });
}

function validateRequestedVersion(value) {
  if (!SEMVER_PATTERN.test(value)) {
    throw new ReleaseCheckArgumentError(`invalid --version value: ${value}`);
  }
}

function versionFromReleaseTag(tag) {
  if (typeof tag !== 'string' || !tag.startsWith('v')) return null;
  const version = tag.slice(1);
  return SEMVER_PATTERN.test(version) ? version : null;
}

function validateReleaseTag(value) {
  if (versionFromReleaseTag(value) === null) {
    throw new ReleaseCheckArgumentError(`invalid --verify-tag value: ${value}`);
  }
}

function parseTimeoutMs(rawValue, source) {
  const text = typeof rawValue === 'string' || typeof rawValue === 'number' ? String(rawValue) : '';
  if (!/^\d+$/.test(text)) {
    throw new ReleaseCheckArgumentError(`${source} must be a positive integer`);
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ReleaseCheckArgumentError(`${source} must be a positive integer`);
  }
  if (value > MAX_TIMEOUT_MS) {
    throw new ReleaseCheckArgumentError(
      `${source} must be a positive integer within the supported timer range`,
    );
  }
  return value;
}

function resolveTimeoutMs(options, env) {
  if (options.timeoutMs !== undefined) return options.timeoutMs;
  const rawValue = env?.[TIMEOUT_ENV];
  if (rawValue === undefined) return undefined;
  return parseTimeoutMs(rawValue, TIMEOUT_ENV);
}

export function parseCliArgs(argv = []) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--version') {
      const value = argv[++index];
      if (!value || value.startsWith('-')) {
        throw new ReleaseCheckArgumentError('--version requires a value');
      }
      validateRequestedVersion(value);
      options.version = value;
    } else if (arg.startsWith('--version=')) {
      const value = arg.slice('--version='.length);
      if (!value) throw new ReleaseCheckArgumentError('--version requires a value');
      validateRequestedVersion(value);
      options.version = value;
    } else if (arg === '--verify-tag') {
      const value = argv[++index];
      if (!value || value.startsWith('-')) {
        throw new ReleaseCheckArgumentError('--verify-tag requires a value');
      }
      validateReleaseTag(value);
      options.verifyTag = value;
    } else if (arg.startsWith('--verify-tag=')) {
      const value = arg.slice('--verify-tag='.length);
      if (!value) throw new ReleaseCheckArgumentError('--verify-tag requires a value');
      validateReleaseTag(value);
      options.verifyTag = value;
    } else if (arg === '--timeout-ms') {
      const value = argv[++index];
      if (value === undefined || value === '') {
        throw new ReleaseCheckArgumentError('--timeout-ms requires a value');
      }
      options.timeoutMs = parseTimeoutMs(value, '--timeout-ms');
    } else if (arg.startsWith('--timeout-ms=')) {
      const value = arg.slice('--timeout-ms='.length);
      if (!value) throw new ReleaseCheckArgumentError('--timeout-ms requires a value');
      options.timeoutMs = parseTimeoutMs(value, '--timeout-ms');
    } else {
      throw new ReleaseCheckArgumentError(`unknown arguments: ${argv.slice(index).join(' ')}`);
    }
  }
  return options;
}

function readBmodVersion(source) {
  let section = '';
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[[')) {
      section = '';
      continue;
    }
    const sectionMatch = line.match(/^\[([^[\]]+)\](?:\s*#.*)?$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim();
      continue;
    }
    if (section !== 'bmod') continue;
    const versionMatch = line.match(/^version\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s#]+))/);
    if (versionMatch) return versionMatch[1] ?? versionMatch[2] ?? versionMatch[3];
  }
  throw new Error('missing [bmod] version');
}

export function evaluateVersionDeclarations(declarations, targetVersion) {
  const evaluated = declarations.map((declaration) => ({
    file: declaration.file,
    field: declaration.field,
    expected: targetVersion,
    actual: declaration.actual ?? null,
    ok: !declaration.error && declaration.actual === targetVersion,
    ...(declaration.error ? { error: declaration.error } : {}),
  }));
  const mismatched = evaluated.filter((declaration) => !declaration.ok);
  return {
    ok: mismatched.length === 0,
    expected: targetVersion,
    declarations: evaluated,
    mismatched_files: [...new Set(mismatched.map((declaration) => declaration.file))],
  };
}

export function readVersionDeclarations(repoRoot, env = {}) {
  const jsonCache = new Map();
  const textCache = new Map();
  const readJson = (file) => {
    if (jsonCache.has(file)) return jsonCache.get(file);
    let entry;
    try {
      const source = readFileSync(join(repoRoot, file), 'utf8');
      entry = { ok: true, value: JSON.parse(source) };
    } catch (error) {
      entry = { ok: false, error: `failed to read ${file}: ${errorMessage(error, env)}` };
    }
    jsonCache.set(file, entry);
    return entry;
  };
  const readText = (file) => {
    if (textCache.has(file)) return textCache.get(file);
    let entry;
    try {
      entry = { ok: true, value: readFileSync(join(repoRoot, file), 'utf8') };
    } catch (error) {
      entry = { ok: false, error: `failed to read ${file}: ${errorMessage(error, env)}` };
    }
    textCache.set(file, entry);
    return entry;
  };

  return VERSION_SPECS.map((spec) => {
    const loaded = spec.format === 'json' ? readJson(spec.file) : readText(spec.file);
    if (!loaded.ok) {
      return { file: spec.file, field: spec.field, actual: null, error: loaded.error };
    }
    try {
      const actual = spec.select(loaded.value);
      if (typeof actual !== 'string' || actual.length === 0) {
        return {
          file: spec.file,
          field: spec.field,
          actual: null,
          error: `missing version field ${spec.field}`,
        };
      }
      return { file: spec.file, field: spec.field, actual };
    } catch (error) {
      return {
        file: spec.file,
        field: spec.field,
        actual: null,
        error: errorMessage(error, env),
      };
    }
  });
}

function versionBlockers(versionCheck) {
  return versionCheck.mismatched_files.map((file) => {
    const mismatches = versionCheck.declarations.filter(
      (declaration) => declaration.file === file && !declaration.ok,
    );
    const details = mismatches
      .map((declaration) => {
        const actual = declaration.actual === null ? '<unavailable>' : String(declaration.actual);
        return `${declaration.field}=${actual}${declaration.error ? ` (${declaration.error})` : ''}`;
      })
      .join(', ');
    return {
      code: 'version_mismatch',
      file,
      message: `${file} does not match target version ${versionCheck.expected}: ${details}`,
      expected: versionCheck.expected,
      actual:
        mismatches.length === 1
          ? mismatches[0].actual
          : Object.fromEntries(
              mismatches.map((declaration) => [declaration.field, declaration.actual]),
            ),
      mismatches: mismatches.map((declaration) => ({
        field: declaration.field,
        expected: declaration.expected,
        actual: declaration.actual,
        ...(declaration.error ? { error: declaration.error } : {}),
      })),
    };
  });
}

async function checkWorktree({ repoRoot, env, timeoutMs, runCommand }) {
  const result = await runCommand('git', ['status', '--porcelain=v1', '--untracked-files=all'], {
    cwd: repoRoot,
    env,
    timeoutMs,
  });
  if (result.error || result.status !== 0) {
    const error = commandFailure(result, env);
    return {
      check: { ok: false, clean: false, changes: [], error },
      blocker: {
        code: 'git_status_failed',
        message: `unable to inspect Git worktree: ${error}`,
      },
    };
  }
  const changes = result.stdout
    .split(/\r?\n/)
    .map((line) => sanitizeSingleLine(line, env))
    .filter(Boolean);
  const clean = changes.length === 0;
  return {
    check: { ok: clean, clean, changes },
    blocker: clean
      ? null
      : {
          code: 'dirty_worktree',
          message: `working tree is not clean (${changes.length} change${changes.length === 1 ? '' : 's'})`,
          changes,
        },
  };
}

async function checkTag({ repoRoot, tag, env, timeoutMs, runCommand }) {
  const result = await runCommand('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], {
    cwd: repoRoot,
    env,
    timeoutMs,
  });
  if (result.error) {
    const error = commandFailure(result, env);
    return {
      check: { ok: false, name: tag, exists: false, error },
      blocker: { code: 'tag_check_failed', tag, message: `unable to check tag ${tag}: ${error}` },
    };
  }
  if (result.status === 0) {
    return {
      check: { ok: false, name: tag, exists: true },
      blocker: { code: 'tag_exists', tag, message: `tag ${tag} already exists` },
    };
  }
  if (result.status === 1) {
    return { check: { ok: true, name: tag, exists: false }, blocker: null };
  }
  const error = commandFailure(result, env);
  return {
    check: { ok: false, name: tag, exists: false, error },
    blocker: { code: 'tag_check_failed', tag, message: `unable to check tag ${tag}: ${error}` },
  };
}

async function checkExistingTag({ repoRoot, tag, env, timeoutMs, runCommand }) {
  const ref = `refs/tags/${tag}`;
  const existsResult = await runCommand('git', ['rev-parse', '--verify', '--quiet', ref], {
    cwd: repoRoot,
    env,
    timeoutMs,
  });
  if (existsResult.error) {
    const error = commandFailure(existsResult, env);
    return {
      check: { ok: false, name: tag, exists: false, error },
      blocker: { code: 'tag_check_failed', tag, message: `unable to inspect tag ${tag}: ${error}` },
    };
  }
  if (existsResult.status === 1 && !existsResult.stdout.trim() && !existsResult.stderr.trim()) {
    return {
      check: { ok: false, name: tag, exists: false },
      blocker: { code: 'tag_not_found', tag, message: `tag ${tag} does not exist` },
    };
  }
  if (existsResult.status !== 0) {
    const error = commandFailure(existsResult, env);
    return {
      check: { ok: false, name: tag, exists: false, error },
      blocker: { code: 'tag_check_failed', tag, message: `unable to inspect tag ${tag}: ${error}` },
    };
  }

  const targetResult = await runCommand(
    'git',
    ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
    {
      cwd: repoRoot,
      env,
      timeoutMs,
    },
  );
  if (targetResult.error || targetResult.status !== 0) {
    const error = targetResult.error ? commandFailure(targetResult, env) : null;
    return {
      check: {
        ok: false,
        name: tag,
        exists: true,
        ...(error ? { error } : {}),
      },
      blocker: {
        code: 'tag_target_invalid',
        tag,
        message: `tag ${tag} does not resolve to a commit${error ? `: ${error}` : ''}`,
      },
    };
  }
  const targetCommit = parseCommitSha(targetResult.stdout);
  if (targetCommit === null) {
    return {
      check: { ok: false, name: tag, exists: true },
      blocker: {
        code: 'tag_target_invalid',
        tag,
        message: `tag ${tag} does not resolve to a commit`,
      },
    };
  }

  const headResult = await runCommand('git', ['rev-parse', '--verify', 'HEAD^{commit}'], {
    cwd: repoRoot,
    env,
    timeoutMs,
  });
  if (headResult.error || headResult.status !== 0) {
    const error = commandFailure(headResult, env);
    return {
      check: { ok: false, name: tag, exists: true, target_commit: targetCommit, error },
      blocker: {
        code: 'tag_check_failed',
        tag,
        message: `unable to resolve HEAD for tag ${tag}: ${error}`,
      },
    };
  }
  const headCommit = parseCommitSha(headResult.stdout);
  if (headCommit === null) {
    return {
      check: { ok: false, name: tag, exists: true, target_commit: targetCommit },
      blocker: {
        code: 'tag_check_failed',
        tag,
        message: `unable to resolve HEAD for tag ${tag}`,
      },
    };
  }

  const ok = targetCommit === headCommit;
  return {
    check: {
      ok,
      name: tag,
      exists: true,
      target_commit: targetCommit,
      head_commit: headCommit,
    },
    blocker: ok
      ? null
      : {
          code: 'tag_target_mismatch',
          tag,
          expected: headCommit,
          actual: targetCommit,
          message: `tag ${tag} points to ${targetCommit}, but HEAD is ${headCommit}`,
        },
  };
}

async function runRequiredChecks({ repoRoot, env, timeoutMs, runCommand }) {
  const runs = [];
  for (const check of REQUIRED_RELEASE_CHECKS) {
    const executable = check.executable === 'node' ? process.execPath : check.executable;
    const result = await runCommand(executable, [...check.args], {
      cwd: repoRoot,
      env,
      timeoutMs,
    });
    const passed = !result.error && result.status === 0;
    const run = {
      id: check.id,
      command: check.command,
      status: passed ? 'passed' : 'failed',
      exit_code: Number.isInteger(result.status) ? result.status : null,
    };
    if (!passed) {
      run.error = commandFailure(result, env);
      if (result.signal) run.signal = result.signal;
      if (result.error?.code === 'ETIMEDOUT') run.timed_out = true;
    }
    runs.push(run);
  }
  const blockers = runs
    .filter((run) => run.status === 'failed')
    .map((run) => {
      const exit = run.exit_code === null ? '' : ` (exit ${run.exit_code})`;
      return {
        code: 'required_check_failed',
        command: run.command,
        exit_code: run.exit_code,
        ...(run.signal ? { signal: run.signal } : {}),
        ...(run.timed_out ? { timed_out: run.timed_out } : {}),
        error: run.error,
        message: `required check failed: ${run.command}${exit}: ${run.error}`,
      };
    });
  return {
    check: { ok: runs.every((run) => run.status === 'passed'), runs },
    blockers,
  };
}

export function buildReleaseChecklist(
  targetVersion,
  tag = `v${targetVersion}`,
  { existingTag = false } = {},
) {
  if (existingTag) {
    return [
      `确认五处版本声明均为 ${targetVersion}，工作树干净且 tag ${tag} 指向当前 HEAD 提交`,
      '确认 npm run check、npm test、BMAD 配置校验与 Autopilot --check 全部通过',
      `由 GitHub Actions 为已推送的 ${tag} 创建 GitHub Release，并使用自动生成的 release notes`,
      `发布后验证 Codex marketplace、OpenCode v2 与 BMAD 模块远程安装均解析到 ${targetVersion}`,
    ];
  }
  return [
    `确认五处版本声明均为 ${targetVersion}，且工作树干净`,
    '确认 npm run check、npm test、BMAD 配置校验与 Autopilot --check 全部通过',
    '确认发布提交已就绪；由维护者显式 push（检查器不会自动提交或 push）',
    `由维护者显式创建并推送 tag ${tag}（检查器不会自动创建 tag）`,
    `由维护者显式运行 gh release create ${tag} --generate-notes（检查器不会创建 GitHub Release）`,
    `发布后验证 Codex marketplace、OpenCode v2 与 BMAD 模块远程安装均解析到 ${targetVersion}`,
  ];
}

function emptyChecks(targetVersion) {
  const validVersion = typeof targetVersion === 'string' && SEMVER_PATTERN.test(targetVersion);
  return {
    versions: {
      ok: false,
      expected: validVersion ? targetVersion : null,
      declarations: [],
      mismatched_files: [],
    },
    worktree: { ok: false, clean: false, changes: [] },
    tag: {
      ok: false,
      name: validVersion ? `v${targetVersion}` : null,
      exists: false,
    },
    required_commands: { ok: false, runs: [] },
  };
}

function buildErrorReport({ code, message, targetVersion = '' }) {
  const validVersion = typeof targetVersion === 'string' && SEMVER_PATTERN.test(targetVersion);
  return {
    ok: false,
    status: 'blocked',
    target: {
      version: validVersion ? targetVersion : null,
      tag: validVersion ? `v${targetVersion}` : null,
    },
    checks: emptyChecks(targetVersion),
    blockers: [{ code, message }],
    release_checklist: validVersion ? buildReleaseChecklist(targetVersion) : [],
    authorization: { ...AUTHORIZATION },
  };
}

export async function runReleaseCheck({
  repoRoot,
  targetVersion,
  verifyTag,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  gitTimeoutMs = GIT_TIMEOUT_MS,
  runCommand = runSubprocess,
} = {}) {
  const requestedVersion = typeof targetVersion === 'string' ? targetVersion.trim() : '';
  if (requestedVersion && !SEMVER_PATTERN.test(requestedVersion)) {
    return buildErrorReport({
      code: 'invalid_arguments',
      message: `invalid --version value: ${requestedVersion}`,
      targetVersion: requestedVersion,
    });
  }

  const requestedTag = typeof verifyTag === 'string' ? verifyTag : '';
  let verifiedTagVersion = '';
  if (requestedTag) {
    verifiedTagVersion = versionFromReleaseTag(requestedTag);
    if (!verifiedTagVersion) {
      return buildErrorReport({
        code: 'invalid_arguments',
        message: `invalid --verify-tag value: ${requestedTag}`,
        targetVersion: requestedVersion,
      });
    }
    if (requestedVersion && requestedVersion !== verifiedTagVersion) {
      return buildErrorReport({
        code: 'invalid_arguments',
        message: `--version ${requestedVersion} does not match --verify-tag ${requestedTag}`,
        targetVersion: verifiedTagVersion,
      });
    }
  }

  let resolvedRepoRoot;
  if (repoRoot) {
    resolvedRepoRoot = resolve(repoRoot);
  } else {
    const rootResult = await runCommand('git', ['rev-parse', '--show-toplevel'], {
      cwd: process.cwd(),
      env,
      timeoutMs: gitTimeoutMs,
    });
    const rootPath = rootResult.stdout.trim().split(/\r?\n/).at(-1) ?? '';
    if (rootResult.error || rootResult.status !== 0 || !rootPath) {
      return buildErrorReport({
        code: 'git_repository_unavailable',
        message: `cannot resolve Git repository root: ${commandFailure(rootResult, env)}`,
        targetVersion: requestedVersion,
      });
    }
    resolvedRepoRoot = resolve(rootPath);
  }

  const declarations = readVersionDeclarations(resolvedRepoRoot, env);
  let effectiveVersion = verifiedTagVersion || requestedVersion;
  if (!effectiveVersion) {
    const packageDeclaration = declarations.find(
      (declaration) => declaration.file === 'package.json' && declaration.field === 'version',
    );
    if (!packageDeclaration || packageDeclaration.error || !packageDeclaration.actual) {
      return buildErrorReport({
        code: 'invalid_target_version',
        message: `cannot read package.json version: ${
          packageDeclaration?.error ?? 'missing version field version'
        }`,
      });
    }
    effectiveVersion = packageDeclaration.actual;
    if (!SEMVER_PATTERN.test(effectiveVersion)) {
      return buildErrorReport({
        code: 'invalid_target_version',
        message: `package.json version is not SemVer: ${effectiveVersion}`,
        targetVersion: effectiveVersion,
      });
    }
  }

  const versionCheck = evaluateVersionDeclarations(declarations, effectiveVersion);
  const blockers = versionBlockers(versionCheck);

  const tagName = requestedTag || `v${effectiveVersion}`;

  const required = await runRequiredChecks({
    repoRoot: resolvedRepoRoot,
    env,
    timeoutMs,
    runCommand,
  });
  blockers.push(...required.blockers);

  const worktree = await checkWorktree({
    repoRoot: resolvedRepoRoot,
    env,
    timeoutMs: gitTimeoutMs,
    runCommand,
  });
  if (worktree.blocker) blockers.push(worktree.blocker);

  const tagCheck = requestedTag
    ? await checkExistingTag({
        repoRoot: resolvedRepoRoot,
        tag: tagName,
        env,
        timeoutMs: gitTimeoutMs,
        runCommand,
      })
    : await checkTag({
        repoRoot: resolvedRepoRoot,
        tag: tagName,
        env,
        timeoutMs: gitTimeoutMs,
        runCommand,
      });
  if (tagCheck.blocker) blockers.push(tagCheck.blocker);

  const ok = blockers.length === 0;
  return {
    ok,
    status: ok ? 'passed' : 'blocked',
    target: { version: effectiveVersion, tag: tagName },
    checks: {
      versions: versionCheck,
      worktree: worktree.check,
      tag: tagCheck.check,
      required_commands: required.check,
    },
    blockers,
    release_checklist: buildReleaseChecklist(effectiveVersion, tagName, {
      existingTag: Boolean(requestedTag),
    }),
    authorization: { ...AUTHORIZATION },
  };
}

function helpText() {
  return [
    'Usage: node scripts/release-check.mjs [options]',
    '',
    'Runs read-only pre-release checks for version declarations, Git worktree cleanliness,',
    'the target tag, and the required repository checks. It never modifies files, commits,',
    'pushes, creates tags, creates GitHub Releases, or invokes gh.',
    '',
    'Options:',
    '  --version <version>   Target version (default: package.json version)',
    '  --verify-tag <tag>    Verify an existing v<SemVer> tag instead of requiring it',
    '                        to be absent; the tag must point to HEAD and match all',
    '                        version declarations (for tag-triggered CI)',
    '  --timeout-ms <ms>     Required-command timeout in milliseconds',
    '                        (default: 300000; env: RELEASE_CHECK_TIMEOUT_MS; CLI wins)',
    '  --help, -h            Show this help',
    '',
    'Exit codes: 0 passed, 1 blocked',
    '',
  ].join('\n');
}

export async function runCli(argv = process.argv.slice(2), env = process.env, dependencies = {}) {
  let options;
  let timeoutMs;
  try {
    options = parseCliArgs(argv);
    if (!options.help) timeoutMs = resolveTimeoutMs(options, env);
  } catch (error) {
    const report = buildErrorReport({
      code: error instanceof ReleaseCheckArgumentError ? error.code : 'invalid_arguments',
      message: errorMessage(error, env),
    });
    writeText(1, `${JSON.stringify(report, null, 2)}\n`);
    return 1;
  }
  if (options.help) {
    writeText(1, helpText());
    return 0;
  }
  let report;
  try {
    report = await runReleaseCheck({
      repoRoot: dependencies.repoRoot,
      targetVersion: options.version,
      verifyTag: options.verifyTag,
      env,
      timeoutMs: timeoutMs ?? dependencies.timeoutMs,
      gitTimeoutMs: dependencies.gitTimeoutMs,
      runCommand: dependencies.runCommand,
    });
  } catch (error) {
    report = buildErrorReport({
      code: 'release_check_failed',
      message: errorMessage(error, env),
      targetVersion: options.version,
    });
  }
  writeText(1, `${JSON.stringify(report, null, 2)}\n`);
  return report.ok ? 0 : 1;
}

function installSignalHandlers() {
  for (const [signal, exitCode] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ]) {
    process.once(signal, () => {
      for (const child of activeChildren) killProcessTree(child, 'SIGTERM');
      process.exit(exitCode);
    });
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (import.meta.url === invokedPath) {
  installSignalHandlers();
  process.exitCode = await runCli();
}
