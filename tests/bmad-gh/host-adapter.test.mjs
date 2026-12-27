import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  discoverSkillIds,
  loadSkills,
  parseSkill,
  registerSkills,
  toSkillRegistration,
} from '../../host-adapter-contract.mjs';
import { runReferenceHostAdapterContract } from '../../scripts/host-adapter-contract.mjs';
import { createReferenceHostAdapter } from '../fixtures/reference-host-adapter.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SKILLS_ROOT = join(REPO_ROOT, 'skills');
const EXPECTED_SKILLS = discoverSkillIds(SKILLS_ROOT);
const tempDirs = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'bmad-gh-host-adapter-'));
  tempDirs.push(dir);
  return dir;
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true })
    .map((rel) => join(dir, rel))
    .filter((path) => statSync(path).isFile())
    .map((path) => relative(dir, path).split(/[\\/]/).join('/'))
    .sort();
}

function writeSkill(root, id, body) {
  const dir = join(root, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), body);
}

function skillSource(id, description = `Use when testing ${id}`) {
  return `---\nname: ${id}\ndescription: ${description}\n---\n\n# ${id}\n\nBody for ${id}.\n`;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe('host adapter contract', () => {
  it('discovers and parses every real skill through the shared contract', () => {
    expect(EXPECTED_SKILLS).toContain('bmad-gh-autopilot');
    expect(EXPECTED_SKILLS).toContain('bmod-bmad-gh');
    const loaded = loadSkills(SKILLS_ROOT);
    expect(loaded.map(({ id }) => id)).toEqual(EXPECTED_SKILLS);
    for (const skill of loaded) {
      expect(skill.path).toBe(join(SKILLS_ROOT, skill.id, 'SKILL.md'));
      expect(skill.description.length).toBeGreaterThan(0);
      expect(skill.content).not.toMatch(/^---/);
      expect(skill.content).toBe(parseSkill(skill.path, skill.id).content);
    }
  });

  it('registers every real skill through the reference adapter without copying files', async () => {
    const before = filesUnder(SKILLS_ROOT);
    const entries = [];
    const onError = vi.fn();
    const adapter = createReferenceHostAdapter({ skillsRoot: SKILLS_ROOT, onError });
    const result = await adapter.setup({
      add(entry) {
        entries.push(entry);
      },
    });

    expect(adapter.id).toBe('reference-host');
    expect(entries.map(({ id }) => id)).toEqual(EXPECTED_SKILLS);
    expect(result.registered.map(({ id }) => id)).toEqual(EXPECTED_SKILLS);
    expect(result.skipped).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
    for (const entry of entries) {
      expect(entry.path).toBe(join(SKILLS_ROOT, entry.id, 'SKILL.md'));
      expect(entry.description.length).toBeGreaterThan(0);
      expect(entry.content).not.toMatch(/^---/);
    }
    expect(filesUnder(SKILLS_ROOT)).toEqual(before);
  });

  it('applies registration transforms and isolates malformed or host-rejected entries', async () => {
    const root = tempDir();
    writeSkill(root, 'alpha', skillSource('alpha'));
    writeSkill(root, 'beta', skillSource('beta'));
    writeSkill(root, 'broken', '---\nname: broken\n---\n\nNo description.\n');

    const transformed = [];
    const transformResult = registerSkills({
      skillsRoot: root,
      transform: (skill) => ({ ...toSkillRegistration(skill), hostSpecific: true }),
      register: (entry) => transformed.push(entry),
      onError: () => {},
    });
    expect(transformResult.registered.map(({ id }) => id)).toEqual(['alpha', 'beta']);
    expect(transformResult.skipped).toEqual([
      { id: 'broken', reason: 'Missing description in broken/SKILL.md' },
    ]);
    expect(transformed.every((entry) => entry.hostSpecific)).toBe(true);

    const registered = [];
    const skipped = [];
    const adapter = createReferenceHostAdapter({
      skillsRoot: root,
      onError: (id, reason) => skipped.push({ id, reason }),
    });
    const isolated = await adapter.setup({
      add(entry) {
        if (entry.id === 'beta') throw new Error('host rejected entry');
        registered.push(entry);
      },
    });
    expect(registered.map(({ id }) => id)).toEqual(['alpha']);
    expect(isolated.registered.map(({ id }) => id)).toEqual(['alpha']);
    expect(new Map(skipped.map(({ id, reason }) => [id, reason]))).toEqual(
      new Map([
        ['beta', 'host rejected entry'],
        ['broken', 'Missing description in broken/SKILL.md'],
      ]),
    );
  });

  it('runs the reference adapter inside an isolated npm package and verifies boundaries', async () => {
    const report = await runReferenceHostAdapterContract({ repoRoot: REPO_ROOT });
    expect(report).toMatchObject({
      schemaVersion: 1,
      host: 'reference-adapter',
      status: 'passed',
      checks: {
        'E01-REQ-04': { status: 'passed' },
        'E01-REQ-05': { status: 'passed' },
      },
      referenceAdapter: {
        id: 'reference-host',
        fixture: 'tests/fixtures/reference-host-adapter.mjs',
        packaged: false,
      },
      isolation: { filesStable: true, failureFilesStable: true },
    });
    expect(report.registeredSkillIds).toEqual(EXPECTED_SKILLS);
    expect(report.packagedSkillIds).toEqual(EXPECTED_SKILLS);
    expect(report.isolation.failureRegisteredSkillIds).toEqual(
      EXPECTED_SKILLS.filter((id) => id !== 'bmod-bmad-gh'),
    );
    expect(report.isolation.failureSkipped.map(({ id }) => id).sort()).toEqual([
      'a-broken-reference-smoke',
      'bmod-bmad-gh',
    ]);
    expect(report.isolation.failureSkipped.find(({ id }) => id === 'bmod-bmad-gh')?.reason).toBe(
      'host rejected entry',
    );
    expect(
      report.isolation.failureSkipped.find(({ id }) => id === 'a-broken-reference-smoke')?.reason,
    ).toContain('Missing description');
  }, 30000);

  it('rejects malformed frontmatter without losing the skill id', () => {
    const root = tempDir();
    writeSkill(root, 'no-frontmatter', '# No frontmatter\n');
    writeSkill(
      root,
      'unterminated',
      "---\nname: unterminated\ndescription: 'open\n---\n\n# Body\n",
    );
    const skipped = [];
    const result = registerSkills({
      skillsRoot: root,
      register: () => {},
      onError: (id, reason) => skipped.push({ id, reason }),
    });
    expect(result.registered).toEqual([]);
    expect(skipped).toEqual([
      { id: 'no-frontmatter', reason: 'Invalid frontmatter in no-frontmatter/SKILL.md' },
      {
        id: 'unterminated',
        reason: 'unterminated YAML single-quoted scalar',
      },
    ]);
  });
});
