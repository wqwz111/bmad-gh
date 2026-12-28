#!/usr/bin/env node

/**
 * Deterministic manual-flow TEA gate validator.
 *
 * Story Build/Open PR/Review invoke this before push/PR so manual delivery
 * enforces the same artifact, identity, version, source SHA, and waiver rules
 * as Autopilot consume.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEA_REQUIRED_VERSION = '4.10.3';
const TEA_REQUIRED_SKILLS = [
  'bmad-tea-test-design',
  'bmad-tea-automate',
  'bmad-tea-test-review',
  'bmad-tea-trace',
  'bmod-tea',
];
const ALLOWED_RECOMMENDATIONS = new Map([
  ['approve', 'Approve'],
  ['approve with comments', 'Approve with Comments'],
]);

class GateError extends Error {
  constructor(message, code = 'tea_gate_failed') {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const options = {
    projectRoot: process.cwd(),
    worktree: null,
    planFile: null,
    ticketRef: null,
    allowManualWaiver: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--allow-manual-waiver') {
      options.allowManualWaiver = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const value = argv[++index];
    if (value === undefined || value.startsWith('--')) {
      throw new GateError(`${arg} 需要一个值。`, 'tea_gate_blocked');
    }
    if (arg === '--project-root') options.projectRoot = value;
    else if (arg === '--worktree') options.worktree = value;
    else if (arg === '--plan-file') options.planFile = value;
    else if (arg === '--ticket-ref') options.ticketRef = value;
    else throw new GateError(`未知参数 ${arg}。`, 'tea_gate_blocked');
  }
  return options;
}

function usage() {
  return `Usage: node validate-tea-gate.mjs --project-root PATH --worktree PATH --plan-file PATH --ticket-ref REF [--allow-manual-waiver]`;
}

function run(command, args, cwd, { code = 'tea_gate_failed', input = undefined } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf-8',
    input,
    env: process.env,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || result.error?.message || '').trim();
    throw new GateError(
      `${command} ${args.join(' ')} 失败：${detail || `exit ${result.status}`}`,
      code,
    );
  }
  return String(result.stdout ?? '');
}

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new GateError(`${what} 返回无效 JSON：${error.message}`);
  }
}

function canonicalPath(value) {
  const absolute = resolve(value);
  const missing = [];
  let current = absolute;
  while (true) {
    try {
      const real = realpathSync(current);
      return missing.length > 0 ? join(real, ...missing.reverse()) : real;
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') return absolute;
      const parent = dirname(current);
      if (parent === current) return absolute;
      missing.push(basename(current));
      current = parent;
    }
  }
}

function isWithin(root, candidate) {
  const normalizedRoot = canonicalPath(root);
  const normalizedCandidate = canonicalPath(candidate);
  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}${process.platform === 'win32' ? '\\' : '/'}`)
  );
}

function assertArtifactRoot(artifactsRoot, worktree) {
  const canonicalWorktree = canonicalPath(worktree);
  const canonicalArtifacts = canonicalPath(artifactsRoot);
  if (
    !isWithin(canonicalWorktree, canonicalArtifacts) ||
    canonicalWorktree === canonicalArtifacts
  ) {
    throw new GateError(
      'modules.tea.test_artifacts 必须严格位于当前 worktree 内，不能通过 symlink 逃逸或指向工作树根目录。',
      'tea_unavailable',
    );
  }
  const relativePath = relative(canonicalWorktree, canonicalArtifacts).replaceAll('\\', '/');
  const first = relativePath.split('/')[0];
  const allowed =
    first === '_bmad-output' ||
    /^\.?(?:artifacts?|test[-_]?artifacts?|qa[-_]?artifacts?)$/i.test(first);
  const reserved = /^_bmad-output\/(?:initiative-|\.archive(?:\/|$))/.test(relativePath);
  if (!relativePath || !allowed || reserved) {
    throw new GateError(
      'modules.tea.test_artifacts 顶层段必须是 `_bmad-output` 或独立 artifact 目录名，且不能指向工单树、源码、测试或 BMAD 控制目录。',
      'tea_unavailable',
    );
  }
}

function codexHome() {
  const configured = String(process.env.CODEX_HOME ?? '').trim();
  if (configured) return resolve(configured);
  return resolve(process.env.HOME || process.cwd(), '.codex');
}

function findPluginSkillRoots(home) {
  const cache = join(home, 'plugins', 'cache');
  if (!existsSync(cache)) return [];
  const roots = [];
  const queue = [{ dir: cache, depth: 0 }];
  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    if (depth > 6) continue;
    if (
      basename(dir) === 'skills' &&
      (existsSync(join(dir, 'bmod-tea')) || existsSync(join(dir, 'bmad-tea-test-design')))
    ) {
      roots.push(dir);
      continue;
    }
    if (depth === 6) continue;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        queue.push({ dir: join(dir, entry.name), depth: depth + 1 });
      }
    }
  }
  return roots;
}

function readTeaVersion(skillsRoot) {
  const manifest = join(skillsRoot, 'bmod-tea', 'bmod.toml');
  if (!existsSync(manifest)) return null;
  const content = readFileSync(manifest, 'utf-8');
  return content.match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1] ?? null;
}

function assertTeaSkills(projectRoot, worktree) {
  const home = codexHome();
  const candidates = [
    join(worktree, '.agents', 'skills'),
    join(projectRoot, '.agents', 'skills'),
    join(worktree, '.codex', 'skills'),
    join(projectRoot, '.codex', 'skills'),
    join(home, 'skills'),
    ...findPluginSkillRoots(home),
  ].filter((candidate) => existsSync(candidate));
  let wrongVersion = null;
  for (const root of candidates) {
    const present = TEA_REQUIRED_SKILLS.filter((skill) =>
      existsSync(join(root, skill, 'SKILL.md')),
    );
    if (present.length === TEA_REQUIRED_SKILLS.length) {
      const version = readTeaVersion(root);
      if (version === TEA_REQUIRED_VERSION) return root;
      wrongVersion ??= version || '(missing)';
    }
  }
  if (wrongVersion) {
    throw new GateError(
      `TEA 版本必须为 ${TEA_REQUIRED_VERSION}，当前为 ${wrongVersion}。`,
      'tea_unavailable',
    );
  }
  throw new GateError(`TEA 必需技能未安装：${TEA_REQUIRED_SKILLS.join(', ')}。`, 'tea_unavailable');
}

function resolveConfig(projectRoot) {
  const resolver = join(projectRoot, '_bmad/scripts/resolve_config.py');
  if (!existsSync(resolver)) {
    throw new GateError('缺少 _bmad/scripts/resolve_config.py。', 'tea_unavailable');
  }
  const output = run(
    'uv',
    [
      'run',
      resolver,
      '--project-root',
      projectRoot,
      '--key',
      'core.output_folder',
      '--key',
      'modules.tea.test_artifacts',
    ],
    projectRoot,
    { code: 'tea_unavailable' },
  );
  const data = parseJson(output, 'resolve_config.py');
  const template = String(data['modules.tea.test_artifacts'] ?? '').trim();
  if (!template) {
    throw new GateError('未配置 [modules.tea].test_artifacts。', 'tea_unavailable');
  }
  return template;
}

function resolveTicket(projectRoot, ticketRef) {
  const tickets = join(projectRoot, '_bmad/method/scripts/tickets.py');
  if (!existsSync(tickets)) {
    throw new GateError('缺少 _bmad/method/scripts/tickets.py。', 'tea_unavailable');
  }
  const output = run(
    'uv',
    ['run', tickets, '--project-root', projectRoot, 'find', ticketRef],
    projectRoot,
  );
  const ticket = parseJson(output, 'tickets.py find');
  if (!ticket || ticket.error) {
    throw new GateError(`无法解析工单 ${ticketRef}：${ticket?.error || '缺少结果'}`);
  }
  return ticket;
}

function ticketContainer(ticket) {
  const folder = String(ticket.folder ?? '').trim();
  if (folder === 'backlog' || folder.startsWith('initiative-')) return folder;
  if (folder.startsWith('epic-')) {
    const paths = [ticket.epic_file, ticket.story_file].map((value) => String(value ?? ''));
    for (const path of paths) {
      const match = path.match(/[\\/](initiative-[^\\/]+)[\\/]tickets[\\/]/);
      if (match) return match[1];
    }
  }
  return folder;
}

function expectedIdentity(ticket) {
  const ref = String(ticket.ref ?? '').trim();
  const container = basename(ticketContainer(ticket));
  if (!ref || !container) return null;
  if (container === 'backlog') {
    const stem = basename(String(ticket.file || ref)).replace(/\.md$/i, '');
    if (!stem) return null;
    return {
      storyId: ref,
      storyKey: `backlog--${stem}`,
      runKey: `story-backlog--${stem}`,
      epicNum: null,
      distinctEpic: false,
    };
  }
  if (!container.startsWith('initiative-')) return null;
  const initiative = container.slice('initiative-'.length);
  const epic = String(ticket.epic ?? '').trim();
  const epicName = epic ? basename(epic) : '';
  const distinctEpic = Boolean(
    epicName && epicName !== container && epicName !== `initiative-${initiative}`,
  );
  const numbered = /^(\d+)\.([^.]+)$/.exec(ref);
  const entryId = ref.split('.').at(-1);
  if (!entryId) return null;
  let storyKey;
  if (distinctEpic && numbered) storyKey = `${initiative}--e${numbered[1]}-s${numbered[2]}`;
  else if (distinctEpic) storyKey = `${initiative}--${epicName}-s${entryId}`;
  else storyKey = `${initiative}--s${entryId}`;
  return {
    storyId: ref,
    storyKey,
    runKey: `story-${storyKey}`,
    epicNum: distinctEpic && numbered ? numbered[1] : null,
    distinctEpic,
  };
}

function extractPlanSection(planFile, heading) {
  if (!existsSync(planFile)) throw new GateError(`计划文件不存在：${planFile}`);
  const content = readFileSync(planFile, 'utf-8');
  const match = new RegExp(`^##[ \\t]+${heading}[ \\t]*$`, 'm').exec(content);
  if (!match) throw new GateError(`计划文件缺少 ## ${heading} 段。`, 'tea_gate_blocked');
  const after = content.slice(match.index + match[0].length);
  const next = after.search(/^##[ \t]+/m);
  return { content, section: next < 0 ? after : after.slice(0, next) };
}

function waiverValue(section, labels) {
  const pattern = new RegExp(
    `^(?:[-*]\\s*)?(?:\\*\\*)?(?:${labels.join('|')})(?:\\*\\*)?\\s*[：:]\\s*(.+)$`,
    'im',
  );
  const raw = pattern.exec(section)?.[1]?.trim().replace(/\*\*/g, '') ?? '';
  if (!raw || /^<[^>]+>$/.test(raw)) return '';
  return raw;
}

