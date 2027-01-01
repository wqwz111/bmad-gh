# BMAD Intake 与 Autopilot

> 文档入口：[文档索引](../README.md) · [配置参考](configuration.md) · [仓库 README](../../README.md)

BMAD Intake 与 Autopilot 共享同一个 issue-first 逻辑控制器：所有正式工单（`epic` 容器、`story`/`spike`/`bug` 与 backlog 工单）必须先有 `issueRepo` 中的 live GitHub Issue，接纳后才在本地 BMAD 工单树物化规划工作副本。接纳前以 live Issue 和经 schema、allowlist、来源、哈希校验的模型 proposal 为依据；接纳后本地工单承担标题、正文、验收条件、计划与 TEA 后续演进。纯本地 scratch/planning 草稿不属于正式工单，Story Init、Story Build、Story Sync、Open PR 与通用 Intake 都不会把 local-only 工单补发为 Issue。

控制器保留乐观 lease、写入后重读、唯一活跃 lease 复核与 fail-closed，不引入外部数据库、外部队列或 Git ref CAS。PR 检查、失败摘要清洗与仓库解析通过共享 `github-core.mjs` 与手动 Story PR 检查入口复用。

## 默认集成、升级与显式关闭

- `bmad-gh-story-init` 默认调用 `skills/bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs`，为新仓库写入统一 workflow、全部运行脚本与 `_bmad/custom/gh-intake.toml`，无需额外安装步骤。
- 新仓库安装模板默认 `enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、`require_ci_green = true` 与外部反馈关闭。Autopilot 从初始化后即会处理就绪工单和 PR/CI，但停在人工合并前；自动合并、外部反馈与自动模型决策仍需显式开启。
- 既有仓库升级时，安装器保留已有 `gh-intake.toml` 或旧 `gh-autopilot.toml`，只补齐缺失的 workflow/脚本；与规范源不同的已有 workflow/脚本会报告 `conflicts` 并保留，只有维护者明确运行 `--force` 才刷新。旧策略继续通过既有的优先级与回退路径加载，不静默迁移。
- 显式关闭使用顶层 `enabled = false`（安装器 `--disabled`），或把 `intake.mode`/`consume.mode` 设为 `off`。Story Init 重跑会尊重关闭状态；需要恢复时由维护者显式运行 `--enable` 或修改策略。

## 一仓一策

规范策略路径是 `_bmad/custom/gh-intake.toml`（version 2），属于团队共享配置并应提交到仓库。安装的 workflow 在各 job 优先选择该路径，仅在规范文件不存在且旧 `_bmad/custom/gh-autopilot.toml` 存在时回退旧路径，两者均缺失则失败。旧 `_bmad/custom/gh-autopilot.toml` 仍可由兼容加载器读取为 v2 内存策略并输出迁移提示；新仓库和本仓均只写 `gh-intake.toml`。一个 BMAD 项目仍只绑定一个 `issueRepo`，`issueRepo` 来自 Sofia 的 `[tickets] repo`，`codeRepo` 来自当前代码检出，策略不重复声明仓库。

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs audit --strict
node .github/scripts/bmad-gh-autopilot.mjs migrate --dry-run
```

核心 v2 字段：

