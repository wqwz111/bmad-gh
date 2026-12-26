#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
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
import { dirname, isAbsolute, join, resolve } from 'node:path';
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
const DEFAULT_PROBE_CANDIDATES = [
  ['skill', 'list', '--json'],
  ['skills', '--json'],
  ['debug', 'skills', '--json'],
  ['debug', 'skill', '--json'],
];
const MAX_OUTPUT = 8000;

class GateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GateError';
    this.code = code;
  }
}

function truncate(text, limit = MAX_OUTPUT) {
  const value = String(text ?? '');
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n...[truncated ${value.length - limit} chars]`;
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
  return String(text ?? '').replaceAll('\r\n', '\n').trimEnd();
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

export function extractJsonValues(text) {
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

export function extractJson(text) {
  return extractJsonValues(text).at(-1);
}

export function normalizeManifest(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return null;
  for (const key of ['skills', 'entries', 'items']) {
    if (Array.isArray(value[key])) return value[key];
    if (value[key] && typeof value[key] === 'object') {
      const entries = Object.entries(value[key])
        .filter(([, entry]) => entry && typeof entry === 'object')
        .map(([id, entry]) => ({ id, ...entry }));
      if (entries.length) return entries;
    }
  }
  for (const key of ['data', 'result']) {
    if (value[key] && typeof value[key] === 'object') {
      const nested = normalizeManifest(value[key]);
      if (nested) return nested;
    }
  }
  return null;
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

export function parseProbeArgs(raw) {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new GateError('invalid_args', `invalid probe args JSON: ${message}`);
    }
    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
      throw new GateError('invalid_args', 'OPENCODE_V2_SKILLS_ARGS must be a JSON string array');
    }
    if (parsed.length === 0) {
      throw new GateError('invalid_args', 'OPENCODE_V2_SKILLS_ARGS must not be empty');
    }
    return [parsed];
  }
  const args = trimmed.split(/\s+/).filter(Boolean);
  if (args.length === 0) return null;
  return [args];
}

function runCommand(command, args, { cwd, env, timeoutMs = 120000 } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf-8',
    timeout: timeoutMs,
    maxBuffer: 24 * 1024 * 1024,
  });
  return {
    command,
    args,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  };
}

function commandFailure(result) {
  if (!result) return 'command did not run';
  const stderr = result.stderr.trim();
  if (stderr) return stderr;
  const stdout = result.stdout.trim();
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
  for (const dir of [
    project,
    home,
    config,
    data,
    cache,
    state,
    join(home, '.npm'),
    join(config, 'opencode'),
    join(cache, 'npm'),
  ]) {
    mkdirSync(dir, { recursive: true });
  }
  const env = {
    PATH: process.env.PATH ?? '',
    LANG: process.env.LANG ?? 'C.UTF-8',
    LC_ALL: process.env.LC_ALL ?? 'C.UTF-8',
    TMPDIR: root,
    TMP: root,
    TEMP: root,
    HOME: home,
    XDG_CONFIG_HOME: config,
    XDG_DATA_HOME: data,
    XDG_CACHE_HOME: cache,
    XDG_STATE_HOME: state,
    OPENCODE_CONFIG_DIR: join(config, 'opencode'),
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    NO_COLOR: '1',
    CI: '1',
    npm_config_cache: join(cache, 'npm'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
  for (const key of ['TERM', 'USER', 'LOGNAME', 'SHELL', 'SYSTEMROOT', 'COMSPEC']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { root, project, home, config, data, cache, env };
}

function packPackage(sourceDir, destination, env, timeoutMs) {
  mkdirSync(destination, { recursive: true });
  const result = runCommand('npm', ['pack', '--json', '--pack-destination', destination], {
    cwd: sourceDir,
    env,
    timeoutMs,
  });
  if (result.status !== 0) {
    throw new GateError('pack_failed', `npm pack failed: ${commandFailure(result)}`);
  }
  let filename;
  for (const parsed of extractJsonValues(result.stdout)) {
    const info = Array.isArray(parsed) ? parsed[0] : Object.values(parsed ?? {})[0];
    if (typeof info?.filename === 'string' && info.filename) {
      filename = info.filename;
      break;
    }
  }
  if (filename) {
    const reported = join(destination, filename);
    if (existsSync(reported)) return reported;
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

function unpackTarball(tarball, destination, env, timeoutMs) {
  mkdirSync(destination, { recursive: true });
  const result = runCommand('tar', ['-xzf', tarball, '-C', destination], {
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
  if (!packageDir) {
    throw new GateError('unpack_failed', 'packed tarball did not contain a package directory');
  }
  if (!statSync(packageDir).isDirectory()) {
    throw new GateError('unpack_failed', `packed tarball root is not a directory: ${packageDir}`);
  }
  return packageDir;
}

function checkOpenCodeVersion({ opencodeBin, host, timeoutMs }) {
  const result = runCommand(opencodeBin, ['--version'], {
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

function installPlugin({ opencodeBin, host, tarball, timeoutMs }) {
  const attempts = [
    ['plugin', 'add', `file:${tarball}`],
    ['plugin', 'add', tarball],
    ['plugin', 'add', `bmad-gh@file:${tarball}`],
  ];
  const results = [];
  for (const args of attempts) {
    const result = runCommand(opencodeBin, args, {
      cwd: host.project,
      env: host.env,
      timeoutMs,
    });
    results.push(result);
    if (result.status === 0) return { ok: true, result, results };
  }
  const last = results.at(-1);
  return {
    ok: false,
    result: last,
    results,
    detail: `opencode plugin add failed: ${commandFailure(last)}`,
  };
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  return raw.skill && typeof raw.skill === 'object' ? raw.skill : raw;
}

function manifestScore(entries, expectedIds) {
  const byId = new Map();
  for (const raw of entries) {
    const entry = normalizeEntry(raw);
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id.trim()) {
      continue;
    }
    if (!byId.has(entry.id)) byId.set(entry.id, entry);
  }
  let coverage = 0;
  let complete = 0;
  for (const id of expectedIds) {
    const entry = byId.get(id);
    if (!entry) continue;
    coverage += 1;
    if (
      typeof entry.description === 'string' &&
      entry.description.trim() !== '' &&
      typeof entry.path === 'string' &&
      entry.path.trim() !== '' &&
      typeof entry.content === 'string' &&
      entry.content.trim() !== ''
    ) {
      complete += 1;
    }
  }
  return coverage * 1000 + complete;
}

function selectManifest(values, expectedIds) {
  let selected = null;
  let bestScore = 0;
  for (const value of values) {
    const entries = normalizeManifest(value);
    if (!entries) continue;
    const score = manifestScore(entries, expectedIds);
    if (score > 0 && score >= bestScore) {
      selected = entries;
      bestScore = score;
    }
  }
  return selected;
}

function probeManifest({ opencodeBin, host, probeCandidates, expectedIds, timeoutMs }) {
  const failures = [];
  for (const args of probeCandidates) {
    const result = runCommand(opencodeBin, args, {
      cwd: host.project,
      env: host.env,
      timeoutMs,
    });
    if (result.error?.code === 'ENOENT') {
      return {
        blocked: true,
        reason: `OpenCode v2 executable not found: ${opencodeBin}`,
        failures,
      };
    }
    const values = [...extractJsonValues(result.stdout), ...extractJsonValues(result.stderr)];
    const entries = selectManifest(values, expectedIds);
    if (result.status === 0 && entries) {
      return { ok: true, args, result, entries, failures };
    }
    failures.push({
      args,
      status: result.status,
      stdout: truncate(result.stdout, 500),
      stderr: truncate(result.stderr, 500),
    });
  }
  return { ok: false, failures };
}

function joinOutputs(...values) {
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .flatMap((value) => [truncate(value?.stderr, 2000), truncate(value?.stdout, 2000)])
    .map((text) => String(text ?? '').trim())
    .filter(Boolean)
    .join('\n');
}

function findPluginErrorLines(output) {
  return String(output ?? '')
    .split(/\r?\n/)
    .filter((line) => /\[bmad-gh\][^\n]*(?:error|failed|skipped skill)/i.test(line));
}

function indexEntries(entries) {
  const byId = new Map();
  const problems = [];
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
  }
  return { byId, problems };
}

function validatePositive({ entries, expectedSkills, diagnostics }) {
  const checks = {};
  const errors = [];
  const { byId: entriesById, problems: entryProblems } = indexEntries(entries);
  const expectedIds = expectedSkills.map(({ id }) => id);
  const registeredIds = [...entriesById.keys()].sort();
  const missing = expectedIds.filter((id) => !entriesById.has(id));
  const extra = registeredIds.filter((id) => !expectedIds.includes(id));
  const pluginErrors = findPluginErrorLines(diagnostics);
  const discoveryProblems = [...entryProblems];
  if (missing.length) discoveryProblems.push(`missing skills: ${missing.join(', ')}`);
  if (extra.length) discoveryProblems.push(`unexpected skills: ${extra.join(', ')}`);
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
    const entry = entriesById.get(expected.id);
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
  return { checks, errors, registeredIds };
}

function validateNegative({ entries, expectedIds, diagnostics }) {
  const { byId, problems } = indexEntries(entries);
  const registeredIds = [...byId.keys()].sort();
  const missing = expectedIds.filter((id) => !byId.has(id));
  const isKnownId = (id) => id === BROKEN_SKILL_ID || expectedIds.includes(id);
  const extra = registeredIds.filter((id) => !isKnownId(id));
  const issues = [...problems];
  if (missing.length) issues.push(`missing healthy skills: ${missing.join(', ')}`);
  if (byId.has(BROKEN_SKILL_ID)) issues.push(`broken skill was registered: ${BROKEN_SKILL_ID}`);
  if (extra.length) issues.push(`unexpected skills: ${extra.join(', ')}`);
  const badLine = String(diagnostics ?? '')
    .split(/\r?\n/)
    .find(
      (line) =>
        line.includes(`[bmad-gh] skipped skill ${BROKEN_SKILL_ID}:`) &&
        /description/i.test(line),
    );
  if (!badLine) {
    issues.push(`diagnostics did not include ${BROKEN_SKILL_ID} and error reason`);
  }
  if (issues.length) {
    return {
      status: 'failed',
      detail: issues.join('; '),
      registeredIds,
      diagnostics: truncate(diagnostics),
    };
  }
  return {
    status: 'passed',
    detail: `isolated ${BROKEN_SKILL_ID} and registered ${expectedIds.length} remaining skills`,
    registeredIds,
    diagnostics: truncate(diagnostics),
  };
}

function buildBlockedReport(reason, opencode) {
  const check = { status: 'blocked', detail: reason };
  return {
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
  };
}

function buildFailedReport(reason, opencode) {
  const report = buildBlockedReport(reason, opencode);
  report.status = 'failed';
  report.blocked = false;
  report.blockedReason = '';
  for (const key of Object.keys(report.checks)) {
    report.checks[key] = { status: 'failed', detail: reason };
  }
  return report;
}

export function runOpenCodeV2Regression(options = {}) {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const opencodeBin = options.opencodeBin ?? process.env.OPENCODE_BIN ?? 'opencode';
  const probeCandidates =
    options.probeCandidates ??
    parseProbeArgs(process.env.OPENCODE_V2_SKILLS_ARGS) ??
    DEFAULT_PROBE_CANDIDATES;
  const timeoutMs = options.timeoutMs ?? 120000;
  const keepTemp = options.keepTemp ?? false;
  const workRoot = mkdtempSync(join(tmpdir(), 'bmad-gh-opencode-v2-'));

  try {
    const versionHost = createIsolatedHost(join(workRoot, 'version'));
    const versionCheck = checkOpenCodeVersion({ opencodeBin, host: versionHost, timeoutMs });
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
    try {
      const tarball = packPackage(
        repoRoot,
        join(positiveRoot, 'pack'),
        positiveHost.env,
        timeoutMs,
      );
      unpackedDir = unpackTarball(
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
      const install = installPlugin({ opencodeBin, host: positiveHost, tarball, timeoutMs });
      if (!install.ok) throw new GateError('install_failed', install.detail);
      const probe = probeManifest({
        opencodeBin,
        host: positiveHost,
        probeCandidates,
        expectedIds: healthySkillIds,
        timeoutMs,
      });
      if (probe.blocked) {
        return buildBlockedReport(probe.reason, {
          binary: opencodeBin,
          version: versionCheck.version.version,
        });
      }
      if (!probe.ok) {
        const detail = probe.failures
          .map((failure) => {
            const message = failure.stderr || failure.stdout || `exit ${failure.status}`;
            return `${failure.args.join(' ')} -> ${truncate(message, 300)}`;
          })
          .join(' | ');
        throw new GateError(
          'probe_failed',
          `could not read OpenCode v2 skill manifest: ${truncate(detail, 1000)}`,
        );
      }
      const diagnostics = joinOutputs(install.results, probe.result);
      const validation = validatePositive({
        entries: probe.entries,
        expectedSkills,
        diagnostics,
      });
      report.checks['E01-REQ-01'] = validation.checks['E01-REQ-01'];
      report.checks['E01-REQ-02'] = validation.checks['E01-REQ-02'];
      report.errors.push(...validation.errors);
      report.positive = {
        sourceSkillIds: healthySkillIds,
        packagedSkillIds,
        expectedSkillIds: healthySkillIds,
        registeredSkillIds: validation.registeredIds,
        checks: validation.checks,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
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
    try {
      if (!unpackedDir) {
        throw new GateError('unpack_missing', 'positive package was not unpacked');
      }
      const negativeSource = join(negativeRoot, 'source');
      cpSync(unpackedDir, negativeSource, { recursive: true });
      const brokenDir = join(negativeSource, 'skills', BROKEN_SKILL_ID);
      mkdirSync(brokenDir, { recursive: true });
      writeFileSync(join(brokenDir, 'SKILL.md'), BROKEN_SKILL);
      const negativeTarball = packPackage(
        negativeSource,
        join(negativeRoot, 'pack'),
        negativeHost.env,
        timeoutMs,
      );
      const install = installPlugin({
        opencodeBin,
        host: negativeHost,
        tarball: negativeTarball,
        timeoutMs,
      });
      if (!install.ok) throw new GateError('install_failed', install.detail);
      const probe = probeManifest({
        opencodeBin,
        host: negativeHost,
        probeCandidates,
        expectedIds: healthySkillIds,
        timeoutMs,
      });
      if (probe.blocked) {
        report.checks['E01-REQ-03'] = { status: 'blocked', detail: probe.reason };
        report.errors.push(probe.reason);
        report.negative = { injectedSkillId: BROKEN_SKILL_ID, blocked: probe.reason };
      } else {
        if (!probe.ok) {
          throw new GateError('probe_failed', 'could not read negative skill manifest');
        }
        const diagnostics = joinOutputs(install.results, probe.result);
        const validation = validateNegative({
          entries: probe.entries,
          expectedIds: healthySkillIds,
          diagnostics,
        });
        report.checks['E01-REQ-03'] = { status: validation.status, detail: validation.detail };
        if (validation.status !== 'passed') report.errors.push(validation.detail);
        report.negative = {
          injectedSkillId: BROKEN_SKILL_ID,
          registeredSkillIds: validation.registeredIds,
          diagnostics: validation.diagnostics,
        };
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      report.checks['E01-REQ-03'] = { status: 'failed', detail };
      report.errors.push(detail);
      report.negative = { injectedSkillId: BROKEN_SKILL_ID, error: detail };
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
        blockedChecks.map((key) => report.checks[key]?.detail).filter(Boolean).join('; ') ||
        `blocked checks: ${blockedChecks.join(', ')}`;
      report.checks['E01-REQ-06'] = { status: 'blocked', detail: report.blockedReason };
    } else {
      report.status = 'passed';
      report.checks['E01-REQ-06'] = {
        status: 'passed',
        detail: 'OpenCode v2 host regression gate passed',
      };
    }
    return report;
  } finally {
    if (!keepTemp) rmSync(workRoot, { recursive: true, force: true });
  }
}

function summaryValue(text) {
  return truncate(text, 500).replaceAll('\r', ' ').replaceAll('\n', ' ');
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
    else if (arg === '--probe-args') {
      options.probeCandidates = parseProbeArgs(requireValue(argv, ++index, arg));
    } else if (arg === '--report') {
      options.reportPath = requireValue(argv, ++index, arg);
    } else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new GateError('invalid_args', `unknown argument: ${arg}`);
  }
  return options;
}

export function runCli(argv = process.argv.slice(2), env = process.env) {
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
      'Options:',
      '  --opencode <bin>       OpenCode v2 executable (default: OPENCODE_BIN or opencode)',
      '  --probe-args <args>    Manifest probe arguments as JSON array or whitespace list',
      '  --report <path>        Write the JSON report to this path',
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
    report = runOpenCodeV2Regression({
      repoRoot: DEFAULT_REPO_ROOT,
      opencodeBin: options.opencodeBin ?? env.OPENCODE_BIN ?? 'opencode',
      probeCandidates:
        options.probeCandidates ??
        parseProbeArgs(env.OPENCODE_V2_SKILLS_ARGS) ??
        DEFAULT_PROBE_CANDIDATES,
      timeoutMs: options.timeoutMs ?? 120000,
      keepTemp: options.keepTemp ?? false,
    });
  } catch (error) {
    report = buildFailedReport(error.message, {
      binary: options.opencodeBin ?? env.OPENCODE_BIN ?? 'opencode',
      version: '',
    });
  }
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
  process.exitCode = runCli();
}