function parseWaiver(section) {
  const waiver = {
    reason: waiverValue(section, ['Reason', '原因']),
    approver: waiverValue(section, ['Approver', '批准人', '维护者']),
    date: waiverValue(section, ['Date', '日期']),
    scope: waiverValue(section, ['Scope', '范围']),
  };
  const missing = Object.entries(waiver)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new GateError(`人工 waiver 缺少字段：${missing.join(', ')}。`, 'tea_gate_blocked');
  }
  if (!Number.isFinite(Date.parse(waiver.date))) {
    throw new GateError(`人工 waiver 日期无效：${waiver.date}。`, 'tea_gate_blocked');
  }
  return waiver;
}

function listFiles(root, pattern = null) {
  if (!root || !existsSync(root)) return [];
  const files = [];
  const visit = (dir, prefix, depth) => {
    if (depth > 8) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(join(dir, entry.name), rel, depth + 1);
      else if (entry.isFile() && (!pattern || pattern.test(entry.name))) files.push(rel);
    }
  };
  visit(root, '', 0);
  return files.sort();
}

function nonEmpty(root, rel) {
  try {
    const content = readFileSync(join(root, rel), 'utf-8');
    return content.trim() ? content : null;
  } catch {
    return null;
  }
}

function frontmatterValue(content, field) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(String(content ?? ''));
  if (!match) return '';
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.startsWith(`${field}:`)) continue;
    const raw = line.slice(field.length + 1).trim();
    return /^(['"]).*\1$/.test(raw) ? raw.slice(1, -1) : raw;
  }
  return '';
}

