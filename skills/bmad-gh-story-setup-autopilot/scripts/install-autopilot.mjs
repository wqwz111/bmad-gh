#!/usr/bin/env node

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPolicy } from '../../bmad-gh-autopilot/scripts/autopilot.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SKILLS_ROOT = resolve(SCRIPT_DIR, '../..');
const SETUP_ROOT = resolve(SCRIPT_DIR, '..');
const CANONICAL_POLICY = '_bmad/custom/gh-intake.toml';
const LEGACY_POLICY = '_bmad/custom/gh-autopilot.toml';

const RUNTIME_FILES = [
  {
    target: '.github/workflows/bmad-gh-autopilot.yml',
    source: join(SKILLS_ROOT, 'bmad-gh-autopilot/assets/bmad-gh-autopilot.yml'),
  },
  {
    target: '.github/scripts/bmad-gh-autopilot.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-autopilot/scripts/autopilot.mjs'),
  },
  {
    target: '.github/scripts/intake-core.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-autopilot/scripts/intake-core.mjs'),
  },
  {
    target: '.github/scripts/intake-reducer.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-autopilot/scripts/intake-reducer.mjs'),
  },
  {
    target: '.github/scripts/intake-migrate.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-autopilot/scripts/intake-migrate.mjs'),
  },
  {
    target: '.github/scripts/triage-pipeline.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-autopilot/scripts/triage-pipeline.mjs'),
  },
  {
    target: '.github/scripts/github-core.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-github-ops/scripts/github-core.mjs'),
  },
  {
    target: '.github/scripts/feedback-core.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-feedback-intake/scripts/feedback-core.mjs'),
  },
  {
    target: '.github/scripts/feedback-proposal.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-feedback-intake/scripts/feedback-proposal.mjs'),
  },
  {
    target: '.github/scripts/feedback-analysis.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-feedback-intake/scripts/feedback-analysis.mjs'),
  },
  {
    target: '.github/scripts/feedback-pipeline.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs'),
  },
  {
    target: '.github/scripts/feedback-acceptance.mjs',
    source: join(SKILLS_ROOT, 'bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs'),
  },
];

const POLICY_SOURCE = join(SKILLS_ROOT, 'bmad-gh-autopilot/assets/gh-intake.toml');

function usage() {
  return `Usage: node install-autopilot.mjs --project-root <path> [options]

Options:
  --check       Verify the integration without writing files
  --dry-run     Report planned writes without changing files
  --force       Replace differing workflow and runtime scripts (policy stays kept)
  --disabled    Explicitly opt out by setting top-level enabled = false
  --enable      Explicitly re-enable an existing disabled policy and install missing files
  --help        Show this message
`;
}

function parseArgs(argv) {
  const options = {
    projectRoot: process.cwd(),
    check: false,
    dryRun: false,
    force: false,
    disabled: false,
    enable: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--project-root') {
      const value = argv[++index];
      if (!value) throw new Error('--project-root requires a path');
      options.projectRoot = resolve(value);
    } else if (arg === '--check') {
      options.check = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--disabled') {
      options.disabled = true;
    } else if (arg === '--enable') {
      options.enable = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.disabled && options.enable) {
    throw new Error('--disabled and --enable cannot be combined');
  }
  return options;
}

function sourceLabel(sourcePath) {
  const absolute = resolve(sourcePath);
  if (absolute === SKILLS_ROOT || absolute.startsWith(`${SKILLS_ROOT}${sep}`)) {
    return relative(SKILLS_ROOT, absolute).split(sep).join('/');
  }
  return relative(SETUP_ROOT, absolute).split(sep).join('/');
}

function projectPath(projectRoot, target) {
  const absolute = resolve(projectRoot, target);
  const normalizedRoot = resolve(projectRoot);
  if (absolute !== normalizedRoot && !absolute.startsWith(`${normalizedRoot}${sep}`)) {
    throw new Error(`target escapes project root: ${target}`);
  }
  return absolute;
}

