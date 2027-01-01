---
name: bmad-gh-autopilot
description: 'Use when operating, auditing, or installing BMAD Autopilot（BMAD 仓库自动消费 issues）：校验一仓一策、生成计划、处理 /bmad 命令与生命周期、管理租约并执行受控消费。'
---

# BMAD Autopilot：策略、计划、租约与受控消费

BMAD Autopilot 是 bmad-gh 默认集成并启用的统一 issue-first Intake 控制器与受控执行器。它把 GitHub Issues、BMAD v7 工单树、隔离模型 proposal、评论控制事件、Codex CLI、模型 profile、时间窗、租约、评审与 PR 生命周期串成可审计流程。控制面只使用可信评论命令/marker、公开类型/状态/gate 标签、assignee 与 Issue 关闭状态，不创建或依赖任何 `autopilot:*` 内部标签。

这是内部与运行 skill。`bmad-gh-story-init` 默认调用 `bmad-gh-story-setup-autopilot` 的幂等安装器写入 workflow、策略与脚本，Autopilot 随仓库初始化默认集成；日常维护者可用 `plan`、`handle`、`consume` 与 `summary` 子命令审计或执行。运行脚本与 `bmad-gh-github-ops/scripts/github-core.mjs` 共享仓库解析、PR 检查评估、失败摘要与清洗语义，并与 `bmad-gh-feedback-intake/scripts/` 共享外部反馈非语义边界、提案校验、写回与显式接纳语义；安装时同时复制同字节的 `.github/scripts/github-core.mjs`、`.github/scripts/feedback-core.mjs`、`.github/scripts/feedback-proposal.mjs`、`.github/scripts/feedback-analysis.mjs`、`.github/scripts/feedback-pipeline.mjs` 与 `.github/scripts/feedback-acceptance.mjs`。

**运行位置：** 主检出、`main` 分支。

## 前置条件

- BMAD v7.2.1+、Method 模块、已提交的 `_bmad/` 与 Sofia 的 GitHub Issues store。
- **TEA 4.10.3**（`bmad-tea@bmad`）已安装，且 `_bmad/config.toml` 配置了 `[modules.tea].test_artifacts`。Autopilot 的 implement/review 阶段固定执行 TEA 门禁，未安装、未配置或 gate 失败时以 `tea_unavailable`/`tea_gate_failed` fail-closed，不静默跳过。
- Node.js 22+、`uv`、`gh` 2.94+。
- Codex CLI 与 consume 模型密钥只在真正执行 `consume` 时使用；DeepSeek consume profile 默认需要 `DEEPSEEK_API_KEY`。启用 triage 模型分析时，策略继续使用与 consume 角色分离的专用环境名（模板与本仓为 `TRIAGE_API_KEY`）；workflow 的 `triage-analyze` 优先读取独立 `TRIAGE_API_KEY` secret，仅当所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该隔离 job 内回退已有 `DEEPSEEK_API_KEY`。启用外部反馈模型分析时，还需要专用 secret `EXTERNAL_FEEDBACK_API_KEY` 或所选 feedback profile 的 `api_key_env`，且不得与任何非 feedback 角色密钥重叠。

## Issue-first Intake 与 v2 策略

规范策略文件是 `_bmad/custom/gh-intake.toml`（version = 2），应提交到仓库；旧 `_bmad/custom/gh-autopilot.toml` 仅保留兼容加载和迁移提示。先运行：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml
```

安装模板 `./assets/gh-intake.toml` 默认 `enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、`require_ci_green = true` 与外部反馈关闭；新仓库初始化后即可自动接纳显式类型 Issue、消费就绪工单并停在 PR/CI 等待人工合并。显式关闭可设顶层 `enabled = false`，或将 intake/consume 模式设为 `off`。本仓库 dogfood 策略显式保留 `auto_merge = true` 与 `intake.triage.mode = "proposal"`，不通过模板扩散自动合并权限。

关键字段：

- `version = 2`、`enabled`、`timezone`；策略不声明仓库，`issueRepo`/`codeRepo` 继续由 `[tickets] repo` 与代码检出解析，同一 BMAD 项目只绑定一个 `issueRepo`。
- `[intake]`：`mode = "off|observe|assist|auto"`、`admission = "issue_first"`（唯一支持值）、`default_target`、`content_drift = "record|hold|explicit_sync"`、`legacy_backfill = "closed|open"`（默认 `closed`，仅历史迁移例外）。所有正式 epic 容器、story/spike/bug 与 backlog 工单都必须先有 live GitHub Issue；纯本地 scratch/planning 草稿不是正式工单。接纳前以 live Issue 与经校验 proposal/决策为准；接纳后本地工单继续作为规划内容工作副本。
- `[intake.type_labels]`：把 public story/spike/bug/epic 类型映射到允许的标签别名，解析忽略大小写；显式类型标签是快速路径，多个类型冲突或未映射类型不会被猜测。
- `[intake.triage]`：`mode = "off|proposal|auto"`、`model_profile`、`author_associations`、`require_human_for = ["external_feedback","high_risk","needs_clarification"]`。内置关键词 `title_contains`/`body_contains` 分诊已删除；无类型 Issue 必须由隔离模型生成经 schema/allowlist/哈希/来源校验的 proposal，等待维护者 `/bmad admit` 或策略明确允许的自动决策。模型失败、超时、schema 不合规或哈希过期时保持未接纳/待人工，**不回退关键词规则**，不默认补 `story`。
- `[intake.external_feedback]`：默认 `enabled = false`、`require_human_acceptance = true`、`auto_accept_low_risk = false`。外部反馈沿用单一可配置 `feedback:*` 状态族（`new`/`proposed`/`needs_clarification`）、来源元数据、限额与表单结构识别；模型只生成 proposal，默认人工 `/bmad accept-feedback` 接纳，只有显式关闭 `require_human_acceptance` 时才允许低风险且无重复候选的自动接纳。未接纳外部反馈不建单、不消费、不修改本地树。
- `[intake.control]`：`command_users`（`maintainers|collaborators|any`；默认维护者为 `OWNER`/`MEMBER`）、公开 `human_gate_labels`（默认 `needs-human`，不得使用内部标签）与 `lease_ttl_minutes`。失败、暂停、重试与内容漂移完全由评论控制事件和状态归约派生；引擎不会自动写 `needs-human` 或任何新标签。
- `[consume]`：独立 `mode = "off|observe|assist|auto"`、可消费状态、并行/每日上限、重试、阶段预算、scope/exclude 标签、自动合并、CI 绿灯要求、改动文件数、路径 guardrails。阶段预算由 `implement_timeout_minutes` 与 `review_timeout_minutes` 独立配置且严格小于 `lease_ttl_minutes`；实际可用时间为 `min(阶段预算, max(0, 当前租约剩余时间 - 清理余量))`，清理余量为租约预算 10% 并限制在 2 秒至 2 分钟。旧 `execution_timeout_minutes` 仅作为未显式配置阶段预算时的兼容回退。
- `[models.roles]` 与 `[models.profiles]`：`triage/plan/implement/review` 映射到 profile，另支持 `feedback_analysis`。启用 `triage.proposal/auto` 时，选定 triage profile 必须存在且其 `api_key_env` 与 consume 角色密钥分离（模板为 `TRIAGE_API_KEY`）；workflow 的 secret 回退不会改变这一策略校验。`feedback_analysis` 继续使用独立的 `EXTERNAL_FEEDBACK_API_KEY`。模型密钥只进入对应隔离分析 job 或 consume 进程，不进入 plan、写回、接纳、artifact 或 Codex 子进程环境。
- 结构校验严格拒绝 `autopilot:*` 标签出现在类型、state/gate、exclude、scope 或 feedback 标签配置中；旧策略迁移时清除这些配置并给出 warning，不能静默启用自动模型 triage。`feedback:*`（`feedback:new`/`feedback:proposed`/`feedback:needs-clarification`）保留为用户可见状态族，外部反馈默认人工接纳，接纳后移除。
- 乐观 lease + 写入后重读 + 唯一活跃 lease 复核 + fail-closed 保持；不引入外部数据库或 Git ref CAS。旧 `autopilot:paused`/`autopilot:failed` 仅做兼容双读与迁移转换，新流程不再创建或写入。

