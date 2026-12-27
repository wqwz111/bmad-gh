import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runHostCompatGate } from '../../scripts/host-compat-gate.mjs';

const SCRIPT = resolve(
  fileURLToPath(new URL('../../scripts/host-compat-gate.mjs', import.meta.url)),
);
const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const tempDirs = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'bmad-gh-host-compat-gate-'));
  tempDirs.push(dir);
  return dir;
}

function hostReport(host, status, checks = {}) {
  return {
    schemaVersion: 1,
    host,
    status,
    blocked: status === 'blocked',
    blockedReason: status === 'blocked' ? `${host} unavailable` : '',
    checks,
    errors: status === 'passed' ? [] : [`${host} ${status}`],
  };
}

function referenceReport(status = 'passed') {
  return hostReport('reference-adapter', status, {
    'E01-REQ-04': { status, detail: 'contract result' },
    'E01-REQ-05': { status, detail: 'boundary result' },
  });
}

function opencodeReport(status = 'passed') {
  return hostReport('opencode-v2', status, {
    'E01-REQ-01': { status, detail: 'discovery result' },
    'E01-REQ-02': { status, detail: 'payload result' },
    'E01-REQ-03': { status, detail: 'isolation result' },
    'E01-REQ-06': { status, detail: 'opencode gate result' },
  });
}

function runGateCliWithStubs({ reference, opencode, summaryPath, reportPath }) {
  const source = `
    import { runCli } from ${JSON.stringify(pathToFileURL(SCRIPT).href)};
    const reference = ${JSON.stringify(reference)};
    const opencode = ${JSON.stringify(opencode)};
    const code = await runCli(
      ['--report', ${JSON.stringify(reportPath)}],
      { GITHUB_STEP_SUMMARY: ${JSON.stringify(summaryPath)} },
      {
        referenceRunner: async () => reference,
        opencodeRunner: async () => opencode,
      },
    );
    process.exitCode = code;
  `;
  return spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    encoding: 'utf8',
    timeout: 10000,
  });
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe('host compatibility gate', () => {
  it('combines both host results into one passed report', async () => {
    const report = await runHostCompatGate({
      referenceRunner: async () => referenceReport('passed'),
      opencodeRunner: async () => opencodeReport('passed'),
    });
    expect(report).toMatchObject({
      schemaVersion: 1,
      gate: 'host-compat',
      status: 'passed',
      blocked: false,
      hostStatuses: {
        'reference-adapter': 'passed',
        'opencode-v2': 'passed',
      },
    });
    expect(report.hosts['reference-adapter']).toMatchObject({ status: 'passed' });
    expect(report.hosts['opencode-v2']).toMatchObject({ status: 'passed' });
    expect(report.checks['E01-REQ-04'].status).toBe('passed');
    expect(report.checks['E01-REQ-05'].status).toBe('passed');
    expect(report.checks['E01-REQ-06']).toEqual({
      status: 'passed',
      detail: 'host compatibility gate passed: reference-adapter=passed, opencode-v2=passed',
    });
    expect(report.errors).toEqual([]);
  });

  it('runs the real reference adapter contract through the default runner', async () => {
    const report = await runHostCompatGate({
      repoRoot: REPO_ROOT,
      opencodeRunner: async () => opencodeReport('passed'),
    });
    expect(report.hosts['reference-adapter']).toMatchObject({
      host: 'reference-adapter',
      status: 'passed',
    });
    expect(report.hosts['reference-adapter'].referenceAdapter?.id).toBe('reference-host');
    expect(report.hosts['reference-adapter'].registeredSkillIds?.length).toBeGreaterThan(0);
    expect(report.hostStatuses['reference-adapter']).toBe('passed');
    expect(report.checks['E01-REQ-04'].status).toBe('passed');
  }, 30000);

  it('fails when either host fails and lets failure take precedence over blocked', async () => {
    const failedReference = await runHostCompatGate({
      referenceRunner: async () => referenceReport('failed'),
      opencodeRunner: async () => opencodeReport('passed'),
    });
    expect(failedReference.status).toBe('failed');
    expect(failedReference.checks['E01-REQ-06'].status).toBe('failed');
    expect(failedReference.errors).toContain('reference-adapter: reference-adapter failed');

    const failedOpencode = await runHostCompatGate({
      referenceRunner: async () => referenceReport('passed'),
      opencodeRunner: async () => opencodeReport('failed'),
    });
    expect(failedOpencode.status).toBe('failed');

    const precedence = await runHostCompatGate({
      referenceRunner: async () => referenceReport('failed'),
      opencodeRunner: async () => opencodeReport('blocked'),
    });
    expect(precedence.status).toBe('failed');
    expect(precedence.blocked).toBe(false);
  });

  it('blocks when a host is unavailable and no host has failed', async () => {
    const report = await runHostCompatGate({
      referenceRunner: async () => referenceReport('passed'),
      opencodeRunner: async () => opencodeReport('blocked'),
    });
    expect(report).toMatchObject({
      status: 'blocked',
      blocked: true,
      blockedReason: 'opencode-v2: opencode-v2 unavailable',
      hostStatuses: {
        'reference-adapter': 'passed',
        'opencode-v2': 'blocked',
      },
    });
    expect(report.checks['E01-REQ-06'].status).toBe('blocked');
  });

  it('turns a throwing runner into a failed host result and keeps the other result', async () => {
    const report = await runHostCompatGate({
      referenceRunner: async () => {
        throw new Error('reference runner crashed');
      },
      opencodeRunner: async () => opencodeReport('passed'),
    });
    expect(report.status).toBe('failed');
    expect(report.hosts['reference-adapter']).toMatchObject({
      status: 'failed',
      errors: ['reference runner crashed'],
    });
    expect(report.hosts['opencode-v2']).toMatchObject({ status: 'passed' });
    expect(report.errors).toContain('reference-adapter: reference runner crashed');
  });

  it.each([
    ['passed', 'passed', 0],
    ['failed', 'passed', 1],
    ['passed', 'blocked', 2],
    ['failed', 'blocked', 1],
  ])(
    'writes one summary and exits nonzero for %s + %s',
    (referenceStatus, opencodeStatus, expectedExit) => {
      const root = tempDir();
      const summaryPath = join(root, 'summary.md');
      const reportPath = join(root, 'reports', 'host-compat.json');
      const result = runGateCliWithStubs({
        reference: referenceReport(referenceStatus),
        opencode: opencodeReport(opencodeStatus),
        summaryPath,
        reportPath,
      });

      expect(result.status, result.stderr).toBe(expectedExit);
      const report = JSON.parse(readFileSync(reportPath, 'utf8'));
      expect(report.hostStatuses).toEqual({
        'reference-adapter': referenceStatus,
        'opencode-v2': opencodeStatus,
      });
      const summary = readFileSync(summaryPath, 'utf8');
      expect(summary).toContain('## 宿主兼容门禁');
      expect(summary).toContain('reference-adapter');
      expect(summary).toContain('opencode-v2');
      expect(summary).toContain('E01-REQ-04');
      expect(summary).toContain('E01-REQ-05');
      expect(summary).toContain('E01-REQ-06');
    },
    15000,
  );
});
