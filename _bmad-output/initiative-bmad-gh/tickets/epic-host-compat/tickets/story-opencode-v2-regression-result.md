---
title: "OpenCode v2 技能注册回归测试"
type: feature
ticket: 1
created: "2026-12-26"
status: built
baseline_revision: "99cc9e5f830893ee1c6fdb2e44130e135a23647e"
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - .opencode/plugins/bmad-gh.js
  - tests/packaging.test.mjs
  - docs/development/testing.md
  - .github/workflows/ci.yml
  - package.json
  - docs/architecture.md
  - docs/development/development.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-06, INV-1, INV-3, OKR-1

**Problem:** 现有 fake-host 测试只验证 frontmatter 解析和 transform 契约，缺少隔离 npm pack 产物在真实 OpenCode v2 宿主中的技能发现、载荷完整性、单点失败隔离与 CI 可见性。

**Approach:** 修正插件逐条解析与注册的失败隔离；新增隔离打包产物并驱动真实 OpenCode v2 的回归门禁，覆盖正向注册与坏 skill 负向场景，并将结果写入可失败、可阻断合并的 CI 工作流。

## Boundaries & Constraints

**Always:** INV-1 — `skills/` 下 `SKILL.md` 是唯一内容来源，门禁动态发现全部 skill 并核对打包产物；INV-3 — 保持 Codex 与 OpenCode v2 的现有清单、入口与启动契约不变。

**Never:** 不修改 `skills/**/SKILL.md`、Codex 清单、BMAD 模块清单和既有 fake-host 解析用例；不以 fake-host 结果替代真实宿主证据；不实现 story 1.2 的宿主无关契约或参考骨架；不修改被 guardrail 禁止的 `.github/workflows/ci.yml`。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-01 | 正常发现 | 隔离目录解包 `npm pack` 产物并由真实 OpenCode v2 加载 | 注册 id 集合等于打包产物全部 `skills/*/SKILL.md`，启动日志无插件错误 | 缺项、多项或启动错误时报告失败并非零退出 |
| E01-REQ-02 | 载荷完整性 | 读取真实宿主注册清单 | 每项含稳定 id、非空 description、绝对 `SKILL.md` 路径与去 frontmatter 正文 | 报告具体 id 与失败字段并阻断 |
| E01-REQ-03 | 单点失败隔离 | 注入缺少 description 的临时 skill，或宿主拒绝一个条目 | 其余 skill 继续注册；诊断包含坏条目 id 与错误原因 | 解析或 `editor.add` 异常不得中断其他条目 |
| E01-REQ-06 | CI 兼容门禁 | 运行通过、故意失败与宿主不可用场景 | 报告记录 OpenCode v2 的 passed/failed/blocked；非 passed 返回非零 | 宿主缺失或非 v2 明确标记环境阻断，不得静默跳过 |
| INV-1 | 单一事实源 | 比较仓库与打包产物 skill id 集合 | 两者完全一致，预期正文独立取自源 `SKILL.md` | 漂移时门禁失败 |
| INV-3 | 宿主隔离 | 检查现有 manifest 与包入口 | 不改动 Codex/BMAD 清单、`package.json` 入口或既有解析测试 | 越界修改在评审中阻断 |

</frozen-after-approval>

## Code Map

- `.opencode/plugins/bmad-gh.js` — 保留 `parseSkill`、`loadSkills` 与默认导出；`parseSkill` 返回绝对路径；`setup` 先枚举目录 id，再在逐条 `try/catch` 内解析并 `editor.add`，失败记录 `[bmad-gh] skipped skill <id>: <reason>` 后继续。
- `scripts/opencode-v2-regression.mjs` — 新增真实宿主门禁：校验 `opencode --version` 主版本为 2，隔离 `HOME`/XDG/npm 缓存执行 `npm pack`、解包和 `opencode plugin add`，读取真实宿主清单，校验正负向场景并输出 JSON 报告与 `GITHUB_STEP_SUMMARY`。
- `tests/bmad-gh/opencode-v2-host.test.mjs` — 新增门禁契约测试：通过、缺项、载荷损坏、宿主拒绝、安装失败、探针不支持、宿主缺失与 v1/v3 阻断，以及工作流/包脚本/Biome 静态断言。
- `tests/fixtures/fake-opencode.mjs` — 仅用于测试门禁分支的 OpenCode CLI 替身；不进入发布包，不作为真实宿主通过证据。
- `.github/workflows/opencode-v2-regression.yml` — 因 `ci.yml` 受 guardrail 保护，新增独立门禁工作流；push/pull_request 覆盖 `**` 分支，最小只读权限，固定 action SHA，安装 OpenCode v2 并上传报告。
- `package.json`、`biome.json` — 增加 `test:opencode-v2` 脚本并把 `scripts/**/*.mjs` 纳入 Biome；不改版本与发布入口。
- `docs/development/testing.md`、`docs/architecture.md`、`docs/development/development.md` — 记录隔离宿主门禁命令、报告/退出码、CI 工作流与真实宿主边界，移除“CI 不安装 OpenCode v2”的过期说明。

