#!/usr/bin/env node
import { mkdirSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOST_ADAPTER_CONTRACT_VERSION } from '../host-adapter-contract.mjs';
import { runReferenceHostAdapterContract } from './host-adapter-contract.mjs';
import { runOpenCodeV2Regression } from './opencode-v2-regression.mjs';

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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

function hostStatus(report) {
  if (report?.status === 'passed') return 'passed';
  if (report?.status === 'blocked') return 'blocked';
  return 'failed';
}

function failedHostReport(host, error) {
  const detail = errorMessage(error);
  return {
    schemaVersion: HOST_ADAPTER_CONTRACT_VERSION,
    host,
    status: 'failed',
    checks: {},
    errors: [detail],
  };
}

function failedGateReport(reason) {
  const detail = errorMessage(reason);
  const reference = failedHostReport('reference-adapter', detail);
  const opencode = failedHostReport('opencode-v2', detail);
  return {
    schemaVersion: HOST_ADAPTER_CONTRACT_VERSION,
    gate: 'host-compat',
    status: 'failed',
    blocked: false,
    blockedReason: '',
    hosts: {
      'reference-adapter': reference,
      'opencode-v2': opencode,
    },
    checks: {
      'E01-REQ-04': { status: 'failed', detail },
      'E01-REQ-05': { status: 'failed', detail },
      'E01-REQ-06': { status: 'failed', detail },
    },
    errors: [detail],
  };
}

async function runHost(label, runner, options) {
  try {
    const report = await runner(options);
    if (!report || typeof report !== 'object') {
      return failedHostReport(label, new Error('host runner returned an invalid report'));
    }
    return report;
  } catch (error) {
    return failedHostReport(label, error);
  }
}

export async function runHostCompatGate({
  repoRoot = DEFAULT_REPO_ROOT,
  opencodeBin = process.env.OPENCODE_BIN ?? 'opencode',
  installOutcome = process.env.OPENCODE_INSTALL_OUTCOME ?? '',
  timeoutMs,
  keepTemp = false,
  referenceRunner = runReferenceHostAdapterContract,
  opencodeRunner = runOpenCodeV2Regression,
} = {}) {
  const referenceReport = await runHost('reference-adapter', referenceRunner, {
    repoRoot,
    keepTemp,
    timeoutMs,
  });
  const opencodeReport = await runHost('opencode-v2', opencodeRunner, {
    repoRoot,
    opencodeBin,
    installOutcome,
    timeoutMs,
    keepTemp,
  });

  const statuses = {
    'reference-adapter': hostStatus(referenceReport),
    'opencode-v2': hostStatus(opencodeReport),
  };
  const failedHosts = Object.entries(statuses)
    .filter(([, status]) => status === 'failed')
    .map(([host]) => host);
  const blockedHosts = Object.entries(statuses)
    .filter(([, status]) => status === 'blocked')
    .map(([host]) => host);
  const status = failedHosts.length > 0 ? 'failed' : blockedHosts.length > 0 ? 'blocked' : 'passed';
  const blocking = Object.entries(statuses)
    .filter(([, hostState]) => hostState !== 'passed')
    .map(([host, hostState]) => `${host}=${hostState}`);
  const check06 = {
    status,
    detail:
      status === 'passed'
        ? 'host compatibility gate passed: reference-adapter=passed, opencode-v2=passed'
        : `host compatibility gate ${status}: ${blocking.join(', ')}`,
  };

  const referenceChecks = referenceReport.checks ?? {};
  const opencodeErrors = (opencodeReport.errors ?? []).map(
    (error) => `opencode-v2: ${sanitizeText(error)}`,
  );
  const referenceErrors = (referenceReport.errors ?? []).map(
    (error) => `reference-adapter: ${sanitizeText(error)}`,
  );
  const blockedReason =
    status === 'blocked'
      ? Object.entries({
          'reference-adapter': referenceReport.blockedReason,
          'opencode-v2': opencodeReport.blockedReason,
        })
          .filter(([host]) => statuses[host] === 'blocked')
          .map(([host, reason]) => `${host}: ${sanitizeText(reason || 'blocked')}`)
          .join('; ')
      : '';

  return {
    schemaVersion: HOST_ADAPTER_CONTRACT_VERSION,
    gate: 'host-compat',
    status,
    blocked: status === 'blocked',
    blockedReason,
    hostStatuses: statuses,
    hosts: {
      'reference-adapter': referenceReport,
      'opencode-v2': opencodeReport,
    },
    checks: {
      'E01-REQ-04': referenceChecks['E01-REQ-04'] ?? {
        status: statuses['reference-adapter'],
        detail: 'reference adapter contract result unavailable',
      },
      'E01-REQ-05': referenceChecks['E01-REQ-05'] ?? {
        status: statuses['reference-adapter'],
        detail: 'reference adapter package boundary result unavailable',
      },
      'E01-REQ-06': check06,
    },
    errors: [...referenceErrors, ...opencodeErrors],
  };
}

