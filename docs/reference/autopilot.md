# BMAD Autopilot

> 文档入口：[文档索引](../README.md) · [配置参考](configuration.md) · [仓库 README](../../README.md)

BMAD Autopilot 是可选扩展，用于让 BMAD 管理的仓库按一仓一策自动消费 GitHub Issues。它不替代 Sofia 的规划或 `bmad-build` 的实现；review 与固定 TEA 门禁由代理独立执行，人工参与只在人工闸门触发或显式关闭自动合并时介入。Autopilot 把 issue 同步、队列选择、租约、Codex 调用、命令授权、PR 生命周期和自动合并 guardrails 放到同一个可审计流程中；PR 检查评估、失败摘要清洗与仓库解析通过共享 `bmad-gh-github-ops/scripts/github-core.mjs` 与手动 Story PR 检查入口复用，安装时同时复制同字节的 `.github/scripts/github-core.mjs`。

## 一仓一策

策略路径固定为 `_bmad/custom/gh-autopilot.toml`，属于团队共享配置，应提交到仓库。策略校验、计划、生命周期处理与 consume 都读取同一文件，并在报告中输出 SHA-256 `policy_hash`：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run
```

默认模板包含以下核心字段：

| 字段 | 说明 |
|---|---|
| `enabled`、`mode`、`timezone` | 总开关、运行模式（`observe` / `assist` / `auto`）与默认 IANA 时区。 |
| `intake.mode`、`require_labels`、`issue_edit`、`intake.type_labels`、`intake.triage` | 新 issue 进入/同步工单树的规则（`off` / `labeled` / `milestone` / `all`）与编辑冲突处理（`sync` / `warn` / `pause`）。`require_labels` 保留既有 AND 门禁；显式 `[intake.type_labels]` 映射 `story`/`spike`/`bug` 叶子类型与 `epic` 容器类型。`[intake.triage]` 默认 `opt_in`，只对带显式 opt-in 标签、作者关联为仓库所有者（owner）或成员（member）且规则唯一命中的无类型 issue 补标签；模板保持保守，不依赖自定义 `bmad` 标签。 |
| `external_feedback`、`external_feedback.acceptance`、`external_feedback.analysis` | 外部反馈边界默认 `enabled = false`。配置 `status_labels`（`feedback:new`/`feedback:proposed`/`feedback:needs-clarification`，每 issue 至多一个）、`author_associations`、`max_body_chars`、`max_comments`、`max_per_run`、`max_per_author_open`、`[[external_feedback.templates]]`、默认仅允许仓库所有者/成员的接纳允许列表与模型分析配置。`analysis` 显式选择 `model_profile`（优先）或 `models.roles.feedback_analysis`，并设置 `max_attempts`/`timeout_seconds`/`max_output_chars`；启用时必须解析到有效 profile 且其 `api_key_env` 与非 feedback 角色分离，否则策略校验 fail-closed。 |
| `consume.statuses` | 可消费的 BMAD tickets 状态；默认 `backlog` 与 `ready`，其中 `ready` 对应 `tickets.py next` 的 `ready_to_start`。 |
| `consume.max_parallel`、`max_daily_runs` | 并发消费上限与按策略时区计算的每日运行上限。每日运行只统计真实 consume 尝试（lease 的 `created_at` 与真实 run marker 的 `started_at`，同一 `run_id` 去重），不计 `pr-<n>` / `pr-<n>-<attempt>` 合成 CI/关闭失败 marker。 |
| `consume.max_attempts`、`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`、`execution_timeout_minutes`、`retry_backoff_minutes` | 最大尝试次数、租约 TTL、implement 与 review 各自独立的阶段预算与失败退避。每个阶段预算必须为正整数且严格小于租约 TTL；实际可用时间为 `min(阶段预算, max(0, 当前租约剩余时间 - 清理余量))`；清理余量按本次租约预算的 10% 计算并限制在 2 秒至 2 分钟之间，用于超时后的恢复与释租。旧 `execution_timeout_minutes` 保留为未显式配置阶段预算时的每阶段回退值（默认 `45`）；本仓与安装模板使用 `lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60`，为复杂工单与 single-pass 独立多代理评审留出恢复余量。 |
| `consume.scope_labels`、`exclude_labels` | 可选的额外范围标签与排除标签。默认 `scope_labels = []`，已映射到工单树的 issue 无需 `bmad` 标签即可消费，但仍遵守排除标签、状态、assignee、`hitl` 与 blocked 约束。 |
| `consume.auto_merge`、`require_ci_green`、`ci_timeout_minutes` | 自动合并开关（安装模板默认关闭，本仓策略开启）、CI 绿灯要求与超时；自动合并还会校验目标默认分支、同仓库/可信所有权（已知 Autopilot 登录或可信 bot，或关联该 issue 且 `status: succeeded`、`pr == pr.number` 的可信 run marker；策略 hash 变化不否定历史 PR，head branch 必须匹配对应 ticket）、非 draft、无冲突、合并前重新读取的 head commit、路径 guardrails 与重新读取的 CI/合并状态。合入默认分支后，同一 plan 显式关闭关联 issue 并回写 `done`：同仓使用现有 `GH_TOKEN`，跨仓使用仅指向 `issueRepo` 的 `TICKET_ISSUE_TOKEN`；plan 引擎环境不接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥，`TICKET_SYNC_DEPLOY_KEY` 只用于 checkout `ssh-key`。 |
| `consume.max_changed_files`、`allowed_paths`、`forbid_paths` | 改动规模与路径 guardrails。 |
| `consume.command_users` | `/bmad` 评论命令权限：`maintainers`、`collaborators` 或 `any`。 |
| `models.roles`、`models.profiles` | `triage` / `plan` / `implement` / `review` 与可选 `feedback_analysis` 到模型 profile 的映射；profile 支持 `provider`、`model`、`review_model`、`base_url`、`api_key_env`、`reasoning_effort`、`wire_api` 与独立联网搜索能力。当前分诊在 plan 阶段确定性执行，不调用 `models.roles.triage`；consume 模型密钥只注入 consume，外部反馈 profile 专用密钥只注入隔离 analyze job，writeback/plan 不接收。consume 实际执行 implement 与 review 两个 Codex 阶段，review 阶段使用 `review_model`（本仓与模板默认 `deepseek-flash`）。 |
| `schedule.tick`、`on_outside_window`、`fallback_profile`、`allow_inflight_finish` | 调度周期、窗口外动作（`pause` / `fallback` / `run`）、回退 profile 与在途运行是否允许完成；schedule 事件按策略时区校验 `tick`（Actions 的最小触发间隔仍由 workflow cron 决定）。 |
| `[[schedule.windows]]` | 可重复的时间窗，包含 `name`、`timezone`、`start`、`end`、`model_profile`，以及 `days` 或 `dates` 至少一个选择器；`end = "24:00"` 表示半开全天窗口，`dates = ["YYYY-MM-DD", ...]` 按 window 的 IANA 时区本地日期生效，并与周期窗口重叠时优先匹配。支持跨午夜、跨年日期列表与 DST。 |

## 固定 TEA 门禁

TEA（`bmad-tea@bmad` 4.10.3）在 bmad-gh 中是固定工作流门禁，不是按需建议。Autopilot 与人工 Story Build/Review 使用同一套测试设计、自动化、测试质量评审和 AC/REQ 追踪要求：

- **配置与安装**：消费仓库必须在 `_bmad/config.toml` 配置 `[modules.tea].test_artifacts`（默认 `{project-root}/_bmad-output/test-artifacts`），且该路径按规范化真实路径严格位于当前 worktree 内的独立产物根下（顶层段为 `_bmad-output` 或 `artifacts`/`test-artifacts`/`qa-artifacts` 等，不能指向工单树、源码、测试或控制目录，也不能通过 symlink 逃逸）。Autopilot workflow 的 consume job 固定安装 `bmad-tea@bmad` 4.10.3（固定 marketplace commit），但不会替仓库补配置。引擎校验安装版本为 `4.10.3`，并把 TEA 模块 skills（含 `bmod-tea`）复制进每次 Codex 阶段隔离的临时 `CODEX_HOME/skills`，复制失败即 fail-closed。
- **implement 阶段**：prompt 固定要求先调用 `bmad-tea-test-design`，基于 story/所属 epic 的验收条件、需求、风险与测试范围产出/更新测试设计；实现与验证按测试设计使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN，不得跳过或弱化断言。需要 NFR、测试框架/CI 或行为评估时，按 TEA 路由到 `bmad-tea-nfr`、`bmad-tea-framework` 或 `bmad-tea-evaluate`。
- **review 阶段**：代码评审与修复后必须先在本地提交全部代码/测试改动（或只保留 `_bmad-output` 下的故事结果记录），再以 `headless: true`、明确 `review_files` 固定运行 `bmad-tea-test-review` 与 `bmad-tea-trace`，修复所有 CONFIRMED 缺口、重跑验证并重跑两个 gate。test-review Executive Summary 与 `## Decision` 的 `Recommendation` 必须一致且为 `Approve` 或 `Approve with Comments`；同一 story/run 的 `traceability-matrix-*.md`、`e2e-trace-summary-*.json` 与 `gate-decision-*.json` 必须存在，且 `gate_status=PASS`、`collection_status=COLLECTED`、trace `target.id` 等于 TEA `story_id`、`runKey` 等于 `story-<story_key>`、`source_sha` 等于当前代码/测试 HEAD、gate criteria 全为 `MET`、无 blockers；存在未提交代码/测试改动时 fail-closed。
- **引擎硬校验**：consume 在 Codex 前校验 TEA 4.10.3、`modules.tea.test_artifacts` 边界与 `bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review`、`bmad-tea-trace`（及 `bmod-tea`）模块；TEA 产物按内容哈希判断是否在本阶段新写入或更新。implement 后只接受官方最终 `test-design/` 产物并建立新的 review 基线；review 后校验上述完整 test-review/trace 契约和产物路径/内容中的已知密钥扫描。缺失或失败分别以 `tea_unavailable`（不可重试，直接 fail-closed/标记人工处理）与 `tea_gate_failed` fail-closed，不推送 story 分支、不发布 `autopilot-recovery/` 分支、不创建 PR。
- **waiver 语义**：Autopilot 无人值守路径只接受 `PASS`，不会自动接受 `WAIVED` 或把未运行当通过。人工流程统一使用 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs`；只有维护者在当前人工会话中显式批准，并在 story result/plan 写入结构化的 `WAIVED` 状态、原因、批准人、日期与范围后，才可带 `--allow-manual-waiver` 校验通过，并把同样记录写入 PR 正文。

## 可靠触发、计划互斥、分支刷新与失败上下文

- workflow 在 `pull_request` 的 `opened`/`synchronize`/`reopened`/`ready_for_review`/`closed` 事件，以及显式列出的 PR CI 工作流 `workflow_run` `completed` 事件上运行 `plan`，使 PR 打开、检查失败或变绿都能及时进入评估，无需等待 30 分钟 schedule。GitHub 不会为 GitHub Actions 自身创建的检查套件触发 `check_suite`，因此不再使用该事件；`workflow_run.workflows` 必须列出仓库实际产生 PR 检查的工作流（本仓为 `CI` 与 `OpenCode v2 Host Regression`，其他仓库安装时可调整为实际名称，本仓副本与模板逐字节一致），且不得包含 `BMAD Autopilot`。plan 条件接受 `event == 'pull_request'` 或非默认分支的 `event == 'push'`、排除已取消、`BMAD Autopilot` 自身与默认分支镜像推送，避免漏掉 push/PR 双触发下最后完成的检查，也不会形成链式循环。plan 仍读取 open PR 的 `statusCheckRollup`、信任条件与合并状态。
- concurrency group（`bmad-gh-autopilot-plan-<repo>`）只施加在短暂的 `plan` job，`consume` 不占用该组而使用按 `matrix.issue` 的独立组。这样长时间 consume 不会阻塞或取消 PR 完成与 schedule 触发的 plan，同一 issue 的恢复任务也会等待旧 consume job 退出；仓库级 plan 互斥仍由 plan 组保证，全局耗时 consume 上限继续由活跃租约、`max_parallel` 与每日真实尝试计数约束。
- 只有同仓库、分支匹配对应 ticket 且满足可信所有权条件（已知 Autopilot 登录，或关联该 issue 的可信 succeeded run marker）的 Autopilot PR 的 CI 失败/超时才会进入重试或暂停流程；跨仓库 fork、人工 PR、缺少明确同仓库证据或分支不匹配的 PR 会被跳过，不修改 issue 标签、状态或评论。策略 hash 随配置更新后，历史成功运行创建的同仓库 PR 仍保持可信。plan 会把失败或超时检查的名称、结论与安全链接写入失败 run marker、plan report 和自然中文 issue 评论，检查名称与结论码以安全 inline code 渲染；`pr-<n>` / `pr-<n>-<attempt>` 合成失败 marker 不计入每日运行上限；`policy_hash`、`run_id`、`retry_after` 等审计字段仍只位于隐藏 marker、折叠详情或 artifact。
- 下一次 consume 会从最近失败 run marker 提取 `previous_failure`（失败类型、摘要、PR 号、旧 revision、失败检查列表）并传给 implement prompt，review prompt 则获得更简洁的上下文。检查名称、结论、链接和错误摘要按不可信外部数据转义、截断并通过独立 `<previous-failure-data>` 边界隔离，prompt 明确要求先检查并修复根因、完成验证；没有失败历史或最近一次运行成功后不添加该段。对历史或部分结构化的 failed marker，缺少 `error_summary` 时只从可信作者的同一前导 marker 评论内 `<details>/<pre>` 技术摘要解码、清理与截断恢复；缺少 `failure_kind` 时才按 `pr-*` run_id 形状推断 `failure_type`（`pr-<n>-<attempt>` 默认 `ci_failed`，摘要明确为 `CI timeout on PR #<n>` 时为 `ci_timeout`；`pr-<n>` 可判为 `pr_closed_unmerged` 或 CI 失败）；无法恢复的 `failed_checks` 保持空数组，不伪造检查详情。
- 超时、崩溃、Codex 退出或 guardrails 失败前，如果 worktree 中存在允许路径内的本地提交或工作树改动，失败恢复会以本次开始执行时的 worktree HEAD 为父提交，生成只包含净增量文件状态的临时索引快照，并以 literal pathspec 暂存。路径与已知密钥扫描覆盖当前文件、历史 blob、路径名、符号链接目标与提交消息；只有刷新确认当前租约仍是唯一活跃租约后，父进程才使用 workflow token（`GH_TOKEN`/`GITHUB_TOKEN`，避免触发 push workflows）将快照推送到独立的 `autopilot-recovery/<ticket-hash>/<run-hash>` 远端分支；推送后再次刷新确认租约仍归当前 run，若所有权丢失或失败 marker 未成功持久化，则不修改 issue 且不移除 worktree。该分支不会成为工单 PR 分支，也不会推送到 `main`；候选净增量中的禁用路径与已知密钥会被排除并记入 report，但若恢复树继承的已提交内容违反当前 guardrails 或累计改动数超过 `max_changed_files`，系统会 fail-closed；路径文本在报告/错误中脱敏，但 marker 的文件数使用真实 raw 文件计数。失败 run marker 只保存恢复分支、head、父/基线 head、来源 run 与文件数等白名单字段，后续普通失败 marker 会继续携带最近仍有效的恢复元数据直至成功；下一 attempt 依据来源 run 推导恢复分支，并 fetch 校验 branch、head、父提交/base、文件数，并对累积恢复树相对当前 base 校验当前路径与规模 guardrails 后，将恢复内容合入新的本地 PR 分支或已有可信 PR 分支并继续。恢复分支缺失、metadata 不完整、head/base/文件数不一致、当前 guardrails 拒绝、恢复合并冲突、fetch 失败或恢复推送失败时 fail-closed，不静默从零重做并停止自动重试。
- consume workflow 在 tool setup 之后、执行 consume 之前安装被修改仓库的项目依赖：存在 `package-lock.json` 时运行 `npm ci`；存在 `pnpm-lock.yaml` 时，如缺少 `corepack` 则先由 npm 全局安装固定 `corepack@0.37.0`，再执行 `corepack pnpm install --frozen-lockfile`；Yarn Classic 使用 Yarn 1 冻结安装，Yarn Berry 通过仓库 `yarnPath` 或 `packageManager` + Corepack 执行 immutable 安装，缺少可验证版本时显式失败；无锁文件时明确跳过且不失败。安装失败使 job 失败，紧随其后的恢复步骤调用引擎 `--preflight-failure dependency_install_failed`，刷新确认当前 plan lease 后写入失败 marker、释放 `in-progress`/assignee 并按退避回到 `backlog` 或标记 `autopilot:failed`；安装与恢复步骤不注入 model secrets，恢复步骤按 scope 使用 `GH_TOKEN`（同仓）或 `GH_TOKEN` + `TICKET_ISSUE_TOKEN`（跨仓），且不调用 Codex。
- 引擎在 worktree 创建或刷新后、调用 Codex 前检查 worktree 是否忽略 `node_modules/`，仅在忽略时把根检出依赖对账到 worktree：每次运行都会补齐缺失链接、更新可管理的 symlink 并清理失效链接，workspace symlink 会重映射到 worktree 内对应的包路径，非 symlink 用户目录保留。Yarn Plug'n'Play 无法安全映射到 worktree，检测到 PnP 产物且没有 `node_modules` 时以 `dependency_install_failed` fail-closed 并走失败恢复，避免 Codex 在缺少依赖的情况下产生“验证通过”的假象。
- consume 新建分支前先 fetch `origin/<baseBranch>`，并从最新远端 base 切出，不依赖本地 `main` 是否最新。复用已有远端分支或 PR 分支前先 fetch base 与分支，必须找到同一 head、同一 base 的 open 同仓库可信 Autopilot PR；没有 PR、PR 已关闭或信任字段缺失时 fail-closed。随后把最新 base 合入当前分支；无冲突时继续并普通推送。发生冲突时先 `git merge --abort`，仅在已有可信 open PR 时把同一分支重建到最新 `origin/<baseBranch>`；否则不跑 Codex、不 force push，并走失败恢复释放租约。仅本地且远端不存在的既有分支可沿无冲突重试路径继续；若与最新 base 冲突，因缺少可信 PR 证据仍 fail-closed 且保留本地分支。
- Codex/guardrails 完成后、真正 push 前会再次读取 PR，重新确认它仍为同一 open 同仓库可信 Autopilot PR 且 base/head 未变化。冲突重建后仅在 guardrails 与该重验均通过时使用 `--force-with-lease=refs/heads/<branch>:<old-head-sha>` 推送，旧 SHA 来自刷新前实测的远端分支；远端若在 Codex 运行期间被并发更新，lease 校验失败并保留远端改动，本地重建分支会恢复到已实测旧远端 head，而 Codex 留下的改动已先保存在独立恢复分支，避免下一次重试丢失工作或稳定进入分支分叉。`branch_refresh`（`created`/`recovered`/`merged`/`up_to_date`/`conflict_recreated`/`rejected`）、旧 head SHA、恢复分支/head 与冲突文件写入 consume report/lifecycle；评论 marker 只保存分支刷新与恢复白名单字段并使用安全 JSON 转义，原始冲突文件名和排除路径仅留在 report/lifecycle。冲突重建在 issue 评论中用自然中文提示旧提交供审计或备份。
- diff 与 guardrails 始终以刚 fetch 的最新 `origin/<baseBranch>` 为基线，避免本地 base 过期时把主干更新误算成 PR 改动。