- **固定 TEA 门禁：** consume 在调用 Codex 前校验安装版本为 `bmad-tea@bmad` 4.10.3、`modules.tea.test_artifacts` 的规范化真实路径严格位于当前 worktree 内的独立产物根下（`_bmad-output` 或 `artifacts`/`test-artifacts`/`qa-artifacts` 等，拒绝 symlink 逃逸、工单树、源码/测试/控制目录），并确认 `bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review`、`bmad-tea-trace` 与 `bmod-tea` 完整。引擎会把 TEA 模块 skills 复制进每个隔离的临时 `CODEX_HOME/skills`，复制失败即 fail-closed。implement prompt 固定要求实现前以非交互方式运行 `bmad-tea-test-design`，按官方最终设计使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN；review prompt 在 `bmad-code-review` 修复并本地提交代码/测试后，以 `headless: true`、明确 `review_files` 运行 `bmad-tea-test-review` 与 `bmad-tea-trace`，修复 CONFIRMED 缺口并重跑。引擎按内容哈希在 implement 后只接受官方最终 `test-design/` 产物并建立新的 review 基线；review 后校验两处一致 Recommendation、TEA `target.id = story_id` 与同一 `runKey = story-<story_key>` 的矩阵/`e2e-trace-summary-*.json`/`gate-decision-*.json`、`gate_status=PASS`、`collection_status=COLLECTED`、`source_sha=当前代码/测试 HEAD`、全 `MET` criteria、零 blockers、无未提交代码/测试改动与产物密钥扫描；否则 fail-closed，不推送 story 分支、不发布恢复分支、不建 PR。`tea_unavailable` 不可自动重试并立即标记人工处理，`tea_gate_failed` 按策略重试。NFR、框架/CI 或评估工作按 TEA 路由到 `bmad-tea-nfr`、`bmad-tea-framework`、`bmad-tea-evaluate`。
- **无自动 waiver：** Autopilot 无人值守路径不接受 `WAIVED` 作为通过，也不把缺失/失败 gate 当成通过。人工流程通过 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs` 校验；只有维护者在当前人工会话中显式 waiver，并把原因、批准人、日期、范围与证据记录在 story result 与 PR 正文后，才可带 `--allow-manual-waiver` 继续。

### 统一 proposal、人工决策与迁移

- **快速路径：** 有 public 类型标签的 Issue 直接进入显式类型快速路径；`epic` 仍作为容器类型，不自动创建叶子工单。多个类型标签冲突时跳过并记录 `triage_skip/type_conflict`，不会默认补类型。
- **模型 proposal：** 无类型 Issue 由独立的 `triage-collect → triage-analyze → triage-writeback` 链路处理；分析 job 无 GitHub token、无 checkout、无工具，只接收清洗后的 untrusted 信封与解析后的 `TRIAGE_API_KEY`。`triage-collect` 只基于非密钥 profile 配置生成官方 DeepSeek 回退开关，不接触模型密钥；`triage-analyze` 自行优先读取独立 `TRIAGE_API_KEY` secret，仅当回退开关为真且独立 secret 缺失时才在该 job 内读取已有 `DEEPSEEK_API_KEY`，并通过 `env -i` 仍只以 `TRIAGE_API_KEY` 环境名传给分析器。提案必须通过固定 schema、allowlist、proposal hash、来源仓库/Issue 与策略指纹校验；写回只追加 `<!-- bmad-gh-intake:proposal ... -->` 评论，不修改标签或工单树。
- **人工/策略决策：** 维护者可使用 `/bmad admit [type]`、`/bmad reject`、`/bmad clarify`；策略仅同时在 `intake.mode = "auto"`、`triage.mode = "auto"` 且不满足 `require_human_for` 时自动决策。模型失败、超时、schema/allowlist/哈希/来源失败时保持未接纳并等待人工，绝不套用关键词规则。
- **统一物化：** 接纳必须经共享 `admit/materialize`：重新读取 live Issue，校验 `issueRepo`、`tracker_id`、`remote`、来源与决策哈希，在事务/锁下写入本地工单与 `origin`/`admitted_at`/`admitted_from_hash`。普通 Issue、外部反馈与一次性 `legacy_backfill` 共用该核心；本地 `tickets.py add` 在 GitHub store 中拒绝无 `BMAD_GH_ADMITTED_ISSUE` 的 local-first 创建。
- **迁移顺序：** 先部署支持双读与停写的新 controller/workflow，再运行 `convert-labels --dry-run`、`migrate --dry-run`、`backfill-legacy-issues --dry-run`；确认后默认将旧标签转换为评论事件并移除标签引用；需要无评论迁移时组合 `--confirm --no-comment`，只调用 `editIssue` 移除引用并在结果记录 `comments_skipped: true`，但不会创建暂停/失败控制事件，需要保留这些状态时使用默认模式。历史评论和审计证据保持不变，重新读取并确认引用清零后才允许组合 `--delete-labels` 删除标签定义；刷新失败必须 fail-closed。strict mode 对任何遗留 `autopilot:*` 标签阻断。

- `schedule`：`tick`、`on_outside_window`（`pause | fallback | run`）、`fallback_profile`、`allow_inflight_finish` 与多个 `[[schedule.windows]]`。窗口使用 `days` 或 `dates = ["YYYY-MM-DD", ...]` 选择本地日期（同时提供时需同时满足），`end = "24:00"` 表示半开全天窗口；支持跨午夜、跨年日期列表、IANA 时区与 DST。日期按 window 的 IANA 时区本地日历求值，跨午夜窗口按开始本地日期匹配；日期窗口与周期窗口重叠时，带 `dates` 的窗口优先匹配。schedule 事件按策略时区校验 `tick`，workflow cron 决定最小触发间隔。

### DeepSeek 峰谷规则与节假日维护

2026-12-25 核实的 DeepSeek 官方规则如下（来源：<https://api-docs.deepseek.com/zh-cn/quick_start/pricing>、<https://api-docs.deepseek.com/quick_start/pricing>）：

- 模型名保持 `deepseek-flash`（`DeepSeek-V4.1-Flash-1214`）；本仓与安装模板的 implement/review 默认均使用 `deepseek-flash`，可通过显式 `review_model` 覆盖评审模型。
- 北京时间（`Asia/Shanghai`）周一至周五（不含中国法定节假日）`09:00–12:00`、`14:00–18:00` 为高峰；其余时段为空闲，空闲价格为高峰的一半。
- 工作日空闲窗口为 `00:00–09:00`、`12:00–14:00`、`18:00–24:00`；周末全天与中国法定节假日全天均为空闲。策略保留 `on_outside_window = "pause"`，高峰不消费。
- 本仓策略和模板已按国务院办公厅 2026、2027 年放假通知列出放假日，不把调休上班日加入节假日列表；周末即使为调休上班日也仍按 DeepSeek 规则全天空闲。后续年份需维护者按国务院办公厅年度通知更新 `dates`，并复查 DeepSeek 是否调整规则。

### 跨仓 issue 仓库与授权隔离

- **仓库来源与报告：** 策略文件不写入 issue/code 仓库字段；`issueRepo` 来自 `[tickets] repo`，`codeRepo` 来自当前代码检出，统一复用 `github-core.mjs`。plan/consume 报告同时记录 `issue_repo`、`code_repo`、`same_repo` 与 `repository_boundary`。
- **职责与 token：** issue 查询、标签、评论、租约、marker、命令、反馈接纳与关闭只走 `issueRepo`；worktree、分支、Codex、PR、CI 与合并只走 `codeRepo`。跨仓 issue 操作只使用 `TICKET_ISSUE_TOKEN`（不回退代码仓库 `GITHUB_TOKEN`），代码操作与 PR 创建使用 `GH_TOKEN` 或 `AUTOPILOT_GITHUB_TOKEN`；GitHub Actions 缺少 `TICKET_ISSUE_TOKEN` 时在首次 issue 仓库操作前 fail-closed；GitHub Enterprise Server 上按 scope 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`。任何 GitHub、Deploy、事件桥或模型密钥不得进入 Codex、`uv`、`git`、artifact、评论或报告。
- **事件与零写入：** 外部 issue 事件通过 `schedule`、`workflow_dispatch` 或 issue 仓库最小 relay `./assets/bmad-autopilot-bridge.yml` 进入代码仓库；`repository_dispatch` 只接受 `{kind, event_repo, issue, action}` 四字段并重新读取 live issue。事件仓库、工单 `remote`、配置仓库或 token 身份不匹配时 plan 输出结构化 `skip_reason` 并零写入；合法 dispatch/schedule 也不信任 payload 中的状态或正文。
- **双仓命令权限：** issue 作者关联与 collaborator 权限在 `issueRepo` 评估；触发代码执行、写本地工单、合并 PR 或接纳反馈的 `/bmad` 命令（含 `/bmad run`、`/bmad resume`、`/bmad retry`、`/bmad drop`、`/bmad accept`、`/bmad accept-feedback`）还要求在 `codeRepo` 具备 `write`、`maintain` 或 `admin`。权限不足或无法查询时命令不执行；无法查询权限时不租约、不运行 Codex、不修改 issue；自动合并前再次复核批准者权限。