function writeSummary(report, env) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  const lines = ['## 宿主兼容门禁', '', `- 状态：\`${report.status}\``];
  for (const [host, hostReport] of Object.entries(report.hosts ?? {})) {
    lines.push(`- ${host}：\`${report.hostStatuses?.[host] ?? hostStatus(hostReport)}\``);
    for (const [key, check] of Object.entries(hostReport.checks ?? {})) {
      if (key === 'E01-REQ-06') continue;
      lines.push(`  - ${key}：\`${check.status}\``);
    }
  }
  lines.push(`- E01-REQ-06：\`${report.checks?.['E01-REQ-06']?.status ?? report.status}\``);
  if (report.blockedReason) lines.push(`- 环境阻断：${sanitizeText(report.blockedReason)}`);
  if (report.errors?.length) {
    lines.push('', '### 诊断');
    for (const error of report.errors.slice(0, 10)) lines.push(`- ${sanitizeText(error)}`);
  }
  writeFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`, { flag: 'a' });
}

function parseCliArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--keep-temp') options.keepTemp = true;
    else if (arg === '--opencode') {
      const value = argv[++index];
      if (!value) throw new Error('--opencode requires a value');
      options.opencodeBin = value;
    } else if (arg === '--report') {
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

export async function runCli(argv = process.argv.slice(2), env = process.env, dependencies = {}) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    const report = failedGateReport(error);
    writeSummary(report, env);
    writeText(1, `${JSON.stringify(report, null, 2)}\n`);
    return 1;
  }
  if (options.help) {
    writeText(
      1,
      [
        'Usage: node scripts/host-compat-gate.mjs [options]',
        '',
        'Runs the isolated reference host adapter contract and the existing OpenCode v2 host',
        'regression, then writes both results into one fail-able gate report.',
        '',
        'Options:',
        '  --opencode <bin>  OpenCode v2 executable (default: OPENCODE_BIN or opencode)',
        '  --report <path>   Write the combined JSON report to this path',
        '  --timeout-ms <ms> Per-command timeout in milliseconds',
        '  --keep-temp       Keep isolated work directories for debugging',
        '  --help, -h        Show this help',
        '',
        'Exit codes: 0 passed, 1 failed, 2 blocked',
        '',
      ].join('\n'),
    );
    return 0;
  }

  const report = await runHostCompatGate({
    repoRoot: dependencies.repoRoot ?? DEFAULT_REPO_ROOT,
    opencodeBin: options.opencodeBin ?? env.OPENCODE_BIN ?? 'opencode',
    installOutcome: env.OPENCODE_INSTALL_OUTCOME ?? '',
    timeoutMs: options.timeoutMs,
    keepTemp: options.keepTemp ?? false,
    referenceRunner: dependencies.referenceRunner,
    opencodeRunner: dependencies.opencodeRunner,
  });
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
  process.exitCode = await runCli();
}