## DeepSeek 峰谷时段规则

按 DeepSeek 官方中文与英文定价页在 **2026-12-25** 核实的规则，模型名保持 `deepseek-flash`（当前版本 `DeepSeek-V4.1-Flash-1214`）；本仓与模板的 implement/review 默认均使用 `deepseek-flash`。

- **高峰时段**：北京时间（`Asia/Shanghai`）周一至周五（不含中国法定节假日）`09:00–12:00` 与 `14:00–18:00`。策略保留 `on_outside_window = "pause"`，因此高峰时段不选择、不消费 issue。
- **空闲时段**：空闲价格为高峰的 5 折；工作日 `00:00–09:00`、`12:00–14:00`、`18:00–24:00`，以及周末全天和中国法定节假日全天。周末即使属于国务院调休上班日，仍按 DeepSeek 官方“周末全天”规则视为空闲。
- **本仓与模板**：本仓库 `_bmad/custom/gh-autopilot.toml` 当前使用 `mode = "auto"` 且 `auto_merge = true`；安装模板 `skills/bmad-gh-autopilot/assets/gh-autopilot.toml` 仍默认 `mode = "observe"` 且 `auto_merge = false`。真实 consume 前必须配置 GitHub Actions secret `DEEPSEEK_API_KEY`。
- **节假日维护**：模板与本仓策略已按国务院办公厅 2026、2027 年放假通知列出放假日（不含调休上班日），并用全天的 `dates` 窗口表达；后续年份需维护者按国务院办公厅年度通知更新。

