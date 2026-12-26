#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseSkill } from '../.opencode/plugins/bmad-gh.js';

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BROKEN_SKILL_ID = 'a-broken-opencode-smoke';
const BROKEN_SKILL = [
  '---',
  `name: ${BROKEN_SKILL_ID}`,
  '---',
  '',
  '# Broken smoke skill',
  '',
].join('\n');
const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_MATERIALIZE_TIMEOUT_MS = 30000;
const DEFAULT_POLL_INTERVAL_MS = 100;
const MAX_OUTPUT = 12000;
const MAX_CAPTURE = 512 * 1024;
const activeChildren = new Set();
const activeServers = new Set();
const activeWorkRoots = new Map();

class GateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GateError';
    this.code = code;
  }
}

function errorMessage(error) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return sanitizeSingleLine(message) || 'unknown error';
}

function sanitizeControlText(text, { preserveNewlines = true } = {}) {
  const value = String(text ?? '');
  let output = '';
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code === 0x1b && value[index + 1] === '[') {
      index += 2;
      while (index < value.length) {
        const current = value.charCodeAt(index);
        if (current >= 0x40 && current <= 0x7e) break;
        index++;
      }
      continue;
    }
    if (!preserveNewlines && (code === 0x09 || code === 0x0a || code === 0x0d)) {
      output += ' ';
      continue;
    }
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      output += value[index];
      continue;
    }
    output += code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? '?' : value[index];
  }
  return output;
}

function redactSensitive(text) {
  return String(text ?? '')
    .replace(/server password \S+/g, 'server password [redacted]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted-token]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-token]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]');
}

function sanitizeLogs(text) {
  return redactSensitive(sanitizeControlText(text, { preserveNewlines: true }));
}

function sanitizeSingleLine(text) {
  return redactSensitive(sanitizeControlText(text, { preserveNewlines: false })).trim();
}

function sanitizeReportValue(value) {
  if (typeof value === 'string') return sanitizeLogs(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeReportValue(item));
  if (value && typeof value === 'object') {
    const sanitized = {};
    for (const [key, item] of Object.entries(value)) {
      sanitized[sanitizeSingleLine(key)] = sanitizeReportValue(item);
    }
    return sanitized;
  }
  return value;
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
    const result = spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    if (result.error) {
      try {
        child.kill(signal);
      } catch {
        // The process may already have exited.
      }
    }
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') {
      try {
        child.kill(signal);
      } catch {
        // The process may already have exited.
      }
    }
  }
}

async function stopChildProcess(child, graceMs = 3000) {
  if (!child) return;
  if ((child.exitCode !== null || child.signalCode !== null) && !isProcessGroupAlive(child.pid)) {
    return;
  }
  await new Promise((resolveStop) => {
    let done = false;
    let forceTimer = null;
    let hardTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(forceTimer);
      clearTimeout(hardTimer);
      resolveStop();
    };
    const settleOrKillGroup = () => {
      if (!isProcessGroupAlive(child.pid)) {
        finish();
        return true;
      }
      killProcessTree(child, 'SIGKILL');
      hardTimer = setTimeout(finish, 500);
      return false;
    };
    child.once('exit', settleOrKillGroup);
    child.once('close', settleOrKillGroup);
    killProcessTree(child, 'SIGTERM');
    forceTimer = setTimeout(() => {
      killProcessTree(child, 'SIGKILL');
      if (!settleOrKillGroup()) return;
    }, graceMs);
  });
}

async function cleanupActiveResources() {
  await Promise.allSettled([...activeServers].map((server) => server.stop()));
  await Promise.allSettled([...activeChildren].map((child) => stopChildProcess(child, 1000)));
  for (const [root, keepTemp] of activeWorkRoots) {
    if (keepTemp) continue;
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup during signal handling.
    }
  }
}

function installSignalCleanup() {
  let handling = false;
  for (const [signal, exitCode] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ]) {
    process.on(signal, () => {
      if (handling) return;
      handling = true;
      void cleanupActiveResources().finally(() => process.exit(exitCode));
    });
  }
}