function parseRecommendations(content) {
  return [...String(content ?? '').matchAll(/^\s*\*\*Recommendation\*\*\s*:\s*(.+?)\s*$/gm)].map(
    (match) => match[1].trim(),
  );
}

function canonicalRecommendation(raw) {
  return ALLOWED_RECOMMENDATIONS.get(
    String(raw ?? '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function traceTarget(value) {
  if (!value || typeof value !== 'object') return null;
  const type = String(value.type ?? '')
    .trim()
    .toLowerCase();
  const id = String(value.id ?? '').trim();
  if (!type || !id) return null;
  return { type, id };
}

function gitHead(worktree) {
  return run('git', ['-C', worktree, 'rev-parse', 'HEAD'], worktree).trim();
}

function assertNoBlockingDirty(worktree) {
  const status = run('git', ['-C', worktree, 'status', '--porcelain'], worktree);
  const blocking = status
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const raw = line.slice(3).trim();
      const pathPart = raw.includes(' -> ') ? raw.split(' -> ').pop() : raw;
      return pathPart.replace(/^"|"$/g, '');
    })
    .filter((path) => path !== '_bmad-output' && !path.startsWith('_bmad-output/'));
  if (blocking.length > 0) {
    throw new GateError(
      '存在未提交的代码、测试或仓库文档改动；请先提交并重跑 TEA gate，再校验。',
      'tea_gate_failed',
    );
  }
}

