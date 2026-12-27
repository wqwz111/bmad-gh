#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  discoverSkillIds,
  HOST_ADAPTER_CONTRACT_VERSION,
  parseSkill,
} from '../host-adapter-contract.mjs';

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REFERENCE_ADAPTER_RELATIVE = 'tests/fixtures/reference-host-adapter.mjs';
const BROKEN_SKILL_ID = 'a-broken-reference-smoke';
const DEFAULT_TIMEOUT_MS = 120000;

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

function redactSensitive(text) {
  return String(text ?? '')
    .replace(/server password \S+/g, 'server password [redacted]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted-token]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-token]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]');
}

function sanitizeText(text) {
  return Array.from(redactSensitive(String(text ?? '')), (char) => {
    const code = char.codePointAt(0);
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? '?' : char;
  }).join('');
}

function errorMessage(error) {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  return sanitizeText(raw).trim().replace(/\s+/g, ' ') || 'unknown error';
}

function listFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const target = join(dir, entry.name);
      if (entry.isDirectory()) walk(target);
      else if (entry.isFile()) files.push(relative(root, target).split(/[\\/]/).join('/'));
    }
  };
  if (existsSync(root)) walk(root);
  return files.sort();
}

function fileFingerprints(root) {
  const fingerprints = new Map();
  for (const file of listFiles(root)) {
    const content = readFileSync(join(root, file));
    fingerprints.set(file, createHash('sha256').update(content).digest('hex'));
  }
  return fingerprints;
}

function sameFingerprints(left, right) {
  if (left.size !== right.size) return false;
  for (const [file, hash] of left) {
    if (right.get(file) !== hash) return false;
  }
  return true;
}

function createIsolatedEnv(root) {
  const home = join(root, 'home');
  const cache = join(root, 'cache');
  const temp = join(root, 'tmp');
  const npm = join(cache, 'npm');
  for (const dir of [home, cache, temp, npm, join(home, '.npm')]) {
    mkdirSync(dir, { recursive: true });
  }
  return {
    PATH: process.env.PATH ?? '',
    LANG: process.env.LANG ?? 'C.UTF-8',
    LC_ALL: process.env.LC_ALL ?? 'C.UTF-8',
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    HOME: home,
    XDG_CACHE_HOME: cache,
    NPM_CONFIG_CACHE: npm,
    npm_config_cache: npm,
    npm_config_logs_dir: join(cache, 'npm-logs'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    NO_COLOR: '1',
    CI: '1',
  };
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
      resolveCommand({ status: null, signal: null, stdout: '', stderr: '', error });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let leaderClosed = false;
    let closeStatus = null;
    let closeSignal = null;
    let hardTimer = null;
    const finish = (status, signal, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(hardTimer);
      let finalError = error;
      if (timedOut) {
        finalError = new Error(`command timed out after ${timeoutMs}ms`);
        finalError.code = 'ETIMEDOUT';
      }
      resolveCommand({ status, signal, stdout, stderr, error: finalError });
    };
    child.stdout.on('data', (chunk) => {
      stdout = `${stdout}${chunk}`.slice(-512 * 1024);
    });
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-512 * 1024);
    });
    child.once('error', (error) => finish(null, null, error));
    child.once('close', (code, signal) => {
      leaderClosed = true;
      closeStatus = code ?? null;
      closeSignal = signal ?? null;
      if (!timedOut) {
        finish(code, signal, null);
      } else if (!isProcessGroupAlive(child.pid)) {
        finish(closeStatus, closeSignal, null);
      }
    });
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === 'win32') {
        child.kill('SIGKILL');
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      }
      hardTimer = setTimeout(() => {
        if (!leaderClosed) {
          finish(null, 'SIGKILL', null);
        } else if (!isProcessGroupAlive(child.pid)) {
          finish(closeStatus, closeSignal, null);
        }
      }, 1000);
    }, timeoutMs);
  });
}

function commandFailure(result) {
  if (!result) return 'command did not run';
  if (result.error) return errorMessage(result.error);
  const stderr = sanitizeText(result.stderr).trim();
  if (stderr) return stderr;
  const stdout = sanitizeText(result.stdout).trim();
  if (stdout) return stdout;
  return `exit status ${result.status}${result.signal ? ` (${result.signal})` : ''}`;
}

function copyRepoSnapshot(source, destination) {
  cpSync(source, destination, {
    recursive: true,
    filter: (filePath) =>
      !filePath.split(/[\\/]/).some((part) => ['.git', 'node_modules', 'coverage'].includes(part)),
  });
}