function truncate(text, limit = MAX_OUTPUT) {
  const value = String(text ?? '');
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n...[truncated ${value.length - limit} chars]`;
}

function appendCapture(current, chunk) {
  const next = `${current}${String(chunk ?? '')}`;
  if (next.length <= MAX_CAPTURE) return next;
  return `...[capture truncated]\n${next.slice(-MAX_CAPTURE)}`;
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function writeText(fd, text) {
  const buffer = Buffer.from(String(text), 'utf8');
  let offset = 0;
  while (offset < buffer.length) {
    try {
      offset += writeSync(fd, buffer, offset, buffer.length - offset);
    } catch (error) {
      if (error.code === 'EAGAIN') continue;
      throw error;
    }
  }
}

export function parseOpenCodeVersion(output) {
  const match = String(output ?? '').match(/v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    version: `${match[1]}.${match[2]}.${match[3]}`,
  };
}

export function stripFrontmatter(source) {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/);
  return match ? match[1] : text;
}

function normalizeText(text) {
  return String(text ?? '')
    .replaceAll('\r\n', '\n')
    .trimEnd();
}

function scanBalancedJson(input, start) {
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let index = start; index < input.length; index++) {
    const char = input[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{' || char === '[') {
      stack.push(char);
      continue;
    }
    if (char === '}' || char === ']') {
      const open = stack.pop();
      if ((char === '}' && open !== '{') || (char === ']' && open !== '[')) return null;
      if (stack.length === 0) return input.slice(start, index + 1);
    }
  }
  return null;
}

function tryParseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function extractJsonValues(text) {
  const input = String(text ?? '').trim();
  if (!input) return [];
  const direct = tryParseJson(input);
  if (direct.ok) return [direct.value];
  const found = [];
  for (let start = 0; start < input.length; start++) {
    if (input[start] !== '{' && input[start] !== '[') continue;
    const candidate = scanBalancedJson(input, start);
    if (!candidate) continue;
    const parsed = tryParseJson(candidate);
    if (!parsed.ok) continue;
    found.push(parsed.value);
    start += candidate.length - 1;
  }
  return found;
}

export function discoverSkillIds(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((entry) => {
      try {
        return statSync(join(root, entry, 'SKILL.md')).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

function runCommand(command, args, { cwd, env, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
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
      resolveCommand({ command, args, status: null, signal: null, stdout: '', stderr: '', error });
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
      resolveCommand({
        command,
        args,
        status,
        signal,
        stdout: sanitizeLogs(stdout),
        stderr: sanitizeLogs(stderr),
        error: finalError,
      });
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

function commandFailure(result) {
  if (!result) return 'command did not run';
  if (result.error?.code === 'ETIMEDOUT') return result.error.message;
  const stderr = sanitizeLogs(result.stderr).trim();
  if (stderr) return stderr;
  const stdout = sanitizeLogs(result.stdout).trim();
  if (stdout) return stdout;
  if (result.error) return result.error.message;
  return `exit status ${result.status}${result.signal ? ` (${result.signal})` : ''}`;
}

function createIsolatedHost(root) {
  const project = join(root, 'project');
  const home = join(root, 'home');
  const config = join(root, 'config');
  const data = join(root, 'data');
  const cache = join(root, 'cache');
  const state = join(root, 'state');
  const npm = join(cache, 'npm');
  const temp = join(root, 'tmp');
  for (const dir of [
    project,
    home,
    config,
    data,
    cache,
    state,
    npm,
    temp,
    join(home, '.npm'),
    join(config, 'opencode'),
  ]) {
    mkdirSync(dir, { recursive: true });
  }
  const env = {
    PATH: process.env.PATH ?? '',
    LANG: process.env.LANG ?? 'C.UTF-8',
    LC_ALL: process.env.LC_ALL ?? 'C.UTF-8',
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    HOME: home,
    XDG_CONFIG_HOME: config,
    XDG_DATA_HOME: data,
    XDG_CACHE_HOME: cache,
    XDG_STATE_HOME: state,
    NPM_CONFIG_CACHE: npm,
    npm_config_cache: npm,
    npm_config_logs_dir: join(cache, 'npm-logs'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    NO_COLOR: '1',
    CI: '1',
  };
  for (const key of ['TERM', 'USER', 'LOGNAME', 'SHELL', 'SYSTEMROOT', 'COMSPEC']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { root, project, home, config, data, cache, state, npm, env };
}

function findPackFilename(stdout) {
  for (const value of extractJsonValues(stdout)) {
    const candidates = Array.isArray(value) ? value : Object.values(value ?? {});
    for (const info of candidates) {
      if (typeof info?.filename === 'string' && info.filename) return info.filename;
    }
  }
  return null;
}

async function packPackage(sourceDir, destination, env, timeoutMs) {
  mkdirSync(destination, { recursive: true });
  const result = await runCommand('npm', ['pack', '--json', '--pack-destination', destination], {
    cwd: sourceDir,
    env,
    timeoutMs,
  });
  if (result.status !== 0) {
    throw new GateError('pack_failed', `npm pack failed: ${commandFailure(result)}`);
  }
  const filename = findPackFilename(result.stdout);
  if (
    typeof filename === 'string' &&
    filename === basename(filename) &&
    filename.endsWith('.tgz') &&
    !filename.startsWith('.')
  ) {
    const reported = join(destination, filename);
    if (existsSync(reported) && statSync(reported).isFile()) return reported;
  }
  const tarballs = readdirSync(destination)
    .filter((entry) => entry.endsWith('.tgz'))
    .map((entry) => join(destination, entry))
    .filter((file) => statSync(file).isFile());
  if (tarballs.length === 1) return tarballs[0];
  if (tarballs.length > 1) {
    throw new GateError('pack_failed', `npm pack produced multiple tarballs: ${tarballs.length}`);
  }
  throw new GateError('pack_failed', `npm pack produced no tarball: ${commandFailure(result)}`);
}

async function unpackTarball(tarball, destination, env, timeoutMs) {
  mkdirSync(destination, { recursive: true });
  const result = await runCommand('tar', ['-xzf', tarball, '-C', destination], {
    cwd: destination,
    env,
    timeoutMs,
  });
  if (result.status !== 0) {
    throw new GateError('unpack_failed', `tar failed: ${commandFailure(result)}`);
  }
  const candidates = [join(destination, 'package')];
  for (const entry of readdirSync(destination)) {
    const candidate = join(destination, entry);
    if (statSync(candidate).isDirectory()) candidates.push(candidate);
  }
  const packageDir = candidates.find((candidate) => existsSync(join(candidate, 'package.json')));
  if (!packageDir || !statSync(packageDir).isDirectory()) {
    throw new GateError('unpack_failed', 'packed tarball did not contain a package directory');
  }
  return packageDir;
}

async function runGit(repoDir, gitArgs, env, timeoutMs) {
  return runCommand('git', ['-C', repoDir, ...gitArgs], {
    cwd: repoDir,
    env,
    timeoutMs,
  });
}

function requireGitSuccess(result, action) {
  if (result.error?.code === 'ENOENT') {
    throw new GateError('git_unavailable', `git executable not found: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new GateError('git_failed', `${action} failed: ${commandFailure(result)}`);
  }
  return result;
}

async function createGitPackage(packageDir, env, timeoutMs) {
  requireGitSuccess(await runGit(packageDir, ['init', '--quiet'], env, timeoutMs), 'git init');
  requireGitSuccess(await runGit(packageDir, ['add', '--all'], env, timeoutMs), 'git add');
  requireGitSuccess(
    await runGit(
      packageDir,
      [
        '-c',
        'user.name=bmad-gh OpenCode v2 Regression',
        '-c',
        'user.email=opencode-v2-regression@local.invalid',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '-m',
        'OpenCode v2 regression package snapshot',
      ],
      env,
      timeoutMs,
    ),
    'git commit',
  );
  const revision = requireGitSuccess(
    await runGit(packageDir, ['rev-parse', 'HEAD'], env, timeoutMs),
    'git rev-parse HEAD',
  ).stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(revision)) {
    throw new GateError('git_failed', `git returned unexpected revision: ${revision}`);
  }
  return {
    spec: `git+${pathToFileURL(packageDir).href}`,
    revision,
  };
}