| 字段 | 说明 |
|---|---|
| `version`、`enabled`、`timezone` | 必须为 `version = 2`；总开关与 IANA 时区。 |
| `intake.mode`、`intake.admission`、`intake.default_target` | `intake.mode` 为 `off` / `observe` / `assist` / `auto`；`admission` 只允许 `issue_first`；默认目标为 `backlog` 或显式容器。 |
| `intake.content_drift`、`intake.legacy_backfill` | Issue 编辑采用 `record` / `hold` / `explicit_sync`；`legacy_backfill` 默认 `closed`，仅在一次性历史迁移时临时设为 `open`。旧 v1 的 `intake.issue_edit` 仅由兼容加载器映射。 |
| `intake.type_labels` | 显式类型标签快速路径，映射 `story`/`spike`/`bug` 叶子与 `epic` 容器；类型冲突或 `epic` 与叶子并存时 fail-closed，不默认补 `story`。 |
| `intake.triage` | `mode = "off|proposal|auto"`，只看显式类型标签快速路径或统一模型 proposal。`author_associations` 默认仓库所有者（owner）/成员（member）/协作者（collaborator），`require_human_for` 至少覆盖外部反馈、高风险和待澄清。内置关键词规则（旧 `title_contains`/`body_contains`/`opt_in_labels`）已删除；模型失败、超时、schema 拒绝、来源或哈希不匹配时保持未接纳/待人工，不回退关键词规则。 |
| `[intake.external_feedback]` | 外部反馈默认 `enabled = false`、`require_human_acceptance = true`；只有显式关闭人工接纳并允许低风险自动接纳时才可不经人工命令。保留 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 单一用户可见状态族；旧 v1 的 `[external_feedback]` 结构仅作兼容迁移输入。 |
| `[intake.control]` | `command_users`、公开 gate 标签（默认 `needs-human`）与租约 TTL。没有内部状态标签配置。 |
| `consume.mode`、`statuses`、`max_parallel`、`max_daily_runs` | consume 与 Intake 独立授权；`consume.mode` 为 `off`/`observe`/`assist`/`auto`。每日额度只统计真实 consume 尝试，`pr-<n>` 合成失败 marker 不计数。 |
| `consume.max_attempts`、`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`、`retry_backoff_minutes` | 最大尝试、租约 TTL、独立阶段预算与退避。阶段预算必须严格小于租约 TTL；`execution_timeout_minutes` 只在旧策略未显式配置阶段预算时兼容回退。 |
| `consume.scope_labels`、`exclude_labels` | 公开范围/排除标签；禁止任何 `autopilot:*`。`needs-human` 仅作为公开人工 gate 使用。 |
| `consume.auto_merge`、`require_ci_green`、`ci_timeout_minutes` | 自动合并保守默认关闭；必须同时满足 CI 绿灯、非 draft、无冲突、目标默认分支、同仓/可信所有权、分支匹配、路径 guardrails、最近活动时间和合并前 head commit 重读。合入后同一 plan 以 `issueRepo` 身份关闭关联 issue 并镜像 `done`。 |
| `consume.max_changed_files`、`allowed_paths`、`forbid_paths` | 改动规模与路径 guardrails；默认保护 Intake 策略、workflow、脚本、CI 与个人密钥路径。 |
| `models.roles`、`models.profiles` | `triage`/`plan`/`implement`/`review` 与外部反馈 profile；策略中 triage 与 feedback 使用各自专用 `api_key_env`，其中 triage 环境名必须与 consume 角色分离（模板与本仓为 `TRIAGE_API_KEY`）。workflow 的 `triage-analyze` 优先读取独立 `TRIAGE_API_KEY` secret；仅当 collect 基于非密钥 profile 配置确认所选 triage profile 为官方 DeepSeek 端点且独立 secret 缺失时，才在该隔离 job 内回退已有 `DEEPSEEK_API_KEY`，不改变策略校验。模型只产出 proposal，不能写 Issue、命令或工单树。 |
| `schedule.tick`、`on_outside_window`、`fallback_profile`、`allow_inflight_finish`、`[[schedule.windows]]` | 调度与时间窗；支持 IANA 时区、`days`、`dates`（本地日期）、跨午夜与 `24:00` 半开窗口，日期窗口优先。 |

安装模板 `skills/bmad-gh-autopilot/assets/gh-intake.toml` 默认启用 `intake.mode = "auto"`、`consume.mode = "auto"`，并保持 `auto_merge = false`、`require_ci_green = true`、`[intake.external_feedback].enabled = false` 与全部路径/密钥 guardrails。本仓库 dogfood 策略 `_bmad/custom/gh-intake.toml` 由维护者显式保留 `auto_merge = true`，该差异不得通过模板扩散。

## Issue-first 接纳、物化与控制面

唯一正式物化入口是 `admit/materialize`。它在确认 live Issue 存在、仓库身份与 `issueRepo` 一致、类型/来源/提案哈希有效且无并发映射后，在本地事务中创建或关联 BMAD 工单，并写入 `tracker_id`、`remote`、`origin`（`planned_issue`/`external_feedback`/`legacy_backfill`）、`admitted_at` 与 `admitted_from_hash`。失败时回滚本地事务；已创建的 Issue 保持未接纳候选，供下一轮重试。`tickets.py add` 在 GitHub store 下要求 `BMAD_GH_ADMITTED_ISSUE` 提供完整 Issue 身份，否则以 `StoreRefusal` 拒绝；`tickets.py next` 不返回 local-only 工单并报告 `missing_issues`。

控制面只使用可信评论命令/marker、公开类型/状态/gate 标签、assignee 与 Issue 关闭状态，不新增内部标签或外部队列：

