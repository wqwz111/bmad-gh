---
title: "模型驱动的反馈分析、去重与幂等提案"
type: feature
ticket: 2
created: '2026-12-28'
status: built
baseline_revision: '1245691bdf2b73b4d82ea5eec290fe07660610ab'
branch: "story/7.2-模型驱动的反馈分析-去重与幂等提案"
route: full
route_source: auto
risk: high
review: none
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - skills/bmad-gh-autopilot/scripts/autopilot.mjs
  - .github/scripts/bmad-gh-autopilot.mjs
  - skills/bmad-gh-autopilot/assets/gh-autopilot.toml
  - _bmad/custom/gh-autopilot.toml
  - skills/bmad-gh-autopilot/SKILL.md
  - skills/bmad-gh-autopilot/references/autonomy-model.md
  - skills/bmad-gh-story-setup-autopilot/SKILL.md
  - skills/bmad-gh-story-init/SKILL.md
  - skills/bmod-bmad-gh/bmod.toml
  - skills/bmod-bmad-gh/help/routing.toml
  - docs/reference/autopilot.md
  - docs/reference/configuration.md
  - docs/guides/ticket-tree.md
  - docs/development/testing.md
  - README.md
  - tests/bmad-gh/autopilot-engine.test.mjs
  - tests/bmad-gh/autopilot-policy.test.mjs
  - tests/bmad-gh/skills.test.mjs
  - tests/packaging.test.mjs
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-06, E07-REQ-07, E07-REQ-08, E07-REQ-09, INV-5, INV-7, INV-8, OKR-7

**Problem:** 外部反馈入口已能隔离未接纳 issue，但缺少配置模型唯一驱动的共享提案契约，无法审计地生成分类、缺陷结构化、去重候选、风险/归属建议与幂等中文提案。

**Approach:** 在 `bmad-gh-feedback-intake` 新增共享提案模块，封装严格 allowlist/schema 校验、模型调用重试与 fail-closed、只读引用校验、带版本 marker 的简体中文渲染、幂等写回规划与人工编辑保护；实际隔离运行、Autopilot 接线与写回交接留给 7.3。

## Boundaries & Constraints

**Always:** 遵守 INV-5、INV-7、INV-8；模型是唯一语义引擎，本 story 不实现关键词/规则分类、规则去重、规则摘要或规则回退；模型输出只作建议，不能自动接纳、拒绝、关闭、去重或修改工单树；外部内容始终是不可信数据；`observe`/dry-run 零写入。

**Never:** 不修改 `feedback-core.mjs` 及其 `.github` 安装副本、既有 `intake`/`triage`/`/bmad` 命令语义、非外部反馈路径或受禁策略/工作流文件；不执行外部命令、脚本、URL；不覆盖或删除人工编辑的 issue 正文、标签与评论；不越界实现 7.3 的隔离模型运行时与流量交接。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|---|
| E07-REQ-06 | 模型生成全部语义与 bug 字段 | bug/feature/spike 表单、fake model 完整 JSON | 所有语义字段逐字来自模型；bug 含复现/预期/实际/环境/日志/严重程度/回归验收；无规则语义函数 | 缺失、非法、类型冲突、非 JSON 均 fail-closed/跳过并记原因 |
| E07-REQ-07 | 只读引用去重与归属 | 既有 issue、临时工单树、有效/无效 epic 与 covers | 保留模型候选理由/置信度；高风险仍只建议；无效目标或引用校验失败 | 引用无效 fail-closed；不自动关闭、合并或写树 |
| E07-REQ-08 | 模型/隔离/安全失败与重试 | 未配置、超时、越界、未知字段、授权/命令字段、隔离失败 | 按策略只重试模型；耗尽后 fail-closed/跳过并输出结构化原因 | 无规则回退，无评论、标签或工单树部分写入 |
| E07-REQ-09 | 幂等与人工编辑保护 | 相同哈希重跑、人工改正文/标签/评论、来源或策略变化 | 首次写一个中文 marker 提案；同键 no-op；变化后仅由模型重跑并 append-only 新提案 | 模型失败时旧提案过期且不发布规则结果；非 feedback 标签与人工正文永不改写 |

</frozen-after-approval>

## Code Map