async function checkOpenCodeVersion({ opencodeBin, host, timeoutMs }) {
  const result = await runCommand(opencodeBin, ['--version'], {
    cwd: host.project,
    env: host.env,
    timeoutMs,
  });
  if (result.error?.code === 'ENOENT') {
    return {
      status: 'blocked',
      reason: `OpenCode v2 executable not found: ${opencodeBin}`,
      result,
    };
  }
  if (result.status !== 0) {
    return {
      status: 'blocked',
      reason: `OpenCode version check failed: ${commandFailure(result)}`,
      result,
    };
  }
  const version = parseOpenCodeVersion(`${result.stdout}\n${result.stderr}`);
  if (!version) {
    return {
      status: 'blocked',
      reason: `OpenCode version output is not semver: ${truncate(
        result.stdout || result.stderr,
        200,
      )}`,
      result,
    };
  }
  if (version.major !== 2) {
    return {
      status: 'blocked',
      reason: `OpenCode v2 required, found ${version.version}`,
      version,
      result,
    };
  }
  return { status: 'ok', version, result };
}

async function installPlugin({ opencodeBin, host, spec, timeoutMs }) {
  const result = await runCommand(opencodeBin, ['plugin', 'add', spec], {
    cwd: host.project,
    env: host.env,
    timeoutMs,
  });
  if (result.error?.code === 'ENOENT') {
    throw new GateError('host_unavailable', `OpenCode v2 executable not found: ${opencodeBin}`);
  }
  if (result.status !== 0) {
    throw new GateError('install_failed', `opencode plugin add failed: ${commandFailure(result)}`);
  }
  return result;
}

function startOpenCodeServer({ opencodeBin, host, timeoutMs }) {
  return new Promise((resolveReady, rejectReady) => {
    const child = spawn(
      opencodeBin,
      ['serve', '--hostname', '127.0.0.1', '--port', '0', '--print-logs'],
      {
        cwd: host.project,
        env: host.env,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    activeChildren.add(child);
    let stdout = '';
    let stderr = '';
    let baseUrl = null;
    let password = null;
    let ready = false;
    let settled = false;
    let exited = false;
    let closed = false;
    let stopPromise = null;
    let timer = null;
    let exitFallbackTimer = null;

    const getLogs = () => sanitizeLogs(`${stdout}\n${stderr}`.trim());
    const server = {
      baseUrl: '',
      password: '',
      getLogs,
      isExited: () => exited,
      stop: () => {
        if (stopPromise) return stopPromise;
        if (closed) {
          activeChildren.delete(child);
          activeServers.delete(server);
          return Promise.resolve();
        }
        stopPromise = new Promise((resolveStop) => {
          let done = false;
          let forceTimer = null;
          let hardTimer = null;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(forceTimer);
            clearTimeout(hardTimer);
            resolveStop();
          };
          const escalateIfGroupAlive = () => {
            if (closed && !isProcessGroupAlive(child.pid)) {
              finish();
              return true;
            }
            killProcessTree(child, 'SIGKILL');
            hardTimer = setTimeout(finish, 500);
            return false;
          };
          child.once('close', escalateIfGroupAlive);
          killProcessTree(child, 'SIGTERM');
          forceTimer = setTimeout(() => {
            killProcessTree(child, 'SIGKILL');
            if (!escalateIfGroupAlive()) return;
          }, 3000);
        });
        return stopPromise;
      },
    };

    const fail = (error) => {
      if (settled || ready) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(exitFallbackTimer);
      void server.stop().finally(() => rejectReady(error));
    };
    const succeed = () => {
      if (settled || ready) return;
      ready = true;
      settled = true;
      clearTimeout(timer);
      server.baseUrl = baseUrl;
      server.password = password;
      activeServers.add(server);
      resolveReady(server);
    };
    const checkReady = () => {
      const combined = `${stdout}\n${stderr}`;
      const urlMatch = combined.match(/server listening on (http:\/\/127\.0\.0\.1:\d+)/);
      const passwordMatch = combined.match(/server password (\S+)/);
      if (urlMatch) baseUrl = urlMatch[1];
      if (passwordMatch) password = passwordMatch[1];
      if (baseUrl && password) succeed();
    };

    child.stdout.on('data', (chunk) => {
      stdout = appendCapture(stdout, chunk);
      checkReady();
    });
    child.stderr.on('data', (chunk) => {
      stderr = appendCapture(stderr, chunk);
      checkReady();
    });
    child.once('error', (error) => {
      exited = true;
      closed = true;
      activeChildren.delete(child);
      fail(
        new GateError(
          'host_unavailable',
          error.code === 'ENOENT'
            ? `OpenCode v2 executable not found: ${opencodeBin}`
            : `OpenCode v2 server failed to start: ${error.message}`,
        ),
      );
    });
    child.once('exit', (code, signal) => {
      exited = true;
      activeChildren.delete(child);
      activeServers.delete(server);
      if (!ready) {
        killProcessTree(child, 'SIGKILL');
        exitFallbackTimer = setTimeout(() => {
          if (closed) return;
          const detail = [
            `OpenCode v2 server failed to start: exit ${code ?? 'null'}`,
            signal ? `signal ${signal}` : '',
            truncate(getLogs(), 2000),
          ]
            .filter(Boolean)
            .join('\n');
          fail(new GateError('host_unavailable', detail));
        }, 250);
      }
    });
    child.once('close', (code, signal) => {
      closed = true;
      exited = true;
      activeChildren.delete(child);
      activeServers.delete(server);
      if (!ready) {
        const detail = [
          `OpenCode v2 server failed to start: exit ${code ?? 'null'}`,
          signal ? `signal ${signal}` : '',
          truncate(getLogs(), 2000),
        ]
          .filter(Boolean)
          .join('\n');
        fail(new GateError('host_unavailable', detail));
      }
    });
    timer = setTimeout(
      () =>
        fail(
          new GateError(
            'host_unavailable',
            `OpenCode v2 server did not become ready within ${timeoutMs}ms`,
          ),
        ),
      timeoutMs,
    );
  });
}

function authHeaders(server) {
  return {
    accept: 'application/json',
    authorization: `Basic ${Buffer.from(`opencode:${server.password}`).toString('base64')}`,
    'content-type': 'application/json',
  };
}

async function fetchJson(server, pathname, { method = 'GET', body, timeoutMs = 15000 } = {}) {
  let response;
  try {
    response = await fetch(`${server.baseUrl}${pathname}`, {
      method,
      headers: authHeaders(server),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new GateError(
      'api_unavailable',
      `OpenCode ${method} ${pathname} failed: ${errorMessage(error)}`,
    );
  }
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new GateError(
      'api_unavailable',
      `OpenCode ${method} ${pathname} returned invalid JSON (${response.status}): ${truncate(text, 400)}`,
    );
  }
  if (!response.ok) {
    throw new GateError(
      'api_failed',
      `OpenCode ${method} ${pathname} returned HTTP ${response.status}: ${truncate(text, 600)}`,
    );
  }
  return payload;
}

async function inspectOpenApi(server) {
  const document = await fetchJson(server, '/openapi.json');
  const paths = document?.paths;
  const skillOperation = paths?.['/api/skill']?.get?.operationId;
  const pluginOperation = paths?.['/api/plugin']?.get?.operationId;
  const sessionOperation = paths?.['/api/session']?.post?.operationId;
  if (skillOperation !== 'skill.list') {
    throw new GateError('api_contract', 'OpenCode /openapi.json lacks /api/skill skill.list');
  }
  if (pluginOperation !== 'plugin.list') {
    throw new GateError('api_contract', 'OpenCode /openapi.json lacks /api/plugin plugin.list');
  }
  if (sessionOperation !== 'session.create') {
    throw new GateError('api_contract', 'OpenCode /openapi.json lacks /api/session session.create');
  }
  return { skillOperation, pluginOperation, sessionOperation };
}

async function createSession(server) {
  const response = await fetchJson(server, '/api/session', {
    method: 'POST',
    body: { title: 'bmad-gh-opencode-v2-regression' },
  });
  const session = response?.data;
  if (!session || typeof session.id !== 'string' || !session.id) {
    throw new GateError('api_failed', 'OpenCode POST /api/session returned no session id');
  }
  return session;
}

function findHostPlugin(plugins, pluginSpec) {
  if (!Array.isArray(plugins)) return null;
  return (
    plugins.find((plugin) => plugin?.id === 'bmad-gh') ??
    plugins.find(
      (plugin) => plugin?.source?.type === 'package' && plugin?.source?.target === pluginSpec,
    ) ??
    null
  );
}

async function waitForHostMaterialization({ server, pluginSpec, timeoutMs, pollIntervalMs }) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const pluginResponse = await fetchJson(server, '/api/plugin');
      const plugins = Array.isArray(pluginResponse?.data) ? pluginResponse.data : [];
      const plugin = findHostPlugin(plugins, pluginSpec);
      lastError = null;

      const state = plugin?.state?.status;
      if (state === 'failed') {
        return {
          materialized: true,
          plugin,
          skills: [],
          lastError: plugin.state.error ?? null,
        };
      }
      if (state === 'active') {
        const skillResponse = await fetchJson(server, '/api/skill');
        const skills = Array.isArray(skillResponse?.data) ? skillResponse.data : [];
        const pluginRefresh = await fetchJson(server, '/api/plugin');
        const refreshedPlugins = Array.isArray(pluginRefresh?.data) ? pluginRefresh.data : [];
        const refreshedPlugin = findHostPlugin(refreshedPlugins, pluginSpec);
        if (refreshedPlugin?.state?.status === 'active') {
          return {
            materialized: true,
            plugin: refreshedPlugin,
            skills,
            lastError: null,
          };
        }
        if (refreshedPlugin?.state?.status === 'failed') {
          return {
            materialized: true,
            plugin: refreshedPlugin,
            skills: [],
            lastError: refreshedPlugin.state.error ?? null,
          };
        }
      }
    } catch (error) {
      lastError = errorMessage(error);
      if (server.isExited?.()) break;
    }
    await sleep(pollIntervalMs);
  }

  return {
    materialized: false,
    plugin: null,
    skills: [],
    lastError,
  };
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  return raw.skill && typeof raw.skill === 'object' ? raw.skill : raw;
}