function atomicWrite(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tempPath, content);
    renameSync(tempPath, path);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function setTopLevelEnabled(content, enabled) {
  const tableIndex = content.search(/^\[/m);
  if (tableIndex < 0) {
    throw new Error('policy has no top-level table boundary; refusing to rewrite enabled');
  }
  const header = content.slice(0, tableIndex);
  const body = content.slice(tableIndex);
  let replaced = false;
  const nextHeader = header.replace(
    /^(\s*(?:enabled|"enabled"|'enabled')\s*=\s*)(true|false)(\s*(?:#.*)?)$/m,
    (_line, prefix, _old, suffix) => {
      replaced = true;
      return `${prefix}${enabled ? 'true' : 'false'}${suffix}`;
    },
  );
  if (!replaced) {
    throw new Error('policy has no top-level enabled boolean; refusing to rewrite enabled');
  }
  return `${nextHeader}${body}`;
}

function validatePolicyFile(policyPath, projectRoot, kind) {
  try {
    const loaded = loadPolicy(policyPath, {
      projectRoot,
      strict: kind === 'canonical',
    });
    return {
      ok: true,
      enabled: loaded.policy.enabled === true,
      warnings: loaded.compatibility?.warnings ?? [],
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function inspectTargetPath(projectRoot, target) {
  const absolute = projectPath(projectRoot, target);
  const segments = relative(projectRoot, absolute).split(sep).filter(Boolean);
  let current = projectRoot;
  for (let index = 0; index < segments.length; index++) {
    current = join(current, segments[index]);
    let stats;
    try {
      stats = lstatSync(current);
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
    if (stats.isSymbolicLink()) {
      return { path: target, reason: 'target_ancestor_symlink' };
    }
    if (index < segments.length - 1) {
      if (!stats.isDirectory()) {
        return { path: target, reason: 'target_ancestor_not_directory' };
      }
    } else if (!stats.isFile()) {
      return { path: target, reason: 'target_not_regular_file' };
    }
  }
  return null;
}

function inspectOrInstallFile(projectRoot, entry, options) {
  const targetPath = projectPath(projectRoot, entry.target);
  const sourceContent = readFileSync(entry.source);
  const base = {
    path: entry.target,
    source: sourceLabel(entry.source),
  };
  if (existsSync(targetPath)) {
    const stats = lstatSync(targetPath);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      return {
        ...base,
        action: 'kept',
        conflict: stats.isSymbolicLink() ? 'target_is_symlink' : 'target_not_regular_file',
      };
    }
    if (Buffer.compare(readFileSync(targetPath), sourceContent) === 0) {
      return { ...base, action: 'unchanged', conflict: null };
    }
    if (options.check || !options.force) {
      return { ...base, action: 'kept', conflict: 'content_differs' };
    }
    if (options.dryRun) {
      return { ...base, action: 'would_overwrite', conflict: null };
    }
    atomicWrite(targetPath, sourceContent);
    return { ...base, action: 'overwritten', conflict: null };
  }

  if (options.check) {
    return { ...base, action: 'missing', conflict: 'missing' };
  }
  if (options.dryRun) {
    return { ...base, action: 'would_install', conflict: null };
  }
  atomicWrite(targetPath, sourceContent);
  return { ...base, action: 'installed', conflict: null };
}

function skippedRuntimeFiles(action = 'skipped_disabled') {
  return RUNTIME_FILES.map((entry) => ({
    path: entry.target,
    source: sourceLabel(entry.source),
    action,
    conflict: null,
  }));
}

function invalidPolicyReport(projectRoot, policy, policySource, options, error) {
  return {
    ok: false,
    status: 'invalid-policy',
    project_root: projectRoot,
    check: options.check,
    dry_run: options.dryRun,
    disabled: false,
    policy: {
      path: policy.path,
      source: policySource,
      action: 'invalid',
      valid: false,
      error,
    },
    files: skippedRuntimeFiles('skipped_invalid_policy'),
    conflicts: [policy.relativePath],
    policy_error: error,
  };
}

function unsafeTargetReport(projectRoot, policy, policySource, options, targetErrors, disabled) {
  const conflictMap = new Map(targetErrors.map((item) => [item.path, item.reason]));
  const conflicts = [...conflictMap.keys()];
  const files = RUNTIME_FILES.map((entry) => ({
    path: entry.target,
    source: sourceLabel(entry.source),
    action: 'skipped_unsafe_target',
    conflict: conflictMap.get(entry.target) ?? null,
  }));
  return {
    ok: false,
    status: 'unsafe-target',
    project_root: projectRoot,
    check: options.check,
    dry_run: options.dryRun,
    disabled,
    policy: {
      path: policy.path,
      source: policySource,
      action: 'preflight-failed',
      valid: true,
    },
    files,
    conflicts,
    target_errors: targetErrors,
  };
}

function resolvePolicy(projectRoot) {
  const canonicalPath = projectPath(projectRoot, CANONICAL_POLICY);
  const legacyPath = projectPath(projectRoot, LEGACY_POLICY);
  if (existsSync(canonicalPath)) {
    return { kind: 'canonical', path: canonicalPath, relativePath: CANONICAL_POLICY };
  }
  if (existsSync(legacyPath)) {
    return { kind: 'legacy', path: legacyPath, relativePath: LEGACY_POLICY };
  }
  return { kind: 'missing', path: canonicalPath, relativePath: CANONICAL_POLICY };
}

function install(projectRoot, options) {
  const requestedRoot = resolve(projectRoot);
  if (!existsSync(requestedRoot) || !statSync(requestedRoot).isDirectory()) {
    throw new Error(`project root is not a directory: ${requestedRoot}`);
  }
  const writeRoot = realpathSync(requestedRoot);
  const policy = resolvePolicy(writeRoot);
  let policyAction;
  let policyDisabled = false;
  let policySource = sourceLabel(POLICY_SOURCE);
  let policyContent = null;
  let shouldWritePolicy = false;

  if (policy.kind === 'missing') {
    const templateValidation = validatePolicyFile(POLICY_SOURCE, SKILLS_ROOT, 'canonical');
    if (!templateValidation.ok) {
      throw new Error(`bundled Autopilot policy template is invalid: ${templateValidation.error}`);
    }
    if (options.disabled) {
      policyContent = setTopLevelEnabled(readFileSync(POLICY_SOURCE, 'utf-8'), false);
      policyAction =
        options.check || options.dryRun ? 'would_install_disabled' : 'installed-disabled';
      shouldWritePolicy = !options.check && !options.dryRun;
      policyDisabled = true;
    } else {
      policyContent = readFileSync(POLICY_SOURCE);
      policyAction = options.check ? 'missing' : options.dryRun ? 'would_install' : 'installed';
      shouldWritePolicy = !options.check && !options.dryRun;
    }
  } else {
    if (policy.kind === 'legacy') policySource = policy.relativePath;
    const validation = validatePolicyFile(policy.path, writeRoot, policy.kind);
    if (!validation.ok) {
      return invalidPolicyReport(requestedRoot, policy, policySource, options, validation.error);
    }
    const current = readFileSync(policy.path, 'utf-8');
    policyDisabled = validation.enabled === false;
    if (options.disabled) {
      policyContent = setTopLevelEnabled(current, false);
      policyAction = options.check || options.dryRun ? 'would_disable' : 'disabled';
      shouldWritePolicy = !options.check && !options.dryRun && policyContent !== current;
      policyDisabled = true;
    } else if (options.enable && policyDisabled) {
      policyContent = setTopLevelEnabled(current, true);
      policyAction = options.check || options.dryRun ? 'would_enable' : 'enabled';
      shouldWritePolicy = !options.check && !options.dryRun;
      policyDisabled = false;
    } else if (policy.kind === 'legacy') {
      policyAction = policyDisabled ? 'kept-disabled' : 'kept-legacy';
    } else {
      policyAction = policyDisabled ? 'kept-disabled' : 'kept';
    }
  }

  const plannedTargets = [];
  const policyWouldChange =
    shouldWritePolicy ||
    ['would_install', 'would_install_disabled', 'would_disable', 'would_enable'].includes(
      policyAction,
    );
  if (policyWouldChange) plannedTargets.push(policy.relativePath);
  if (!policyDisabled) {
    plannedTargets.push(...RUNTIME_FILES.map((entry) => entry.target));
  }
  const targetErrors = plannedTargets
    .map((target) => inspectTargetPath(writeRoot, target))
    .filter(Boolean);
  if (targetErrors.length > 0) {
    return unsafeTargetReport(
      requestedRoot,
      policy,
      policySource,
      options,
      targetErrors,
      policyDisabled,
    );
  }

  if (shouldWritePolicy) atomicWrite(policy.path, policyContent);

  const files = [];
  if (policyDisabled) {
    files.push(...skippedRuntimeFiles());
  } else {
    for (const entry of RUNTIME_FILES) {
      files.push(inspectOrInstallFile(writeRoot, entry, options));
    }
  }

  const conflicts = files.filter((file) => file.conflict).map((file) => file.path);
  const policyMismatch = options.check && policyAction === 'missing';
  const wrote = files.some((file) =>
    ['installed', 'overwritten', 'would_install', 'would_overwrite'].includes(file.action),
  );
  const policyChanged = [
    'installed',
    'installed-disabled',
    'disabled',
    'enabled',
    'would_install',
    'would_install_disabled',
    'would_disable',
    'would_enable',
  ].includes(policyAction);
  let status;
  if (policyDisabled) status = 'disabled';
  else if (options.check) status = conflicts.length > 0 ? 'drift' : 'unchanged';
  else if (options.dryRun) status = 'planned';
  else if (conflicts.length > 0) status = 'kept';
  else if (wrote || policyChanged) status = 'installed';
  else status = 'unchanged';

  const ok = options.check ? status !== 'drift' && !policyMismatch : true;
  return {
    ok,
    status,
    project_root: requestedRoot,
    check: options.check,
    dry_run: options.dryRun,
    disabled: policyDisabled,
    policy: {
      path: policy.path,
      source: policySource,
      action: policyAction,
      valid: true,
    },
    files,
    conflicts,
  };
}

function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
    if (options.help) {
      process.stdout.write(usage());
      return 0;
    }
    const report = install(options.projectRoot, options);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(`bmad-gh Autopilot install failed: ${error.message}\n`);
    return 1;
  }
}

process.exitCode = main();