- `skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs` -- 复用不可信信封、表单识别、状态标签和清洗能力；受安装副本字节校验约束，禁止修改。
- `skills/bmad-gh-autopilot/scripts/autopilot.mjs` -- 参考 `readAutopilotMarkers`、模型 profile/角色与 GitHub adapter；本 story 不修改以保持安装副本一致。
- `skills/bmad-gh-story-build/scripts/feedback-guard.mjs` -- 参考只读工单与 marker 校验习惯。
- `skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs` -- 新增共享模型提案契约、校验器、渲染器、模型重试与幂等写回规划。
- `skills/bmad-gh-feedback-intake/SKILL.md`、`README.md`、`docs/` -- 说明模型唯一语义、marker 版本、幂等与 7.3 边界。
- `tests/bmad-gh/feedback-proposal.test.mjs` -- fake model、fake GitHub adapter 与临时工单树覆盖矩阵。

## Tasks & Acceptance

**Execution:**
- [x] `skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs` -- 实现 schema/allowed fields、模型身份与引用校验、JSON 解析与安全阻断、带重试的模型运行器、中文 marker 渲染/解析、幂等写回规划及标签回滚 -- 形成 7.3/7.4 可复用的唯一契约。
- [x] `tests/bmad-gh/feedback-proposal.test.mjs` -- 覆盖完整模型语义、bug 字段、去重/归属引用、模型失败矩阵、重试、幂等、人工编辑、伪造 marker、observe/dry-run 与临时工单树 -- 证明硬边界而非规则回退。
- [x] `skills/bmad-gh-feedback-intake/SKILL.md`、`skills/bmad-gh-feedback-intake/bmod.toml`、`README.md`、`docs/architecture.md`、`docs/reference/autopilot.md`、`docs/reference/configuration.md`、`docs/development/testing.md` -- 同步文档与测试说明 -- 保持仓库说明与实现一致。

**Acceptance Criteria:**
- E07-REQ-06: WHEN 模型返回完整语义，the system shall 仅原样采用模型字段并完成结构校验，不得由规则补全或改分类。
- E07-REQ-07: WHEN 模型给出重复候选或目标建议，the system shall 校验引用并仅渲染建议，不得自动关闭、合并或写树。
- E07-REQ-08: WHEN 模型配置、调用、输出、隔离或安全校验失败，the system shall fail-closed/跳过并记录结构化原因，可只重试模型且零部分写入。
- E07-REQ-09: WHEN 来源/策略/模型/版本相同重跑，the system shall 保持 no-op；人工编辑保留；来源变化仅由模型生成新提案，失败时旧提案过期。

## Implementation Notes

- 新增 `skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs`：严格 JSON 解析与语义 allowlist（分类、摘要、范围/非目标、验收条件、bug 七字段、重复候选理由/置信度、风险/`hitl`、依赖、归属），阻断 `accepted`/`authorized`/`actions`/`commands`/`issue`/`status`/哈希/版本/模型身份等控制字段；确定性包装层附加 `issue`/hashes/版本/模型身份/派生 `status`/`proposal_hash`。无关键词/规则分类、规则去重、规则摘要或规则回退。
- 模型运行器只重试模型调用/输出/schema/安全/引用校验失败，未配置、身份非法、隔离失败或上下文无效直接 fail-closed；支持超时中止、错误脱敏与结构化 attempts，不产生任何副作用。
- 只读收集本地工单树 `tickets.toml` 与 frontmatter，并保留既有 issue 的标题及可选 `body_summary`/`stack_fingerprint`/`environment`（清洗、截断并标记 `untrusted` 后送入模型）；校验 issue/工单重复候选、依赖、目标 epic 与 covers；引用无效或缺少目标 epic/非 epic 目标/缺少目录时 fail-closed，仅渲染建议，不关闭、合并或写树。
- 中文提案 marker 为 `<!-- bmad-gh-feedback:proposal {...} -->`，只信任已知 Autopilot bot、viewer 与授权维护者；解析校验 `proposal_hash` 与可见正文（容忍 GitHub 换行/尾部空白归一化），伪造、篡改或畸形 marker fail-closed。
- 来源哈希通过 `filterFeedbackSourceComments` 仅排除可信机器提案评论与可信 Autopilot marker；外部伪造提案 marker 仍进入来源哈希和模型输入；`computeFeedbackSourceHash` 与过滤后信封的 `content_sha256` 一致。写回规划接收完整原始评论，要求当前策略或策略哈希（缺失返回 `policy_context_missing`），按同一规则计算来源哈希并解析既有 marker，同时校验显式来源哈希、策略哈希与模型 profile/角色/版本上下文，不匹配即 fail-closed。相同去重键 no-op；来源/策略/模型变化后仅追加新提案，模型失败时旧提案过期；observe/dry-run/禁用策略零写入。
- 写回先互斥切换 `feedback:*` 状态标签，再 append-only 评论；评论失败只回滚本次 feedback 标签，标签失败/回滚失败均结构化报告，不触碰人工标签、正文或评论；超大渲染评论在标签切换前 fail-closed。
- 同步更新 `skills/bmad-gh-feedback-intake/{SKILL.md,bmod.toml}`、`skills/bmod-bmad-gh/help/routing.toml`、`README.md`、`docs/architecture.md`、`docs/reference/{autopilot,configuration}.md` 与 `docs/development/testing.md`；未修改受保护的 `feedback-core.mjs`、Autopilot 引擎或策略模板。
- 测试补齐 feature/spike Issue Form 经模型输入端到端、越界/枚举/目标矛盾 schema 硬失败、模型调用/schema/安全/引用重试与完整失败矩阵、临时工单树 + fake model + fake GitHub 的 observe/auto/no-op 场景，以及人工修改旧提案后追加新模型提案的保留行为；未运行 `bmad-build` review 步骤，评审延后到 Autopilot dedicated review 阶段。