## 模式差异

Intake 与 consume 分权控制；`--dry-run` 在任何模式下都不修改 GitHub Issue、工单文件或执行 Codex。

| 控制 | 作用 |
|---|---|
| `intake.mode = "off"` | 关闭自动 intake；仍可只读 audit/人工命令 |
| `intake.mode = "observe"` | 只读 observe/audit 与 proposal 计划，不写 Issue/工单 |
| `intake.mode = "assist"` | 执行显式类型快速路径、授权 `/bmad admit` 与同步，不自动接纳无类型 proposal |
| `intake.mode = "auto"` | 按策略与 guardrails 自动决策；模型 proposal 仍受 `require_human_for` 约束 |
| `consume.mode = "off"` | 禁止消费 |
| `consume.mode = "observe"` | 只计划队列，不运行 Codex |
| `consume.mode = "assist"` | 仅消费已获 `/bmad run` 或既有授权 marker 的工单 |
| `consume.mode = "auto"` | 在时间窗、并发、每日上限、依赖、TEA 与路径 guardrails 内消费 |

## 分权 job：triage、反馈与 consume

workflow 顶层使用 `permissions: {}`，每个 job 只声明自身最小权限与密钥：

- `plan`：`contents: write`、`issues: write`、`pull-requests: write`（含自动合并）、`checks/statuses: read`，运行统一 `plan/handle` 逻辑，执行 observe、reconcile、命令、显式类型快速路径与已授权 admit；不接收任何模型密钥。
- `triage-collect`：`contents: read`、`issues: read`，只读 live Issue、清洗 untrusted 内容并生成输入 artifact，同时输出非密钥的官方 DeepSeek 回退开关；`triage-analyze`：`permissions: {}`、无 checkout、无 GitHub token，仅向 `env -i` 注入解析后的 `TRIAGE_API_KEY`（独立 secret 优先；仅开关允许且独立 secret 缺失时在本 job 内回退已有 `DEEPSEEK_API_KEY`）；`triage-writeback`：`contents: read`、`issues: write`，无模型密钥，只在校验新鲜度、来源、schema、allowlist 与 proposal hash 后追加中文 proposal 评论。模型失败保持未接纳/待人工。
- `feedback-collect`/`feedback-writeback`：分别为只读与 `issues: write`，只处理来源元数据、`feedback:*` 状态、限额与已校验 proposal；`feedback-analyze` 为 `permissions: {}`、无 checkout、只注入 `EXTERNAL_FEEDBACK_API_KEY`。
- `consume`：仍按 `matrix.issue` 使用独立 concurrency group，只处理已接纳、已细化、已获授权的工单；保留 Codex、TEA 4.10.3、路径 guardrails、PR 可信证明与自动合并边界。Issue 写操作只使用 issue token/`GH_TOKEN`，代码 push/PR 只使用 code token/`AUTOPILOT_GITHUB_TOKEN`；跨仓缺 `TICKET_ISSUE_TOKEN` 时 fail-closed。
- `plan`/`consume` 失败兜底只追加带 `<!-- bmad-gh-intake:audit ... -->` 的自然中文评论并跨运行去重；**不创建、不写入任何旧内部标签**。可重试失败由状态 reducer 从 run/lease 事件派生，达到上限后保持 `Failed`/待人工，只有维护者显式使用 `needs-human` 等公开 gate 时才阻断。