function isHostBuiltinSkill(entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.path !== 'string') return false;
  const normalized = entry.path.replaceAll('\\', '/');
  if (
    isAbsolute(entry.path) &&
    (normalized.startsWith('/builtin/') || /^[A-Za-z]:\/builtin\//.test(normalized))
  ) {
    return true;
  }

  // OpenCode v2.6.7 exposes host builtins as skill://<id>/SKILL.md. Accept only
  // that canonical one-segment URI so arbitrary skill:// paths remain subject
  // to the unexpected-skills check.
  if (entry.path.includes('\\')) return false;
  const match = /^skill:\/\/([A-Za-z0-9][A-Za-z0-9._-]*)\/SKILL\.md$/.exec(entry.path);
  if (!match || match[1] !== entry.id) return false;
  let uri;
  try {
    uri = new URL(entry.path);
  } catch {
    return false;
  }
  return (
    uri.protocol === 'skill:' &&
    uri.pathname === '/SKILL.md' &&
    uri.username === '' &&
    uri.password === '' &&
    uri.port === '' &&
    uri.search === '' &&
    uri.hash === ''
  );
}

function indexEntries(entries) {
  const byId = new Map();
  const problems = [];
  const builtinIds = [];
  const packagedIds = [];
  for (const raw of entries) {
    const entry = normalizeEntry(raw);
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id) {
      problems.push('host returned a skill entry without a non-empty string id');
      continue;
    }
    if (byId.has(entry.id)) {
      problems.push(`host returned duplicate skill id: ${entry.id}`);
      continue;
    }
    byId.set(entry.id, entry);
    if (isHostBuiltinSkill(entry)) builtinIds.push(entry.id);
    else packagedIds.push(entry.id);
  }
  return {
    byId,
    problems,
    builtinIds: builtinIds.sort(),
    packagedIds: packagedIds.sort(),
  };
}

function findPluginErrorLines(output) {
  return String(output ?? '')
    .split(/\r?\n/)
    .filter((line) => /\[bmad-gh\][^\n]*(?:error|failed|skipped skill)/i.test(line));
}