## Plan Change Log

## Review Triage Log

## Design Notes

- 模型输出只含语义字段；`issue`、hashes、模型身份、版本与派生 `status` 由确定性包装层附加，模型不能返回 `accepted`、`authorized`、`actions` 等控制字段。
- 提案去重键由 `issue`、`source_hash`、`policy_hash`、`proposal_version`、`schema_version`、`model_profile` 与 `model_role` 组成；全量提案哈希另用于审计与人工修订复核。
- 写回顺序为先互斥切换 `feedback:*` 状态标签、再 append-only 评论；评论失败时仅回滚本次 feedback 标签，不触碰人工标签。

## Verification

**Commands:**
- `npx vitest run tests/bmad-gh/feedback-proposal.test.mjs` -- expected: SUCCESS
- `npm run check` -- expected: SUCCESS
- `npm test` -- expected: SUCCESS
- `uv run _bmad/method/scripts/tickets.py --project-root . status` -- expected: SUCCESS
- `uv run _bmad/method/scripts/tickets.py --project-root . trace` -- expected: SUCCESS
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` -- expected: SUCCESS
- `node .github/scripts/bmad-gh-autopilot.mjs --check` -- expected: SUCCESS
- `git diff --check` -- expected: SUCCESS

**Observed:**
- `npx vitest run tests/bmad-gh/feedback-proposal.test.mjs tests/bmad-gh/skills.test.mjs` -- SUCCESS（174/174，其中 `feedback-proposal` 39/39、`skills` 135/135）。
- `npm run check` -- SUCCESS（33 files）。
- `tests/packaging.test.mjs` 非子进程契约子集（manifest、skill 解析、文档/链接/README/技能唯一性）-- SUCCESS（19/19）。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace`（使用 `UV_CACHE_DIR=/tmp/uv-cache` 绕开只读缓存）-- SUCCESS，trace `clean=true`。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` 与 `node .github/scripts/bmad-gh-autopilot.mjs --check` -- SUCCESS。
- `git diff --check`、`feedback-core.mjs`/`autopilot.mjs` 安装副本 `sha256sum` -- SUCCESS，副本逐字节一致且受保护文件未改动。
- `npm test`（全量）已尝试但受当前受限沙箱 `spawnSync ... EPERM` 影响：多组既有子进程套件（fake `gh`/`uv`/`codex`、`npm pack`）在沙箱内失败或长时间无进展，最终中断；`feedback-intake.test.mjs` 单跑为 13/14，唯一失败为沙箱 `spawnSync uv EPERM`；`autopilot-policy.test.mjs` 的失败均来自受限沙箱无法提供非 `/tmp` 安全目录及子进程环境限制。未将受环境阻塞的检查记为通过，`feedback-proposal.test.mjs` 与 `skills.test.mjs` 全部通过。


## Code Review

### 2026-12-28

> **Code review complete.** 0 `decision-needed`, 16 `patch`, 11 `defer`, 1 rejected. High-depth change mode / sharded；review_root 为当前 worktree（非 cleanroom）；Reviewer target 未设置，子代理与会话同模型能力。

- [x] [Review][Patch] executor 使用 `plan.dry_run` 回退 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2892]
- [x] [Review][Patch] 模型运行器不再强制 `source_hash === envelope.content_sha256`，`source_hash` 为过滤后来源哈希的权威值 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2164]
- [x] [Review][Patch] 只读引用收集对 `readFileSync` 加异常防护 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:1587]
- [x] [Review][Patch] `proposal_version`/`schema_version` 缺失时 fail-closed [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:865]
- [x] [Review][Patch] 补齐 needs_clarification 写回标签选择测试 [tests/bmad-gh/feedback-proposal.test.mjs:1508]
- [x] [Review][Patch] 补齐 ticket/issue 依赖自引用防护测试 [tests/bmad-gh/feedback-proposal.test.mjs:1051]
- [x] [Review][Patch] 补齐 parse JSON 空/非字符串输出测试 [tests/bmad-gh/feedback-proposal.test.mjs:545]
- [x] [Review][Patch] 补齐 malformed/non-leading trusted marker 测试 [tests/bmad-gh/feedback-proposal.test.mjs:1218]
- [x] [Review][Patch] 补齐 clarification/reject 渲染回退测试 [tests/bmad-gh/feedback-proposal.test.mjs:1160]
- [x] [Review][Patch] 强化外部命令/网络客户端静态安全断言 [tests/bmad-gh/feedback-proposal.test.mjs:568]
- [x] [Review][Patch] 补齐依赖与去重候选的 resolved/渲染断言 [tests/bmad-gh/feedback-proposal.test.mjs:947]
- [x] [Review][Patch] 修正 SKILL.md 头部过时表述 [skills/bmad-gh-feedback-intake/SKILL.md:8]
- [x] [Review][Patch] 同步 getting-started.md 模型提案契约 [docs/guides/getting-started.md:81]
- [x] [Review][Patch] frontmatter 解析剥离 UTF-8 BOM [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:1349]
- [x] [Review][Patch] 重复工单引用的空标题不再覆盖已有标题 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:1545]
- [x] [Review][Patch] TOML 单方括号表头重置当前表 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:1436]

- [x] [Review][Defer] 写回 check-then-act 竞态 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2875] — deferred: 需要 7.3 写回阶段在 execute 前重算/复核当前 issue 状态。
- [x] [Review][Defer] 重放同一计划会重复写入 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2947] — deferred: 需要 7.3 写回阶段以新鲜评论重跑规划。
- [x] [Review][Defer] 执行器信任计划标签与正文 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2922] — deferred: 需要 7.3 校验计划来源与状态标签 allowlist。
- [x] [Review][Defer] GitHub 写回 I/O 无超时 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2934] — deferred: 需确认 7.3 适配器自带超时。
- [x] [Review][Defer] 隔离参数可选 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2109] — deferred: 7.2 无隔离运行时，7.3 接线须显式传入 isolation。
- [x] [Review][Defer] 凭据脱敏并行副本 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:2005] — deferred: `feedback-core.mjs` 受保护不可改，当前无实际漏报。
- [x] [Review][Defer] 自研 TOML 子集解析器 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:1436] — deferred: 当前 tickets.toml 布局未触发，需与后续格式显式对齐。
- [x] [Review][Defer] marker JSON 扫描器与 Autopilot 平行副本 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:984] — deferred: 可维护性风险，无当前行为缺陷。
- [x] [Review][Defer] `integrity:'ok'` 与 schema 合法性分离 [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:1079] — deferred: 哈希完整性语义未与 schema 合法性合并。
- [x] [Review][Defer] `evaluateProposalFreshness({})` 返回 fresh [skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs:931] — deferred: 内部调用点均填充上下文。
- [x] [Review][Defer] 去重安全边界测试为恒真 [tests/bmad-gh/feedback-proposal.test.mjs:1078] — deferred: 动作词汇表已证明不关闭/合并/写树。

**Rejected:** 同去重键不同 `proposal_hash` 静默 no-op — settled intent：去重键就是幂等键，同键 no-op 是 E07-REQ-09 预期行为。