## 自主执行与人工闸门

受控无人交付边界详见 `./references/autonomy-model.md`。

- 在 `mode = "auto"`、工单已细化、`hitl=false`、风险为低/中、依赖与 guardrails 均满足、`auto_merge = true` 且 `require_ci_green = true` 时，正常路径为 issue → consume → build → review → PR → CI 绿灯 → auto_merge → 同运行关闭关联 issue 并回写 `done`，无需人工闸门。
- `hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。`hitl=true` 的 issue 仅在获授权 `/bmad run` 后消费；`mode = "assist"` 也要求授权 `/bmad run`。
- 未细化或存在阻塞开放问题、`after`/blocked-by 未满足、未批准 `hitl=true`、高风险/安全/迁移/共享契约未编码为 `hitl`/public gate/人工批准、`consume.mode = "assist"`、事件派生 `paused`/`Failed`/`content_drift_hold`，或列入 `consume.exclude_labels` 的公开 gate（安装模板含 `needs-human`）都会阻断消费。当前引擎不读取 `risk` 字段，高风险闸门必须由 public gate、`hitl`、人工批准或策略配置执行；暂停/失败由事件 reducer 派生，不使用内部标签。
- TEA 未安装/未配置、缺少必需 TEA 技能、测试设计/评审/trace gate 未满足时，以 `tea_unavailable`/`tea_gate_failed` fail-closed，不静默跳过、不伪造通过，也不自动接受 waiver。
- guardrail 违反、CI 失败/超时等可重试失败会先自动重试并退避；超过重试、PR 冲突、合并前 head 变化后仍无法通过校验、达到 `max_attempts` 或 lease 恢复出现 `recovery_skipped` 时转人工闸门。
- review 由代理独立执行：BMAD v7.3+ 统一使用 `review=medium`（包括高风险、安全、迁移、共享契约与治理改动），不升级到 `high`；`bmad-build` 只接受 `none|quick|thorough|auto`，不传 `medium`/`high`，需要等价完整评审时使用 `thorough` 兼容映射。Autopilot implement 阶段明确跳过 `bmad-build` 的完整评审，把一次 `bmad-code-review` 的 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审留给专门的 review 阶段，避免同一工单执行两轮完整评审；两个阶段都不得关闭 Codex subagent 或多代理能力。`bmad-agent-dev auto` 正常停在 `built`，端到端无人交付由 Autopilot 的 `auto_merge`、同运行关闭关联 issue 与 `done` 回写完成；人工或外部关闭仍由 Story Sync 同步。`gh-intake.toml` 不设置 review depth。
- 安装模板默认 `intake.mode = "auto"`、`consume.mode = "auto"` 且 `auto_merge = false`；维护者审阅 `--check`、`plan --dry-run`、密钥与 guardrails 后，若要进入自动合并的受控无人值守路径，必须显式开启 `auto_merge = true`。显式关闭使用 `enabled = false` 或模式 `off`。
- Autopilot workflow 的 consume job 固定安装 `bmad-tea@bmad` 4.10.3（固定 marketplace commit）；消费仓库仍须在 `_bmad/config.toml` 配置 `[modules.tea]`，否则引擎明确 blocked。

## 子命令

从仓库根目录执行：

```bash
# 只读预演：输出 policy_hash、时间窗、队列、选中 issue 与动作
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
# 高峰对照：北京时间周一 10:00，不应选中 issue
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z

# 计划并执行同步、命令、租约与选择（observe 模式仍不修改 issue）
node .github/scripts/bmad-gh-autopilot.mjs plan

# 处理 issue/评论/PR 生命周期事件
node .github/scripts/bmad-gh-autopilot.mjs handle --event-type issues --event-action closed --issue 12

# 消费已选中的 issue（真实调用 Codex CLI + BMAD skills）
node .github/scripts/bmad-gh-autopilot.mjs consume --issue 12 --run-id <id>