async function packPackage(sourceDir, destination, env, timeoutMs) {
  mkdirSync(destination, { recursive: true });
  const result = await runCommand('npm', ['pack', '--json', '--pack-destination', destination], {
    cwd: sourceDir,
    env,
    timeoutMs,
  });
  if (result.status !== 0 || result.error) {
    throw new Error(`npm pack failed: ${commandFailure(result)}`);
  }
  const tarballs = readdirSync(destination)
    .filter((entry) => entry.endsWith('.tgz'))
    .map((entry) => join(destination, entry))
    .filter((file) => statSync(file).isFile());
  if (tarballs.length !== 1) {
    throw new Error(`npm pack produced ${tarballs.length} tarballs instead of 1`);
  }
  return tarballs[0];
}

async function unpackTarball(tarball, destination, env, timeoutMs) {
  mkdirSync(destination, { recursive: true });
  const result = await runCommand('tar', ['-xzf', tarball, '-C', destination], {
    cwd: destination,
    env,
    timeoutMs,
  });
  if (result.status !== 0 || result.error) {
    throw new Error(`tar failed: ${commandFailure(result)}`);
  }
  const packageDir = join(destination, 'package');
  if (!existsSync(join(packageDir, 'package.json'))) {
    throw new Error('packed tarball did not contain a package directory');
  }
  return packageDir;
}

function failedReport(reason) {
  const detail = errorMessage(reason);
  return {
    schemaVersion: HOST_ADAPTER_CONTRACT_VERSION,
    host: 'reference-adapter',
    status: 'failed',
    checks: {
      'E01-REQ-04': { status: 'failed', detail },
      'E01-REQ-05': { status: 'failed', detail },
    },
    errors: [detail],
  };
}

