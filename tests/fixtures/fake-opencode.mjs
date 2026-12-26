#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const cwd = process.cwd();
const statePath = join(cwd, '.fake-opencode-install.json');
const args = process.argv.slice(2);
const BROKEN_SKILL_ID = 'a-broken-opencode-smoke';
const probeCommands = new Set([
  'skill list --json',
  'skills --json',
  'debug skills --json',
  'debug skill --json',
]);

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

function fail(message, code = 1) {
  writeText(2, `${message}\n`);
  process.exit(code);
}

async function runProbe() {
  if (process.env.FAKE_OPENCODE_PROBE === 'unsupported') {
    fail(`unsupported probe: ${args.join(' ')}`);
  }
  if (!existsSync(statePath)) fail('no plugin installed');
  const { packageDir } = JSON.parse(readFileSync(statePath, 'utf8'));
  if (!existsSync(packageDir)) fail(`installed package not found: ${packageDir}`);
  const negativePhase = existsSync(join(packageDir, 'skills', BROKEN_SKILL_ID));

  try {
    const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    const entry = resolve(packageDir, packageJson.main || 'index.js');
    const module = await import(pathToFileURL(entry).href);
    const plugin = module.default;
    if (!plugin || typeof plugin.setup !== 'function') {
      fail('packaged plugin has no setup(ctx)');
    }

    const entries = [];
    const editor = {
      add(entry) {
        if (process.env.FAKE_OPENCODE_REJECT_SKILL === entry.id) {
          throw new Error('host rejected skill');
        }
        entries.push(entry);
      },
    };
    const capturedErrors = [];
    const originalError = console.error;
    console.error = (...parts) => {
      capturedErrors.push(parts.map((part) => String(part)).join(' '));
    };
    try {
      await plugin.setup({
        skill: {
          transform: async (callback) => {
            callback(editor);
          },
        },
      });
    } finally {
      console.error = originalError;
    }
    const suppressDiagnostics =
      negativePhase && process.env.FAKE_OPENCODE_NEGATIVE_NO_DIAGNOSTICS === '1';
    if (capturedErrors.length && !suppressDiagnostics) {
      writeText(2, `${capturedErrors.join('\n')}\n`);
    }

    const drop = process.env.FAKE_OPENCODE_DROP_SKILL;
    const corrupt = process.env.FAKE_OPENCODE_CORRUPT_SKILL;
    const wrongDescription = process.env.FAKE_OPENCODE_WRONG_DESCRIPTION_SKILL;
    const badPath = process.env.FAKE_OPENCODE_BAD_PATH_SKILL;
    const badPathKind = process.env.FAKE_OPENCODE_BAD_PATH_KIND || 'relative';
    const corruptContent = process.env.FAKE_OPENCODE_CORRUPT_CONTENT_SKILL;
    const emptyContent = process.env.FAKE_OPENCODE_EMPTY_CONTENT_SKILL;
    const skills = [];
    for (const entry of entries) {
      if (entry.id === drop) continue;
      let next = { ...entry };
      if (entry.id === badPath) {
        if (badPathKind === 'missing') {
          next.path = join(cwd, 'skills', entry.id, 'SKILL.md');
        } else if (badPathKind === 'wrong-suffix') {
          next.path = join(cwd, 'skills', `wrong-${entry.id}`, 'SKILL.md');
        } else {
          next.path = join('skills', entry.id, 'SKILL.md');
        }
      }
      if (entry.id === corruptContent) {
        next = { ...next, content: '---\nname: corrupt\n---\n' };
      } else if (entry.id === emptyContent) {
        next = { ...next, content: '' };
      }
      if (entry.id === corrupt) {
        next = {
          ...next,
          description: '',
          content: '---\nname: corrupt\n---\n',
        };
      } else if (entry.id === wrongDescription) {
        next = { ...next, description: 'Host altered description' };
      }
      skills.push(next);
    }
    if (negativePhase) {
      const negativeDrop = process.env.FAKE_OPENCODE_NEGATIVE_DROP_SKILL;
      if (negativeDrop) {
        for (let index = skills.length - 1; index >= 0; index--) {
          if (skills[index].id === negativeDrop) skills.splice(index, 1);
        }
      }
      if (process.env.FAKE_OPENCODE_NEGATIVE_REGISTER_BROKEN === '1') {
        skills.push({
          id: BROKEN_SKILL_ID,
          name: BROKEN_SKILL_ID,
          description: 'Broken skill should not register',
          path: join(packageDir, 'skills', BROKEN_SKILL_ID, 'SKILL.md'),
          content: '# Broken smoke skill\n',
        });
      }
      if (process.env.FAKE_OPENCODE_NEGATIVE_EXTRA_SKILL) {
        const id = process.env.FAKE_OPENCODE_NEGATIVE_EXTRA_SKILL;
        skills.push({
          id,
          name: id,
          description: 'Unexpected negative fake skill',
          path: join(packageDir, 'skills', id, 'SKILL.md'),
          content: `# ${id}\n`,
        });
      }
    }
    if (process.env.FAKE_OPENCODE_EXTRA_SKILL) {
      const id = process.env.FAKE_OPENCODE_EXTRA_SKILL;
      skills.push({
        id,
        name: id,
        description: 'Unexpected fake skill',
        path: join(cwd, 'skills', id, 'SKILL.md'),
        content: `# ${id}\n`,
      });
    }
    if (process.env.FAKE_OPENCODE_DUPLICATE_SKILL) {
      const duplicateId = process.env.FAKE_OPENCODE_DUPLICATE_SKILL;
      const source = skills.find((entry) => entry.id === duplicateId) ?? skills[0];
      if (source) skills.push({ ...source });
    }
    if (process.env.FAKE_OPENCODE_FILE_DRIFT_SKILL) {
      const driftTarget = join(
        packageDir,
        'skills',
        process.env.FAKE_OPENCODE_FILE_DRIFT_SKILL,
        'SKILL.md',
      );
      if (existsSync(driftTarget)) {
        writeFileSync(driftTarget, `${readFileSync(driftTarget, 'utf8')}\nDrifted file bytes.\n`);
      }
    }
    const noisyProbe = process.env.FAKE_OPENCODE_NOISY_PROBE;
    if (noisyProbe === '1') {
      writeText(1, `${JSON.stringify([{ level: 'debug' }, 'noise'])}\n`);
    } else if (noisyProbe === 'manifest-sized') {
      const noise = skills.map((entry, index) => ({
        id: entry.id,
        description: `Noise description ${index}`,
        path: `/noise/${index}/SKILL.md`,
        content: `Noise content ${index}`,
      }));
      writeText(1, `${JSON.stringify(noise)}\n`);
    }
    writeText(1, JSON.stringify({ skills }));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

function installTarball(tarball) {
  const extractRoot = join(cwd, '.fake-opencode-package');
  rmSync(extractRoot, { recursive: true, force: true });
  mkdirSync(extractRoot, { recursive: true });
  const unpack = spawnSync('tar', ['-xzf', tarball, '-C', extractRoot], {
    encoding: 'utf-8',
  });
  if (unpack.status !== 0) {
    fail(`tar failed: ${unpack.stderr || unpack.stdout}`);
  }
  const packageDir = join(extractRoot, 'package');
  if (!existsSync(join(packageDir, 'package.json'))) {
    fail(`installed tarball has no package.json: ${tarball}`);
  }
  return packageDir;
}

async function main() {
  if (args[0] === '--version' || args[0] === '-v') {
    writeText(1, `${process.env.FAKE_OPENCODE_VERSION || '2.0.0'}\n`);
    return;
  }

  if (args[0] === 'plugin' && args[1] === 'add') {
    const spec = args[2];
    if (process.env.FAKE_OPENCODE_FAIL_FILE_PREFIX === '1' && spec?.startsWith('file:')) {
      fail('fake host rejected file: spec');
    }
    if (process.env.FAKE_OPENCODE_FAIL_INSTALL === '1') {
      fail('fake install failed');
    }
    if (!spec) fail('missing plugin spec');
    const tarball = spec.startsWith('bmad-gh@file:')
      ? spec.slice('bmad-gh@file:'.length)
      : spec.startsWith('file:')
        ? spec.slice(5)
        : spec;
    const packageDir = installTarball(tarball);
    writeFileSync(statePath, JSON.stringify({ tarball, packageDir }));
    writeText(1, `installed ${tarball}\n`);
    return;
  }

  if (probeCommands.has(args.join(' '))) {
    await runProbe();
    return;
  }

  fail(`unsupported fake opencode command: ${args.join(' ')}`);
}

await main();