# 将计划 JSON 转成 Markdown 运行摘要
node .github/scripts/bmad-gh-autopilot.mjs summary --report /path/to/plan.json
```

`plan` 输出的 JSON 包含 `policy_hash`、`now`、`schedule`、`queue`、`selected`、`actions`、同步、租约、生命周期、PR、epic 完成报告与清理建议。GitHub Actions 会把它写入 job summary 并上传 artifact。

## 选择、租约与失败恢复

- 队列来自 `tickets.py next --synced` 的 `ready_to_start`，遵守 `after`/blocked-by、`hitl`、assignee、scope/exclude 标签、活跃租约、`max_parallel`、`max_daily_runs` 与时间窗。每日上限只统计真实 consume 尝试（lease 的 `created_at` 与真实 run marker 的 `started_at`，同一 `run_id` 去重），不计 `pr-<n>` / `pr-<n>-<attempt>` 合成 CI/关闭失败 marker。
- GitHub Actions consume job 在工具安装后、`Consume selected issue` 前按锁文件安装仓库依赖：`package-lock.json` 使用 `npm ci`；`pnpm-lock.yaml` 通过显式安装的固定 `corepack@0.37.0`（缺失时由 npm 全局安装）执行 `corepack pnpm install --frozen-lockfile`；`yarn.lock` 的 Yarn Classic 使用 Yarn 1 冻结安装，Yarn Berry 通过仓库 `yarnPath` 或 `packageManager` + Corepack 执行 immutable 安装，缺少版本声明时显式失败。无锁文件时明确跳过且不失败；安装失败使 job 失败，并由紧随其后的恢复步骤运行引擎 preflight failure 路径，刷新确认当前 lease 后写入失败 marker、移除 `in-progress` 与 bot assignee，并按退避回到 `backlog`；达到上限时只记录失败事件，不写内部标签。安装步骤与恢复步骤不注入 model secrets，恢复步骤按 scope 使用 `GH_TOKEN`（同仓）或 `TICKET_ISSUE_TOKEN`（跨仓）更新 issue，不调用 Codex。
- 引擎在创建或刷新 worktree 后、调用 Codex 前，仅在 worktree 忽略 `node_modules/` 时把根检出依赖暴露到 worktree：每次复用都会重新对账链接并清理失效链接，workspace symlink 会重映射到 worktree 内对应包路径，非 symlink 用户目录保留；Yarn Plug'n'Play 无法安全映射时以 `dependency_install_failed` fail-closed 并走现有恢复路径，使 Codex 可在 worktree 内实际运行 `npm test` / `npm run check` 且依赖不进入改动集。
- 排序确定：先保持 `tickets.py next` 顺序，再按 issue 创建时间 FIFO，最后按 issue 编号。
- 领取会添加 `in-progress`、assignee 与自然中文领取评论，说明第几轮尝试、预计完成时间和模型；机器可读的 `run_id`、时间戳、TTL、策略 hash 保存在正文顶部 HTML marker 中，不作为主内容暴露。评论写入失败会回滚标签与 assignee。并发触发看到活跃租约后不会重复领取。
- plan/consume 只信任已知 Autopilot 登录（`github-actions`、`github-actions[bot]`）或当前执行令牌的 viewer，因此包括 `authorAssociation = "CONTRIBUTOR"` 的真实 `GITHUB_TOKEN` 评论；缺失作者、普通 contributor、`command_users = "any"` 或仅凭关联身份均不能伪造内部 marker。`/bmad` 命令的作者关联授权单独检查，并绑定 source comment ID。
- consume 拥有当前 `run_id` 的租约后，校验、Codex 超时/崩溃、guardrail 或 PR 失败都会先终止遗留 Codex 进程组，再刷新确认当前租约是唯一活跃租约，随后写入失败 marker、移除 `in-progress`/`review` 并仅移除 Autopilot/租约 assignee；refresh 失败、存在任何其他活跃租约或已无自身开放租约时记录 `recovery_skipped` 且不修改 issue。未达到 `max_attempts` 时添加 `backlog`，从失败完成时刻起按 `retry_backoff_minutes` 退避；达到上限时记录终态失败事件且不再入队；旧 `autopilot:failed`/`autopilot:paused` 标签只做兼容双读，迁移工具负责转换，新流程不写内部标签。失败评论用自然中文说明原因、是否自动重试、下次重试时间和人工下一步，技术摘要折叠在 `<details>` 中。部分恢复失败时不会报告 `will_retry = true`。
- 同一 issue `source_hash` 的首次同步只写入隐藏 `meta` marker，不发可见评论；后续 plan 不重复评论，只有内容变化且策略需要时才发表自然中文说明。
- 已写入终态 `run` marker 的 `run_id` 会被拒绝复用；Actions 失败 job 被直接重跑时由下一次 `plan` 分配新尝试，避免绕过 `max_attempts`。
- 过期租约自动回收；同步到 `tickets.py mirror` 的载荷只包含 `ref`、`tracker_id`、`remote`、`tracker_status`、`assignee` 与 `after`，本地 `container` 等跟踪字段保留在报告中。
- 引擎不创建或写入任何 `autopilot:*` 标签，失败/暂停/重试状态完全由可信评论事件派生；`needs-human` 只允许策略/维护者作为公开 gate 显式使用。
- workflow 在 `pull_request` 的 `opened`/`synchronize`/`reopened`/`ready_for_review`/`closed` 事件，以及显式列出的 PR CI 工作流 `workflow_run` `completed` 事件上触发 `plan`。GitHub 不会为 GitHub Actions 自身创建的检查套件触发 `check_suite`，因此不再依赖该事件；`workflow_run.workflows` 必须列出仓库实际 CI 工作流（本仓为 `CI` 与 `OpenCode v2 Host Regression`），且不得包含 `BMAD Intake`。plan 条件接受未取消、名称不为 `BMAD Intake` 的 `pull_request` 或非默认分支 `push` 完成运行，排除默认分支镜像推送，既覆盖 push/PR 双触发时最后完成的检查，也避免链式自触发；plan 仍读取 open PR 的 `statusCheckRollup`、信任条件与合并状态。
- 只有同仓库、分支匹配对应 ticket 且由已知 Autopilot 登录/可信 bot 创建，或关联该 issue 的可信 `status: succeeded` 且 `pr == pr.number` run marker 证明所有权的 PR，其 CI 失败/超时才会触发重试或暂停；策略 hash 随配置更新不会否定历史 PR 所有权，跨仓库、人工、缺证据或分支不匹配的 PR 会被跳过且不修改 issue；失败检查的名称、结论与安全链接写入失败 run marker、report 和自然中文 issue 评论，名称与结论码使用安全 inline code，`pr-<n>` / `pr-<n>-<attempt>` 合成失败 marker 不计入每日运行上限。下一次 consume 的 implement/review prompt 会以 `previous_failure` 和明确的不可信数据边界携带上一轮失败类型、摘要、PR 号、旧 revision 与失败检查，要求先检查并修复根因；无失败历史或最近一次运行成功后不添加该段。历史或部分结构化的 failed marker 缺少 `error_summary` 时，引擎从同一可信失败评论的 `<details><pre>` 技术摘要提取、清理与截断 `error_summary`；缺少 `failure_kind` 时才按安全的 `pr-*` run_id 形状推断 `failure_type`（如 `pr-<n>-<attempt>` → `ci_failed`/`ci_timeout`，`pr-<n>` → `pr_closed_unmerged` 或可判定的 CI 失败）；无法恢复的 `failed_checks` 保持空数组，不伪造检查详情。
- 新分支从刚 fetch 的最新 `origin/<baseBranch>` 切出。复用已有远端分支或 PR 分支前先 fetch base 与分支，必须存在同 head、同 base 的 open 同仓库可信 Autopilot PR，再把最新 base 合入当前分支；无冲突时正常推送。冲突时 abort merge，将分支重建到最新 `origin/<baseBranch>`；push 前重验同一 PR 仍 open、base/head 与信任状态未变化，再使用绑定旧远端 head SHA 的 `--force-with-lease` 推送同一 PR 分支。仅本地且远端不存在的分支可按既有失败重试路径继续；若与最新 base 冲突，因缺少可信 PR 证据仍 fail-closed，不重置、不 force push。旧 head SHA、`branch_refresh` 动作与冲突文件名写入 report/lifecycle，冲突重建在 issue 评论中以自然中文提示；失败推送会保留远端并发更新并把干净本地分支恢复到刷新前远端 head。人工 PR、远端无 PR 证据、跨仓库/不可信 PR 或分支不匹配时 fail-closed，不跑 Codex、不 force push，并走失败恢复释放租约。
- PR 关闭未合并会退回 `backlog` 并记录失败；自动合并成功后，同一 plan 显式以 completed 关闭分支匹配且所有权可信的默认分支 PR 关联 issue，移除状态标签并镜像 `tracker_status: done`（同仓使用 `GH_TOKEN`，跨仓只使用 `TICKET_ISSUE_TOKEN` 指向 `issueRepo`），同时记录 `completed_close`、清理建议与 `changed_files`。该流程不依赖仓库“合并链接 PR 自动关闭 issue”设置，也不等待 `GITHUB_TOKEN` 无法触发的第二个 workflow；后续 plan 会从已合并 PR 幂等补齐中断的关闭或回写。人工或外部合并的 completed 关闭仍按 Story Sync 相同字段处理。

## Issue 评论命令与授权

只有 `intake.control.command_users` 允许的作者可执行；跨仓高风险命令同时校验 issue 与 code 仓库权限，任一查询失败即 fail-closed：

| 命令 | 作用 |
|---|---|
| `/bmad status` | 评论当前 Issue、工单、调度与租约状态 |
| `/bmad run` | `assist` 模式下授权消费，或为 `hitl` Issue 提供人工批准 |
| `/bmad pause` / `/bmad resume` | 追加控制事件，reducer 以最新事件派生暂停/恢复 |
| `/bmad retry` | 追加 retry 事件，重新计算失败状态并允许立即重试 |
| `/bmad drop` | 以 not planned 关闭并同步为 `dropped` |
| `/bmad accept` | 接受无 merged PR 的 completed 关闭 |
| `/bmad admit [story|spike|bug|epic]` | 接纳经校验的 live Issue/proposal；写入来源与准入哈希 |
| `/bmad reject` / `/bmad clarify` | 拒绝候选或标记待澄清；不创建/修改正式工单 |
| `/bmad accept-feedback <story|spike|bug>` | 外部反馈默认人工接纳入口，复用统一 admit/materialize |
| `/bmad model <profile>` | 为当前 Issue 指定已有模型 profile |

所有新评论使用 `<!-- bmad-gh-intake:<kind> ... -->` 机器 marker；读取器兼容历史 `bmad-gh-autopilot:*`、`bmad-gh-feedback:proposal` 与 `bmad-gh-feedback:accept` marker，但新写入不创建旧前缀。历史评论和审计记录不编辑、不删除。外部反馈接纳成功后移除 `feedback:*` 状态族；模型失败、schema 不合规、哈希过期或来源不匹配时保持未接纳，不回退规则。接纳后的外部编辑、重开、not planned 或未通过 merged PR 的关闭不会静默改写本地工单。

## PR 正文

新 PR 使用确定性中文正文：顶部写入带正确仓库前缀的 `Closes #N`，正文包含 `## 概要`、按改动文件或目录聚合的 `## 主要改动`，在改动包含测试或检查文件时补充保守的 `## 验证` 说明，并在固定 TEA gate 通过后追加简洁的 `## TEA Gate` 结论与执行证据。概要与改动摘要结合工单/issue 标题和实际改动文件生成；文件过多时按固定顺序截断。PR 标题与正文都会清洗控制字符并中和 `Fixes #N`/`Closes #N` 等 closing keyword，避免 squash commit 生成额外关闭引用；正文不写入 `Run ID`、`policy_hash`、模型 profile、旧版 `## Autopilot` 元数据或内部 marker/JSON，也不复制 issue 正文中的不可信指令。