## Tasks & Acceptance

**Execution:**
- [x] `.opencode/plugins/bmad-gh.js` — 实现逐条解析/注册隔离与绝对路径 — 满足 E01-REQ-02/03。
- [x] `scripts/opencode-v2-regression.mjs` — 实现隔离打包、真实宿主加载清单读取、载荷/负向校验、报告与退出码 — 满足 E01-REQ-01/02/03/06。
- [x] `tests/fixtures/fake-opencode.mjs`、`tests/bmad-gh/opencode-v2-host.test.mjs` — 覆盖门禁通过/失败/阻断与插件失败隔离矩阵 — 防止门禁静默通过或误报通过。
- [x] `.github/workflows/opencode-v2-regression.yml`、`package.json`、`biome.json` — 接入可失败 CI 门禁与本地命令 — 满足 E01-REQ-06。
- [x] `docs/development/testing.md`、`docs/architecture.md`、`docs/development/development.md` — 更新中文运行与边界文档 — 保持维护者可复现。

**Acceptance Criteria:**
- E01-REQ-01: WHEN 真实 OpenCode v2 从隔离 npm pack 产物加载 bmad-gh 插件，THEN 插件 shall 注册打包产物 `skills/*/SKILL.md` 的全部 id，且启动日志无插件错误。
- E01-REQ-02: WHEN 插件注册任一 skill 条目，THEN 条目 shall 含稳定 id、非空 description、绝对 `SKILL.md` 路径与去 frontmatter 正文。
- E01-REQ-03: IF 单个 skill 无法解析或宿主拒绝注册，THEN 插件 shall 记录含 id 与原因的诊断并继续注册其余 skill。
- E01-REQ-06: WHEN CI 完成一次变更验证，THEN 报告 shall 记录 OpenCode v2 状态，且 failed/blocked 时命令返回非零并阻断合并。
- INV-1 / INV-3: 门禁 shall 动态读取打包后的 `skills/`，且不修改既有 skill 正文、宿主清单、入口或解析用例。

## Implementation Notes

- 插件在 `.opencode/plugins/bmad-gh.js` 中保持 `parseSkill`、`loadSkills` 与默认导出不变；`parseSkill` 返回绝对 `SKILL.md` 路径，`setup` 先按目录排序枚举 id，再在逐条 `try/catch` 内解析并 `editor.add`。解析失败或宿主拒绝时输出 `[bmad-gh] skipped skill <id>: <reason>` 并继续注册其余条目。
- `scripts/opencode-v2-regression.mjs` 校验 `opencode --version` 主版本严格为 2，在隔离 `HOME`/XDG/npm 缓存中执行真实 `npm pack`、解包与 `opencode plugin add`。门禁动态发现仓库全部 10 个 `skills/*/SKILL.md` 并核对打包产物 id 集合；预期 `description`/`content` 直接复用插件 `parseSkill`，确保 INV-1 以源 `SKILL.md` 与插件解析器为唯一事实源。
- 清单选择按预期健康 skill id 与完整 `description`/`path`/`content` 字段计分，同分偏好较晚候选，避免前置日志噪声误选；正向校验覆盖 id 集合、启动错误、description 漂移、路径绝对性/后缀/可读性与正文一致性。
- 负向阶段从解包副本重新打包并注入排序在健康 skill 之前的 `a-broken-opencode-smoke`，验证坏条目未注册、其余 skill 完整，且诊断含坏 id 与原因。门禁输出 JSON 报告与 `GITHUB_STEP_SUMMARY`，退出码固定为 `0`（passed）、`1`（failed）、`2`（blocked）。
- `tests/bmad-gh/opencode-v2-host.test.mjs` 与仅用于门禁分支的 `tests/fixtures/fake-opencode.mjs` 覆盖通过、缺项、额外项、载荷字段/路径/正文损坏、description 漂移、安装失败、探针不支持、宿主拒绝、负向隔离失败、噪声清单、源/打包漂移、宿主缺失与 v1/v3 阻断；fake-host 仅验证门禁分支，不作为真实宿主证据。
- `.github/workflows/opencode-v2-regression.yml` 因 `.github/workflows/ci.yml` 受 guardrail 保护而独立新增：push/pull_request 覆盖 `**` 分支、`contents: read`、固定 action SHA、安装真实 `@opencode/cli@2`、始终上传报告，回归步骤本身失败即阻断。`package.json` 增加 `test:opencode-v2`，`biome.json` 纳入 `scripts/**/*.mjs`，三份中文开发/架构/测试文档同步更新。
- 评审执行 Quick 评审与 fresh verification-gap sweep；所有已确认发现均为 `patch` 级并已修复（见 Review Triage Log），无 `defer` 项，未触发计划回退。`tests/packaging.test.mjs`、`skills/**`、Codex/BMAD 清单、`index.js` 与受保护工作流未改动。