- 新机器评论使用 `<!-- bmad-gh-intake:<kind> {...} -->`；读取器双读历史 `bmad-gh-autopilot:*` 与 `bmad-gh-feedback:` marker，新写入不生成旧前缀。
- 暂停、恢复、失败、重试与内容漂移由 reducer 根据可信评论事件和运行结果确定性派生。引擎不创建或写入 `autopilot:*` 标签；`autopilot:paused`/`autopilot:failed` 仅保留双读兼容，迁移命令负责转换后删除定义。
- `needs-human` 是策略/维护者显式使用的公开 gate，不等同于临时暂停或失败次数。
- 审批继续由绑定 source comment 的 `/bmad run`/`approved` marker 表达；`hitl` 是工单规划属性。
- 外部反馈接纳后移除 `feedback:*` 状态标签，但保留历史来源审计；原始评论与历史 marker 永不编辑或删除。

## 固定 TEA 门禁

TEA（`bmad-tea@bmad` 4.10.3）是固定门禁。消费仓库必须在 `_bmad/config.toml` 配置 `[modules.tea].test_artifacts`，且规范化真实路径严格位于当前 worktree 内的独立产物根（`_bmad-output`、`artifacts`、`test-artifacts`、`qa-artifacts` 等），拒绝 symlink 逃逸、worktree 根、工单树与源码/控制目录。runner 必须安装 `bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review`、`bmad-tea-trace` 与 `bmod-tea` 4.10.3。