export async function runReferenceHostAdapterContract({
  repoRoot = DEFAULT_REPO_ROOT,
  keepTemp = false,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const workRoot = mkdtempSync(join(tmpdir(), 'bmad-gh-reference-adapter-'));
  try {
    const sourceSnapshot = join(workRoot, 'source');
    copyRepoSnapshot(repoRoot, sourceSnapshot);
    const env = createIsolatedEnv(workRoot);
    const packDir = join(workRoot, 'pack');
    const tarball = await packPackage(sourceSnapshot, packDir, env, timeoutMs);
    const packageDir = await unpackTarball(tarball, join(workRoot, 'unpacked'), env, timeoutMs);

    const expectedSkillIds = discoverSkillIds(join(repoRoot, 'skills'));
    const expectedSkillFiles = expectedSkillIds.map((id) => `skills/${id}/SKILL.md`).sort();
    const packagedFiles = listFiles(packageDir);
    const packagedSkillIds = discoverSkillIds(join(packageDir, 'skills'));
    const errors = [];
    const packageChecks = [];
    const contractChecks = [];

    if (!packagedFiles.includes('host-adapter-contract.mjs')) {
      packageChecks.push('host-adapter-contract.mjs is missing from the npm package');
    }
    if (packagedFiles.some((file) => file.startsWith('tests/'))) {
      packageChecks.push('tests/ must not be published in the npm package');
    }
    if (packagedFiles.some((file) => file.includes('reference-host-adapter'))) {
      packageChecks.push('reference host adapter must not be published in the npm package');
    }

    const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    const includesTestOnlyPath = (entry) => {
      const normalized = String(entry ?? '')
        .replaceAll('\\', '/')
        .replace(/^\.\//, '');
      return (
        normalized === 'tests' ||
        normalized.startsWith('tests/') ||
        normalized.includes('reference-host-adapter')
      );
    };
    if (packageJson.files?.some((entry) => includesTestOnlyPath(entry))) {
      packageChecks.push('package.json files must not include the test-only reference adapter');
    }
    if (!packageJson.files?.includes('host-adapter-contract.mjs')) {
      packageChecks.push('package.json files must include host-adapter-contract.mjs');
    }

    const codexPlugin = JSON.parse(
      readFileSync(join(packageDir, '.codex-plugin/plugin.json'), 'utf8'),
    );
    const marketplace = JSON.parse(
      readFileSync(join(packageDir, '.agents/plugins/marketplace.json'), 'utf8'),
    );
    if (codexPlugin.skills !== './skills/') {
      packageChecks.push('Codex skills manifest must remain ./skills/');
    }
    if (marketplace.plugins?.[0]?.name !== 'bmad-gh') {
      packageChecks.push('Codex marketplace entry must remain bmad-gh');
    }
    if (packageJson.main !== './.opencode/plugins/bmad-gh.js') {
      packageChecks.push('OpenCode package main must remain ./.opencode/plugins/bmad-gh.js');
    }
    if (
      JSON.stringify(packageJson.exports) !==
      JSON.stringify({ '.': './.opencode/plugins/bmad-gh.js' })
    ) {
      packageChecks.push('OpenCode package exports must remain the single plugin entry');
    }

    const packagedSkillFiles = packagedFiles.filter((file) => basename(file) === 'SKILL.md');
    if (JSON.stringify(packagedSkillFiles) !== JSON.stringify(expectedSkillFiles)) {
      packageChecks.push('packaged SKILL.md files must only live under skills/<id>/');
    }
    for (const id of expectedSkillIds) {
      const source = readFileSync(join(repoRoot, 'skills', id, 'SKILL.md'));
      const packaged = readFileSync(join(packageDir, 'skills', id, 'SKILL.md'));
      if (!source.equals(packaged)) {
        packageChecks.push(`packaged skill ${id} differs from the source SKILL.md`);
      }
    }

    const adapterPath = join(packageDir, REFERENCE_ADAPTER_RELATIVE);
    mkdirSync(dirname(adapterPath), { recursive: true });
    cpSync(join(repoRoot, REFERENCE_ADAPTER_RELATIVE), adapterPath);
    const beforeRegistration = fileFingerprints(packageDir);
    const adapterModule = await import(
      `${pathToFileURL(adapterPath).href}?run=${Date.now()}-${Math.random()}`
    );
    const registered = [];
    const adapter = adapterModule.createReferenceHostAdapter({
      skillsRoot: join(packageDir, 'skills'),
    });
    const result = await adapter.setup({
      add(entry) {
        registered.push(entry);
      },
    });

    const registeredIds = registered.map(({ id }) => id).sort();
    if (JSON.stringify(registeredIds) !== JSON.stringify(expectedSkillIds)) {
      contractChecks.push('reference adapter did not register the complete sorted skill set');
    }
    if (result.skipped.length !== 0) {
      contractChecks.push(`reference adapter skipped healthy skills: ${result.skipped.length}`);
    }
    for (const id of expectedSkillIds) {
      const entry = registered.find((candidate) => candidate.id === id);
      const expected = parseSkill(join(repoRoot, 'skills', id, 'SKILL.md'), id);
      if (!entry) continue;
      if (entry.name !== expected.name) contractChecks.push(`${id}: name mismatch`);
      if (entry.description !== expected.description)
        contractChecks.push(`${id}: description mismatch`);
      if (entry.content !== expected.content) contractChecks.push(`${id}: content mismatch`);
      if (entry.content.startsWith('---'))
        contractChecks.push(`${id}: frontmatter was not stripped`);
      if (entry.path !== join(packageDir, 'skills', id, 'SKILL.md')) {
        contractChecks.push(`${id}: registration path is not the packaged SKILL.md`);
      }
    }

    const afterRegistration = fileFingerprints(packageDir);
    const filesStable = sameFingerprints(beforeRegistration, afterRegistration);
    if (!filesStable) {
      contractChecks.push('reference adapter copied or modified files during registration');
    }

    const brokenPath = join(packageDir, 'skills', BROKEN_SKILL_ID, 'SKILL.md');
    mkdirSync(dirname(brokenPath), { recursive: true });
    writeFileSync(brokenPath, `---\nname: ${BROKEN_SKILL_ID}\n---\n\n# Broken\n`);
    const beforeFailure = fileFingerprints(packageDir);
    const rejectedId = expectedSkillIds.includes('bmod-bmad-gh')
      ? 'bmod-bmad-gh'
      : expectedSkillIds[expectedSkillIds.length - 1];
    const failureRegistered = [];
    const failureSkipped = [];
    const failureAdapter = adapterModule.createReferenceHostAdapter({
      skillsRoot: join(packageDir, 'skills'),
      onError: (id, reason) => failureSkipped.push({ id, reason }),
    });
    await failureAdapter.setup({
      add(entry) {
        if (entry.id === rejectedId) throw new Error('host rejected entry');
        failureRegistered.push(entry);
      },
    });
    const expectedFailureIds = expectedSkillIds.filter((id) => id !== rejectedId);
    if (
      JSON.stringify(failureRegistered.map(({ id }) => id).sort()) !==
      JSON.stringify(expectedFailureIds)
    ) {
      contractChecks.push('failure isolation did not register every remaining healthy skill');
    }
    const skippedById = new Map(failureSkipped.map(({ id, reason }) => [id, reason]));
    if (
      !skippedById.has(BROKEN_SKILL_ID) ||
      !/description/i.test(skippedById.get(BROKEN_SKILL_ID))
    ) {
      contractChecks.push('failure isolation did not report the malformed skill id and reason');
    }
    if (!skippedById.has(rejectedId) || !/rejected/i.test(skippedById.get(rejectedId))) {
      contractChecks.push('failure isolation did not report the host-rejected skill id and reason');
    }
    const newFilesAfterFailure = listFiles(packageDir).filter(
      (file) => !afterRegistration.has(file),
    );
    if (
      JSON.stringify(newFilesAfterFailure) !==
      JSON.stringify([`skills/${BROKEN_SKILL_ID}/SKILL.md`])
    ) {
      contractChecks.push('failure isolation modified files beyond the injected broken skill');
    }
    const failureFilesStable = sameFingerprints(beforeFailure, fileFingerprints(packageDir));
    if (!failureFilesStable) {
      contractChecks.push('failure isolation modified package files during registration');
    }

    errors.push(...packageChecks, ...contractChecks);
    const checks = {
      'E01-REQ-04': {
        status: contractChecks.length === 0 ? 'passed' : 'failed',
        detail:
          contractChecks.length === 0
            ? `registered ${expectedSkillIds.length}/${expectedSkillIds.length} skills and isolated 2 failures`
            : contractChecks.join('; '),
      },
      'E01-REQ-05': {
        status: packageChecks.length === 0 ? 'passed' : 'failed',
        detail:
          packageChecks.length === 0
            ? 'reference adapter is test-only; production host manifests and package files are unchanged'
            : packageChecks.join('; '),
      },
    };
    return {
      schemaVersion: HOST_ADAPTER_CONTRACT_VERSION,
      host: 'reference-adapter',
      status: errors.length === 0 ? 'passed' : 'failed',
      checks,
      registeredSkillIds: registeredIds,
      packagedSkillIds,
      referenceAdapter: {
        id: adapter.id,
        fixture: REFERENCE_ADAPTER_RELATIVE,
        packaged: false,
      },
      isolation: {
        filesStable,
        failureFilesStable,
        failureRegisteredSkillIds: failureRegistered.map(({ id }) => id).sort(),
        failureSkipped,
      },
      errors,
    };
  } catch (error) {
    return failedReport(error);
  } finally {
    if (!keepTemp) rmSync(workRoot, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--keep-temp') options.keepTemp = true;
    else if (arg === '--report') {
      const value = argv[++index];
      if (!value) throw new Error('--report requires a value');
      options.reportPath = value;
    } else if (arg === '--timeout-ms') {
      const value = Number(argv[++index]);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error('--timeout-ms must be a positive integer');
      }
      options.timeoutMs = value;
    } else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function writeSummary(report, env) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  const lines = ['## 参考宿主适配器契约', '', `- 状态：\`${report.status}\``];
  for (const key of ['E01-REQ-04', 'E01-REQ-05']) {
    if (report.checks?.[key]) lines.push(`- ${key}：\`${report.checks[key].status}\``);
  }
  if (report.errors?.length) {
    lines.push('', '### 诊断');
    for (const error of report.errors.slice(0, 10)) lines.push(`- ${sanitizeText(error)}`);
  }
  writeFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`, { flag: 'a' });
}

export async function runCli(argv = process.argv.slice(2), env = process.env) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    const report = failedReport(error);
    writeText(1, `${JSON.stringify(report, null, 2)}\n`);
    return 1;
  }
  if (options.help) {
    writeText(
      1,
      [
        'Usage: node scripts/host-adapter-contract.mjs [options]',
        '',
        'Packs the repository, runs the test-only reference host adapter in an isolated package,',
        'and verifies discovery, parsing, registration, failure isolation and package boundaries.',
        '',
        'Options:',
        '  --report <path>   Write the JSON report to this path',
        '  --timeout-ms <ms> Per-command timeout in milliseconds (default: 120000)',
        '  --keep-temp       Keep the isolated work directory for debugging',
        '  --help, -h        Show this help',
        '',
        'Exit codes: 0 passed, 1 failed',
        '',
      ].join('\n'),
    );
    return 0;
  }
  const report = await runReferenceHostAdapterContract({
    keepTemp: options.keepTemp ?? false,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
  if (options.reportPath) {
    const reportPath = resolve(options.reportPath);
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  writeSummary(report, env);
  writeText(1, `${JSON.stringify(report, null, 2)}\n`);
  return report.status === 'passed' ? 0 : 1;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (import.meta.url === invokedPath) {
  process.exitCode = await runCli();
}