## Plan Change Log

无。评审发现均通过 `patch` 级实现与测试修复处理，未改变冻结意图或计划范围。

## Review Triage Log

| Finding | Verdict | Evidence | Route |
| --- | --- | --- | --- |
| `scripts/opencode-v2-regression.mjs:20` 的坏 skill id 为 `zz-broken-opencode-smoke`，排在所有健康 skill 之后 | `medium` | `discoverSkillIds` 与插件 `listSkillIds` 都按目录名排序；坏条目排最后时，负向场景无法证明插件在解析失败后仍继续注册剩余条目，遇到错误即中止的实现也能通过真实宿主门禁。 | `patch` |
| `scripts/opencode-v2-regression.mjs:683-686` 与 `validatePositive` 只检查 description 非空，不比对源文件 | `medium` | `docs/development/testing.md` 明确承诺以源 `SKILL.md` 作为 description 与正文预期值，但门禁只检查非空，非空 description 漂移会通过，削弱 INV-1 的单一事实源证据。 | `patch` |
| `scripts/opencode-v2-regression.mjs:144-145,418-421` 会接受输出中的首个 JSON 数组作为 manifest | `medium` | 带日志噪声的真实宿主输出若先出现无关 JSON 数组，`normalizeManifest` 会原样接受并被 `.find(Boolean)` 选中，导致有效注册被误判为失败。 | `patch` |
| `scripts/opencode-v2-regression.mjs:85-152` 复制了一套 YAML description 解析器，折叠块标量行为与插件不一致 | `medium` | 插件 `parseSkill` 对 `>` 折叠、空行和额外缩进的处理与脚本自实现的 `readSkillDescription` 不同；合法块标量 skill 会在门禁中误报 E01-REQ-02 失败，违背 INV-1 的单一事实源。已改用插件 `parseSkill` 计算预期 `description`/`content`，并新增折叠块标量回归测试。 | `patch` |
| `scripts/opencode-v2-regression.mjs:472-492` 的 `selectManifest` 只按含 `id` 记录数计分，且同分保留较早候选 | `medium` | 前置噪声日志数组若包含不少于真实清单的含 `id` 记录（尤其是同 id 但字段不完整的记录），旧实现可能选中噪声并误判注册结果。已改为按预期健康 skill id 与完整的 `description`/`path`/`content` 字段计分，同分偏好较晚候选，并新增等长 `id` 噪声回归测试。 | `patch` |
| verification-gap：`validatePositive` 的绝对路径校验（`scripts/opencode-v2-regression.mjs:552`）没有负向测试 | `medium` | fake 宿主只支持缺项、额外项、损坏 description/content 与拒绝注册，无法返回相对路径或错误后缀；删除绝对路径/后缀/可读检查后现有测试仍全部通过，真实宿主返回相对路径时 E01-REQ-02 会静默通过。 | `patch` |
| verification-gap：E01-REQ-02 正文完整性校验被 description 失败掩盖（`scripts/opencode-v2-regression.mjs:563,574`） | `medium` | 现有损坏场景同时置空 description 并破坏 content，只断言 `empty description`；删除 content 比较后该场景仍因空 description 失败，真实宿主返回未去 frontmatter 正文时无法被测试识别。 | `patch` |
| verification-gap：E01-REQ-03 负向校验失败分支没有直接覆盖（`scripts/opencode-v2-regression.mjs:592,834`） | `medium` | 现有用例只断言 E01-REQ-03 passed；将 `validateNegative` 改为无条件通过后，正向/宿主拒绝用例仍会因其他检查失败而整体失败，无法发现真实宿主在负向阶段错误注册坏 skill 或漏掉健康 skill。 | `patch` |
| verification-gap：INV-1 的源正文基准与打包漂移没有验证（`scripts/opencode-v2-regression.mjs:711,729`） | `medium` | 所有测试中源 `skills/` 与打包产物内容始终相同；若预期内容改从 `unpackedDir/skills` 读取，测试仍全部通过，无法保证预期值独立取自源 `SKILL.md`。 | `patch` |
| verification-gap：E01-REQ-06 的失败/阻断路径报告文件未验证（`scripts/opencode-v2-regression.mjs:967`） | `medium` | 只有通过场景检查 `--report` 文件输出；若失败或阻断路径不写报告，现有测试仍通过，但 CI 上传步骤拿不到诊断 JSON。 | `patch` |