- implement 阶段先产出/更新官方 `test-design/` 最终产物，再按测试设计执行 TEA automate/TDD RED→GREEN 实现。
- review 阶段先提交全部代码/测试改动，再执行 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审，随后运行 `bmad-tea-test-review` 与 `bmad-tea-trace`。test-review 的 Recommendation 必须为 `Approve` 或 `Approve with Comments`；trace 必须写入 `traceability-matrix-*`、`e2e-trace-summary-*` 与 `gate-decision-*`，满足 `gate_status=PASS`、`collection_status=COLLECTED`、`source_sha=HEAD`、零 blockers 与全 `MET` 门槛。
- 引擎按内容哈希只接受本阶段新写入/更新的官方产物，并扫描已知密钥。缺失或失败以 `tea_unavailable`（不可重试）或 `tea_gate_failed`（按策略重试，终态转人工）fail-closed，不推送 PR 分支。
- 人工流程统一运行 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs`。Autopilot 不接受 `WAIVED`；只有维护者在人工流程显式批准、写入原因/批准人/日期/范围与 story result/plan，并同步到 PR 正文后，才可带 `--allow-manual-waiver` 校验通过。

## 触发、并发、分支刷新与失败上下文

- 统一 workflow `bmad-gh-autopilot.yml` 监听 `issues`、`issue_comment`、`pull_request`（opened/synchronize/reopened/ready_for_review/closed）、显式 PR CI `workflow_run`、schedule、workflow_dispatch 与跨仓 repository_dispatch。`workflow_run.workflows` 必须列出真实 PR CI 名称（本仓为 `CI` 与 `OpenCode v2 Host Regression`），不得包含自身。
- 顶层 `permissions: {}`；`plan`、`consume`、`triage-collect/analyze/writeback`、`feedback-collect/analyze/writeback` 按需声明最小权限。分析 job 均无 checkout、无 GitHub token，只注入各自模型密钥；`triage-analyze` 优先读取独立 `TRIAGE_API_KEY`，仅当 `triage-collect` 确认所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时，才在该 job 内回退已有 `DEEPSEEK_API_KEY`，并通过 `env -i` 仍以 `TRIAGE_API_KEY` 环境名运行，`feedback-analyze` 仍只使用独立反馈密钥；写回与 collect 只读/最小写；`TICKET_SYNC_DEPLOY_KEY` 只进入 plan/sync checkout。
- 所有 checkout 固定 `ref: main`，不从 PR 分支执行策略或脚本。策略消费前在检出树内兼容选择已存在的文件：优先 `_bmad/custom/gh-intake.toml`，仅当它不存在时回退 `_bmad/custom/gh-autopilot.toml`，两者均缺失则明确失败；`plan`、失败上报与 triage/feedback collect/writeback 共用该选择结果，确保迁移 PR 运行在仍只有旧策略的 `main` 上时不会因硬编码新路径失败。
- 全局 plan 互斥只施加在短暂 plan job；`consume`、分析、写回按 issue 使用独立 concurrency group。plan 输出动态 matrix；`mode = observe` 不执行 consume。
- 失败/超时前若存在允许路径内改动，先按路径和已知密钥 guardrails 生成增量快照，再刷新确认当前租约仍唯一所有后推送 `autopilot-recovery/<ticket-hash>/<run-hash>` 分支；下一 attempt 校验 branch/head/父提交/文件数后恢复，失败则 fail-closed 并记录 `recovery_skipped`。`previous_failure` 经不可信数据边界进入下一次 prompt。
- 重试先 fetch 最新 `origin/<baseBranch>`。冲突重建仅允许同仓、分支匹配 ticket、open 且证据完整的可信 Autopilot PR；push 前再次重验 base/head，使用绑定旧远端 SHA 的 `--force-with-lease`，并发更新时保留远端改动。
- consume workflow 在工具安装后按锁文件安装依赖（`package-lock.json` → `npm ci`；`pnpm-lock.yaml` → frozen pnpm；`yarn.lock` → Yarn frozen/immutable），无锁文件明确跳过；失败由 preflight 恢复步骤释放 lease。引擎仅在 Git 忽略 `node_modules/` 时安全对账根依赖，Yarn PnP 无法安全映射时 fail-closed。
- 阶段超时分别由 `implement_timeout_minutes` 与 `review_timeout_minutes` 控制，有效预算受当前 lease 剩余时间约束并预留清理余量；成功 marker 的 `finished_at` 与 report 的 `succeeded_at` 使用真实完成时刻。超时/取消会终止整个 Codex 进程组并清理临时 `CODEX_HOME`。

## DeepSeek 峰谷时段规则

按 DeepSeek 官方 2026-12-25 核实的规则，模型名保持 `deepseek-flash`（DeepSeek-V4.1-Flash-1214）；本仓与模板 implement/review 默认均使用 `deepseek-flash`，review 可通过 `review_model` 覆盖。

- **高峰时段**：`Asia/Shanghai` 工作日（不含法定节假日）`09:00–12:00`、`14:00–18:00`，策略 `on_outside_window = "pause"` 不选择/不消费新任务。
- **空闲时段**：工作日 `00:00–09:00`、`12:00–14:00`、`18:00–24:00`、周末全天与法定节假日全天（即使周末调休上班仍按周末规则空闲）。
- **节假日维护**：本仓与模板已列出 2026/2027 年国务院办公厅放假日；后续年份由维护者更新 `dates`。
- 官方来源：[DeepSeek 中文定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)、[DeepSeek Pricing](https://api-docs.deepseek.com/quick_start/pricing)、[2026 节假日通知](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm)、[2027 节假日通知](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)。

`deepseek` profile 默认 `provider = "deepseek"`、`model = "deepseek-flash"`、`review_model = "deepseek-flash"`、`base_url = "https://api.deepseek.com/"`、`api_key_env = "DEEPSEEK_API_KEY"`、`wire_api = "responses"`。引擎只把环境变量名写入临时 `CODEX_HOME/config.toml`，不写密钥值；`DEEPSEEK_API_KEY` 默认只注入 consume，仅当 triage profile 为官方 DeepSeek 端点且独立 `TRIAGE_API_KEY` secret 缺失时，隔离 `triage-analyze` job 才可在自身内回退读取该已有值并映射为 `TRIAGE_API_KEY`。

## Issue 类型与统一模型 Proposal

- **快速路径**：显式 `intake.type_labels` 是最低延迟路径；多个类型冲突或 `epic` 与叶子并存时跳过，不猜测类型，不把 `epic` 自动拆成叶子。
- **统一 proposal**：缺类型 Issue 经过 untrusted envelope、隔离模型分析、严格 JSON schema/allowlist、来源仓库、来源哈希、策略哈希与提案哈希校验，渲染为中文提案评论供维护者 `/bmad admit` 或策略明确自动决策。模型只产出分类、摘要、范围、验收条件、风险、`hitl`、依赖、重复候选与目标建议，不能决定授权、接纳或合并。
- **不回退关键词规则**：旧 `opt_in_labels`、`title_contains`、`body_contains` 与关键词自动分类已删除；模型失败保持未接纳/待人工，`observe`/`--dry-run` 零写入。
- **人工决策**：`/bmad clarify`、`/bmad reject`、`/bmad admit [type]` 绑定 live Issue 与经校验提案版本；接纳前重新读取 Issue，内容/来源变化使旧决策失效。

## 外部反馈与接纳

外部反馈保留 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 用户可见状态族，默认 `enabled = false` 与人工接纳。启用配置位于 `[intake.external_feedback]`（旧 `[external_feedback]` 仅兼容加载），包括作者关联、限额、表单模板、专用分析 profile、状态标签与接纳允许列表。

首次登记只写固定元数据的 marker 与 `feedback:new`；不可信标题/正文/评论只进入清洗、脱敏、截断的信封，不执行 URL/命令。模型失败、超限、来源/权限查询失败或篡改 marker 均 fail-closed。`feedback-collect` 只读，`feedback-analyze` 权限 `{}` 且无 checkout/GitHub 凭据，`feedback-writeback` 仅 `contents: read`/`issues: write` 并在写入前重新读取 Issue 校验来源/策略/提案哈希。

维护者命令 `/bmad accept-feedback <story|spike|bug>` 默认只允许仓库 owner/member，并在双仓场景校验 `codeRepo` 写权限。接纳复用统一 admit/materialize 与物理 store 锁，记录来源、审计与提案哈希；成功后移除 `feedback:*`。接纳后原 Issue 保持来源记录，外部编辑/关闭/重开按冲突策略处理，不静默改写本地规划。共享实现位于 `feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs`、`feedback-pipeline.mjs` 与 `feedback-acceptance.mjs`。

## observe / assist / auto 差异

| intake.mode | 计划/审计 | Issue 与工单写入 | 消费 |
|---|---|---|---|
| `off` | 只读诊断 | 无写入 | 不消费 |
| `observe` | 生成计划、proposal 候选与边界报告 | 不写 Issue、不物化工单 | 不消费；用于只读验证或显式 opt-out |
| `assist` | 处理可信命令、受控接纳与同步 | 执行已授权决策、提案写回与状态镜像 | 仅消费 `/bmad run` 批准/满足策略的工单 |
| `auto` | 自动决策提案并执行受控物化/同步 | 在策略与 guardrails 内执行 | 在时间窗、并发、租约、依赖与守卫内自动消费 |

`consume.mode` 独立控制执行授权；即使 `intake.mode = auto`，`consume.mode = observe/off` 也不会运行 Codex。`--dry-run` 在所有模式下均不写 Issue、工单或运行 Codex。

## 历史迁移

迁移严格按“双读 → 停写 → 显式转换 → 删除定义 → strict”执行：

1. `migrate --dry-run` 对照旧 v1 字段、旧 triage 规则、旧标签引用与模型配置选择，生成 v2 `gh-intake.toml` 计划，不静默启用模型 triage。
2. `convert-labels --dry-run` 列出仍带 `autopilot:paused`/`autopilot:failed` 的 Issue；带 `--confirm` 时默认先为每个 Issue 追加新前缀迁移控制评论，再用 `editIssue` 移除旧标签，不改历史评论。组合 `--no-comment` 时计划不生成评论文本并标记 `comments_skipped: true`，确认执行只移除旧标签、不调用评论 API，结果保持 `comments_added: []`；该模式不会创建 `pause`/`failure` 控制事件，需要保留暂停或失败迁移状态时应使用默认模式。无论是否使用 `--no-comment`，只有重新读取并确认所有旧标签引用清零后才可组合 `--delete-labels` 删除仓库标签定义；仍有引用时返回 `label_references_remaining`，重新读取失败时返回 `reference_check_failed`，两种情况都不删除任何定义。
3. 历史 local-only 正式工单只允许维护者执行一次 `backfill-legacy-issues --dry-run` 并显式确认回填，标记 `origin = legacy_backfill`；完成后立即保持 `intake.legacy_backfill = "closed"`，该能力禁止用于新工单。
4. `audit --strict` 校验所有正式 epic/story 的 live Issue、仓库、类型、重复映射与来源哈希；`--strict` 还拒绝遗留旧标签与不完整迁移。

## PR 正文

新 PR 使用确定性中文正文：顶部写入正确仓库前缀的 `Closes #N`，正文包含 `## 概要`、按文件/目录聚合的 `## 主要改动`，含测试时补充 `## 验证`，TEA gate 通过后追加 `## TEA Gate`。PR 正文不写 policy hash、Run ID、模型 profile、旧版 `## Autopilot` 元数据或内部 marker；复用可信 PR 时安全刷新关闭引用与唯一 TEA 段，不覆盖人工正文。