function validatePluginState(plugin, pluginSpec, pluginRevision) {
  const problems = [];
  if (!plugin) {
    problems.push('bmad-gh package plugin is not listed by /api/plugin');
    return problems;
  }
  if (plugin.id !== 'bmad-gh') {
    problems.push(`bmad-gh plugin id mismatch: expected bmad-gh, got ${plugin.id ?? 'missing'}`);
  }
  if (plugin.state?.status !== 'active') {
    const reason = plugin.state?.error ? `: ${plugin.state.error}` : '';
    problems.push(`bmad-gh plugin state ${plugin.state?.status ?? 'unknown'}${reason}`);
  }
  if (plugin.source?.type !== 'package') {
    problems.push(`bmad-gh plugin source is ${plugin.source?.type ?? 'missing'}, expected package`);
  }
  if (plugin.source?.target !== pluginSpec) {
    problems.push(
      `bmad-gh plugin target mismatch: expected ${pluginSpec}, got ${plugin.source?.target ?? 'missing'}`,
    );
  }
  if (plugin.source?.version !== pluginRevision) {
    problems.push(
      `bmad-gh plugin version mismatch: expected ${pluginRevision}, got ${plugin.source?.version ?? 'missing'}`,
    );
  }
  return problems;
}

function isPathInside(root, target) {
  const relativePath = relative(resolve(root), resolve(target));
  return relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
}

function validatePositive({
  snapshot,
  expectedSkills,
  pluginSpec,
  pluginRevision,
  hostRoot,
  diagnostics,
  materializeTimeoutMs,
}) {
  const checks = {};
  const errors = [];
  const entries = snapshot.skills ?? [];
  const { byId, problems, builtinIds, packagedIds } = indexEntries(entries);
  const expectedIds = expectedSkills.map(({ id }) => id).sort();
  const missing = expectedIds.filter((id) => !byId.has(id));
  const extra = packagedIds.filter((id) => !expectedIds.includes(id));
  const discoveryProblems = [...problems];
  if (!snapshot.materialized) {
    discoveryProblems.push(
      `host plugins and skills were not materialized within ${materializeTimeoutMs}ms${
        snapshot.lastError ? `: ${snapshot.lastError}` : ''
      }`,
    );
  }
  discoveryProblems.push(...validatePluginState(snapshot.plugin, pluginSpec, pluginRevision));
  if (missing.length) discoveryProblems.push(`missing skills: ${missing.join(', ')}`);
  if (extra.length) discoveryProblems.push(`unexpected skills: ${extra.join(', ')}`);
  const pluginErrors = findPluginErrorLines(diagnostics);
  if (pluginErrors.length) {
    discoveryProblems.push(`plugin startup reported errors: ${pluginErrors.join(' | ')}`);
  }
  if (discoveryProblems.length) {
    checks['E01-REQ-01'] = { status: 'failed', detail: discoveryProblems.join('; ') };
    errors.push(...discoveryProblems);
  } else {
    checks['E01-REQ-01'] = {
      status: 'passed',
      detail: `registered ${expectedIds.length}/${expectedIds.length} packaged skills`,
    };
  }

  const payloadErrors = [];
  for (const expected of expectedSkills) {
    const entry = byId.get(expected.id);
    if (!entry) {
      payloadErrors.push(`${expected.id}: missing registration entry`);
      continue;
    }
    if (typeof entry.description !== 'string' || !entry.description.trim()) {
      payloadErrors.push(`${expected.id}: empty description`);
    } else if (normalizeText(entry.description) !== normalizeText(expected.description)) {
      payloadErrors.push(`${expected.id}: description does not match source SKILL.md`);
    }
    if (typeof entry.path !== 'string' || !isAbsolute(entry.path)) {
      payloadErrors.push(`${expected.id}: path is not absolute`);
    } else {
      const normalizedPath = entry.path.replaceAll('\\', '/');
      if (!normalizedPath.endsWith(`/skills/${expected.id}/SKILL.md`)) {
        payloadErrors.push(`${expected.id}: path does not point at skills/${expected.id}/SKILL.md`);
      } else if (!isPathInside(hostRoot, entry.path)) {
        payloadErrors.push(`${expected.id}: registered path escapes isolated host root`);
      } else {
        try {
          if (!statSync(entry.path).isFile()) {
            payloadErrors.push(`${expected.id}: registered path is not a file`);
          } else {
            const registeredText = stripFrontmatter(readFileSync(entry.path, 'utf8'));
            if (normalizeText(registeredText) !== normalizeText(expected.content)) {
              payloadErrors.push(
                `${expected.id}: registered file content differs from packaged skill`,
              );
            }
          }
        } catch {
          payloadErrors.push(`${expected.id}: registered path is not readable`);
        }
      }
    }
    if (typeof entry.content !== 'string' || !normalizeText(entry.content)) {
      payloadErrors.push(`${expected.id}: empty content`);
    } else if (normalizeText(entry.content) !== normalizeText(expected.content)) {
      payloadErrors.push(`${expected.id}: content does not match frontmatter-stripped body`);
    }
  }
  if (payloadErrors.length) {
    checks['E01-REQ-02'] = { status: 'failed', detail: payloadErrors.join('; ') };
    errors.push(...payloadErrors);
  } else {
    checks['E01-REQ-02'] = {
      status: 'passed',
      detail: `validated ${expectedSkills.length} skill payloads`,
    };
  }
  return {
    checks,
    errors,
    registeredSkillIds: packagedIds,
    hostBuiltinSkillIds: builtinIds,
  };
}