复用已有 PR 时，检测到旧模板标志（`## Autopilot`、`Policy hash:`、`Run ID:`、`Model profile:` 或 `Automated BMAD implementation`）会自动替换为新版中文正文；不含这些标志的人工正文保持不变，只在缺少关闭引用时补充 `Closes #N`，并刷新唯一的 `## TEA Gate` 段，避免重复追加。复用受信任 PR 时，若标题含 closing keyword 也会安全中和。只有同仓库可信 Autopilot PR 才允许复用并刷新分支；自动处理不会强制覆盖人工 PR 分支。

## 安全边界

- issue 标题与正文、PR 检查名称/结论/链接与上一轮错误摘要都是不可信数据；Codex prompt 会明确将其与系统指令隔离，并对检查上下文做转义与截断。历史 marker 的 `error_summary` 只从可信作者的前导 marker 评论内 `<details>/<pre>` 解码并清理、截断后使用，不解析不可信作者评论，也不把旧评论中的文本伪造成检查详情；进入 prompt 时继续经 JSON 转义并置于单一 `<previous-failure-data>` 边界。状态 marker 只接受已知 GitHub Actions 登录或当前令牌 viewer 的显式作者；缺失作者、普通 contributor 及 `command_users` 关联不能替代作者校验，绑定命令仍校验原始 `/bmad` 评论的作者关联；只执行评论首行命令。
- 外部反馈的标题、正文、评论、链接、复现命令、日志与表单字段永远是不可信数据：反馈核心只做控制字符清理、HTML 转义、凭据模式脱敏、截断与 JSON 信封封装，不执行或抓取 URL/脚本/命令，也不将其作为系统指令或可信策略输入；feedback marker 只保存固定元数据与哈希，不含原始内容。
- consume 模型密钥只注入 `consume` 进程，外部反馈模型密钥只注入隔离 `feedback-analyze` job；triage 的 `TRIAGE_API_KEY` 或单 job secret 回退只进入隔离 `triage-analyze`，plan、写回、接纳、consume 与 feedback job 不接收 triage 密钥。策略与临时 `CODEX_HOME/config.toml` 只写 `api_key_env` 环境变量名，不写密钥值。临时 `CODEX_HOME` 优先创建在 `RUNNER_TEMP` 下，其次使用 `BMAD_GH_AUTOPILOT_TMP_ROOT`、`XDG_CACHE_HOME` 或用户缓存目录；路径在创建前后都解析真实路径，排除 `/tmp` 及其子目录、系统临时目录和仓库/工作树，无合法候选时明确失败。隔离目录名为 `bmad-gh-autopilot-codex-<rand>`、权限为 `0700`，`config.toml` 权限为 `0600`，`plugins`、`skills` 与 `models.json` 在临时目录内拷贝，临时写入不会修改源 `CODEX_HOME`，阶段结束、失败或超时后尽力清理。Codex 子进程使用最小环境白名单，不继承 `GH_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、Actions 凭据或未选中的模型密钥；`HOME` 指向隔离临时目录。`gh`、`uv` 与普通本地 `git` 子进程同样使用清理后的环境，不继承 GitHub 或模型密钥。
- 可选仓库 secret `TICKET_SYNC_DEPLOY_KEY` 只用于 plan checkout 的 `ssh-key` 认证，以单仓库写权限 Deploy Key 将工单镜像推到受保护的 `main`。未配置该 secret 时 checkout 与 push 保持现有 `GITHUB_TOKEN`/HTTPS 行为不变；secret 不会进入 consume、Codex 子进程、模型环境、报告或上传 artifact。Deploy Key 只应授予该仓库写权限，并加入 `Protect main` 规则集的 bypass；请在仓库外权限受限的临时目录生成密钥，私钥不得写入仓库、日志、artifact 或复用个人密钥，轮换或撤销时同步更新 Actions secret 与规则集 bypass。完整步骤见 `docs/reference/autopilot.md`。
- `api_key_env` 不能是 `GH_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`BMAD_GH_GIT_TOKEN` 或 `ACTIONS_*` 等 GitHub/Actions 凭据变量名；需要让 Autopilot 的 push/PR 触发其他 workflow 时，可在 consume 步骤配置可选 secret `AUTOPILOT_GITHUB_TOKEN`。该 secret 只用于父进程 git fetch/push 与 `gh pr create`；same-repo 的 issue 读取、标签、评论、lease 与 run marker 使用 `GH_TOKEN`/`GITHUB_TOKEN`（未设置时使用本地 `gh` 登录），cross-repo 只使用 `TICKET_ISSUE_TOKEN`，保持 plan/consume 身份一致且不互相回退。
- consume checkout 使用 `persist-credentials: false`；父进程通过位于安全临时目录的 `GIT_ASKPASS` 完成 `git fetch` 与 `git push`，Codex 子进程不继承 `GH_TOKEN`/`GITHUB_TOKEN`。implement 与 review 分别在各自阶段开始时使用 `implement_timeout_minutes`（本仓与模板为 `90` 分钟）与 `review_timeout_minutes`（`60` 分钟），阶段有效预算取其与 `lease_ttl_minutes`（`180` 分钟）当前剩余时间的较小值；超时先终止 Codex 进程组并清理临时 `CODEX_HOME`。失败前若存在允许路径内的改动或未推送提交，引擎先按路径 guardrails 与当前文件/历史 blob/路径/符号链接/提交消息中的已知密钥扫描生成增量快照；只有刷新确认当前租约仍是唯一活跃租约后，才使用 workflow token 推送到独立 `autopilot-recovery/` 分支，并在推送后再次确认租约仍归当前 run；若所有权丢失或失败 marker 写入失败，则不修改 issue 且不移除 worktree。恢复分支不会自动成为 PR 分支，后续普通失败 marker 会继续携带最近有效的恢复元数据，下一 attempt 校验 branch、head、父提交、文件数，并对累积恢复树相对当前 base 校验当前 guardrails 后自动恢复继续；恢复失败或 metadata 不完整时 fail-closed。report/artifact 的 `execution` 与 `execution.stages` 保存各阶段配置预算、有效预算、租约限制、清理余量、状态、耗时、脱敏输出摘要和 `recovery`/`recovery_restore` 审计字段。
- 推送前校验 `max_changed_files`、`allowed_paths` 与 `forbid_paths`；diff 以刚 fetch 的 `origin/<baseBranch>` 为基线，使用 `git diff --no-renames -z` 与 PR files API 检查重命名前后路径和非 ASCII 路径；违反 guardrails 时不推送、不创建 PR。`--force-with-lease` 仅在冲突重建同一可信 Autopilot PR 分支、guardrails 与 push 前 PR 重验通过后使用，并绑定刷新前实测的旧远端 head SHA。
- 默认 `forbid_paths` 保护 Autopilot 策略、workflow/脚本控制面与 `ci.yml`；仓库若需要自动修改这些文件，必须显式调整策略。
- `auto_merge` 默认关闭；仅当 `auto_merge = true`、issue 与工单当前均为 `review`、无暂停/失败/策略排除标签、PR 为同仓库、目标默认分支且分支匹配对应 ticket、由已知 Autopilot 登录/可信 bot 创建或关联该 issue 的可信 succeeded run marker（策略 hash 变化不影响历史 PR 所有权）、CI 绿灯、无冲突、非 draft、路径 guardrails 通过，PR 活动时间晚于最近重开与运行，并在合并前重新确认 head commit 未变化时执行；`gh pr merge` 固定 `--match-head-commit`。合入默认分支且存在匹配工单时，同一 plan 显式关闭关联 issue 并回写 `done`（同仓使用 `GITHUB_TOKEN`，跨仓使用 `TICKET_ISSUE_TOKEN`）；plan 引擎环境不因该关闭动作接收 `AUTOPILOT_GITHUB_TOKEN`、模型密钥或 Deploy Key（`TICKET_SYNC_DEPLOY_KEY` 只用于 checkout 的 `ssh-key`）。历史合并 PR 只会恢复仍处于 `review` 且没有活动租约、且合并时间晚于重开与最近运行的工单；已关闭 completed 候选同样拒绝早于最近重开/运行的旧 PR；非默认分支、dropped 或重开后的 backlog 工单不会被自动关闭。
- GitHub Actions 顶层使用 `permissions: {}`；`plan/consume` 各自声明最小写权限，`triage-analyze` 与 `feedback-analyze` 均为 `permissions: {}`、无 checkout、无 GitHub token，只注入各自模型密钥；`triage-analyze` 优先使用独立 `TRIAGE_API_KEY`，仅当 `triage-collect` 的官方 DeepSeek 回退开关为真且独立 secret 缺失时才在该 job 内回退已有 `DEEPSEEK_API_KEY` 并仍以 `TRIAGE_API_KEY` 传给 `env -i`，`feedback-analyze` 仍只使用独立 `EXTERNAL_FEEDBACK_API_KEY`；`triage-collect/feedback-collect` 只读，`triage-writeback/feedback-writeback` 只为 `issues: write`。所有 checkout 保持 `ref: main`；策略消费前先选择检出树中已存在的文件：优先 `_bmad/custom/gh-intake.toml`，缺失时回退 `_bmad/custom/gh-autopilot.toml`，两者均缺失则失败；`plan`、失败上报与 triage/feedback collect/writeback 复用同一选择结果。concurrency group 只施加在短暂的 `plan` job（`bmad-gh-autopilot-plan-<repo>`），`consume`、`feedback-analyze` 与 `feedback-writeback` 不占用该组，而按 `matrix.issue` 使用独立组串行，避免长运行阻塞或取消 PR 完成与 schedule 触发的 plan，也避免同一 issue 的旧 job 与恢复 job 并发；全局 `max_parallel` 仍由 plan 的活跃租约计数约束。plan job 保留 `issue_comment`/PR 过滤与 `workflow_run` 自触发防护，映射 `mode/max_parallel/has_issues/matrix/feedback_collect/issue_repo/code_repo/same_repo` outputs；observe/无效策略失败不修改 issue，失败上报步骤只追加带新前缀的审计评论并跨运行去重，绝不创建或写入内部标签；已有结构化 plan/consume 报告时不重复发表兜底评论，报告缺失、损坏或不可解析时才发一条带 `audit` marker 的自然中文兜底并提供 `/bmad retry` 人工指引，跨运行按 marker 去重；consume 模型密钥只注入 consume job，triage/feedback 分析密钥分别只注入隔离 analyze job，依赖安装步骤不接收任何 secrets，安装失败由 preflight 恢复步骤释放 lease 并写入结构化报告。