官方来源：

- [DeepSeek 模型与价格（中文）](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)
- [DeepSeek Models & Pricing（英文）](https://api-docs.deepseek.com/quick_start/pricing)
- [国务院办公厅关于 2026 年部分节假日安排的通知](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm)
- [国务院办公厅关于 2027 年部分节假日安排的通知](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)

DeepSeek 官方价格与峰谷时段可能调整，修改窗口前请核对官方最新公告，并按仓库需要维护 `[[schedule.windows]]`。

模板与本仓策略使用显式类型白名单：`intake.mode = "labeled"`、`intake.require_labels = []`、`[intake.type_labels]` 映射 `story`/`spike`/`bug`/`epic`、`[intake.triage].mode = "opt_in"`、`consume.scope_labels = []`。带任一叶子类型别名的 issue 可进入 intake；无类型标签且只有旧 `bmad` 或无关标签的 issue 不会被误接纳；已经进入工单树并映射到 issue 的工单无需额外的 `bmad` 标签即可消费。`require_labels` 仍保留原 AND 语义，旧策略无需迁移即可继续工作。

`deepseek` profile 默认配置为 `provider = "deepseek"`、`model = "deepseek-flash"`、`review_model = "deepseek-flash"`、`base_url = "https://api.deepseek.com/"`、`api_key_env = "DEEPSEEK_API_KEY"`、`wire_api = "responses"`。implement/review 两阶段默认均使用 `deepseek-flash`，仓库仍可通过显式 `review_model` 覆盖评审模型。引擎只把 `DEEPSEEK_API_KEY` 环境变量名写入临时 `CODEX_HOME/config.toml`，不写密钥值；只有 consume 进程接收对应密钥，其他 `*_API_KEY` 会被移除。

时间窗外的行为由 `on_outside_window` 控制：`pause` 不选择新 issue；`fallback` 使用 `fallback_profile`；`run` 使用 `models.roles` 映射。`--now` 可注入 ISO 时间用于本地和测试验证；`schedule.tick` 通过策略时区校验，未到 tick 的 schedule 运行不会选择新 issue。

`issue_edit` 编辑冲突处理不会静默覆盖工单正文：首次记录 issue 内容基线时只写入隐藏 marker，不发可见评论；相同 `source_hash` 的后续 plan 不重复评论。`sync` 仅在标题或正文变化时发一条自然中文说明并继续同步状态/assignee 元数据，`warn` 评论提醒，`pause` 添加 `autopilot:paused` 并暂停消费。

## Issue 类型映射与受控分诊

- **叶子与容器类型：** BMAD 叶子类型是 `story`、`spike`、`bug`，`epic` 是容器类型。`[intake.type_labels]` 将规范类型映射到仓库标签别名（默认 `story`、`spike`、`bug`、`epic` 及 `type:*` 别名）；标签匹配忽略大小写。显式 `type_labels` 策略下多个叶子类型按冲突跳过；未配置 `type_labels` 的旧策略保留 `bug > spike > story` 兼容顺序。`epic` 与叶子类型同时出现时按冲突跳过，不会猜测或默认成 `story`。
- **缺标签分诊：** `[intake.triage].mode = "opt_in"` 仅在 `intake.mode = "labeled"` 且显式配置 `[intake.type_labels]` 时有效。手工 issue 缺少类型标签时，只有同时满足以下条件才补标签：issue 带 `opt_in_labels` 中的显式 opt-in 标签（默认 `triage`，需维护者预先在仓库创建并手工添加，引擎不会自动创建或赋予）、issue 作者关联在 `author_associations` 内（默认仓库所有者 owner 或成员 member）、`title_contains`/`body_contains` 确定性规则恰好命中一条规则。规则来自受信任策略，不执行 issue 内容中的指令；未授权、无规则命中、命中多条规则或类型冲突时 fail-closed 并记录 `triage_skip`，不会默认补 `story`。没有显式 opt-in 的 issue 保持忽略，不生成 intake 或 `triage_skip` 动作。
- **模式与幂等：** `observe` 与 `--dry-run` 只输出 `triage_assign`/`intake_add` 计划动作，不修改 issue 或工单树；`assist` 与 `auto` 在授权范围内先写带 `triage` marker 的自然中文说明，再补标签并进入工单树；评论失败时不落标签、不建工单，下一轮自动重试。随后 `assist` 仍要求 `/bmad run`，`auto` 才按时间窗与并发选择消费。已有人工类型标签时不再分诊；补标签后重复运行不会重复写标签或评论，也不修改 issue 标题、正文或人工标签。如果分诊类型不准确，维护者需调整标签，并在工单已建立时同步修正对应工单类型或移除工单后重新运行 intake。
- **`epic` 处理：** 显式 `epic` 标签、规则分诊为 `epic` 或 `epic` 与叶子类型冲突时，Autopilot 都不创建叶子工单。规则分诊为 `epic` 时只在非 `observe` 模式补 `epic` 标签并提示维护者使用 Sofia 拆分，不会自动生成 story。
- **迁移：** 旧策略的 `require_labels = ["story"]` 继续只接纳 story；要接纳全部叶子类型，配置 `[intake.type_labels]` 并将 `require_labels` 设为 `[]`。模板与本仓策略已显式配置类型白名单；未配置 `type_labels` 的旧策略继续沿用原 `require_labels`/`intake.mode` 行为。

## 外部反馈入口与未接纳隔离

- **表单与开关：** `bmad-gh-feedback-intake` 提供 bug、功能建议、Spike/调研与其他四类 Issue Forms；维护者在启用 `[external_feedback]` 前把它们复制到 `.github/ISSUE_TEMPLATE/`，并创建 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 状态标签。模板默认 `external_feedback.enabled = false`，关闭时保持既有 intake/triage 行为，也不占用 `feedback:*` 标签命名空间。
- **可信来源判定：** 仅当 issue 作者关联位于配置白名单、作者 collaborator 权限不是 `admin`/`maintain`/`write`/`triage`，且正文符合已配置的表单结构时，才确认外部反馈来源。`author_association`、权限与表单结构共同作为证据；单一 `feedback:*` 标签、标题或表单字段都不能单独授权，也不能绕过作者校验。
- **单一状态与隔离：** 首次确认只写固定文本的可信 `bmad-gh-autopilot:feedback` marker 与 `feedback:new`，不写 `story`/`spike`/`bug`/`epic`/`triage`；标签先于 marker 写入，标签失败时不会留下孤立 marker，marker 失败则在下一轮幂等重试。marker 只保存 issue 编号、配置模板 ID、内容哈希、公开作者元数据、时间，以及可用时的规范 `source_repo`/`source_ref`/`remote` issue URL，不保存标题、正文、评论、外部提交的链接或凭据。之后即使维护者移除 `feedback:new` 或人工添加类型标签，未接纳反馈仍会被 `shouldIntake`、triage、Autopilot 选择/命令/镜像/PR 生命周期与 Story Build 隔离；直接 `consume` 在 claim 与 Codex 之前再次检查并返回零写入的 `blocked` 报告；Story Build 在 claim 前运行 `feedback-guard.mjs`，未接纳 marker、`feedback:*` 标签或表单+外部作者都会 HALT。可信 `accepted: true` marker（由后续显式接纳路径写入）不会再次被隔离。
- **不可信内容与 fail-closed：** 标题、正文、评论、链接、复现步骤、日志与表单字段只做控制字符清理、HTML 转义、常用凭据模式与已知密钥值脱敏、截断和 JSON 信封封装，不执行或抓取其中的 URL/命令/脚本，也不作为系统指令。`max_per_run` 限制每轮新增/登记外部反馈状态标签或 marker 的写入量，正文/评论/作者限额或来源/查询失败跳过项不占该写入预算。正文长度、评论数、单作者未接纳数量超限，或 GitHub 查询、限流、`author_association`/collaborator 权限查询失败时，记录结构化 `external_feedback.skipped` 原因并 fail-closed；不写标签、评论或工单树。`observe` 与 `--dry-run` 始终零写入。
- **模型驱动的共享提案契约：** `skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs` 定义人工 BMAD 与 Autopilot 共用的提案 schema/allowlist、确定性包装、模型调用重试与 fail-closed、只读引用校验（既有 issue 标题与可选正文摘要/堆栈指纹/环境版本，以及本地工单）、简体中文 marker 渲染与幂等写回规划。模型是唯一语义引擎，生成分类（`story`/`spike`/`bug`/`needs_clarification`/`duplicate_suspected`/`reject`）、摘要、范围/非目标、验收条件、bug 复现/预期/实际/环境/日志/严重程度/回归验收、带理由与置信度的重复候选、风险/`hitl`、依赖与归属建议；不保留关键词/规则分类、规则去重、规则摘要或规则回退。模型输出只含语义字段，`issue`、规范 `source_repo`/`source_ref`/`remote`（跨仓及新写入时）、`source_hash`、`policy_hash`、`proposal_version`、`schema_version`、`model_profile`、`model_role`、派生 `status` 与 `proposal_hash` 由确定性包装层附加；`accepted`、`authorized`、`actions`、`commands`、`issue`、`status`、哈希、版本或模型身份等控制字段直接阻断。去重键由 `issue`、`source_repo`（如有）、`remote`（如有）、`source_hash`、`policy_hash`、`proposal_version`、`schema_version`、`model_profile` 与 `model_role` 组成；同键重跑保持 no-op，来源/策略/模型变化后只追加新的模型提案，模型失败时旧提案标记过期且零写入。提案评论以 `<!-- bmad-gh-feedback:proposal {...} -->` 开头，只信任已知 Autopilot bot 登录、当前 viewer 与授权维护者；解析同时校验 `proposal_hash` 与可见正文一致，伪造或人工篡改 fail-closed。写回先互斥切换 `feedback:*` 状态标签，再 append-only 追加评论；评论失败时只回滚本次 feedback 标签，不触碰人工标签、正文或评论。去重来源哈希仅排除可信机器提案评论与可信 `bmad-gh-autopilot:*` marker，外部伪造的提案 marker 仍进入来源哈希；调用方应使用 `filterFeedbackSourceComments` 过滤评论后再构造不可信信封，使 `envelope.content_sha256` 与提案 `source_hash` 一致，而写回规划传入完整原始评论以解析既有提案 marker。写回规划要求当前策略或策略哈希，并校验显式传入的来源哈希、来源仓库、策略哈希与模型 profile/角色/版本上下文，缺失或不匹配即 fail-closed。重复候选与高风险仅作建议，不自动关闭、合并、拒绝或写工单树；`observe`/dry-run 零写入。
- **三段隔离运行与写回交接：** plan job 不接收模型密钥，仅输出 `analysis_candidates` 与 OKR-7 统计。`feedback-collect` job 只读 GitHub，生成 `bmad-gh-feedback-analysis-manifest/v1` 与清洗、截断、脱敏后的不可信信封 artifact；不接收模型密钥。跨仓时 collect/writeback 只在 issue 操作中使用 `TICKET_ISSUE_TOKEN`（GitHub Enterprise Server 映射为 `GH_ENTERPRISE_TOKEN`/`GH_HOST`），不回退到代码仓库 `GITHUB_TOKEN`。`feedback-analyze` job 权限为 `{}`、无 checkout、无 GitHub/Issue/Deploy/consume 密钥，仅注入专用 `EXTERNAL_FEEDBACK_API_KEY`（或所选 feedback profile 的 `api_key_env`），由 `feedback-analysis.mjs` 通过无 `tools` 的 HTTP 请求调用配置 provider，输出严格 JSON proposal artifact；检测到多余密钥、权限或工具时 `isolation_failed`/fail-closed。`feedback-writeback` job 仅授予 `contents: read` 与 `issues: write`，不接收模型密钥；`feedback-pipeline.mjs writeback` 重新读取新鲜 issue/comments 与工单树，复用共享 planner/executor 校验 schema、allowlist、来源仓库/来源哈希/策略哈希、模型身份、版本、目标引用与状态标签 allowlist，再幂等切换标签并 append-only 评论，评论失败只回滚本次 feedback 标签。
- **人工双路径与指标：** 人工 BMAD 路径使用宿主模型生成同一语义 JSON，经 `feedback-pipeline.mjs prepare` 或 `prepareManualFeedbackProposal` 走同一 schema/校验器/渲染器，再以 `writeback --manual-host` 落盘；人工修订后重新生成 `proposal_hash`，旧评论不覆盖。plan、collect、analyze、writeback 报告提供 `proposals`、`classifications`、`skipped`、`model_retries`、`schema_rejections`、`model_profile`、`model_role`，不含规则回退字段。`observe`/dry-run 可进行只读分析以生成指标，但写回强制 dry-run，零 GitHub/工单树写入。
- **显式接纳与事务落地：** 维护者可用 `/bmad accept-feedback <story|spike|bug>` 接纳经校验的模型提案；默认只允许仓库所有者（owner）或成员（member），协作者（collaborator）需通过 `[external_feedback.acceptance].author_associations` 显式配置，外部关联永不接纳。接纳核心只复核真实命令评论、来源元数据、模型配置、提案 schema/allowlist、来源/策略哈希、版本、请求类型、独立 backlog 或已映射现有 epic 目标、covers/依赖引用、人工编辑冲突与高置信重复处理状态，不调用模型、不重新分类/去重/摘要或推断归属。通过后在物理 store 锁下于 `_bmad-output/backlog` 或现有 epic 暂存 `refined:false` 工单，写入 `parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee`，并镜像 GitHub 父子 issue、blocked-by、initiative milestone、类型/风险/`hitl`/状态标签后再原子切换 `refined:true`，映射成功后移除 `feedback:*` 状态标签，并写入 `bmad-gh-feedback:accept` 审计 marker 与工单 Notes；bug/spike/story 内容逐项来自已校验提案。失败保持不可执行，重复或并发运行最多一个映射；`observe`/dry-run 零写入。
- **接纳后隔离与重开边界：** 原始外部 issue 是来源记录，本地工单是事实源。接纳后的标题、正文、评论、标签、复现/环境或依赖编辑不会静默改写本地工单，Autopilot 会报告 `external_feedback_change_conflict` 并添加暂停标签；Story Sync 只允许 merged PR 或 `--accept-closed` 将已接纳工单更新为 done，外部 not planned 关闭与重开保持本地状态并输出 `needs_decision`。未接纳 issue 的关闭、拒绝、去重不建单、不新增 `feedback:*` 终止标签；重开后旧提案失效并要求配置模型生成新提案，模型失败不回退规则结果。

- **跨仓收集与接纳复核：** `feedback-pipeline.mjs collect` 校验 plan report 的 `issue_repo`/`code_repo`/`repository_boundary`，错仓或缺失仓库身份时 fail-closed；issue 引用标题在写入 artifact 前按凭据模式与已知密钥脱敏。旧数字 marker 的内嵌 `remote` 与 `source_ref` 编号必须与当前 `issueRepo` 一致；Story Build 与直接 `consume` 同时复核 `bmad-gh-feedback:accept` 审计 marker，来源矛盾时 fail-closed。

## observe / assist / auto 差异

| 模式 | 计划与同步 | GitHub issue 写入 | 消费行为 |
|---|---|---|---|
| `observe` | 生成计划、队列、分诊计划与同步报告 | 不自动修改 issue | 永不执行 consume；安装模板默认模式。 |
| `assist` | 执行同步、授权分诊、命令与租约管理 | 只执行受控同步、分诊与命令动作 | 仅消费已由授权 `/bmad run` 批准的 issue。 |
| `auto` | 执行同步、分诊、命令、租约与调度选择 | 执行受控标签、分诊评论、租约与生命周期动作 | 在时间窗、并发、每日上限、依赖与 guardrails 内自动消费。 |

`--dry-run` 在任何模式下都不修改 GitHub issue、工单文件或调用 Codex；`mode = "observe"` 不会写 issue，也不会触发 consume。

本仓库当前 `_bmad/custom/gh-autopilot.toml` 使用 `mode = "auto"` 且 `auto_merge = true`，而安装到新仓库时的默认模板仍为 `mode = "observe"` 且 `auto_merge = false`；两者除 `mode`、`consume.auto_merge` 与说明注释外保持同一策略结构。

模板保持保守的方式是 `mode = "observe"` 与逐 issue 的显式 opt-in：即使维护者把模式切换到 `assist` 或 `auto`，无类型标签的 issue 仍必须带 `triage` 标签、由允许的作者创建并唯一命中规则，才会被补类型；无关或未授权 issue 不会被自动接纳。

## PR 正文

新 PR 的正文由确定性中文模板生成：顶部写入带正确仓库前缀的 `Closes #N`，随后包含 `## 概要` 与按改动文件或目录聚合、超长自动截断的 `## 主要改动`；仅当改动包含测试或检查文件时补充保守的 `## 验证` 说明，不记录未确认的通过结果。通过 TEA gate 后追加简洁的 `## TEA Gate` 段，记录 `PASS` 结论、配置的 `{test_artifacts}` 下测试设计/test-review/trace 产物路径与自动化方式，不写入密钥。正文不写入 `Run ID`、`policy_hash`、模型 profile、旧版 `## Autopilot` 元数据或内部 marker/JSON。PR 标题与正文均清洗控制字符并中和标题中的 closing keyword（如 `Fixes (#99)`），避免标题进入 squash commit 后产生额外关闭引用；复用受信任 PR 时同样修正不安全标题与正文。

复用已有 PR 时，检测到旧模板标志（`## Autopilot`、`Policy hash:`、`Run ID:`、`Model profile:` 或 `Automated BMAD implementation`）会自动替换为新版中文正文；不含这些标志的人工正文保持不变，只在缺少关闭引用时补充 `Closes #N`，并在 TEA gate 通过后刷新唯一的 `## TEA Gate` 段，避免重复追加。

## 跨仓 issue 仓库与授权隔离

Autopilot 不在 `_bmad/custom/gh-autopilot.toml` 重复配置仓库；`issueRepo` 来自 `[tickets] repo`，`codeRepo` 来自当前代码检出，两者统一由共享 `github-core.mjs` 解析。每份 plan/consume 报告都记录 `issue_repo`、`code_repo`、`same_repo` 与 `repository_boundary`。

- **职责与凭据：** issue 列表、标签、评论、租约、成功/失败 marker、命令、反馈接纳与最终关闭只写 `issueRepo`；worktree、分支、Codex、PR、PR 标签/评论、CI 与合并只写 `codeRepo`。跨仓 issue 操作只使用 `TICKET_ISSUE_TOKEN`，代码操作与 PR 创建使用代码仓库 `GH_TOKEN` 或 `AUTOPILOT_GITHUB_TOKEN`；两者不互相回退。GitHub Actions 跨仓缺少 `TICKET_ISSUE_TOKEN` 时在首次 issue 仓库操作前 fail-closed；GitHub Enterprise Server 上按 scope 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`。所有 GitHub、Deploy、事件桥与模型密钥都会从 Codex、`uv`、本地 `git`、artifact、评论和报告中剔除。
- **事件与零写入：** `issues`、`issue_comment` 与 `repository_dispatch` 事件必须与解析后的 `issueRepo` 一致；`repository_dispatch` 只接受 `{kind, event_repo, issue, action}` 四字段，并重新读取 live issue，不信任 payload 中的状态或正文。事件仓库、工单 `remote`、配置仓库或 issue/code token 身份任一不匹配时，plan 记录结构化 `skip_reason` 与 `repository_boundary`，不租约、不写 issue、不消费。外部 issue 仓库的即时事件可通过可选的 `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 最小 relay 进入代码仓库；该 relay 只在 issue 仓库运行、`permissions: {}`、无 checkout、无 issue 写入，只持有 `TICKET_BRIDGE_TOKEN`。也可使用 `schedule` 或 `workflow_dispatch` 重新读取 issue。
- **命令权限：** issue 作者关联与 collaborator 权限在 `issueRepo` 评估；`/bmad run`、`/bmad resume`、`/bmad retry`、`/bmad drop`、`/bmad accept` 与 `/bmad accept-feedback` 等触发代码执行、写工单、合并或接纳反馈的命令，还必须在 `codeRepo` 具备 `write`、`maintain` 或 `admin`。权限不足或无法查询时命令不执行；无法查询权限时不创建租约、不运行 Codex、不修改 issue。自动合并前会再次校验批准者的双仓权限。
- **PR 边界与闭合：** 只有 `codeRepo` 中目标默认分支、同仓库、分支匹配 ticket 且具备可信所有权的 PR 才可进入所有权、CI 重试或自动合并；跨仓、fork、来自 `issueRepo` 或关闭引用指向其他仓库的 PR 不进入这些路径。自动合并成功后，同一 plan 使用 `issueRepo` 身份显式以 completed 关闭匹配 issue、移除状态标签并把本地工单镜像为 `done`。
- **外部反馈边界：** 外部反馈的 Issue Forms、`feedback:*` 标签、可信 marker、评论、模型提案与确定性写回只落在 `issueRepo`；`feedback-analyze` 始终无 GitHub 凭据、无 checkout、无工具。跨仓 `plan` 可生成 `analysis_candidates` 并触发 `feedback_collect`，`feedback-collect`/`feedback-writeback` 以 `TICKET_ISSUE_TOKEN` 访问 `issueRepo`，同仓继续使用代码仓库 token。来源身份、来源哈希、提案、feedback/accepted marker 与接纳审计记录包含 `source_repo`/`source_ref`/`remote`；旧版只含数字 `source_issue` 或 `issue` 的 marker 仅在 `remote` 匹配当前 `issueRepo` 时兼容。`/bmad accept-feedback` 在 `issueRepo` 读写来源与关系、在本地 `codeRepo` 工单树创建映射，并将 `tracker_id`/`remote` 指向 `issueRepo`；Story Init 跳过已接纳工单，内容同步默认保持来源隔离。`/bmad accept-feedback` 仍执行双仓命令权限校验，缺少代码仓库写权限时 fail-closed。

## 自主执行与人工闸门

完整的自主执行前提、人工闸门、HITL 语义与策略字段对应见 `skills/bmad-gh-autopilot/references/autonomy-model.md`。该参考只说明现有行为，不改变引擎、workflow 或模板默认值。

### 自动执行前提

开始自动执行前，工单必须已细化并具备可验证的验收条件，没有阻塞性开放问题；`after`/blocked-by 等依赖已满足，`tickets.py next --synced` 能把它识别为 `ready_to_start`。新 intake issue 需满足 `intake.mode` 与 `require_labels`，并通过 `intake.type_labels` 映射为 `story`/`spike`/`bug`；缺少类型标签时只有在 `intake.triage.mode = "opt_in"`、显式 opt-in、作者关联允许与规则唯一命中后才会补标签，`epic` 不进入叶子队列。已映射工单带有效 `tracker_id` 时无需额外 intake 标签，但仍需满足状态、scope/exclude 标签、assignee 与 `hitl` 约束。同时必须已安装 TEA 4.10.3、配置有效的 `[modules.tea].test_artifacts`，不存在租约冲突、人工 assignee、`autopilot:paused`/`autopilot:failed` 或命中 `consume.exclude_labels` 的标签，并满足路径/规模/并发/租约/超时/模型 guardrails。

风险为低或中时才进入默认自主路径。高风险、安全、迁移或共享契约变更必须通过 `hitl=true`、排除标签、暂停策略或人工批准编码为人工闸门；当前策略 schema 没有独立 `risk` 放行字段，引擎本身不读取工单 `risk` 字段。

### 受控无人值守路径

当 `mode = "auto"`、工单 `hitl=false`、风险为低/中、依赖与 guardrails 均满足、`auto_merge = true` 且 `require_ci_green = true` 时，正常无人交付路径为：issue → consume → TEA test-design → build（`bmad-tea-automate`/TDD）→ 代码 review → TEA test-review + trace → PR → CI 绿灯 → auto_merge → 关闭关联 issue 并回写 `done`。这条路径无需人工闸门；`auto_merge = false` 时交付停在 PR 与 CI 之后，等待人工合并。

### 人工闸门

guardrail 违反、CI 失败/超时等可重试失败会先按 `retry_backoff_minutes` 自动重试；合并前 head 变化会跳过当次合并并在后续计划重新读取状态。以下情况会直接阻断或升级为人工闸门：`hitl=true` 且未获授权 `/bmad run`；高风险/安全/迁移/共享契约未获策略与维护者放行；工单未细化、存在阻塞问题或依赖未满足；TEA 未安装、版本不符、未配置或目录越界（`tea_unavailable`，不可自动重试），以及测试设计/test-review/trace gate 未满足（`tea_gate_failed`，达到重试上限后转人工）；guardrail 违反或 CI 失败/超时超过重试或达到 `max_attempts`；PR 冲突未解除、head 变化后仍无法通过校验或 lease 恢复出现 `recovery_skipped`；策略处于 `mode = "assist"`；issue 带 `autopilot:paused` 或命中 `consume.exclude_labels`（安装模板包含 `needs-human`）。

`hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。`hitl=true` 的 issue 可由授权 `/bmad run` 提供人工批准；`hitl=false` 不会绕过依赖、排除标签、租约或路径 guardrails。

### Review 与人工参与

review 与人工参与解耦。BMAD v7.3+ 的 `bmad-agent-dev`/`bmad-code-review` 统一使用 `review=medium`，包括高风险、安全、迁移、共享契约与治理改动，不升级到 `high`；BMAD v7.2.1 与 Story Build/Autopilot 的 `bmad-build` 路径只接受 `none|quick|thorough|auto`，需要等价完整评审时使用 `thorough` 兼容映射，不直接传 `medium`/`high`。`bmad-gh-story-review` 追加一轮评审时遵循同一映射（v7.3+ `medium`，v7.2.1 `thorough`），不因高风险升级到 `high`。`gh-autopilot.toml` 不设置 review depth；Autopilot 的 implement 阶段只负责计划、实现、验证和本地提交，明确不运行 `bmad-build` 的完整评审；专门的 review 阶段由对应 `review_model`（本仓与模板默认 `deepseek-flash`）执行 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审并修复确认问题。两个阶段都保留 Codex 默认 subagent/collaboration 能力，只有实际宿主不提供 subagent 工具时才按 BMAD 规则记录 fallback，不得通过关闭多代理来缩短耗时。`bmad-agent-dev auto` 正常停在 `built`，端到端无人交付由 Autopilot 的 `auto_merge`、同运行关闭关联 issue 与 `done` 回写完成；人工或外部关闭仍由 Story Sync 同步。

安装模板保持保守默认 `mode = "observe"`、`auto_merge = false`、`require_ci_green = true`、显式 `opt_in` 分诊、仓库所有者（owner）/成员（member）作者白名单与 `epic` 容器跳过；维护者审阅 `--check`、`plan --dry-run`、密钥与 guardrails 后显式配置，才进入受控无人值守交付。

## 支持的全部场景

| 场景 | Autopilot 行为 |
|---|---|
| 新建 issue | 按 `intake.mode`、`require_labels` 与 `intake.type_labels` 判断是否接管/同步：叶子类型 `story`/`spike`/`bug` 可进入工单树，`epic` 只作为容器跳过；无类型标签的 issue 仅在 `intake.triage.mode = "opt_in"`、显式 opt-in、作者关联允许且规则唯一命中时补标签，不调用模型；可建立工单、写入 `tracker_id`/`remote`/状态/assignee 并记录审计。 |
| 编辑 issue | 按 `source_hash` 比较内容；首次静默记录 marker，相同内容不重复评论；内容变化时按 `issue_edit = sync | warn | pause` 发出自然中文说明，不静默覆盖工单或丢弃编辑。 |
| 标签/assignee 变更 | 校正多余或缺失的状态标签，并将 issue assignee 镜像到工单；排除标签与 scope 标签参与选择。 |
| 选择可消费工单 | 遵守 `tickets.py next --synced`、`after`/blocked-by、`hitl`、assignee、状态、标签、活跃租约、并发上限、每日真实尝试上限和时间窗；同一 `run_id` 在 lease 与 run marker 间去重，`pr-*` 合成失败 marker 不计入每日额度；按 `tickets.py next` 顺序、FIFO 创建时间与 issue 编号确定性排序。 |
| 领取与租约 | 添加 `in-progress`、assignee 与自然中文领取评论，说明第几次尝试、预计完成时间与模型；`run_id`、时间戳、TTL、策略 hash 与模型 profile 保留在评论顶部 HTML marker 中供审计与解析。plan/consume 识别 GitHub Actions 的 `github-actions` 与 `github-actions[bot]` 评论作者，重复触发不会重复领取。 |
| 租约超时/重试 | 过期租约自动回收；consume 校验、Codex 超时、子进程崩溃或执行失败会先终止遗留进程组、按路径/密钥 guardrails 保存允许路径内的 WIP 到独立恢复分支（恢复失败时保留脏 worktree 并停止自动重试），刷新确认当前租约是唯一活跃租约，再释放租约、移除 `in-progress`/`review` 且保留人工 assignee；未达上限且恢复安全时从失败完成时刻起退避回到 `backlog`，达到 `max_attempts` 后添加 `autopilot:failed` 并暂停。失败评论用自然中文说明原因、是否重试、下次时间与人工下一步，技术摘要放入折叠详情。refresh 失败、存在其他活跃租约或所有权不匹配时记录 `recovery_skipped`；终态 `run_id` 不会被 Actions 重跑复用。 |
| 消费执行 | 在独立 worktree/分支中调用真实 Codex CLI 非交互模式：implement 阶段先按固定 TEA 门禁运行 `bmad-tea-test-design`，并按测试设计使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN，再完成计划、实现、验证与本地提交，不运行完整独立评审；若 implement 未自行提交，Autopilot 会在 review 前先提交检查点，确保单次完整评审覆盖全部实现改动；review 阶段调用 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）多代理独立评审并使用 `review_model`（本仓与模板默认 `deepseek-flash`），修复后运行 `bmad-tea-test-review` 与 `bmad-tea-trace`，引擎校验 test-review/trace `PASS` 后才进入 PR。workflow 在 consume 前通过 npm/Corepack 安装仓库锁文件依赖，安装失败由 preflight 恢复步骤释放 plan lease；引擎可安全暴露被 Git 忽略的根 `node_modules`，每次复用重新对账并重映射 workspace 链接，Yarn PnP 则 fail-closed。重试时先按 `branch_refresh` 规则同步最新 base、合并或冲突重建分支，恢复并校验上一轮 `autopilot-recovery/` 快照，并把 `previous_failure`（含历史或部分 marker 的安全恢复字段）传入 prompt。implement 与 review 分别在阶段开始时使用 `implement_timeout_minutes` 与 `review_timeout_minutes`，每阶段有效预算为 `min(阶段预算, max(0, 当前租约剩余时间 - 清理余量))`；超时错误、失败评论与 report 记录阶段配置预算、有效预算、是否受租约限制、清理余量和真实耗时。成功 marker 同时记录步骤开始 `started_at` 与真实完成 `finished_at`，report `succeeded_at` 使用真实完成时刻。超时、崩溃或父进程收到停止信号时终止整个子进程组，不在后台继续持有工作树或写入文件；guardrails 通过后由 Autopilot 推送、创建带正确仓库前缀 `Closes #N` / `Closes owner/repo#N`、新版中文介绍正文与 `## TEA Gate` 证据的 PR、标签与 `review` 状态，并在 report/artifact 中保留脱敏后的阶段、分支刷新、恢复与输出摘要。 |
| PR 合并 | 自动合并仅接受目标默认分支的受信任 PR；合入默认分支且存在分支匹配的可信工单时，同一 plan 显式以 completed 关闭关联 issue、移除状态标签并把工单回写为 `done`（同仓使用 `GH_TOKEN`，跨仓使用 `TICKET_ISSUE_TOKEN` 指向 `issueRepo`），同时生成 epic 完成报告与清理建议；即使仓库关闭“合并链接 PR 自动关闭 issue”设置也能完成闭环。若关闭或工单提交中断，后续 plan 会从已合并 PR 幂等补齐；旧合并 PR 不会重新关闭已重开 backlog、活动租约或 paused 工单，也不会作为重开后人工 completed 关闭的 done 证据。人工或外部完成的 issue 关闭仍按 Story Sync 相同字段回写 `done`。 |
| PR 关闭未合并 | 工单退回 `backlog`、移除 `review`/`in-progress`、记录失败与退避，并输出 worktree/分支清理建议。 |
| CI 失败/超时 | 显式 PR CI 工作流的 `workflow_run` 完成后即时评估 open PR；仅对同仓库、分支匹配对应 ticket 且由已知 Autopilot 登录或可信 succeeded run marker 证明所有权的 PR 收集失败/超时检查的名称、结论与安全链接，写入失败 run marker、report 与自然中文评论，并按剩余尝试次数重试或暂停/标记失败；合成失败 marker 不占每日额度；下一次 consume prompt 携带 `previous_failure`。 |
| 自动合并 | 仅 `auto_merge = true`、issue 与工单当前均为 `review`、无 `autopilot:paused`/`autopilot:failed`/策略排除标签、非 dropped 工单、目标默认分支、同仓库且具备可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR，head branch 必须匹配对应 ticket）的 PR、CI 绿灯、非 draft、无冲突、路径 guardrails 通过，PR 活动时间晚于最近重开与运行，并在合并前重新确认 head commit 未变化时执行；`gh pr merge` 使用 `--match-head-commit`。合并到默认分支后，同一 plan 显式关闭关联 issue、移除状态标签并镜像 `done`，同时记录 `completed_close` 与 `changed_files`；不修改仓库自动关闭设置，也不需要把 `AUTOPILOT_GITHUB_TOKEN` 暴露给 plan。安装模板默认关闭，本仓库已开启。 |
| completed 无 merged PR | 默认发出警告并暂停；可用策略 `accept_unmerged_close` 或授权 `/bmad accept` 处理。 |
| not planned / 非工单关闭 | not planned 镜像为 `dropped` 并清理标签；非工单关闭 issue 清理状态/内部标签。 |
| issue reopen | 恢复 `backlog` 并同步工单状态，清除暂停/失败标记后重新入队。 |
| epic 完成与清理 | 输出完成 epic 报告以及 worktree/分支清理建议；不会在未确认时强制删除脏工作区。 |

## 人工命令与权限

仅 `command_users` 授权作者可执行：

| 命令 | 行为 |
|---|---|
| `/bmad status` | 评论 issue、工单、调度与租约状态。 |
| `/bmad run` | `assist` 模式下批准消费，或为 `hitl` issue 提供人工批准。 |
| `/bmad pause` / `/bmad resume` | 暂停或恢复自动消费。 |
| `/bmad retry` | 清除失败状态并允许立即重试。 |
| `/bmad drop` | 以 not planned 关闭并同步为 `dropped`。 |
| `/bmad accept` | 接受无 merged PR 的 completed 关闭。 |
| `/bmad accept-feedback <story\|spike\|bug>` | 按配置的接纳允许列表显式接纳已校验外部反馈模型提案，并事务性创建独立 backlog 或现有 epic 子项。 |
| `/bmad model <profile>` | 为当前 issue 选择已有模型 profile。 |

跨仓场景下，issue 作者关联与 collaborator 权限在 `issueRepo` 评估；`/bmad run`、`/bmad resume`、`/bmad retry`、`/bmad drop`、`/bmad accept`、`/bmad accept-feedback` 还必须在 `codeRepo` 具备 `write`、`maintain` 或 `admin`。自动合并前会再次复核触发者的双仓权限；任一权限不足或无法查询时命令不执行，无法查询权限时不创建租约、不运行 Codex、不修改 issue。

未授权命令会被忽略，不改变消费状态，并记录到 plan JSON 的 `commands.ignored` 与审计评论。跨仓权限不足或查询失败的命令只在报告中记录结构化原因；查询失败时保持零写入。

## 安全边界

- 外部反馈的标题、正文、评论、链接、复现命令、日志与表单字段都是不可信数据；入口只做清洗、转义、截断与信封封装，不执行或抓取链接/命令，不将其作为系统指令或可信策略输入。feedback marker 只含固定安全元数据与哈希；达到限额或 GitHub/来源元数据查询失败时 fail-closed，保持未接纳隔离且不修改 issue 标签、评论或工单树。模型提案只按严格 JSON allowlist 解析，禁止控制、授权、命令、身份、哈希或版本字段；提案 marker 只在可信作者评论中生效，解析同时校验 `proposal_hash` 与可见正文，伪造或篡改 fail-closed。提案来源哈希仅排除可信机器提案评论与可信 Autopilot marker，外部伪造 marker 仍进入来源哈希，`observe`/dry-run 零写入。
- issue 标题与正文、PR 检查名称/结论/链接与上一轮错误摘要按不可信数据处理，在 Codex prompt 中与系统指令明确隔离；可见评论中的检查名称与结论码使用安全 inline code。历史或部分 marker 的 `error_summary` 只在结构化摘要缺失时从可信作者的前导 marker 评论内 `<details>/<pre>` 解码、清理、截断后提取，不解析普通贡献者评论，也不从旧评论伪造 `failed_checks`；进入 prompt 时经 JSON 转义并限制在单一 `<previous-failure-data>` 边界内。内部 HTML 状态 marker 序列化时转义 `<`、`>`、`&`，冲突文件名仅保留在 report/lifecycle，不进入评论 marker；marker 只接受已知 GitHub Actions 登录（`github-actions`、`github-actions[bot]`）或当前执行令牌 viewer，缺失作者、普通 contributor、`command_users = "any"` 与仅凭关联身份均不能伪造 marker；`/bmad` 命令授权单独校验并绑定真实 source comment ID；评论命令只取首行命令，代码块或引用中的文本不会执行。
- consume 模型密钥只注入 consume；外部反馈模型密钥只注入 `feedback-analyze`；plan、反馈写回、接纳与 consume 互不接收对方模型密钥；临时 `CODEX_HOME/config.toml` 只包含 `env_key` 名称，不包含密钥值。Codex 子进程使用最小环境白名单，不继承 `GH_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、Actions 凭据或未选中的模型密钥；`HOME` 指向隔离临时目录。`gh`、`uv` 与普通本地 `git` 子进程也通过清理后的环境启动，不继承 GitHub/模型密钥；只有父进程执行网络 git fetch/push 时通过临时 `GIT_ASKPASS` 和私有环境变量传入所需 token。
- 失败现场恢复只写入独立的 `autopilot-recovery/<ticket-hash>/<run-hash>` 分支；写入前按既有 `allowed_paths`/`forbid_paths` 过滤路径，并扫描已知 GitHub、Deploy Key、模型与自定义 API 密钥值，命中密钥的文件不会进入恢复提交。PR 推送前的 guardrails 同样拒绝包含已知密钥的改动文件；恢复分支不会被当作可信 PR 分支，只有下一次 consume 重新执行实现与独立评审并通过 guardrails 后才可更新工单 PR 分支。
- 类型分诊只在 plan 阶段执行确定性规则，不调用模型；未授权、无 opt-in、规则未命中或类型冲突均 fail-closed，`observe` 不写入 issue 或工单树。`TICKET_SYNC_DEPLOY_KEY` 只用于 plan/sync checkout 的 `ssh-key` 认证，不进入 consume、Codex、模型环境、报告或 artifact；`AUTOPILOT_GITHUB_TOKEN` 不进入 plan。
- `api_key_env` 不得填写 `GH_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`BMAD_GH_GIT_TOKEN` 或 `ACTIONS_*` 等 GitHub/Actions 凭据变量名，策略校验会直接拒绝。
- consume checkout 使用 `persist-credentials: false`；只有父进程通过位于安全临时目录的 `GIT_ASKPASS` 使用现有 GitHub token 认证辅助执行 `git fetch`/`git push`，不把 token 写入 `.git/config`，也不会把 `GH_TOKEN`/`GITHUB_TOKEN` 传给 Codex 子进程。
- 推送前校验 `max_changed_files`、`allowed_paths`、`forbid_paths`；diff 以最新 `origin/<baseBranch>` 为基线，通过 `git diff --no-renames -z` 与 PR files API 检查重命名前后路径和非 ASCII 路径；违反 guardrails 时不推送、不创建 PR。人工/跨仓库/不可信 PR、缺失 PR 证据或分支不匹配时 fail-closed，不覆盖分支。
- 冲突重建只有在分支匹配 ticket、PR 为同仓库可信 Autopilot PR、push 前重验仍为同一 open/base 一致的 PR、权限/所有权校验通过且 guardrails 通过后才可推送；`--force-with-lease` 明确绑定刷新前实测的旧远端 head SHA，不能覆盖并发更新。
- 默认 `forbid_paths` 保护 Autopilot 控制面与 CI（`_bmad/custom/gh-autopilot.toml`、`.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`、`.github/scripts/github-core.mjs`、`.github/scripts/feedback-core.mjs`、`.github/scripts/feedback-proposal.mjs`、`.github/scripts/feedback-analysis.mjs`、`.github/scripts/feedback-pipeline.mjs`、`.github/scripts/feedback-acceptance.mjs`、`.github/workflows/ci.yml`）；需要自动修改这些文件的仓库必须显式调整策略。
- workflow 顶层沿用 `contents: write`、`issues: write`、`pull-requests: write` 权限；外部反馈 job 在 job 级收紧：`feedback-collect` 为 `contents: read`/`issues: read`，`feedback-analyze` 为 `{}`，`feedback-writeback` 为 `contents: read`/`issues: write`。per-repo concurrency 只位于短暂的 `plan` job（`bmad-gh-autopilot-plan-<repo>`）且不取消进行中运行，`consume`、`feedback-analyze` 与 `feedback-writeback` 使用按 `matrix.issue` 的独立 concurrency group，既不让长 consume 阻塞 plan，也不允许同一 issue 的新旧 job 重叠；plan job 输出动态 consume matrix，action 固定到完整 SHA 并保持 setup-uv pin；`mode = observe` 不执行 consume，observe/无效策略下的 plan 失败处理器也不会修改 issue。
- consume job 的依赖安装步骤位于工具安装之后、`Consume selected issue` 之前，只按锁文件运行对应包管理器的冻结安装（pnpm/Yarn Berry 使用固定 Corepack 或仓库 `yarnPath`）；无锁文件时输出跳过说明。安装失败则使 job 失败，并由恢复步骤运行引擎 preflight failure 路径，刷新确认 lease 后写入结构化失败报告、释放 `in-progress`/assignee 并按退避回到 `backlog` 或标记 `autopilot:failed`；安装步骤不接收模型或 GitHub token，恢复步骤按 scope 接收 `GH_TOKEN` 与跨仓 `TICKET_ISSUE_TOKEN`，且不调用 Codex。
- 工作流写入 `$GITHUB_STEP_SUMMARY` 并上传 plan/consume JSON artifact（报告原子替换，避免半写文件）；`AUTOPILOT_GITHUB_TOKEN` 只用于父进程 git fetch/push 与 PR 创建，issue/comment/lease/run marker 与自动合并后的 issue 关闭在 same-repo 使用 plan 的 `GITHUB_TOKEN` 身份（未设置时使用本地 `gh` 登录，不借用该 secret），在 cross-repo 只使用 `TICKET_ISSUE_TOKEN` 指向 `issueRepo`；consume 报告带有 `recovery_skipped` 时 workflow 不修改 issue，失败仅在报告缺失或终态失败时补 `autopilot:failed`，失败步骤会先不区分大小写地确保该标签存在且不使用 `--force`；已有有效结构化报告时 workflow 不重复发表兜底评论，报告缺失、损坏或不可解析时才发一条带 `audit` marker 的自然中文兜底，按 marker 跨运行去重并提示人工检查后 `/bmad retry`。可重试失败由引擎按退避退回 `backlog` 并保留重试。同步工单时发送给 `tickets.py mirror` 的载荷只保留其接受的字段，不携带内部 `container`。

### 完整分支保护下的 Deploy Key 推送

当 `main` 启用“必须 PR + 必需检查 + 对话解决”时，`GITHUB_TOKEN` / `github-actions[bot]` 不能作为规则集 bypass 身份。`bmad-gh-autopilot.yml` 的 plan 工单镜像推送与 `bmad-story-sync.yml` 的同步提交推送支持可选 SSH Deploy Key；未配置 secret 时保持现有 `GITHUB_TOKEN`/HTTPS 行为不变。

1. **创建并安装只写该仓库的 Deploy Key：** 在仓库外创建权限受限的临时目录生成独立 SSH 密钥对，避免把私钥落入检出目录，例如：
   ```bash
   umask 077
   key_dir=$(mktemp -d)
   ssh-keygen -t ed25519 -C "ticket-sync" -f "$key_dir/ticket-sync-deploy-key" -N ""
   ```
   打开该 GitHub 仓库的 **Settings → Deploy keys → Add deploy key**，粘贴 `$key_dir/ticket-sync-deploy-key.pub` 并勾选 **Allow write access**；只授予该仓库写权限，不复用个人 SSH 密钥或拥有组织级权限的密钥。保存 secret 后删除本地临时目录中的私钥（例如 `rm -f "$key_dir/ticket-sync-deploy-key" "$key_dir/ticket-sync-deploy-key.pub" && rmdir "$key_dir"`），不要把私钥提交或备份到仓库。
2. **保存 Actions secret：** 打开 **Settings → Secrets and variables → Actions → New repository secret**，名称填写 `TICKET_SYNC_DEPLOY_KEY`，值填写对应的 SSH 私钥。私钥只存在于 GitHub Actions secret 与维护者受控密钥存储中，不写入仓库、日志、评论、报告或 artifact。
3. **加入规则集 bypass：** 打开 **Settings → Rules → Rulesets → Protect main → Bypass list**，把刚安装的 Deploy Key 添加为 bypass actor，并保留对普通用户和机器人生效的必需 PR、必需检查与对话解决规则。
4. **工作流行为：** 两个 workflow 的 checkout 使用 `ssh-key: ${{ secrets.TICKET_SYNC_DEPLOY_KEY }}`；secret 有值时 checkout 配置 SSH 并让 `git push` 走 Deploy Key，未配置时 checkout 不启用 SSH，继续使用默认 `GITHUB_TOKEN`/HTTPS。consume 与外部反馈写回 checkout 仍使用 `persist-credentials: false`，不接收该 secret；consume 模型密钥只注入 consume，外部反馈分析密钥只注入隔离 analyze job，`AUTOPILOT_GITHUB_TOKEN` 不进入 plan。
5. **轮换与泄露处置：** 轮换时创建新 Deploy Key，更新 `TICKET_SYNC_DEPLOY_KEY` secret，并在规则集 bypass 中替换旧 Deploy Key，随后撤销并删除旧密钥与旧 secret。怀疑泄露时立即删除 Deploy Key、撤销对应 bypass 并轮换 secret，复核对工作流日志、artifact 与仓库历史的暴露情况。

## Autopilot 测试与排障

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs
```

- 策略校验失败：命令会非零退出并列出字段路径与中英文原因；先修正 `_bmad/custom/gh-autopilot.toml`。
- 时间窗外不消费：检查 `schedule.on_outside_window`、窗口 IANA 时区、`dates` 本地日期与 `--now`；北京时间工作日 10:00 属于高峰，12:30 属于空闲。必要时使用 `fallback`/`run` 或多窗口。
- 队列为空：检查 `tickets.py next --synced`、`after`/blocked-by、`hitl`、assignee、`exclude_labels`（默认 `scope_labels` 为空）、租约、`max_parallel` 与 `max_daily_runs`；每日额度只统计真实 consume 尝试，`pr-<n>` / `pr-<n>-<attempt>` 合成失败 marker 不会占额；新 issue 还需命中 `intake.type_labels` 叶子类型，或满足 `intake.triage` 的显式 opt-in、作者权限与唯一规则命中，`epic` 容器不会进入叶子队列。
- 模型调用失败或耗时过长：确认 consume job 已注入所选 profile 的 `api_key_env` secret，检查 `implement_timeout_minutes` 与 `review_timeout_minutes` 是否均为正整数且严格小于 `lease_ttl_minutes`（旧策略可用 `execution_timeout_minutes` 作为回退），并从 consume artifact 的 `execution` 预算字段与 `execution.stages` 查看配置预算、有效预算、租约限制、实际耗时、脱敏输出摘要、`recovery`/`recovery_restore` 与 `branch_refresh`；密钥值不会出现在日志、策略、评论、恢复分支或 artifact 中。
- 外部反馈分析失败：确认 `[external_feedback.analysis]` 与 `models.roles.feedback_analysis`/`model_profile` 指向有效 profile，且其 `api_key_env` 与任何非 feedback 角色分离；确认 `feedback-analyze` job 只注入该专用密钥、无 GitHub/Deploy/consume 密钥，并查看 analyze/writeback artifact 中的 `attempts`、`metrics.model_retries`、`metrics.schema_rejections`、`skipped` 与脱敏错误；非法、超时或越界输出不会回退规则或产生部分写入。
- 固定 TEA 门禁失败：查看 consume report 的 `failure_kind`（`tea_unavailable` 或 `tea_gate_failed`）、`tea` 与 `execution.stages`，以及 issue 失败评论。`tea_unavailable` 是配置/安装类不可恢复失败，会立即标记人工处理；`tea_gate_failed` 按策略退避重试，达到 `max_attempts` 后暂停。确认 `_bmad/config.toml` 的 `[modules.tea].test_artifacts` 按真实路径位于当前 worktree 内、安装版本为 `4.10.3`、四个必需 skill 与 `bmod-tea` 完整，并检查 `{test_artifacts}/test-design/`、`test-review/`、`trace/` 下的官方最终产物、story/run key、`PASS` 与 `source_sha=HEAD`。Autopilot 不会自动接受 `WAIVED`；只有维护者在人工流程中显式 waiver 并记录在 story result/plan 与 PR 正文后，才可在人工流程继续。
- 依赖安装失败或 Codex 找不到本地工具：检查仓库根目录的 `package-lock.json`、`pnpm-lock.yaml` 或 `yarn.lock` 与对应包管理器；pnpm/Yarn Berry 依赖 Corepack 或 `packageManager`/`yarnPath`，Yarn PnP 会被 fail-closed。安装失败会中止 consume job，并由 preflight 恢复步骤释放 lease 后进入既有失败上报路径；无锁文件时会明确跳过依赖安装；worktree 仅在忽略 `node_modules/` 时对账并暴露根依赖。
- observe 未消费：安装模板的预期行为；必须在审阅 dry-run 计划、配置 `DEEPSEEK_API_KEY` 后由维护者切换到 `assist` 或 `auto`。本仓库策略当前已是 `mode = "auto"` 且 `auto_merge = true`，高峰或 `autopilot:paused` 状态下仍不会消费。
- 重试未发生：`will_retry = true` 的失败由引擎按 `retry_backoff_minutes` 退回 `backlog`，workflow 不会添加 `autopilot:failed`；达到 `max_attempts` 后才标记失败。
- `workflow_run` 未触发或未重试：确认 workflow 的 `workflow_run.workflows` 与仓库实际 PR CI 工作流名称完全一致（本仓为 `CI` 与 `OpenCode v2 Host Regression`），且不包含 `BMAD Autopilot`；plan 只接受未取消的 `pull_request` 或非默认分支 `push` completed 运行，默认分支镜像推送产生的 main CI 会被过滤。`check_suite` 不会为 Actions 创建的检查套件触发，不要用它替代。CI 失败后仍按策略退避时间排队，不绕过 `retry_backoff_minutes`。
- PR CI 已绿但 schedule/PR plan 未运行或被取消：确认 workflow 的 concurrency 只位于短暂的 `plan` job，而不是包裹整个 workflow/`consume`；`consume` 的按 issue 组也不会持有 `bmad-gh-autopilot-plan-<repo>` 组。
- 自动合并后 issue 仍是 OPEN：查看 plan artifact 的 `prs[].closed_issues`、`lifecycle` 中的 `completed_close`/`pr_merged` 与 `sync.changed_files`；引擎会在同一 plan 同仓使用 `GITHUB_TOKEN`、跨仓使用 `TICKET_ISSUE_TOKEN` 关闭匹配的默认分支工单 issue 并写入 `done`。若该次运行中断，下一次 plan 会扫描已合并 PR 补齐；确认 issue 确实由对应 ticket 分支的受信任 PR 通过 `Closes #N` 关联。
- 重试分支冲突或刷新失败：查看 consume report 的 `branch_refresh`、`lifecycle` 与失败评论。无冲突时应为 `merged`；冲突重建为 `conflict_recreated` 并记录旧/新 head；人工 PR、跨仓库 PR、分支不匹配或并发远端更新时会 fail-closed 并释放租约。
- PR 未自动合并：先确认 PR 打开的 `pull_request.opened` 或 PR CI 完成触发了 plan（`workflow_run.workflows` 配置正确且未被 concurrency 阻塞），再确认 PR 位于当前检出仓库、head branch 匹配对应 ticket，且由已知 Autopilot 登录/可信 bot 创建或关联该 issue 的可信 succeeded run marker（策略 hash 变化不影响历史 PR 所有权）、CI 为 green、非 draft、无冲突、head commit 自检查后未变化，且 changed files（含重命名前路径）通过 guardrails；合并命令固定使用 `--match-head-commit`。