## Design Notes

- 插件继续导出 `parseSkill` 与 `loadSkills`，避免破坏已有 fake-host 解析用例；只有 `setup` 改为逐条解析与注册，且错误文本使用稳定前缀 `[bmad-gh] skipped skill <id>:`，便于真实宿主诊断与门禁断言。
- 门禁退出码固定为 `0`（passed）、`1`（failed）、`2`（blocked）；JSON 报告和 `GITHUB_STEP_SUMMARY` 都记录 E01-REQ-01/02/03/06。探针只调用真实 `opencode` 可执行文件；默认探测命令集中配置，并允许通过 `OPENCODE_V2_SKILLS_ARGS` 适配具体 v2 版本，但绝不能把 fake fixture 带入 workflow。
- 仓库当前有 10 个 `SKILL.md`（9 个成员 skill 与 `bmod-bmad-gh`），门禁动态断言全部条目，不写死工单验证表中的历史数字 `8`。
- 负向阶段从正向打包解包副本重新 pack，注入缺少 description 的临时 skill，验证坏条目未注册、其余条目完整且诊断含坏 id 与原因。
- 预期载荷直接调用插件 `parseSkill` 生成，避免门禁与宿主解析器形成两套 YAML 语义；正向测试通过临时仓库 `prepack`/`postpack` 注入打包漂移，确保预期值确实来自源 `SKILL.md`。
- 清单评分优先匹配预期健康 id 与完整载荷字段，再以较晚候选打破同分；`tests/fixtures/fake-opencode.mjs` 支持路径、正文与负向阶段故障注入，且不会进入发布包。

## Verification

**Executed:**
- `node --check` 覆盖 `.opencode/plugins/bmad-gh.js`、`scripts/opencode-v2-regression.mjs`、`tests/bmad-gh/opencode-v2-host.test.mjs`、`tests/fixtures/fake-opencode.mjs` — 全部退出 0。
- `git diff --check` — 退出 0。
- 在临时 `/tmp` Vitest 兼容加载器与 Node pipe workaround 下（不修改仓库文件）：`tests/bmad-gh/opencode-v2-host.test.mjs` 32/32、`tests/packaging.test.mjs` 37/37、`tests/bmad-gh/skills.test.mjs` 96/96 通过。
- `node scripts/opencode-v2-regression.mjs --help` — 退出 0，输出用法与退出码 `0/1/2`。
- `node scripts/opencode-v2-regression.mjs --report /tmp/opencode-v2-report.json` — 退出 2，`status=blocked`，原因 `OpenCode v2 executable not found: opencode`（本地无真实 OpenCode v2；不记为通过）。
- `env npm_config_cache=/tmp/bmad-gh-npm-cache npm_config_logs_dir=/tmp/bmad-gh-npm-logs npm pack --dry-run --json` — 36 个文件；包含 10 个 `skills/*/SKILL.md`、`.opencode/plugins/bmad-gh.js` 与 `index.js`，不含 `scripts/`、`tests/`、`.github/`。
- `python3 _bmad/scripts/resolve_config.py --project-root . --check` — `ok=true`；`tickets.py status` 与 `tickets.py trace` — `clean=true`，`covers_drift=[]`，`dangling_covers=[]`。