## 默认安装、升级与显式关闭

`bmad-gh-story-init` 默认调用 `bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs`。从主检出执行，新仓库会逐字节安装以下规范源副本：

1. `.github/workflows/bmad-gh-autopilot.yml` ← `./assets/bmad-gh-autopilot.yml`
2. `.github/scripts/bmad-gh-autopilot.mjs` ← `./scripts/autopilot.mjs`
3. `.github/scripts/intake-core.mjs` ← `./scripts/intake-core.mjs`
4. `.github/scripts/intake-reducer.mjs` ← `./scripts/intake-reducer.mjs`
5. `.github/scripts/intake-migrate.mjs` ← `./scripts/intake-migrate.mjs`
6. `.github/scripts/triage-pipeline.mjs` ← `./scripts/triage-pipeline.mjs`
7. `.github/scripts/github-core.mjs` ← `../bmad-gh-github-ops/scripts/github-core.mjs`
8. `.github/scripts/feedback-{core,proposal,analysis,pipeline,acceptance}.mjs` ← `../bmad-gh-feedback-intake/scripts/`
9. `_bmad/custom/gh-intake.toml` ← `./assets/gh-intake.toml`（不存在且没有旧策略时复制；已存在时始终保留并报告 `kept`，不自动覆盖）

workflow 与脚本安装副本必须与模板逐字节一致；已有文件不同时默认保留并在 `conflicts` 中报告，只有维护者通过 `bmad-gh-story-setup-autopilot` 明确要求刷新时才使用 `--force`。其他仓库首次安装只允许按实际 CI 工作流名称调整 `workflow_run.workflows`（不得加入 `BMAD Intake`）。本仓库 dogfood 副本仍必须与模板逐字节一致；dogfood 的 `auto_merge = true` 由维护者显式保留，安装模板继续为 `auto_merge = false`/外部反馈关闭。