function validateArtifacts({ artifactsRoot, worktree, identity }) {
  const files = listFiles(artifactsRoot, /\.(?:md|json)$/i);
  const design = files
    .filter(
      (file) =>
        file === 'test-design/test-design-architecture.md' ||
        file === 'test-design/test-design-qa.md' ||
        /^test-design\/test-design-epic-[^/]+\.md$/.test(file),
    )
    .filter((file) => nonEmpty(artifactsRoot, file));
  if (design.length === 0) throw new GateError('缺少非空官方最终测试设计产物。');
  if (identity.epicNum) {
    const required = `test-design/test-design-epic-${identity.epicNum}.md`;
    if (!design.includes(required)) throw new GateError(`缺少测试设计 ${required}。`);
  }

  const reviewPath = `test-review/test-review-${identity.runKey}.md`;
  const review = nonEmpty(artifactsRoot, reviewPath);
  if (!review) throw new GateError(`缺少测试评审报告 ${reviewPath}。`);
  if (frontmatterValue(review, 'workflowType') !== 'testarch-test-review') {
    throw new GateError(`${reviewPath} 缺少 workflowType=testarch-test-review。`);
  }
  if (frontmatterValue(review, 'runKey') !== identity.runKey) {
    throw new GateError(`${reviewPath} 的 runKey 与当前故事不一致。`);
  }
  const storyId = frontmatterValue(review, 'storyId');
  if (storyId && storyId !== identity.storyId) {
    throw new GateError(`${reviewPath} 的 storyId 与当前故事不一致。`);
  }
  const storyKey = frontmatterValue(review, 'storyKey');
  if (storyKey && storyKey !== identity.storyKey) {
    throw new GateError(`${reviewPath} 的 storyKey 与当前故事不一致。`);
  }
  const decisionHeading = /^##[ \t]+Decision[ \t]*$/m.exec(review);
  if (!decisionHeading) throw new GateError(`${reviewPath} 缺少 ## Decision 段。`);
  const executiveRecommendations = parseRecommendations(review.slice(0, decisionHeading.index));
  const decisionRecommendations = parseRecommendations(review.slice(decisionHeading.index));
  if (executiveRecommendations.length !== 1 || decisionRecommendations.length !== 1) {
    throw new GateError(
      `${reviewPath} 必须在 Executive Summary 与 ## Decision 各写一条 Recommendation。`,
    );
  }
  const rec = canonicalRecommendation(executiveRecommendations[0]);
  if (!rec || rec !== canonicalRecommendation(decisionRecommendations[0])) {
    throw new GateError(
      `${reviewPath} 的 Recommendation 必须一致且为 Approve 或 Approve with Comments。`,
    );
  }

  const matrixPath = `trace/traceability-matrix-${identity.runKey}.md`;
  const summaryPath = `trace/e2e-trace-summary-${identity.runKey}.json`;
  const decisionPath = `trace/gate-decision-${identity.runKey}.json`;
  const matrix = nonEmpty(artifactsRoot, matrixPath);
  const summaryText = nonEmpty(artifactsRoot, summaryPath);
  const decisionText = nonEmpty(artifactsRoot, decisionPath);
  if (!matrix) throw new GateError(`缺少非空 trace 矩阵 ${matrixPath}。`);
  if (!summaryText) throw new GateError(`缺少非空 trace summary ${summaryPath}。`);
  if (!decisionText) throw new GateError(`缺少非空 gate decision ${decisionPath}。`);
  if (
    frontmatterValue(matrix, 'runKey') !== identity.runKey ||
    frontmatterValue(matrix, 'targetId') !== identity.storyId
  ) {
    throw new GateError(`${matrixPath} 缺少与当前故事匹配的 runKey/targetId。`);
  }
  if (!/^##[ \t]+Gate Decision:[ \t]*PASS[ \t]*$/im.test(matrix)) {
    throw new GateError(`${matrixPath} 未报告 Gate Decision: PASS。`);
  }
  const summaryJson = parseJson(summaryText, summaryPath);
  const decisionJson = parseJson(decisionText, decisionPath);
  for (const [label, value] of [
    [summaryPath, summaryJson],
    [decisionPath, decisionJson],
  ]) {
    if (!value || typeof value !== 'object') throw new GateError(`${label} 必须是 JSON 对象。`);
  }
  if (
    decisionJson.schema_version !== '0.1.0' ||
    decisionJson.collection_status !== 'COLLECTED' ||
    decisionJson.gate_status !== 'PASS' ||
    decisionJson.gate_basis !== 'priority_thresholds' ||
    decisionJson.p0_status !== 'MET' ||
    decisionJson.p1_status !== 'MET' ||
    decisionJson.overall_status !== 'MET' ||
    Number(decisionJson.critical_open) !== 0 ||
    !decisionJson.gate_policy ||
    typeof decisionJson.gate_policy !== 'object'
  ) {
    throw new GateError(`${decisionPath} 未满足 TEA 4.10.3 PASS 契约。`);
  }
  const decisionTarget = traceTarget(decisionJson.target);
  if (decisionTarget?.type !== 'story' || decisionTarget.id !== identity.storyId) {
    throw new GateError(`${decisionPath} 的 target 与当前故事不一致。`);
  }
  if (
    summaryJson.schema_version !== '0.3.0' ||
    summaryJson.collection_status !== 'COLLECTED' ||
    summaryJson.gate_status !== 'PASS' ||
    summaryJson.gate_basis !== 'priority_thresholds' ||
    !summaryJson.gate_criteria ||
    summaryJson.gate_criteria.p0_status !== 'MET' ||
    summaryJson.gate_criteria.p1_status !== 'MET' ||
    summaryJson.gate_criteria.overall_status !== 'MET' ||
    !Array.isArray(summaryJson.blockers) ||
    summaryJson.blockers.length > 0
  ) {
    throw new GateError(`${summaryPath} 未满足 TEA 4.10.3 PASS 契约。`);
  }
  const summaryTarget = traceTarget(summaryJson.target);
  if (summaryTarget?.type !== 'story' || summaryTarget.id !== decisionTarget.id) {
    throw new GateError(`${summaryPath} 与 ${decisionPath} 的 target 不一致。`);
  }
  const head = gitHead(worktree);
  const sourceSha = String(summaryJson.source_sha ?? '').toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(sourceSha)) {
    throw new GateError(`${summaryPath} 缺少完整 source_sha。`);
  }
  if (sourceSha !== head.toLowerCase()) {
    const changed = run('git', ['-C', worktree, 'diff', '--name-only', sourceSha, head], worktree)
      .split(/\r?\n/)
      .filter(Boolean);
    if (changed.length === 0 || changed.some((path) => !path.startsWith('_bmad-output/'))) {
      throw new GateError(
        `${summaryPath} 的 source_sha 与最终代码/测试 HEAD 不一致，且 gate 后存在非故事结果改动。`,
      );
    }
  }
  return {
    status: 'pass',
    gate_status: 'PASS',
    run_key: identity.runKey,
    story_id: identity.storyId,
    story_key: identity.storyKey,
    test_design: design,
    test_review: [reviewPath],
    trace: [matrixPath, summaryPath, decisionPath],
  };
}

