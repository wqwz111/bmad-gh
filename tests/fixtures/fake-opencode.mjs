#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cwd = process.cwd();
const statePath = join(cwd, '.fake-opencode-install.json');
const args = process.argv.slice(2);
const BROKEN_SKILL_ID = 'a-broken-opencode-smoke';
const BUILTIN_SKILLS = [
  {
    id: 'opencode',
    name: 'OpenCode',
    description: 'Use when asking about OpenCode itself.',
    path: '/builtin/opencode.md',
    content: '# OpenCode\n',
  },
  {
    id: 'report',
    name: 'Report',
    description: 'Use when reporting an OpenCode issue.',
    path: '/builtin/report.md',
    content: '# Report\n',
  },
];
const MIXED_BUILTIN_SKILLS = [
  BUILTIN_SKILLS[0],
  {
    ...BUILTIN_SKILLS[1],
    path: 'skill://report/SKILL.md',
  },
  {
    id: 'browser',
    name: 'Browser',
    description: 'Use when browsing the web.',
    path: 'skill://browser/SKILL.md',
    content: '# Browser\n',
  },
];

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

function optionValue(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function runGit(repoDir, gitArgs) {
  return spawnSync('git', ['-C', repoDir, ...gitArgs], {
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    maxBuffer: 16 * 1024 * 1024,
  });
}

async function hangWithDescendant(pidFile) {
  const descendant = spawn(
    process.execPath,
    ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"],
    { stdio: 'ignore' },
  );
  if (descendant.error) fail(`failed to spawn fake descendant: ${descendant.error.message}`);
  if (pidFile) {
    writeFileSync(pidFile, JSON.stringify({ parent: process.pid, descendant: descendant.pid }));
  }
  setInterval(() => {}, 1000);
  await new Promise(() => {});
}

function resolvePackageEntry(packageDir, packageJson) {
  let target;
  const exported = packageJson.exports;
  if (typeof exported === 'string') {
    target = exported;
  } else if (exported && typeof exported === 'object') {
    const root = exported['.'] ?? exported;
    if (typeof root === 'string') target = root;
    else if (root && typeof root === 'object') {
      target = root.import ?? root.node ?? root.server ?? root.default;
    }
  }
  if (typeof target !== 'string' || !target) target = packageJson.main || 'index.js';
  return resolve(packageDir, target);
}

function looksLikeLocalTarget(spec) {
  return (
    spec.startsWith('file:') ||
    spec.includes('@file:') ||
    spec.startsWith('.') ||
    spec.startsWith('/') ||
    spec.startsWith('~') ||
    /^[A-Za-z]:[\\/]/.test(spec) ||
    spec.includes('\\') ||
    spec.endsWith('.tgz') ||
    existsSync(resolve(cwd, spec))
  );
}

function writePluginConfig(spec) {
  const configBase = process.env.XDG_CONFIG_HOME || join(process.env.HOME || cwd, '.config');
  const configDir = join(configBase, 'opencode');
  const configPath = join(configDir, 'opencode.json');
  mkdirSync(configDir, { recursive: true });
  let config = {};
  if (existsSync(configPath)) {
    config = JSON.parse(readFileSync(configPath, 'utf8'));
  }
  if (!Array.isArray(config.plugins)) config.plugins = [];
  const alreadyConfigured = config.plugins.includes(spec);
  if (!alreadyConfigured) config.plugins.push(spec);
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  return { configPath, alreadyConfigured };
}

function installGitPackage(spec) {
  if (!spec) fail('missing plugin spec');
  if (looksLikeLocalTarget(spec)) {
    fail('Plugin target must be an npm registry package or Git package specifier');
  }
  if (!spec.startsWith('git+file://')) {
    fail(`fake host only supports local git+file:// package specs: ${spec}`);
  }

  let repoDir;
  try {
    repoDir = fileURLToPath(spec.slice('git+'.length));
  } catch {
    fail('Plugin target must be an npm registry package or Git package specifier');
  }
  if (!existsSync(repoDir)) fail(`Git package repository does not exist: ${repoDir}`);

  const revisionResult = runGit(repoDir, ['rev-parse', '--verify', 'HEAD']);
  if (revisionResult.status !== 0) {
    fail(`Git package has no committed HEAD: ${revisionResult.stderr.trim()}`);
  }
  const revision = revisionResult.stdout.trim();
  const archivePath = join(cwd, '.fake-opencode-package.tar');
  const packageDir = join(cwd, '.fake-opencode-package');
  rmSync(archivePath, { force: true });
  rmSync(packageDir, { recursive: true, force: true });
  mkdirSync(packageDir, { recursive: true });
  const archive = runGit(repoDir, ['archive', '--format=tar', `--output=${archivePath}`, 'HEAD']);
  if (archive.status !== 0) {
    fail(`Git package archive failed: ${archive.stderr.trim() || archive.stdout.trim()}`);
  }
  const extract = spawnSync('tar', ['-xf', archivePath, '-C', packageDir], { encoding: 'utf8' });
  rmSync(archivePath, { force: true });
  if (extract.status !== 0) {
    fail(`Git package extraction failed: ${extract.stderr.trim() || extract.stdout.trim()}`);
  }
  if (!existsSync(join(packageDir, 'package.json'))) {
    fail('installed Git package has no package.json');
  }
  const { configPath, alreadyConfigured } = writePluginConfig(spec);
  writeFileSync(statePath, JSON.stringify({ spec, repoDir, revision, packageDir }));
  writeText(
    1,
    alreadyConfigured
      ? `Plugin "${spec}" is already configured in ${configPath}\n`
      : `Plugin "${spec}" installed and added to ${configPath}\n`,
  );
  if (process.env.FAKE_OPENCODE_ECHO_SECRET === '1') {
    writeText(1, 'Authorization: Bearer ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890\n');
  }
}

function injectFaults(entries, packageDir, negativePhase) {
  const drop = process.env.FAKE_OPENCODE_DROP_SKILL;
  const corrupt = process.env.FAKE_OPENCODE_CORRUPT_SKILL;
  const wrongDescription = process.env.FAKE_OPENCODE_WRONG_DESCRIPTION_SKILL;
  const badPath = process.env.FAKE_OPENCODE_BAD_PATH_SKILL;
  const badPathKind = process.env.FAKE_OPENCODE_BAD_PATH_KIND || 'relative';
  const corruptContent = process.env.FAKE_OPENCODE_CORRUPT_CONTENT_SKILL;
  const emptyContent = process.env.FAKE_OPENCODE_EMPTY_CONTENT_SKILL;
  const skills = [];

  for (const raw of entries) {
    const entry = { ...raw };
    if (entry.id === drop) continue;
    if (entry.id === process.env.FAKE_OPENCODE_OUTSIDE_ROOT_SKILL) {
      const outside = join(cwd, '..', '..', 'fake-outside', 'skills', entry.id, 'SKILL.md');
      mkdirSync(join(cwd, '..', '..', 'fake-outside', 'skills', entry.id), { recursive: true });
      writeFileSync(outside, entry.content);
      entry.path = outside;
    }
    if (entry.id === badPath) {
      if (badPathKind === 'missing') {
        entry.path = join(cwd, 'skills', entry.id, 'SKILL.md');
      } else if (badPathKind === 'wrong-suffix') {
        entry.path = join(cwd, 'skills', `wrong-${entry.id}`, 'SKILL.md');
      } else {
        entry.path = join('skills', entry.id, 'SKILL.md');
      }
    }
    if (entry.id === corruptContent) {
      entry.content = '---\nname: corrupt\n---\n';
    } else if (entry.id === emptyContent) {
      entry.content = '';
    }
    if (entry.id === corrupt) {
      entry.description = '';
      entry.content = '---\nname: corrupt\n---\n';
    } else if (entry.id === wrongDescription) {
      entry.description = 'Host altered description';
    }
    skills.push(entry);
  }

  const fileDrift = process.env.FAKE_OPENCODE_FILE_DRIFT_SKILL;
  if (fileDrift) {
    const driftTarget = join(packageDir, 'skills', fileDrift, 'SKILL.md');
    if (existsSync(driftTarget)) {
      writeFileSync(driftTarget, `${readFileSync(driftTarget, 'utf8')}\nDrifted file bytes.\n`);
    }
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
    const negativeExtra = process.env.FAKE_OPENCODE_NEGATIVE_EXTRA_SKILL;
    if (negativeExtra) {
      skills.push({
        id: negativeExtra,
        name: negativeExtra,
        description: 'Unexpected negative fake skill',
        path: join(packageDir, 'skills', negativeExtra, 'SKILL.md'),
        content: `# ${negativeExtra}\n`,
      });
    }
  }

  const extra = process.env.FAKE_OPENCODE_EXTRA_SKILL;
  if (extra) {
    skills.push({
      id: extra,
      name: extra,
      description: 'Unexpected fake skill',
      path: join(cwd, 'skills', extra, 'SKILL.md'),
      content: `# ${extra}\n`,
    });
  }

  if (process.env.FAKE_OPENCODE_EXTRA_BUILTIN_SEGMENT_SKILL === '1') {
    const id = 'zz-builtin-segment';
    skills.push({
      id,
      name: id,
      description: 'Unexpected skill with a builtin path segment',
      path: join(cwd, 'builtin', id, 'SKILL.md'),
      content: `# ${id}\n`,
    });
  }

  const forgedSkillUriId = process.env.FAKE_OPENCODE_FORGED_SKILL_URI_SKILL;
  if (forgedSkillUriId) {
    skills.push({
      id: forgedSkillUriId,
      name: forgedSkillUriId,
      description: 'Unexpected skill with a forged skill URI path',
      path: process.env.FAKE_OPENCODE_FORGED_SKILL_URI_PATH || 'skill://forged/SKILL.md',
      content: `# ${forgedSkillUriId}\n`,
    });
  }

  const duplicate = process.env.FAKE_OPENCODE_DUPLICATE_SKILL;
  if (duplicate) {
    const source = skills.find((entry) => entry.id === duplicate) ?? skills[0];
    if (source) skills.push({ ...source });
  }
  return skills;
}

function serializeSkillEntry(entry) {
  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    path: entry.path,
    content: entry.content,
  };
}