## 跨仓 issue 仓库与授权隔离

`issueRepo` 承担 Issue、标签、评论、父子/blocked-by、租约/审计 marker 与关闭；`codeRepo` 承担分支、worktree、Codex、PR、PR 标签/评论、CI 与合并。跨仓 Issue 操作只使用 `TICKET_ISSUE_TOKEN`（GHE 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`），代码操作只使用代码仓库 token，绝不互相回退；缺失 issue token 或 token 身份不匹配时在任何 Issue 写入前 fail-closed。Issue 正文、PR 检查文本和事件 payload 均为不可信数据；repository_dispatch 只接受最小字段并重新读取 live Issue。跨仓高风险命令与自动合并在 `issueRepo` 与 `codeRepo` 都要复核权限，查询失败即零写入。

## 自主执行与人工闸门

完整规则见 `skills/bmad-gh-autopilot/references/autonomy-model.md`。开始前工单必须细化、验收条件可验证、`after`/blocked-by 满足且 `tickets.py next --synced` 认定为 `ready_to_start`；只有已接纳、无排除标签、无人工 assignee、事件 reducer 未派生 paused/Failed/content-drift hold、且满足时间窗/并发/租约/模型/TEA/路径 guardrails 的工单可进入自动执行。

`hitl` 是工单属性：`hitl=true` 需要授权 `/bmad run`；`hitl=false` 不绕过依赖、gate、租约或路径 guardrails。当前引擎不读取工单 `risk` 字段，高风险、安全、迁移与共享契约变更必须通过 `hitl=true`、`needs-human` 或人工批准显式编码为人工闸门。受控无人交付路径为 `issue → consume → TEA test-design → implement (TEA automate/TDD) → code review → TEA test-review + trace → PR → CI 绿灯 → auto_merge → 关闭关联 issue 并回写 done`；`auto_merge = false` 时停在 PR/CI 等待人工合并。`mode = "assist"`、`needs-human`、reducer 暂停、失败达到上限、`recovery_skipped`、`tea_unavailable` 或 `tea_gate_failed` 均阻断自动消费并转人工。

review 与人工参与解耦：BMAD v7.3+ 使用 `review=medium`，BMAD v7.2.1 与 Story Build/Autopilot 的 `bmad-build` 入口只接受 `none|quick|thorough|auto`，完整评审用 `thorough` 兼容映射。implement 阶段不运行完整独立评审；review 阶段由 `deepseek-flash`（或显式 `review_model`）运行独立多代理评审与 TEA gate，不关闭 subagent 能力。

## 支持的全部场景

| 场景 | 行为 |
|---|---|
| 新建 live Issue | 已有类型标签走快速路径；缺类型由统一模型 proposal 分析；`epic` 只做容器；接纳前不改本地工单树。 |
| 接纳与物化 | 仅在 live Issue、仓库、提案与权限复核通过后写 `tracker_id`/`remote`/来源字段，并镜像父子、blocked-by 与状态标签。 |
| Issue 编辑 | 记录来源哈希；按 `intake.content_drift` 记录、hold（评论事件派生，不写内部标签）或要求显式同步，不静默覆盖本地规划。 |
| 标签/assignee | 公开状态标签与 assignee 参与可见控制；`needs-human` 由维护者/策略显式设置；引擎不写内部状态标签。 |
| 选择与领取 | 过滤 local-only、未接纳反馈、`hitl`、人工 assignee、gate、暂停/失败、依赖、活跃 lease、并发与每日上限；领取写 `in-progress`、assignee 与 lease 评论，写后重读，双活跃 lease 时全部 fail-closed。 |
| 失败/超时/取消 | 终止 Codex 进程组、保存安全恢复分支、复核 lease 唯一性后释放；未达上限回 `backlog` 并退避，达到上限由事件派生终态失败。 |
| 重试与恢复 | `/bmad retry` 追加授权事件；恢复分支与 `previous_failure` 经 guardrails 校验后续跑，不把未验证内容推到 PR 分支。 |
| PR 合并与关闭 | 自动合并验证可信证明、CI、默认分支、head commit 与路径守卫；成功后显式关闭关联 Issue 并镜像 `done`；人工/外部关闭由 Story Sync 同步。 |
| PR 关闭未合并 | 回退 `backlog`、移除 `review`/`in-progress`，记录事件与退避。 |
| CI 失败/超时 | 仅可信 Autopilot PR 进入重试/暂停；检查名称与结论转义后写入 run marker、报告与中文评论。 |
| completed 无 merged PR | 默认 hold/待人工确认；可用 `accept_unmerged_close` 或授权 `/bmad accept`。 |
| not planned / 非工单关闭 | not planned 镜像 `dropped`；未接纳候选只记录决策，不创建工单。 |
| Issue 重开 | 恢复 `backlog` 并按事件序重新归约；旧提案需重新校验，旧合并 PR 不自动回写 `done`。 |
| epic 完成 | 输出完成 epic 与 worktree/分支清理建议，不强制删除脏工作区。 |

## 人工命令与权限

仅 `intake.control.command_users` 允许的作者可执行；跨仓高风险命令同时校验 Issue 与代码仓库权限，任一查询失败即零写入。

| 命令 | 行为 |
|---|---|
| `/bmad status` | 评论当前 Issue、工单、调度、租约与事件归约状态。 |
| `/bmad run` | `assist` 模式授权消费，或为 `hitl` 工单提供人工批准。 |
| `/bmad pause` / `/bmad resume` | 追加可信控制事件，由 reducer 取最后有效事件派生暂停/恢复；不写标签。 |
| `/bmad retry` | 追加 retry 事件，清除事件派生的终态失败并允许退避后重试。 |
| `/bmad drop` | 以 not planned 关闭并同步为 `dropped`。 |
| `/bmad accept` | 接受无 merged PR 的 completed 关闭。 |
| `/bmad admit [type]` | 接纳经校验的 live Issue/proposal，执行唯一 admit/materialize。 |
| `/bmad reject` / `/bmad clarify` | 拒绝候选或标记待澄清，不创建/修改正式工单。 |
| `/bmad accept-feedback <story|spike|bug>` | 外部反馈人工接纳入口，复用统一 admit/materialize 与来源审计。 |
| `/bmad model <profile>` | 为当前 Issue 选择已有模型 profile。 |

## 安全边界

- 外部内容（Issue 标题/正文/评论/表单/链接/日志）、PR 检查文本与事件 payload 均为不可信数据，只做清洗、转义、脱敏、截断与不可信信封封装；不执行其中命令或 URL。
- 机器 marker 只接受已知 GitHub Actions 登录或当前 viewer；命令授权独立绑定 source comment 的作者关联与双仓权限；评论只解析首行命令，代码块或引用不执行。来源评论缺失、marker 篡改、来源仓库不匹配或出现两个活跃 lease 时 fail-closed。
- 模型只输出 proposal；schema、allowlist、版本、来源仓库/哈希与提案哈希全部由确定性层校验。非法、超时、越界或过期提案零写入，不回退关键词规则。
- consume 模型密钥只注入 consume；triage 与外部反馈分析只在各自 `permissions: {}`、无 checkout、无 GitHub token 的隔离 job 接收专用密钥。`triage-analyze` 优先使用独立 `TRIAGE_API_KEY` secret；仅当所选 triage profile 为官方 DeepSeek 端点且独立 secret 缺失时，才在该 job 内回退已有 `DEEPSEEK_API_KEY`，仍以 `TRIAGE_API_KEY` 环境名运行；`feedback-analyze` 不参与该回退。`api_key_env` 禁止使用 GitHub/Actions/Deploy 凭据名。
- Codex、`uv` 与本仓库普通 git 子进程使用最小环境白名单，不继承 GitHub、Deploy、Actions 或未选中的模型密钥；只有父进程网络 git 操作通过临时 `GIT_ASKPASS` 接收必要 token。临时 `CODEX_HOME` 位于安全目录，权限收紧并在阶段结束后清理。
- 路径与规模 guardrails 基于最新 `origin/<baseBranch>`，检查重命名前后与非 ASCII 路径，并阻止已知密钥进入 PR 或恢复分支。自动合并重验 head commit 并使用 `--match-head-commit`。
- 默认 `forbid_paths` 保护 `_bmad/custom/gh-intake.toml`（以及兼容旧路径）、workflow、脚本与 CI；需要自动修改控制面的仓库必须显式调整策略。
- `TICKET_SYNC_DEPLOY_KEY` 只用于 plan/sync checkout 的 `ssh-key`，不进入 consume、分析、模型环境、报告或 artifact；未配置时使用 `GITHUB_TOKEN`/HTTPS。`AUTOPILOT_GITHUB_TOKEN` 只用于父进程 git fetch/push 与 PR 创建，不进入 plan。
- workflow 失败兜底只写带新前缀的 `audit` 评论并跨运行去重，不创建或写入任何内部状态标签；已有结构化报告时不重复评论。

### 完整分支保护下的 Deploy Key 推送

当 `main` 启用“必须 PR + 必需检查 + 对话解决”时，`GITHUB_TOKEN`/`github-actions[bot]` 可能不是规则集 bypass 身份。plan 工单镜像与 Story Sync 支持可选 SSH Deploy Key；未配置 secret 时保持 `GITHUB_TOKEN`/HTTPS。

1. 在仓库外用 `umask 077` 与 `mktemp -d` 生成独立 Ed25519 密钥对，把公钥添加到该仓库 Deploy keys 并授予只写该仓库权限；不要把私钥放进检出、日志或备份。
2. 将私钥保存为 Actions secret `TICKET_SYNC_DEPLOY_KEY`。
3. 在规则集 Protect main 的 Bypass list 添加该 Deploy Key，保留普通用户与机器人的必需 PR/检查/对话规则。
4. workflow checkout 使用 `ssh-key: ${{ secrets.TICKET_SYNC_DEPLOY_KEY }}`；consume、分析与写回 checkout 保持 `persist-credentials: false` 且不接收该 secret。
5. 轮换时创建新 Deploy Key、更新 secret 与规则集 bypass，再撤销旧密钥；怀疑泄露时立即撤销并审计日志、artifact 与历史。

## Autopilot 测试与排障

```bash
npm run check
npm test
uv run _bmad/scripts/resolve_config.py --project-root . --check
node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs audit --strict
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --policy _bmad/custom/gh-intake.toml
```

- 策略校验失败：先修正 `_bmad/custom/gh-intake.toml`，运行 `migrate --dry-run` 查看旧 v1 字段映射；strict 拒绝旧标签、旧 triage 规则与 local-only 正式工单。
- 队列为空：检查 `tickets.py next --synced`、live Issue 映射、`after`/blocked-by、`hitl`、人工 assignee、`needs-human`、`exclude_labels`、租约、`max_parallel`、每日额度、时间窗与事件归约的 paused/Failed 状态。未映射的本地工单会出现在 `missing_issues`。
- triage 未产生提案：确认 `intake.triage.mode` 非 `off`、`model_profile` 有与 consume 角色分离的专用 `api_key_env`（模板与本仓为 `TRIAGE_API_KEY`），并检查 `triage-collect/analyze/writeback` artifact；workflow 会优先读取独立 `TRIAGE_API_KEY` secret，仅当所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该隔离 job 内回退已有 `DEEPSEEK_API_KEY`。模型失败保持未接纳且不回退关键词规则。外部反馈仍需启用 `[intake.external_feedback]` 并配置独立 profile。
- 模型或 TEA 失败：查看 consume artifact 中 `failure_kind`、`previous_failure`、`recovery_restore`、`execution.stages`、配置/有效预算、`source_sha`、`gate-decision` 与 blockers；`tea_unavailable` 不可自动重试。
- 依赖安装失败：检查 `package-lock.json`、`pnpm-lock.yaml`、`yarn.lock` 与对应包管理器；安装失败由 preflight 恢复步骤复核 lease 后释放，不向安装步骤注入模型密钥。
- 默认未消费：检查策略是否被显式设为 `enabled = false`、`intake.mode = "off"` 或 `consume.mode = "off"`，并检查模型密钥、TEA、时间窗、`needs-human`、租约与依赖状态；安装模板默认 `auto`，但本仓库 dogfood 才会自动合并（`auto_merge = true`）。
- 自动合并未发生：检查 PR 是否同仓、可信所有权、分支/默认目标、CI 绿灯、非 draft、无冲突、路径守卫、活动时间与 head commit；`needs-human` 或事件派生暂停/失败会阻断。`workflow_run.workflows` 必须与实际 CI 名称一致。
- 旧内部标签：不要手工补标签；运行 `convert-labels --dry-run` 核对引用，确认后转换，引用清零后再 `--delete-labels` 删除定义。只需移除旧标签且不希望新增迁移评论时使用 `--no-comment`；它不会调用 `github.comment`，也不会修改历史评论与审计证据，结果会记录 `comments_skipped: true`，但不会迁移 `autopilot:paused`/`autopilot:failed` 对应的暂停或失败控制事件；需要保留这些状态时使用默认评论模式。
- 历史 local-only 工单：只在迁移窗口 `backfill-legacy-issues --dry-run` 后显式确认执行一次，完成后恢复 `intake.legacy_backfill = "closed"`。