function scanSecrets(artifactsRoot, planContent) {
  const secrets = Object.entries(process.env)
    .filter(([name]) => /(?:API_KEY|TOKEN|SECRET|PASSWORD)$/i.test(name))
    .map(([, value]) => value)
    .filter((value) => typeof value === 'string' && value.length >= 6);
  if (secrets.length === 0) return;
  const files = listFiles(artifactsRoot);
  const contents = [
    ['plan', planContent],
    ...files.map((file) => [file, readFileSync(join(artifactsRoot, file), 'utf-8')]),
  ];
  for (const [name, content] of contents) {
    if (secrets.some((secret) => name.includes(secret) || content.includes(secret))) {
      throw new GateError('TEA 产物或 story result 包含已知密钥；已阻止交付。');
    }
  }
}

function validateTeaGate(options) {
  const projectRoot = resolve(options.projectRoot);
  const worktree = resolve(options.worktree || projectRoot);
  const planFile = isAbsolute(options.planFile)
    ? resolve(options.planFile)
    : resolve(worktree, options.planFile);
  const { content: planContent, section } = extractPlanSection(planFile, 'TEA Gate');
  const hasWaived = /\bWAIVED\b/i.test(section);
  const hasPass = /\bPASS\b/i.test(section);
  if (hasWaived && hasPass) {
    throw new GateError('## TEA Gate 不能同时声明 PASS 与 WAIVED。', 'tea_gate_blocked');
  }
  if (!hasWaived && !hasPass) {
    throw new GateError('## TEA Gate 必须声明 PASS 或人工流程 WAIVED。', 'tea_gate_blocked');
  }
  if (hasWaived) {
    if (!options.allowManualWaiver) {
      throw new GateError(
        '检测到 WAIVED，但当前不是人工流程显式 waiver 调用。',
        'tea_gate_blocked',
      );
    }
    const waiver = parseWaiver(section);
    return {
      ok: true,
      action: 'validate-tea-gate',
      status: 'waived',
      plan: relative(worktree, planFile),
      waiver,
    };
  }

  const ticket = resolveTicket(projectRoot, options.ticketRef);
  const identity = expectedIdentity(ticket);
  if (!identity) throw new GateError(`无法从工单 ${options.ticketRef} 解析 TEA story identity。`);
  assertTeaSkills(projectRoot, worktree);
  const template = resolveConfig(projectRoot);
  const artifactsRoot = resolve(
    worktree,
    template
      .replaceAll('{project-root}', worktree)
      .replaceAll('{directory_name}', basename(projectRoot))
      .replaceAll('{repo-name}', basename(projectRoot)),
  );
  assertArtifactRoot(artifactsRoot, worktree);
  assertNoBlockingDirty(worktree);
  const result = validateArtifacts({ artifactsRoot, worktree, identity });
  scanSecrets(artifactsRoot, planContent);
  return {
    ok: true,
    action: 'validate-tea-gate',
    ...result,
    test_artifacts: relative(worktree, artifactsRoot).replaceAll('\\', '/') || '.',
  };
}

function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      process.stdout.write(`${usage()}\n`);
      return 0;
    }
    if (!options.planFile || !options.ticketRef) {
      throw new GateError('--plan-file 与 --ticket-ref 为必填参数。', 'tea_gate_blocked');
    }
    const result = validateTeaGate(options);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } catch (error) {
    const result = {
      ok: false,
      action: 'validate-tea-gate',
      status: 'blocked',
      code: error?.code || 'tea_gate_failed',
      error: String(error?.message ?? error),
    };
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}

export { validateTeaGate };