**Environment blockers (not counted as passed):**
- `npm test` 与 `npm run check` 均退出 127（`vitest: not found`、`biome: not found`）；`npm ci --offline` 因缓存缺少 `why-is-node-running` 返回 `ENOTCACHED`。需在具备依赖/网络的 CI 或维护者环境执行完整 Vitest 与 Biome。
- 临时 harness 下 `autopilot-engine`、`autopilot-policy`、`sync-github-status` 因缺少 Vitest `beforeEach`、无安全非 `/tmp` 临时目录、只读 git 元数据等环境/工具限制而失败；本任务未修改这些模块，不将其记为本次回归。
- 真实 OpenCode v2 宿主未在本地验证：门禁默认探测命令需在 CI 的 `@opencode/cli@2` 环境确认真实输出；如具体 v2 版本命令不同，使用 `OPENCODE_V2_SKILLS_ARGS`/`--probe-args` 适配。CI 报告须通过工作流上传，且分支保护需将该 workflow 检查设为必需项以阻断合并。
- 沙箱 `.git` 元数据只读，无法本地提交；改动保留在工作树交由 Autopilot 校验与提交。
- 历史失败上下文（PR #9 revision `9696ff2`）未报告任何 failed checks 或错误摘要，无额外根因可修复。

**Manual checks:**
- 已确认 `.opencode/plugins/bmad-gh.js` 的解析异常与 `editor.add` 异常均按条目隔离，既有 `parseSkill`/`loadSkills` 导出与 `index.js` 入口不变。
- 已确认 workflow 使用完整 40 位 SHA 与 tag 注释、`contents: read`、`push`/`pull_request` 覆盖 `**`、不引用 fake host 或 fixture、回归步骤无 `continue-on-error`；仅安装步骤可继续以生成结构化 `blocked` 报告。
- 已确认 `skills/**`、Codex/BMAD 清单、`tests/packaging.test.mjs`、`.github/workflows/ci.yml` 等禁止或受保护路径未被修改。


## Code Review

### 2026-12-26

- **等级：** high（非交互、fixes=apply）；10 个独立评审镜头 + 1 次 gap sweep，全部覆盖完成，`failed_layers` 为空。

**Patch（已应用并验证）**

- [x] [Review][Patch] 门禁 manifest 选择接受空/无关 JSON 数组并错误计分 [scripts/opencode-v2-regression.mjs:409,437]
- [x] [Review][Patch] 负向阶段 blocked 探针丢弃正向阶段失败 [scripts/opencode-v2-regression.mjs:819,848]
- [x] [Review][Patch] 路径后缀失败后仍读取宿主路径并重复报错 [scripts/opencode-v2-regression.mjs:552]
- [x] [Review][Patch] README OpenCode v2 插件段落过期 [README.md:52]
- [x] [Review][Patch] 门禁分支缺少契约测试：文件漂移读回、重复 id、负向多余 skill、安装回退、非法 CLI 参数 [tests/fixtures/fake-opencode.mjs, tests/bmad-gh/opencode-v2-host.test.mjs]

**Decision Needed**

- [ ] [Review][Decision] `engines.opencode: ">=2.0.0"` 与门禁阻断 v3 契约漂移 — Options: 将 `package.json` 与 `package-lock.json` 的 `engines.opencode` 改为 `>=2.0.0 <3`（或 `^2.0.0`）；或保持现状并在文档标注 v3 不支持。Recommended: 改为 v2-only 范围 — 与 README「仅支持 v2」及门禁一致。
- [ ] [Review][Decision] 门禁 `discoverSkillIds`/`stripFrontmatter` 与插件 `listSkillIds`/`FRONTMATTER_RE` 重复实现 — Options: 从插件导出共享 helper 并在门禁复用（新增公共导出）；或接受小范围重复。Recommended: 导出并复用 `listSkillIds` — 强化 INV-1 单一事实源，但会增加插件公共 API。

**Rejected**

- `validatePositive` 未校验 `name` 字段 — E01-REQ-02 仅要求 id/description/path/content，非缺陷。
- 测试断言 `BROKEN_SKILL_ID < EXPECTED_SKILLS[0]` 被指为脆断言 — 实为负向隔离证明所必需（坏条目须排序在健康条目之前）；保留并补加 `not.toContain` 守卫。
- workflow 中 `blocked` 令 CI 失败（安装失败 → exit 2）— 设计上的 fail-closed，非缺陷。