async function startServer() {
  if (process.env.FAKE_OPENCODE_SERVE_FAIL === '1') {
    fail('fake OpenCode server failed to start');
  }
  if (process.env.FAKE_OPENCODE_SERVE_HANG === '1') {
    await hangWithDescendant(process.env.FAKE_OPENCODE_PID_FILE);
    return;
  }
  if (process.env.FAKE_OPENCODE_NEGATIVE_SERVE_FAIL === '1' && existsSync(statePath)) {
    try {
      const state = JSON.parse(readFileSync(statePath, 'utf8'));
      if (existsSync(join(state.packageDir, 'skills', BROKEN_SKILL_ID))) {
        fail('fake negative OpenCode server failed to start');
      }
    } catch (error) {
      if (error instanceof SyntaxError) fail('fake install state is invalid');
    }
  }
  const hostname = optionValue('--hostname') || '127.0.0.1';
  const requestedPort = Number(optionValue('--port') || 0);
  const password = randomBytes(24).toString('base64url');
  const expectedAuth = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
  let materialized = false;
  let materializePromise = null;
  let pluginInfo = null;
  let skillEntries = [];
  let pluginActiveObserved = false;
  let protocolViolation = false;

  const materialize = async () => {
    const delay = Number(process.env.FAKE_OPENCODE_MATERIALIZE_DELAY_MS || 20);
    if (delay > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, delay));
    let source = { type: 'package', target: 'git+file://fake', version: '0'.repeat(40) };
    try {
      if (process.env.FAKE_OPENCODE_PLUGIN_FAIL === '1') {
        throw new Error('fake plugin failed to load');
      }
      if (!existsSync(statePath)) throw new Error('no plugin installed');
      const state = JSON.parse(readFileSync(statePath, 'utf8'));
      source = { type: 'package', target: state.spec, version: state.revision };
      const packageDir = state.packageDir;
      const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
      const entryPoint = resolvePackageEntry(packageDir, packageJson);
      const negativePhase = existsSync(join(packageDir, 'skills', BROKEN_SKILL_ID));
      const module = await import(pathToFileURL(entryPoint).href);
      const plugin = module.default;
      if (!plugin?.id || typeof plugin.setup !== 'function') {
        throw new Error('Plugin must export a default definition with an id and setup function');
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
              await callback(editor);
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
      skillEntries = injectFaults(entries, packageDir, negativePhase).map(serializeSkillEntry);
      pluginInfo = {
        id: process.env.FAKE_OPENCODE_WRONG_PLUGIN_ID === '1' ? 'wrong-bmad-gh' : plugin.id,
        source,
        features: { server: true },
        state: { status: 'active' },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      writeText(2, `[bmad-gh] plugin failed: ${message}\n`);
      pluginInfo = {
        id: 'bmad-gh',
        source,
        features: { server: true },
        state: { status: 'failed', error: message },
      };
    } finally {
      materialized = true;
    }
  };

  const ensureMaterialization = () => {
    materializePromise ??= materialize();
    return materializePromise;
  };

  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== expectedAuth) {
      sendJson(res, 401, { _tag: 'UnauthorizedError', message: 'Authentication required' });
      return;
    }
    const url = new URL(req.url || '/', `http://${hostname}`);
    const location = { directory: cwd };
    if (req.method === 'GET' && url.pathname === '/openapi.json') {
      const unsupported = process.env.FAKE_OPENCODE_API_UNSUPPORTED;
      const paths = {
        '/api/session': {
          post: { operationId: unsupported === 'session' ? 'wrong.create' : 'session.create' },
        },
        '/api/plugin': {
          get: { operationId: unsupported === 'plugin' ? 'wrong.list' : 'plugin.list' },
        },
      };
      if (unsupported !== '1' && unsupported !== 'skill') {
        paths['/api/skill'] = { get: { operationId: 'skill.list' } };
      }
      sendJson(res, 200, { openapi: '3.1.0', paths });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/session') {
      for await (const _chunk of req) {
        // Drain the request body before starting host materialization.
      }
      void ensureMaterialization();
      if (process.env.FAKE_OPENCODE_API_UNSUPPORTED === 'session-id') {
        sendJson(res, 200, { data: {} });
        return;
      }
      sendJson(res, 200, { data: { id: 'ses_fake', location } });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/plugin') {
      if (!materialized) {
        sendJson(res, 200, { location, data: [] });
        return;
      }
      if (pluginInfo?.state?.status === 'active') {
        const delay = Number(process.env.FAKE_OPENCODE_PLUGIN_RESPONSE_DELAY_MS || 0);
        if (delay > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, delay));
        pluginActiveObserved = true;
      }
      const builtins = [
        {
          id: 'opencode.skill',
          source: { type: 'builtin' },
          features: { server: true },
          state: { status: 'active' },
        },
      ];
      sendJson(res, 200, { location, data: [...builtins, ...(pluginInfo ? [pluginInfo] : [])] });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/skill') {
      if (!materialized) {
        sendJson(res, 200, { location, data: [] });
        return;
      }
      if (
        process.env.FAKE_OPENCODE_ENFORCE_PLUGIN_FIRST === '1' &&
        pluginInfo?.state?.status === 'active' &&
        !pluginActiveObserved
      ) {
        protocolViolation = true;
      }
      if (protocolViolation) {
        sendJson(res, 500, { error: 'skill read before /api/plugin active' });
        return;
      }
      const builtinSkills =
        process.env.FAKE_OPENCODE_BUILTIN_SKILLS_MODE === 'mixed'
          ? MIXED_BUILTIN_SKILLS
          : BUILTIN_SKILLS;
      sendJson(res, 200, { location, data: [...builtinSkills, ...skillEntries] });
      return;
    }
    sendJson(res, 404, { _tag: 'NotFound', message: `not found: ${url.pathname}` });
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(requestedPort, hostname, resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === 'string') fail('fake server did not expose a TCP address');
  writeText(1, `server listening on http://${hostname}:${address.port}\n`);
  writeText(1, `server password ${password}\n`);

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

async function main() {
  if (args[0] === '--version' || args[0] === '-v') {
    if (process.env.FAKE_OPENCODE_VERSION_HANG === '1') {
      await hangWithDescendant(process.env.FAKE_OPENCODE_PID_FILE);
      return;
    }
    writeText(1, `${process.env.FAKE_OPENCODE_VERSION || '2.0.32'}\n`);
    return;
  }
  if (args[0] === 'plugin' && args[1] === 'add') {
    if (process.env.FAKE_OPENCODE_FAIL_INSTALL === '1') fail('fake install failed');
    installGitPackage(args[2]);
    return;
  }
  if (args[0] === 'serve') {
    await startServer();
    return;
  }
  fail(`unsupported fake opencode command: ${args.join(' ')}`);
}

await main();