function validateNegative({
  snapshot,
  expectedIds,
  pluginSpec,
  pluginRevision,
  diagnostics,
  materializeTimeoutMs,
}) {
  const entries = snapshot.skills ?? [];
  const { byId, problems, builtinIds, packagedIds } = indexEntries(entries);
  const missing = expectedIds.filter((id) => !byId.has(id));
  const extra = packagedIds.filter((id) => id !== BROKEN_SKILL_ID && !expectedIds.includes(id));
  const issues = [...problems];
  if (!snapshot.materialized) {
    issues.push(
      `negative phase plugins and skills were not materialized within ${materializeTimeoutMs}ms${
        snapshot.lastError ? `: ${snapshot.lastError}` : ''
      }`,
    );
  }
  issues.push(...validatePluginState(snapshot.plugin, pluginSpec, pluginRevision));
  if (missing.length) issues.push(`missing healthy skills: ${missing.join(', ')}`);
  if (byId.has(BROKEN_SKILL_ID)) {
    issues.push(`broken skill was registered: ${BROKEN_SKILL_ID}`);
  }
  if (extra.length) issues.push(`unexpected skills: ${extra.join(', ')}`);
  const badLine = String(diagnostics ?? '')
    .split(/\r?\n/)
    .find(
      (line) =>
        line.includes(`[bmad-gh] skipped skill ${BROKEN_SKILL_ID}:`) && /description/i.test(line),
    );
  if (!badLine) {
    issues.push(`diagnostics did not include ${BROKEN_SKILL_ID} and error reason`);
  }
  if (issues.length) {
    return {
      status: 'failed',
      detail: issues.join('; '),
      registeredSkillIds: packagedIds,
      hostBuiltinSkillIds: builtinIds,
      diagnostics: truncate(diagnostics),
    };
  }
  return {
    status: 'passed',
    detail: `isolated ${BROKEN_SKILL_ID} and registered ${expectedIds.length} remaining skills`,
    registeredSkillIds: packagedIds,
    hostBuiltinSkillIds: builtinIds,
    diagnostics: truncate(diagnostics),
  };
}

function collectDiagnostics(...parts) {
  return parts
    .flatMap((part) => {
      if (!part) return [];
      if (typeof part === 'string') return [part];
      if (Array.isArray(part)) return [collectDiagnostics(...part)];
      return [part.stderr, part.stdout];
    })
    .map((text) => String(text ?? '').trim())
    .filter(Boolean)
    .join('\n')
    .split('\n')
    .map((line) => sanitizeLogs(line))
    .join('\n');
}

function buildBlockedReport(reason, opencode) {
  const check = { status: 'blocked', detail: reason };
  return sanitizeReportValue({
    schemaVersion: 1,
    host: 'opencode-v2',
    status: 'blocked',
    blocked: true,
    blockedReason: reason,
    opencode: { binary: opencode.binary, version: opencode.version ?? '' },
    checks: {
      'E01-REQ-01': { ...check },
      'E01-REQ-02': { ...check },
      'E01-REQ-03': { ...check },
      'E01-REQ-06': { ...check },
    },
    positive: {},
    negative: {},
    errors: [reason],
  });
}

function buildFailedReport(reason, opencode) {
  const report = buildBlockedReport(reason, opencode);
  report.status = 'failed';
  report.blocked = false;
  report.blockedReason = '';
  for (const key of Object.keys(report.checks)) {
    report.checks[key] = { status: 'failed', detail: reason };
  }
  return sanitizeReportValue(report);
}

function copyWithoutGit(source, destination) {
  cpSync(source, destination, {
    recursive: true,
    filter: (filePath) => !filePath.split(/[\\/]/).includes('.git'),
  });
}

function copyRepoSnapshot(source, destination) {
  cpSync(source, destination, {
    recursive: true,
    filter: (filePath) =>
      !filePath.split(/[\\/]/).some((part) => ['.git', 'node_modules', 'coverage'].includes(part)),
  });
}