已有 `_bmad/custom/gh-autopilot.toml` 继续兼容加载，不静默迁移。显式 opt-out 使用安装器的 `--disabled`（或手工设置顶层 `enabled = false`），Story Init 重跑时保持不变；需要恢复时由维护者显式执行 `--enable` 或修改策略后重跑安装器。已有自定义 workflow/脚本不会被默认覆盖。

安装后必须说明权限与密钥：顶层无写权限；`plan` 需要 `contents: write、issues: write、pull-requests: write`（自动合并）；`consume` 需要 `contents: write、issues: write、pull-requests: write`；分析 job 无 GitHub token，`triage-analyze` 优先使用独立 `TRIAGE_API_KEY`，仅当所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该 job 内回退已有 `DEEPSEEK_API_KEY` 并仍以 `TRIAGE_API_KEY` 环境名运行，`feedback-analyze` 仍只使用独立 `EXTERNAL_FEEDBACK_API_KEY`。跨仓 issue 源仓库配置 `TICKET_ISSUE_TOKEN` 与最小 issue-repo relay（`./assets/bmad-autopilot-bridge.yml`，无 checkout、无 Issue 写权限）；`TICKET_SYNC_DEPLOY_KEY` 只用于 `plan` checkout 的 `ssh-key` 推送认证。旧 `gh-autopilot.toml` 仍可兼容加载，但迁移提示必须引导维护者运行 `migrate --dry-run` 后生成 `_bmad/custom/gh-intake.toml`，不会静默切换自动 triage。

历史 local-only 工单只能由维护者显式运行一次 `backfill-legacy-issues --dry-run` 并确认回填；Story Init/普通 Intake 永不调用该能力，迁移完成后将 `intake.legacy_backfill = "closed"`。