export async function runOpenCodeV2Regression(options = {}) {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const opencodeBin = options.opencodeBin ?? process.env.OPENCODE_BIN ?? 'opencode';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const materializeTimeoutMs = options.materializeTimeoutMs ?? DEFAULT_MATERIALIZE_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const keepTemp = options.keepTemp ?? false;
  const installOutcome = options.installOutcome ?? process.env.OPENCODE_INSTALL_OUTCOME ?? '';
  const workRoot = mkdtempSync(join(tmpdir(), 'bmad-gh-opencode-v2-'));
  activeWorkRoots.set(workRoot, keepTemp);

  try {
    if (installOutcome && installOutcome !== 'success') {
      return buildBlockedReport(
        `OpenCode v2 host installation failed (outcome: ${installOutcome})`,
        { binary: opencodeBin, version: '' },
      );
    }
    const versionHost = createIsolatedHost(join(workRoot, 'version'));
    const versionCheck = await checkOpenCodeVersion({ opencodeBin, host: versionHost, timeoutMs });
    if (versionCheck.status !== 'ok') {
      return buildBlockedReport(versionCheck.reason, {
        binary: opencodeBin,
        version: versionCheck.version?.version ?? '',
      });
    }

    const report = {
      schemaVersion: 1,
      host: 'opencode-v2',
      status: 'failed',
      blocked: false,
      blockedReason: '',
      opencode: { binary: opencodeBin, version: versionCheck.version.version },
      checks: {},
      positive: {},
      negative: {},
      errors: [],
    };

    let unpackedDir = null;
    let healthySkillIds = [];
    const positiveRoot = join(workRoot, 'positive');
    const positiveHost = createIsolatedHost(positiveRoot);
    let positiveServer = null;
    let positiveInstallResult = null;
    let positiveError = null;

    try {
      const sourceSnapshot = join(positiveRoot, 'source-snapshot');
      copyRepoSnapshot(repoRoot, sourceSnapshot);
      const tarball = await packPackage(
        sourceSnapshot,
        join(positiveRoot, 'pack'),
        positiveHost.env,
        timeoutMs,
      );
      unpackedDir = await unpackTarball(
        tarball,
        join(positiveRoot, 'unpacked'),
        positiveHost.env,
        timeoutMs,
      );
      const sourceSkillsDir = join(repoRoot, 'skills');
      healthySkillIds = discoverSkillIds(sourceSkillsDir);
      if (!healthySkillIds.length) {
        throw new GateError('no_skills', `no SKILL.md files found in ${sourceSkillsDir}`);
      }
      const packagedSkillIds = discoverSkillIds(join(unpackedDir, 'skills'));
      const missingFromPackage = healthySkillIds.filter((id) => !packagedSkillIds.includes(id));
      const extraInPackage = packagedSkillIds.filter((id) => !healthySkillIds.includes(id));
      if (missingFromPackage.length || extraInPackage.length) {
        const drift = [];
        if (missingFromPackage.length) {
          drift.push(`packaged artifact is missing skills: ${missingFromPackage.join(', ')}`);
        }
        if (extraInPackage.length) {
          drift.push(`packaged artifact has unexpected skills: ${extraInPackage.join(', ')}`);
        }
        throw new GateError('pack_drift', drift.join('; '));
      }
      const expectedSkills = healthySkillIds.map((id) => {
        const parsed = parseSkill(join(sourceSkillsDir, id, 'SKILL.md'), id);
        return { id, description: parsed.description, content: parsed.content };
      });
      const gitPackage = await createGitPackage(unpackedDir, positiveHost.env, timeoutMs);
      positiveInstallResult = await installPlugin({
        opencodeBin,
        host: positiveHost,
        spec: gitPackage.spec,
        timeoutMs,
      });
      positiveServer = await startOpenCodeServer({ opencodeBin, host: positiveHost, timeoutMs });
      const api = await inspectOpenApi(positiveServer);
      const session = await createSession(positiveServer);
      const snapshot = await waitForHostMaterialization({
        server: positiveServer,
        pluginSpec: gitPackage.spec,
        timeoutMs: materializeTimeoutMs,
        pollIntervalMs,
      });
      await positiveServer.stop();
      const diagnostics = collectDiagnostics(positiveInstallResult, positiveServer.getLogs());
      const validation = validatePositive({
        snapshot,
        expectedSkills,
        pluginSpec: gitPackage.spec,
        pluginRevision: gitPackage.revision,
        hostRoot: positiveHost.root,
        diagnostics,
        materializeTimeoutMs,
      });
      report.checks['E01-REQ-01'] = validation.checks['E01-REQ-01'];
      report.checks['E01-REQ-02'] = validation.checks['E01-REQ-02'];
      report.errors.push(...validation.errors);
      report.positive = {
        sourceSkillIds: healthySkillIds,
        packagedSkillIds,
        expectedSkillIds: healthySkillIds,
        registeredSkillIds: validation.registeredSkillIds,
        hostBuiltinSkillIds: validation.hostBuiltinSkillIds,
        install: { spec: gitPackage.spec, revision: gitPackage.revision },
        isolation: {
          root: positiveHost.root,
          home: positiveHost.home,
          config: positiveHost.config,
          data: positiveHost.data,
          cache: positiveHost.cache,
          state: positiveHost.state,
          npm: positiveHost.npm,
        },
        plugin: snapshot.plugin,
        api: {
          ...api,
          sessionID: session.id,
          sessionMaterialized: snapshot.materialized,
        },
        checks: validation.checks,
        diagnostics: truncate(diagnostics),
      };
    } catch (error) {
      positiveError = error;
    } finally {
      if (positiveServer) await positiveServer.stop();
    }

    if (positiveError) {
      const diagnostics = collectDiagnostics(positiveInstallResult, positiveServer?.getLogs());
      if (positiveError instanceof GateError && positiveError.code === 'host_unavailable') {
        const detail = diagnostics
          ? `${positiveError.message}\n${truncate(diagnostics, 1200)}`
          : positiveError.message;
        return buildBlockedReport(detail, {
          binary: opencodeBin,
          version: versionCheck.version.version,
        });
      }
      const detail = errorMessage(positiveError);
      report.checks['E01-REQ-01'] = { status: 'failed', detail };
      report.checks['E01-REQ-02'] = { status: 'failed', detail };
      report.errors.push(detail);
      report.positive = {
        expectedSkillIds: healthySkillIds,
        registeredSkillIds: [],
        error: detail,
      };
    }

    const negativeRoot = join(workRoot, 'negative');
    const negativeHost = createIsolatedHost(negativeRoot);
    let negativeServer = null;
    let negativeInstallResult = null;
    let negativeError = null;
    let negativeSnapshot = null;
    let negativeGit = null;
    let negativeDiagnostics = '';

    try {
      if (!unpackedDir) {
        throw new GateError('unpack_missing', 'positive package was not unpacked');
      }
      const negativeSource = join(negativeRoot, 'source');
      copyWithoutGit(unpackedDir, negativeSource);
      const brokenDir = join(negativeSource, 'skills', BROKEN_SKILL_ID);
      mkdirSync(brokenDir, { recursive: true });
      writeFileSync(join(brokenDir, 'SKILL.md'), BROKEN_SKILL);

      negativeGit = await createGitPackage(negativeSource, negativeHost.env, timeoutMs);
      negativeInstallResult = await installPlugin({
        opencodeBin,
        host: negativeHost,
        spec: negativeGit.spec,
        timeoutMs,
      });
      negativeServer = await startOpenCodeServer({
        opencodeBin,
        host: negativeHost,
        timeoutMs,
      });
      await inspectOpenApi(negativeServer);
      const session = await createSession(negativeServer);
      negativeSnapshot = await waitForHostMaterialization({
        server: negativeServer,
        pluginSpec: negativeGit.spec,
        timeoutMs: materializeTimeoutMs,
        pollIntervalMs,
      });
      await negativeServer.stop();
      negativeDiagnostics = collectDiagnostics(negativeInstallResult, negativeServer.getLogs());
      const validation = validateNegative({
        snapshot: negativeSnapshot,
        expectedIds: healthySkillIds,
        pluginSpec: negativeGit.spec,
        pluginRevision: negativeGit.revision,
        diagnostics: negativeDiagnostics,
        materializeTimeoutMs,
      });
      report.checks['E01-REQ-03'] = { status: validation.status, detail: validation.detail };
      if (validation.status !== 'passed') report.errors.push(validation.detail);
      report.negative = {
        injectedSkillId: BROKEN_SKILL_ID,
        registeredSkillIds: validation.registeredSkillIds,
        hostBuiltinSkillIds: validation.hostBuiltinSkillIds,
        diagnostics: validation.diagnostics,
        install: negativeGit ? { spec: negativeGit.spec, revision: negativeGit.revision } : null,
        isolation: {
          root: negativeHost.root,
          home: negativeHost.home,
          config: negativeHost.config,
          data: negativeHost.data,
          cache: negativeHost.cache,
          state: negativeHost.state,
          npm: negativeHost.npm,
        },
        plugin: negativeSnapshot.plugin,
        api: {
          sessionID: session.id,
          sessionMaterialized: negativeSnapshot.materialized,
        },
      };
    } catch (error) {
      negativeError = error;
    } finally {
      if (negativeServer) await negativeServer.stop();
    }

    if (negativeError) {
      const detail = errorMessage(negativeError);
      if (negativeError instanceof GateError && negativeError.code === 'host_unavailable') {
        report.checks['E01-REQ-03'] = { status: 'blocked', detail };
        report.errors.push(detail);
        report.negative = {
          injectedSkillId: BROKEN_SKILL_ID,
          blocked: detail,
        };
      } else {
        report.checks['E01-REQ-03'] = { status: 'failed', detail };
        report.errors.push(detail);
        report.negative = {
          injectedSkillId: BROKEN_SKILL_ID,
          error: detail,
        };
      }
    }

    const required = ['E01-REQ-01', 'E01-REQ-02', 'E01-REQ-03'];
    const failed = required.filter((key) => report.checks[key]?.status === 'failed');
    const blockedChecks = required.filter((key) => report.checks[key]?.status === 'blocked');
    report.errors = [...new Set(report.errors)];
    if (failed.length > 0) {
      report.status = 'failed';
      report.checks['E01-REQ-06'] = {
        status: 'failed',
        detail: `failed checks: ${failed.join(', ')}`,
      };
    } else if (blockedChecks.length > 0) {
      report.status = 'blocked';
      report.blocked = true;
      report.blockedReason =
        blockedChecks
          .map((key) => report.checks[key]?.detail)
          .filter(Boolean)
          .join('; ') || `blocked checks: ${blockedChecks.join(', ')}`;
      report.checks['E01-REQ-06'] = { status: 'blocked', detail: report.blockedReason };
    } else {
      report.status = 'passed';
      report.checks['E01-REQ-06'] = {
        status: 'passed',
        detail: 'OpenCode v2 host regression gate passed',
      };
    }
    return sanitizeReportValue(report);
  } finally {
    activeWorkRoots.delete(workRoot);
    if (!keepTemp) rmSync(workRoot, { recursive: true, force: true });
  }
}

function summaryValue(text) {
  return truncate(sanitizeSingleLine(text), 500);
}

function writeSummary(report, env) {
  const summaryPath = env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const hostLabel = report.opencode?.version || report.opencode?.binary || 'unavailable';
  const lines = [
    '## OpenCode v2 宿主回归',
    '',
    `- 状态：\`${report.status}\``,
    `- 宿主：\`${report.host}\` (${summaryValue(hostLabel)})`,
  ];
  for (const key of ['E01-REQ-01', 'E01-REQ-02', 'E01-REQ-03', 'E01-REQ-06']) {
    if (report.checks?.[key]) lines.push(`- ${key}：\`${report.checks[key].status}\``);
  }
  if (report.blockedReason) lines.push(`- 环境阻断：${summaryValue(report.blockedReason)}`);
  if (report.errors?.length) {
    lines.push('', '### 诊断');
    for (const error of report.errors.slice(0, 10)) {
      lines.push(`- ${summaryValue(error)}`);
    }
  }
  writeFileSync(summaryPath, `${lines.join('\n')}\n`, { flag: 'a' });
}

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (!value) throw new GateError('invalid_args', `${flag} requires a value`);
  return value;
}

function parseCliArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--keep-temp') options.keepTemp = true;
    else if (arg === '--opencode') options.opencodeBin = requireValue(argv, ++index, arg);
    else if (arg === '--report') options.reportPath = requireValue(argv, ++index, arg);
    else if (arg === '--timeout-ms') {
      const value = Number(requireValue(argv, ++index, arg));
      if (!Number.isInteger(value) || value <= 0) {
        throw new GateError('invalid_args', '--timeout-ms must be a positive integer');
      }
      options.timeoutMs = value;
    } else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new GateError('invalid_args', `unknown argument: ${arg}`);
  }
  return options;
}

export async function runCli(argv = process.argv.slice(2), env = process.env) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    const report = buildFailedReport(error.message, {
      binary: env.OPENCODE_BIN || 'opencode',
      version: '',
    });
    writeSummary(report, env);
    writeText(1, `${JSON.stringify(report, null, 2)}\n`);
    return 1;
  }
  if (options.help) {
    const usage = [
      'Usage: node scripts/opencode-v2-regression.mjs [options]',
      '',
      'Runs the real OpenCode v2 host regression in isolated HOME/XDG/npm directories.',
      'It packs the repository, installs the unpacked package through a committed git+file repository,',
      'creates a real OpenCode session, and validates /api/plugin and /api/skill.',
      '',
      'Options:',
      '  --opencode <bin>       OpenCode v2 executable (default: OPENCODE_BIN or opencode)',
      '  --report <path>        Write the JSON report to this path',
      '  --timeout-ms <ms>      Per-command timeout in milliseconds (default: 120000)',
      '  --keep-temp            Keep isolated work directories for debugging',
      '  --help, -h             Show this help',
      '',
      'Exit codes: 0 passed, 1 failed, 2 blocked',
    ];
    writeText(1, `${usage.join('\n')}\n`);
    return 0;
  }

  let report;
  try {
    report = await runOpenCodeV2Regression({
      repoRoot: DEFAULT_REPO_ROOT,
      opencodeBin: options.opencodeBin ?? env.OPENCODE_BIN ?? 'opencode',
      installOutcome: env.OPENCODE_INSTALL_OUTCOME ?? '',
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      keepTemp: options.keepTemp ?? false,
    });
  } catch (error) {
    report = buildFailedReport(errorMessage(error), {
      binary: options.opencodeBin ?? env.OPENCODE_BIN ?? 'opencode',
      version: '',
    });
  }
  report = sanitizeReportValue(report);
  if (options.reportPath) {
    const reportPath = resolve(options.reportPath);
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  writeSummary(report, env);
  writeText(1, `${JSON.stringify(report, null, 2)}\n`);
  if (report.status === 'passed') return 0;
  if (report.status === 'blocked') return 2;
  return 1;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (import.meta.url === invokedPath) {
  installSignalCleanup();
  process.exitCode = await runCli();
}
