---
name: bmad-gh-autopilot
description: 'Use when operating, auditing, or installing BMAD Autopilot（BMAD 仓库自动消费 issues）：校验一仓一策、生成计划、处理 /bmad 命令与生命周期、管理租约并执行受控消费。'
---

# BMAD Autopilot：策略、计划、租约与受控消费

BMAD Autopilot 是 bmad-gh 的可选扩展。它把 GitHub Issues、BMAD v7 工单树、Codex CLI、模型 profile、时间窗、租约、评审与 PR 生命周期串成可审计的自动消费流程。

这是内部与运行 skill。用户安装时由 `bmad-gh-story-setup-autopilot` 调用本 skill 的“安装 Autopilot”步骤；日常维护者可用 `plan`、`handle`、`consume` 与 `summary` 子命令审计或执行。运行脚本与 `bmad-gh-github-ops/scripts/github-core.mjs` 共享仓库解析、PR 检查评估、失败摘要与清洗语义，并与 `bmad-gh-feedback-intake/scripts/` 共享外部反馈非语义边界、提案校验、写回与显式接纳语义；安装时同时复制同字节的 `.github/scripts/github-core.mjs`、`.github/scripts/feedback-core.mjs`、`.github/scripts/feedback-proposal.mjs`、`.github/scripts/feedback-analysis.mjs`、`.github/scripts/feedback-pipeline.mjs` 与 `.github/scripts/feedback-acceptance.mjs`。

**运行位置：** 主检出、`main` 分支。

## 前置条件

- BMAD v7.2.1+、Method 模块、已提交的 `_bmad/` 与 Sofia 的 GitHub Issues store。
- **TEA 4.10.3**（`bmad-tea@bmad`）已安装，且 `_bmad/config.toml` 配置了 `[modules.tea].test_artifacts`。Autopilot 的 implement/review 阶段固定执行 TEA 门禁，未安装、未配置或 gate 失败时以 `tea_unavailable`/`tea_gate_failed` fail-closed，不静默跳过。
- Node.js 22+、`uv`、`gh` 2.94+。
- Codex CLI 与 consume 模型密钥只在真正执行 `consume` 时使用；DeepSeek consume profile 默认需要 `DEEPSEEK_API_KEY`。启用外部反馈模型分析时，还需要专用 secret `EXTERNAL_FEEDBACK_API_KEY` 或所选 feedback profile 的 `api_key_env`，且不得与任何非 feedback 角色密钥重叠。

## 一仓一策

策略文件固定为 `_bmad/custom/gh-autopilot.toml`，应提交到仓库。先运行：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check \
  --policy _bmad/custom/gh-autopilot.toml
```

校验失败时命令非零退出，并列出每条英文/中文错误。完整 schema 位于 `./assets/gh-autopilot.toml`。安装模板默认使用 `mode = "observe"`、`auto_merge = false`、`[intake.type_labels]` 类型白名单、`[intake.triage].mode = "opt_in"`、`[external_feedback].enabled = false`、`[external_feedback.analysis]` 指向使用 `EXTERNAL_FEEDBACK_API_KEY` 的专用 `feedback` profile、`consume.scope_labels = []` 与 `Asia/Shanghai` 的 DeepSeek 峰谷窗口；仍不需要自定义 `bmad` 标签。本仓库当前 `_bmad/custom/gh-autopilot.toml` 使用 `mode = "auto"`，真实消费前仍需配置 `DEEPSEEK_API_KEY`。

关键字段：

- `enabled`、`mode`（`observe | assist | auto`）、`timezone`。
- `intake`：`off | labeled | milestone | all`、`require_labels`、`issue_edit`（`sync | warn | pause`）、`[intake.type_labels]` 与 `[intake.triage]`。`require_labels` 保留既有 AND 门禁语义；未显式配置 `type_labels` 的旧策略继续按原行为工作。模板与本仓显式配置 `type_labels` 并把 `require_labels = []`，因此 `labeled` 模式只接纳映射到 `story`、`spike`、`bug` 标签别名的 issue；`epic` 是容器类型，永不自动创建叶子工单。
- **类型映射与确定性分诊：** `[intake.type_labels]` 将规范类型映射到标签别名（默认 `story`/`spike`/`bug`/`epic`），解析忽略大小写；显式 `type_labels` 策略下多个叶子类型按冲突跳过，未配置 `type_labels` 的旧策略保留 `bug > spike > story` 兼容顺序，`epic` 与其他类型同时出现时同样按冲突跳过。`[intake.triage]` 的 `mode` 为 `off` 或 `opt_in`；`opt_in` 仅在 `intake.mode = "labeled"` 且显式配置 `type_labels` 时有效，只处理带显式 `opt_in_labels`（默认 `triage`）、作者关联在 `author_associations`（默认 `OWNER`/`MEMBER`）内、且确定性规则恰好命中一条的无类型 issue；`opt_in_labels` 需由维护者预先在仓库创建并手工添加，引擎不会自动创建或赋予 opt-in 标签。规则来自受信任策略中的 `title_contains`/`body_contains` 子串，不执行或评估 issue 内容中的指令。没有显式 opt-in 的 issue 保持忽略；作者未授权、规则未命中、命中多条规则或类型冲突时记录 `triage_skip`，都不会默认补 `story`；`observe`/`--dry-run` 只生成计划动作，不写 issue 或工单。
- `external_feedback`：默认 `enabled = false`；配置单一可配置状态族 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification`、外部作者关联白名单、`max_body_chars`/`max_comments`/`max_per_run`/`max_per_author_open`、`[external_feedback.acceptance] author_associations`（默认 `OWNER`/`MEMBER`，外部关联永不接纳）与 `[[external_feedback.templates]]` 结构特征。`[external_feedback.analysis]` 显式选择 `model_profile`（优先）或 `models.roles.feedback_analysis`，并配置 `max_attempts`/`timeout_seconds`/`max_output_chars`；启用时必须解析到有效 profile，且其 `api_key_env` 不得与 `triage`/`plan`/`implement`/`review` 使用同一密钥，否则 `--check` 与运行前校验 fail-closed。启用后先识别并隔离未接纳外部反馈：结合 `author_association`、仓库 collaborator 权限与配置表单结构判定来源，首次先写 `feedback:new` 再写可信 feedback marker；即使人工添加类型标签或移除状态标签，旧 intake、triage、Autopilot 选择与命令/工单镜像均不消费或修改该 issue，Story Build 也在 claim 前通过 `feedback-guard.mjs` 阻断。`max_per_run` 限制每轮状态标签/marker 与候选写入量；标签不能作为来源或授权依据；限额或 GitHub/来源查询失败时 fail-closed，`observe`/dry-run 零 GitHub/工单树写入。plan 只生成 `analysis_candidates` 与 OKR-7 指标，不调用模型。
- `consume`：可消费状态、并行/每日上限、重试、租约 TTL、独立阶段预算、scope/exclude 标签、自动合并、CI 绿灯要求、改动文件数、路径 guardrails 与命令作者权限。阶段预算由 `implement_timeout_minutes` 与 `review_timeout_minutes` 独立配置，每个都必须为严格小于 `lease_ttl_minutes` 的正整数；每阶段实际可用时间为 `min(阶段预算, max(0, 当前租约剩余时间 - 清理余量))`；清理余量按租约预算的 10% 计算并限制在 2 秒至 2 分钟。旧 `execution_timeout_minutes` 保留为未显式配置阶段预算时的每阶段回退值（默认 `45`）。本仓与安装模板为独立多代理评审与恢复余量设置为 `lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60`。超时错误与 report 记录配置预算、有效预算、是否受租约限制和真实耗时；超时会终止整个 Codex 进程组、清理临时 `CODEX_HOME`。失败或超时前存在允许路径内的本地提交/脏改动时，引擎将快照推送到独立 `autopilot-recovery/` 分支并在下一 attempt 校验后恢复继续，不推送到 PR 分支或 `main`；禁用路径与已知密钥文件被排除，允许改动数超过 `max_changed_files` 时恢复失败并保留现场。恢复 metadata 不完整、head/base/文件数不一致、不满足当前 guardrails、与已有可信 PR 分支合并冲突或恢复推送失败时 fail-closed 并停止自动重试。默认 `scope_labels = []`，已映射工单无需额外标签即可消费，仍遵守 `exclude_labels`、状态、assignee、`hitl` 与 blocked 约束。
- `models.roles` 与 `models.profiles`：`triage/plan/implement/review` 映射到 profile，另支持可选 `feedback_analysis`；profile 支持 `provider`、`model`、`review_model`、`base_url`、`api_key_env`、`reasoning_effort`、`wire_api` 与独立联网搜索。`models.roles.triage` 保留以兼容既有策略，但当前分诊在 plan 阶段确定性执行，不调用模型，也不读取模型密钥。真实 consume 执行 implement 与 review 两个 Codex 阶段：implement 只做计划、实现、验证与本地提交，不运行 `bmad-build` 的完整评审；review 阶段使用 `review_model` 调用 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）多代理独立评审。本仓与安装模板的 `deepseek` profile 中 `model` 与 `review_model` 均为 `deepseek-flash`；`feedback` profile 使用 `deepseek-flash` 与专用 `EXTERNAL_FEEDBACK_API_KEY`。Codex 两阶段均保持默认 subagent 与 collaboration 能力，不得禁用多代理；只有执行环境确实不提供 subagent 工具时，才按 BMAD 规则记录 fallback 与覆盖缺口。
- **固定 TEA 门禁：** consume 在调用 Codex 前校验安装版本为 `bmad-tea@bmad` 4.10.3、`modules.tea.test_artifacts` 的规范化真实路径严格位于当前 worktree 内的独立产物根下（`_bmad-output` 或 `artifacts`/`test-artifacts`/`qa-artifacts` 等，拒绝 symlink 逃逸、工单树、源码/测试/控制目录），并确认 `bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review`、`bmad-tea-trace` 与 `bmod-tea` 完整。引擎会把 TEA 模块 skills 复制进每个隔离的临时 `CODEX_HOME/skills`，复制失败即 fail-closed。implement prompt 固定要求实现前以非交互方式运行 `bmad-tea-test-design`，按官方最终设计使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN；review prompt 在 `bmad-code-review` 修复并本地提交代码/测试后，以 `headless: true`、明确 `review_files` 运行 `bmad-tea-test-review` 与 `bmad-tea-trace`，修复 CONFIRMED 缺口并重跑。引擎按内容哈希在 implement 后只接受官方最终 `test-design/` 产物并建立新的 review 基线；review 后校验两处一致 Recommendation、TEA `target.id = story_id` 与同一 `runKey = story-<story_key>` 的矩阵/`e2e-trace-summary-*.json`/`gate-decision-*.json`、`gate_status=PASS`、`collection_status=COLLECTED`、`source_sha=当前代码/测试 HEAD`、全 `MET` criteria、零 blockers、无未提交代码/测试改动与产物密钥扫描；否则 fail-closed，不推送 story 分支、不发布恢复分支、不建 PR。`tea_unavailable` 不可自动重试并立即标记人工处理，`tea_gate_failed` 按策略重试。NFR、框架/CI 或评估工作按 TEA 路由到 `bmad-tea-nfr`、`bmad-tea-framework`、`bmad-tea-evaluate`。
- **无自动 waiver：** Autopilot 无人值守路径不接受 `WAIVED` 作为通过，也不把缺失/失败 gate 当成通过。人工流程通过 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs` 校验；只有维护者在当前人工会话中显式 waiver，并把原因、批准人、日期、范围与证据记录在 story result 与 PR 正文后，才可带 `--allow-manual-waiver` 继续。

### 类型映射与受控分诊配置

- **迁移：** 旧策略中的 `intake.require_labels` 与 `intake.mode` 语义不变；若要接纳 `story`、`spike`、`bug` 多类型，显式配置 `[intake.type_labels]` 并把 `require_labels` 留空，让类型白名单限制 intake。未知或无关标签不会进入 `labeled` intake。规范化后的 `intake.enforce_type_labels` 由是否显式配置 `type_labels` 推导（旧策略保留 `false`），通常无需手工填写。
- **缺标签分诊：** 维护者在授权 issue 上添加显式 opt-in 标签（本仓为 `triage`）后，Autopilot 才会按策略中的确定性规则补一个类型标签。作者关联默认仅允许 `OWNER`/`MEMBER`，无规则命中、命中多条规则或类型冲突时跳过并记录报告，不会默认补 `story`；需要 `intake.mode = "labeled"` 且显式 `type_labels`。
- **容器策略：** `epic` 只作为容器识别；显式 `epic` 标签、规则分诊为 `epic` 或 `epic` 与叶子类型冲突时，Autopilot 都不创建叶子工单。规则分诊为 `epic` 时可在非 `observe` 模式补标签并发表自然中文说明，提示维护者使用 Sofia 拆分。
- **幂等与不覆盖：** 已有人工类型标签时不再分诊；分诊先写带 `triage` marker 的自然中文说明再补标签，评论失败时不落标签、不建工单并在下一轮重试；同一内容不会重复写入；引擎不修改 issue 标题、正文或人工标签。若分诊类型不准确，维护者需调整标签，并在工单已建立时同步更新对应工单类型或移除工单后重新运行 intake。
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

| 模式 | 计划/同步 | GitHub issue 写入 | 消费 |
|---|---|---|---|
| `observe` | 生成计划与同步报告 | 不自动修改 issue | 永不执行 consume；安装模板默认模式 |
| `assist` | 执行同步、命令与租约管理 | 执行安全同步与授权命令 | 仅消费已由授权 `/bmad run` 批准的 issue |
| `auto` | 执行同步、命令、租约与调度 | 执行受控标签、评论和生命周期动作 | 在时间窗、并发、每日上限与 guardrails 内自动消费；本仓库当前模式 |

`--dry-run` 在任何模式下都不修改 GitHub issue、工单文件或执行 Codex。`observe` 与 workflow 默认策略不会自动改 issue，也不会触发 consume；外部反馈启用时，observe 仍可运行只读 collect/analyze 以生成 OKR-7 指标，但写回阶段强制 dry-run 且零写入。

## 外部反馈三段隔离 job

- `plan` job 继续不接受模型密钥；仅在 `[external_feedback].enabled = true` 且分析配置有效时输出 `analysis_candidates` 与 OKR-7 指标。
- `feedback-collect` job 权限为 `contents: read`、`issues: read`，使用只读 GitHub 访问生成清洗、截断后的不可信输入 artifact，不接收模型密钥。
- `feedback-analyze` job 权限为 `{}`、无 checkout、无 GitHub/Deploy/consume 密钥，只下载输入 artifact 并注入单一 `EXTERNAL_FEEDBACK_API_KEY`；运行 `feedback-analysis.mjs` 以无工具 HTTP 请求调用选定 profile，输出严格 JSON proposal artifact。检测到多余密钥、权限或工具时直接 fail-closed。
- `feedback-writeback` job 权限仅为 `contents: read` 与 `issues: write`，不接收模型密钥或 `contents: write`；运行 `feedback-pipeline.mjs writeback`，重新校验新鲜 issue、来源/策略哈希、目标引用、模型身份与状态标签 allowlist 后，幂等切换状态标签并 append-only 发表中文提案。
- **跨仓反馈路由：** `issueRepo` 与 `codeRepo` 分离时，plan 仍可识别 `issueRepo` 中的外部反馈并输出 `analysis_candidates`，不再跳过 `feedback_collect`；`feedback-collect` 与 `feedback-writeback` 仅在 step env 接收 `TICKET_ISSUE_TOKEN`，且只把 issue 读取、标签、marker、评论与写回路由到 `issueRepo`；GitHub Enterprise Server 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`，Actions 缺 issue token 时 fail-closed。`feedback-analyze` 始终无 checkout、无 GitHub/Issue/Deploy/consume 凭据，不接收 `TICKET_ISSUE_TOKEN`。
- **跨仓来源与接纳隔离：** 新写入的信封、来源哈希、模型提案、feedback/accepted marker 与接纳审计记录包含规范 `source_repo`/`source_ref`/`remote`；旧版只含数字 `source_issue` 或 `issue` 的 marker 仅在 `remote` 匹配当前 `issueRepo` 时兼容，错配时 fail-closed。`/bmad accept-feedback` 把本地工单 `tracker_id`/`remote` 指向 `issueRepo`，关系/里程碑/标签只在 `issueRepo` 镜像；Story Init 不重复发布已接纳工单，内容同步默认保持来源隔离。
- 人工 BMAD 路径使用宿主模型生成同一语义 JSON，经 `feedback-pipeline.mjs prepare` 与共享校验器/渲染器后，由无模型密钥的 `writeback --manual-host` 落盘；人工修订必须重新生成提案哈希，旧评论不覆盖。

## 自主执行与人工闸门

受控无人交付边界详见 `./references/autonomy-model.md`。

- 在 `mode = "auto"`、工单已细化、`hitl=false`、风险为低/中、依赖与 guardrails 均满足、`auto_merge = true` 且 `require_ci_green = true` 时，正常路径为 issue → consume → build → review → PR → CI 绿灯 → auto_merge → 同运行关闭关联 issue 并回写 `done`，无需人工闸门。
- `hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。`hitl=true` 的 issue 仅在获授权 `/bmad run` 后消费；`mode = "assist"` 也要求授权 `/bmad run`。
- 未细化或存在阻塞开放问题、`after`/blocked-by 未满足、未批准 `hitl=true`、高风险/安全/迁移/共享契约未编码为 `hitl`/排除标签/人工批准、`mode = "assist"`、`autopilot:paused`，或列入 `consume.exclude_labels` 的标签（安装模板含 `needs-human`）都会阻断消费。当前引擎不读取 `risk` 字段，高风险闸门必须由这些策略字段或人工流程执行。
- TEA 未安装/未配置、缺少必需 TEA 技能、测试设计/评审/trace gate 未满足时，以 `tea_unavailable`/`tea_gate_failed` fail-closed，不静默跳过、不伪造通过，也不自动接受 waiver。
- guardrail 违反、CI 失败/超时等可重试失败会先自动重试并退避；超过重试、PR 冲突、合并前 head 变化后仍无法通过校验、达到 `max_attempts` 或 lease 恢复出现 `recovery_skipped` 时转人工闸门。
- review 由代理独立执行：BMAD v7.3+ 统一使用 `review=medium`（包括高风险、安全、迁移、共享契约与治理改动），不升级到 `high`；`bmad-build` 只接受 `none|quick|thorough|auto`，不传 `medium`/`high`，需要等价完整评审时使用 `thorough` 兼容映射。Autopilot implement 阶段明确跳过 `bmad-build` 的完整评审，把一次 `bmad-code-review` 的 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审留给专门的 review 阶段，避免同一工单执行两轮完整评审；两个阶段都不得关闭 Codex subagent 或多代理能力。`bmad-agent-dev auto` 正常停在 `built`，端到端无人交付由 Autopilot 的 `auto_merge`、同运行关闭关联 issue 与 `done` 回写完成；人工或外部关闭仍由 Story Sync 同步。`gh-autopilot.toml` 不设置 review depth。
- 安装模板默认 `mode = "observe"` 且 `auto_merge = false`；维护者审阅 `--check`、`plan --dry-run`、密钥与 guardrails 后显式调整策略，才进入受控无人值守路径。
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
- GitHub Actions consume job 在工具安装后、`Consume selected issue` 前按锁文件安装仓库依赖：`package-lock.json` 使用 `npm ci`；`pnpm-lock.yaml` 通过显式安装的固定 `corepack@0.37.0`（缺失时由 npm 全局安装）执行 `corepack pnpm install --frozen-lockfile`；`yarn.lock` 的 Yarn Classic 使用 Yarn 1 冻结安装，Yarn Berry 通过仓库 `yarnPath` 或 `packageManager` + Corepack 执行 immutable 安装，缺少版本声明时显式失败。无锁文件时明确跳过且不失败；安装失败使 job 失败，并由紧随其后的恢复步骤运行引擎 preflight failure 路径，刷新确认当前 lease 后写入失败 marker、移除 `in-progress` 与 bot assignee，并按退避回到 `backlog` 或标记 `autopilot:failed`。安装步骤与恢复步骤不注入 model secrets，恢复步骤按 scope 使用 `GH_TOKEN`（同仓）或 `TICKET_ISSUE_TOKEN`（跨仓）更新 issue，不调用 Codex。
- 引擎在创建或刷新 worktree 后、调用 Codex 前，仅在 worktree 忽略 `node_modules/` 时把根检出依赖暴露到 worktree：每次复用都会重新对账链接并清理失效链接，workspace symlink 会重映射到 worktree 内对应包路径，非 symlink 用户目录保留；Yarn Plug'n'Play 无法安全映射时以 `dependency_install_failed` fail-closed 并走现有恢复路径，使 Codex 可在 worktree 内实际运行 `npm test` / `npm run check` 且依赖不进入改动集。
- 排序确定：先保持 `tickets.py next` 顺序，再按 issue 创建时间 FIFO，最后按 issue 编号。
- 领取会添加 `in-progress`、assignee 与自然中文领取评论，说明第几轮尝试、预计完成时间和模型；机器可读的 `run_id`、时间戳、TTL、策略 hash 保存在正文顶部 HTML marker 中，不作为主内容暴露。评论写入失败会回滚标签与 assignee。并发触发看到活跃租约后不会重复领取。
- plan/consume 只信任已知 Autopilot 登录（`github-actions`、`github-actions[bot]`）或当前执行令牌的 viewer，因此包括 `authorAssociation = "CONTRIBUTOR"` 的真实 `GITHUB_TOKEN` 评论；缺失作者、普通 contributor、`command_users = "any"` 或仅凭关联身份均不能伪造内部 marker。`/bmad` 命令的作者关联授权单独检查，并绑定 source comment ID。
- consume 拥有当前 `run_id` 的租约后，校验、Codex 超时/崩溃、guardrail 或 PR 失败都会先终止遗留 Codex 进程组，再刷新确认当前租约是唯一活跃租约，随后写入失败 marker、移除 `in-progress`/`review` 并仅移除 Autopilot/租约 assignee；refresh 失败、存在任何其他活跃租约或已无自身开放租约时记录 `recovery_skipped` 且不修改 issue。未达到 `max_attempts` 时添加 `backlog`，从失败完成时刻起按 `retry_backoff_minutes` 退避；达到上限时添加 `autopilot:failed` 且不再入队。可重试执行超时不会添加 `autopilot:paused`；维护者手动添加的 `autopilot:paused` 会保持阻断，移除且到达 `retry_after` 后才会再次选中该 issue。失败评论用自然中文说明原因、是否自动重试、下次重试时间和人工下一步，技术摘要折叠在 `<details>` 中。部分恢复失败时不会报告 `will_retry = true`。
- 同一 issue `source_hash` 的首次同步只写入隐藏 `meta` marker，不发可见评论；后续 plan 不重复评论，只有内容变化且策略需要时才发表自然中文说明。
- 已写入终态 `run` marker 的 `run_id` 会被拒绝复用；Actions 失败 job 被直接重跑时由下一次 `plan` 分配新尝试，避免绕过 `max_attempts`。
- 过期租约自动回收；同步到 `tickets.py mirror` 的载荷只包含 `ref`、`tracker_id`、`remote`、`tracker_status`、`assignee` 与 `after`，本地 `container` 等跟踪字段保留在报告中。
- 首次添加 `autopilot:failed`、`autopilot:paused` 等内部标签前会确保标签存在，比较忽略大小写且不使用 `--force` 改写已有颜色；`observe` 模式不创建标签。
- workflow 在 `pull_request` 的 `opened`/`synchronize`/`reopened`/`ready_for_review`/`closed` 事件，以及显式列出的 PR CI 工作流 `workflow_run` `completed` 事件上触发 `plan`。GitHub 不会为 GitHub Actions 自身创建的检查套件触发 `check_suite`，因此不再依赖该事件；`workflow_run.workflows` 必须列出仓库实际 CI 工作流（本仓为 `CI` 与 `OpenCode v2 Host Regression`），且不得包含 `BMAD Autopilot`。plan 条件接受未取消、名称不为 `BMAD Autopilot` 的 `pull_request` 或非默认分支 `push` 完成运行，排除默认分支镜像推送，既覆盖 push/PR 双触发时最后完成的检查，也避免链式自触发；plan 仍读取 open PR 的 `statusCheckRollup`、信任条件与合并状态。
- 只有同仓库、分支匹配对应 ticket 且由已知 Autopilot 登录/可信 bot 创建，或关联该 issue 的可信 `status: succeeded` 且 `pr == pr.number` run marker 证明所有权的 PR，其 CI 失败/超时才会触发重试或暂停；策略 hash 随配置更新不会否定历史 PR 所有权，跨仓库、人工、缺证据或分支不匹配的 PR 会被跳过且不修改 issue；失败检查的名称、结论与安全链接写入失败 run marker、report 和自然中文 issue 评论，名称与结论码使用安全 inline code，`pr-<n>` / `pr-<n>-<attempt>` 合成失败 marker 不计入每日运行上限。下一次 consume 的 implement/review prompt 会以 `previous_failure` 和明确的不可信数据边界携带上一轮失败类型、摘要、PR 号、旧 revision 与失败检查，要求先检查并修复根因；无失败历史或最近一次运行成功后不添加该段。历史或部分结构化的 failed marker 缺少 `error_summary` 时，引擎从同一可信失败评论的 `<details><pre>` 技术摘要提取、清理与截断 `error_summary`；缺少 `failure_kind` 时才按安全的 `pr-*` run_id 形状推断 `failure_type`（如 `pr-<n>-<attempt>` → `ci_failed`/`ci_timeout`，`pr-<n>` → `pr_closed_unmerged` 或可判定的 CI 失败）；无法恢复的 `failed_checks` 保持空数组，不伪造检查详情。
- 新分支从刚 fetch 的最新 `origin/<baseBranch>` 切出。复用已有远端分支或 PR 分支前先 fetch base 与分支，必须存在同 head、同 base 的 open 同仓库可信 Autopilot PR，再把最新 base 合入当前分支；无冲突时正常推送。冲突时 abort merge，将分支重建到最新 `origin/<baseBranch>`；push 前重验同一 PR 仍 open、base/head 与信任状态未变化，再使用绑定旧远端 head SHA 的 `--force-with-lease` 推送同一 PR 分支。仅本地且远端不存在的分支可按既有失败重试路径继续；若与最新 base 冲突，因缺少可信 PR 证据仍 fail-closed，不重置、不 force push。旧 head SHA、`branch_refresh` 动作与冲突文件名写入 report/lifecycle，冲突重建在 issue 评论中以自然中文提示；失败推送会保留远端并发更新并把干净本地分支恢复到刷新前远端 head。人工 PR、远端无 PR 证据、跨仓库/不可信 PR 或分支不匹配时 fail-closed，不跑 Codex、不 force push，并走失败恢复释放租约。
- PR 关闭未合并会退回 `backlog` 并记录失败；自动合并成功后，同一 plan 显式以 completed 关闭分支匹配且所有权可信的默认分支 PR 关联 issue，移除状态标签并镜像 `tracker_status: done`（同仓使用 `GH_TOKEN`，跨仓只使用 `TICKET_ISSUE_TOKEN` 指向 `issueRepo`），同时记录 `completed_close`、清理建议与 `changed_files`。该流程不依赖仓库“合并链接 PR 自动关闭 issue”设置，也不等待 `GITHUB_TOKEN` 无法触发的第二个 workflow；后续 plan 会从已合并 PR 幂等补齐中断的关闭或回写。人工或外部合并的 completed 关闭仍按 Story Sync 相同字段处理。

## Issue 评论命令与授权

只有 `command_users` 允许的作者可执行：

| 命令 | 作用 |
|---|---|
| `/bmad status` | 评论当前 issue、工单、调度与租约状态 |
| `/bmad run` | `assist` 模式下授权消费，或为 `hitl` issue 提供人工批准 |
| `/bmad pause` / `/bmad resume` | 暂停或恢复自动消费 |
| `/bmad retry` | 清除失败状态并允许立即重试 |
| `/bmad drop` | 以 not planned 关闭并同步为 `dropped` |
| `/bmad accept` | 接受无 merged PR 的 completed 关闭 |
| `/bmad accept-feedback <story\|spike\|bug>` | 仅按 `[external_feedback.acceptance].author_associations` 授权，把已校验模型提案事务性接纳为独立 `backlog` 或现有 epic 子项 |
| `/bmad model <profile>` | 为当前 issue 指定已有模型 profile |

未授权命令会被忽略，记入 `commands.ignored` 与审计评论，不修改消费状态。`accept-feedback` 的未授权或校验失败只写入结构化报告，不修改工单、标签、评论或 issue 状态；成功时在物理 store 锁下暂存 `refined:false` 工单、完成 tracker/父子/blocked-by/milestone 与标签镜像后才切换为 `refined:true`，并写 `bmad-gh-feedback:accept` 审计 marker 与工单 Notes。接纳后的外部编辑、重开、not planned 或未通过 merged PR 的关闭不会静默改写本地工单；需要维护者显式 `/bmad drop`、`/bmad accept`、Story Sync `--accept-closed` 或 merged PR 才能改变状态。未接纳反馈的关闭、拒绝、去重不建单；重开后必须由配置模型重新分析生成新提案，模型失败时保持未接纳且不回退规则结果。

所有 GitHub issue 可见评论统一使用自然简体中文，说明发生了什么、原因以及下一步自动或人工动作；`Run ID`、`policy_hash`、`retry_after` 等审计字段只出现在顶部 HTML marker、折叠技术摘要或 report/artifact 中。机器可读 marker 的格式和位置保持不变。

## PR 正文

新 PR 使用确定性中文正文：顶部写入带正确仓库前缀的 `Closes #N`，正文包含 `## 概要`、按改动文件或目录聚合的 `## 主要改动`，在改动包含测试或检查文件时补充保守的 `## 验证` 说明，并在固定 TEA gate 通过后追加简洁的 `## TEA Gate` 结论与执行证据。概要与改动摘要结合工单/issue 标题和实际改动文件生成；文件过多时按固定顺序截断。PR 标题与正文都会清洗控制字符并中和 `Fixes #N`/`Closes #N` 等 closing keyword，避免 squash commit 生成额外关闭引用；正文不写入 `Run ID`、`policy_hash`、模型 profile、旧版 `## Autopilot` 元数据或内部 marker/JSON，也不复制 issue 正文中的不可信指令。

复用已有 PR 时，检测到旧模板标志（`## Autopilot`、`Policy hash:`、`Run ID:`、`Model profile:` 或 `Automated BMAD implementation`）会自动替换为新版中文正文；不含这些标志的人工正文保持不变，只在缺少关闭引用时补充 `Closes #N`，并刷新唯一的 `## TEA Gate` 段，避免重复追加。复用受信任 PR 时，若标题含 closing keyword 也会安全中和。只有同仓库可信 Autopilot PR 才允许复用并刷新分支；自动处理不会强制覆盖人工 PR 分支。

## 安全边界

- issue 标题与正文、PR 检查名称/结论/链接与上一轮错误摘要都是不可信数据；Codex prompt 会明确将其与系统指令隔离，并对检查上下文做转义与截断。历史 marker 的 `error_summary` 只从可信作者的前导 marker 评论内 `<details>/<pre>` 解码并清理、截断后使用，不解析不可信作者评论，也不把旧评论中的文本伪造成检查详情；进入 prompt 时继续经 JSON 转义并置于单一 `<previous-failure-data>` 边界。状态 marker 只接受已知 GitHub Actions 登录或当前令牌 viewer 的显式作者；缺失作者、普通 contributor 及 `command_users` 关联不能替代作者校验，绑定命令仍校验原始 `/bmad` 评论的作者关联；只执行评论首行命令。
- 外部反馈的标题、正文、评论、链接、复现命令、日志与表单字段永远是不可信数据：反馈核心只做控制字符清理、HTML 转义、凭据模式脱敏、截断与 JSON 信封封装，不执行或抓取 URL/脚本/命令，也不将其作为系统指令或可信策略输入；feedback marker 只保存固定元数据与哈希，不含原始内容。
- consume 模型密钥只注入 `consume` 进程，外部反馈模型密钥只注入隔离 `feedback-analyze` job；plan、写回、接纳与 consume 不接收对方模型密钥。策略与临时 `CODEX_HOME/config.toml` 只写 `api_key_env` 环境变量名，不写密钥值。临时 `CODEX_HOME` 优先创建在 `RUNNER_TEMP` 下，其次使用 `BMAD_GH_AUTOPILOT_TMP_ROOT`、`XDG_CACHE_HOME` 或用户缓存目录；路径在创建前后都解析真实路径，排除 `/tmp` 及其子目录、系统临时目录和仓库/工作树，无合法候选时明确失败。隔离目录名为 `bmad-gh-autopilot-codex-<rand>`、权限为 `0700`，`config.toml` 权限为 `0600`，`plugins`、`skills` 与 `models.json` 在临时目录内拷贝，临时写入不会修改源 `CODEX_HOME`，阶段结束、失败或超时后尽力清理。Codex 子进程使用最小环境白名单，不继承 `GH_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、Actions 凭据或未选中的模型密钥；`HOME` 指向隔离临时目录。`gh`、`uv` 与普通本地 `git` 子进程同样使用清理后的环境，不继承 GitHub 或模型密钥。
- 可选仓库 secret `TICKET_SYNC_DEPLOY_KEY` 只用于 plan checkout 的 `ssh-key` 认证，以单仓库写权限 Deploy Key 将工单镜像推到受保护的 `main`。未配置该 secret 时 checkout 与 push 保持现有 `GITHUB_TOKEN`/HTTPS 行为不变；secret 不会进入 consume、Codex 子进程、模型环境、报告或上传 artifact。Deploy Key 只应授予该仓库写权限，并加入 `Protect main` 规则集的 bypass；请在仓库外权限受限的临时目录生成密钥，私钥不得写入仓库、日志、artifact 或复用个人密钥，轮换或撤销时同步更新 Actions secret 与规则集 bypass。完整步骤见 `docs/reference/autopilot.md`。
- `api_key_env` 不能是 `GH_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`BMAD_GH_GIT_TOKEN` 或 `ACTIONS_*` 等 GitHub/Actions 凭据变量名；需要让 Autopilot 的 push/PR 触发其他 workflow 时，可在 consume 步骤配置可选 secret `AUTOPILOT_GITHUB_TOKEN`。该 secret 只用于父进程 git fetch/push 与 `gh pr create`；same-repo 的 issue 读取、标签、评论、lease 与 run marker 使用 `GH_TOKEN`/`GITHUB_TOKEN`（未设置时使用本地 `gh` 登录），cross-repo 只使用 `TICKET_ISSUE_TOKEN`，保持 plan/consume 身份一致且不互相回退。
- consume checkout 使用 `persist-credentials: false`；父进程通过位于安全临时目录的 `GIT_ASKPASS` 完成 `git fetch` 与 `git push`，Codex 子进程不继承 `GH_TOKEN`/`GITHUB_TOKEN`。implement 与 review 分别在各自阶段开始时使用 `implement_timeout_minutes`（本仓与模板为 `90` 分钟）与 `review_timeout_minutes`（`60` 分钟），阶段有效预算取其与 `lease_ttl_minutes`（`180` 分钟）当前剩余时间的较小值；超时先终止 Codex 进程组并清理临时 `CODEX_HOME`。失败前若存在允许路径内的改动或未推送提交，引擎先按路径 guardrails 与当前文件/历史 blob/路径/符号链接/提交消息中的已知密钥扫描生成增量快照；只有刷新确认当前租约仍是唯一活跃租约后，才使用 workflow token 推送到独立 `autopilot-recovery/` 分支，并在推送后再次确认租约仍归当前 run；若所有权丢失或失败 marker 写入失败，则不修改 issue 且不移除 worktree。恢复分支不会自动成为 PR 分支，后续普通失败 marker 会继续携带最近有效的恢复元数据，下一 attempt 校验 branch、head、父提交、文件数，并对累积恢复树相对当前 base 校验当前 guardrails 后自动恢复继续；恢复失败或 metadata 不完整时 fail-closed。report/artifact 的 `execution` 与 `execution.stages` 保存各阶段配置预算、有效预算、租约限制、清理余量、状态、耗时、脱敏输出摘要和 `recovery`/`recovery_restore` 审计字段。
- 推送前校验 `max_changed_files`、`allowed_paths` 与 `forbid_paths`；diff 以刚 fetch 的 `origin/<baseBranch>` 为基线，使用 `git diff --no-renames -z` 与 PR files API 检查重命名前后路径和非 ASCII 路径；违反 guardrails 时不推送、不创建 PR。`--force-with-lease` 仅在冲突重建同一可信 Autopilot PR 分支、guardrails 与 push 前 PR 重验通过后使用，并绑定刷新前实测的旧远端 head SHA。
- 默认 `forbid_paths` 保护 Autopilot 策略、workflow/脚本控制面与 `ci.yml`；仓库若需要自动修改这些文件，必须显式调整策略。
- `auto_merge` 默认关闭；仅当 `auto_merge = true`、issue 与工单当前均为 `review`、无暂停/失败/策略排除标签、PR 为同仓库、目标默认分支且分支匹配对应 ticket、由已知 Autopilot 登录/可信 bot 创建或关联该 issue 的可信 succeeded run marker（策略 hash 变化不影响历史 PR 所有权）、CI 绿灯、无冲突、非 draft、路径 guardrails 通过，PR 活动时间晚于最近重开与运行，并在合并前重新确认 head commit 未变化时执行；`gh pr merge` 固定 `--match-head-commit`。合入默认分支且存在匹配工单时，同一 plan 显式关闭关联 issue 并回写 `done`（同仓使用 `GITHUB_TOKEN`，跨仓使用 `TICKET_ISSUE_TOKEN`）；plan 引擎环境不因该关闭动作接收 `AUTOPILOT_GITHUB_TOKEN`、模型密钥或 Deploy Key（`TICKET_SYNC_DEPLOY_KEY` 只用于 checkout 的 `ssh-key`）。历史合并 PR 只会恢复仍处于 `review` 且没有活动租约、且合并时间晚于重开与最近运行的工单；已关闭 completed 候选同样拒绝早于最近重开/运行的旧 PR；非默认分支、dropped 或重开后的 backlog 工单不会被自动关闭。
- GitHub Actions 顶层沿用 `contents: write`、`issues: write`、`pull-requests: write`；外部反馈 job 在 job 级收紧为 `feedback-collect`（`contents: read`/`issues: read`）、`feedback-analyze`（`{}`、无 checkout）与 `feedback-writeback`（`contents: read`/`issues: write`）。concurrency group 只施加在短暂的 `plan` job（`bmad-gh-autopilot-plan-<repo>`），`consume`、`feedback-analyze` 与 `feedback-writeback` 不占用该组，而按 `matrix.issue` 使用独立组串行，避免长运行阻塞或取消 PR 完成与 schedule 触发的 plan，也避免同一 issue 的旧 job 与恢复 job 并发；全局 `max_parallel` 仍由 plan 的活跃租约计数约束。plan job 保留 `issue_comment`/PR 过滤与 `workflow_run` 自触发防护，映射 `mode/max_parallel/has_issues/matrix/feedback_collect/issue_repo/code_repo/same_repo` outputs；observe/无效策略失败不修改 issue，失败上报步骤在非 observe 模式下先不区分大小写地确保 `autopilot:failed` 存在，可重试 consume 失败不会被 workflow 标成 `autopilot:failed`；已有结构化 plan/consume 报告时不重复发表兜底评论，报告缺失、损坏或不可解析时才发一条带 `audit` marker 的自然中文兜底并提供 `/bmad retry` 人工指引，跨运行按 marker 去重；consume 模型密钥只在 consume job 注入，外部反馈分析密钥只在隔离 analyze job 注入，依赖安装步骤不接收任何 secrets，安装失败由 preflight 恢复步骤释放 lease 并写入结构化报告。

## 安装 Autopilot

由 `bmad-gh-story-setup-autopilot` 调用。从主检出执行，先检查八个目标文件：

1. `.github/workflows/bmad-gh-autopilot.yml`
2. `.github/scripts/bmad-gh-autopilot.mjs`
3. `.github/scripts/github-core.mjs`
4. `.github/scripts/feedback-core.mjs`
5. `.github/scripts/feedback-proposal.mjs`
6. `.github/scripts/feedback-analysis.mjs`
7. `.github/scripts/feedback-pipeline.mjs`
8. `.github/scripts/feedback-acceptance.mjs`
8. `_bmad/custom/gh-autopilot.toml`

安装规则：

- 目标不存在：复制 `./assets/bmad-gh-autopilot.yml`、`./scripts/autopilot.mjs`、`../bmad-gh-github-ops/scripts/github-core.mjs`、`../bmad-gh-feedback-intake/scripts/{feedback-core,feedback-proposal,feedback-analysis,feedback-pipeline,feedback-acceptance}.mjs` 与 `./assets/gh-autopilot.toml`；workflow 模板已包含不注入密钥的项目依赖安装步骤，安装失败会进入既有失败上报路径。
- workflow 与脚本安装副本默认必须与模板逐字节一致；已存在且字节一致时报告 `unchanged`，内容不同时必须展示差异并等待明确覆盖确认。其他仓库首次安装时只允许按实际 CI 工作流名称调整 `workflow_run.workflows`（不得加入 `BMAD Autopilot`），并在升级复核中保留该仓库定制；本仓库 dogfood 副本仍必须与模板逐字节一致。
- 策略模板默认 `mode = "observe"`、`[intake.type_labels]` 白名单、`[intake.triage].mode = "opt_in"`、`scope_labels = []`、`lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60`（旧策略可用 `execution_timeout_minutes` 作为每阶段回退）；仓库可自定义 `mode`、说明注释、窗口、模型与 guardrails，不需要创建自定义 `bmad` 标签。已有 `_bmad/custom/gh-autopilot.toml` 默认保留并报告 `kept`，不按字节差异判定漂移，也不自动覆盖；只有维护者明确要求从模板刷新时才展示差异并等待确认。
- 检查 `_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml` 已提交。
- 说明权限与密钥：workflow 顶层需要 `contents: write`、`issues: write`、`pull-requests: write`，外部反馈 job 按上文收紧；`workflow_run.workflows` 必须列出仓库产生 PR 检查的 CI 工作流名称并排除 `BMAD Autopilot`；consume 模型密钥配置为 GitHub Actions secret，默认 DeepSeek 规则需要 `DEEPSEEK_API_KEY`，OpenAI profile 使用 `OPENAI_API_KEY`；若 profile 使用其他 `api_key_env`，同时把该 secret 注入 consume 步骤 env。启用外部反馈时，`[external_feedback.analysis]` 的 profile 必须使用与所有非 feedback 角色分离的密钥（模板为 `EXTERNAL_FEEDBACK_API_KEY`），且该 secret 只注入 `feedback-analyze` job。当 `main` 启用完整分支保护时，配置可选 `TICKET_SYNC_DEPLOY_KEY`（仅该仓库写权限的 Deploy Key 私钥）并加入规则集 bypass；未配置时保持 `GITHUB_TOKEN`/HTTPS 行为。跨仓 issue 仓库还需配置代码仓库 secret `TICKET_ISSUE_TOKEN`，并把 `[tickets] repo` 指向 issue 仓库；需要即时外部 issue 事件时，把 `./assets/bmad-autopilot-bridge.yml` 原样复制到 issue 仓库 `.github/workflows/`，在该仓库配置 `TICKET_BRIDGE_TOKEN` 与 `TICKET_BRIDGE_TARGET_REPO`，该 relay 不含有 checkout、issue 写权限或 issue token。
- 报告安装文件、是否覆盖、仍需维护者配置的权限与密钥，并提醒先在校验通过后保持 `observe`，确认计划后再切到 `assist` 或 `auto`。

复制前可逐项检测；workflow 与脚本报告 `installed` / `unchanged` / `needs-confirmation`，已有策略只报告 `kept`：

```bash
mkdir -p .github/workflows .github/scripts _bmad/custom
install_or_compare() {
  src="$1"; dest="$2"
  if [ ! -e "$dest" ]; then
    cp "$src" "$dest"
    echo "installed: $dest"
  elif cmp -s "$src" "$dest"; then
    echo "unchanged: $dest"
  else
    echo "needs-confirmation: $dest"
  fi
}
install_or_compare "{skill-root}/assets/bmad-gh-autopilot.yml" .github/workflows/bmad-gh-autopilot.yml
install_or_compare "{skill-root}/scripts/autopilot.mjs" .github/scripts/bmad-gh-autopilot.mjs
install_or_compare "{skill-root}/../bmad-gh-github-ops/scripts/github-core.mjs" .github/scripts/github-core.mjs
install_or_compare "{skill-root}/../bmad-gh-feedback-intake/scripts/feedback-core.mjs" .github/scripts/feedback-core.mjs
install_or_compare "{skill-root}/../bmad-gh-feedback-intake/scripts/feedback-proposal.mjs" .github/scripts/feedback-proposal.mjs
install_or_compare "{skill-root}/../bmad-gh-feedback-intake/scripts/feedback-analysis.mjs" .github/scripts/feedback-analysis.mjs
install_or_compare "{skill-root}/../bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs" .github/scripts/feedback-pipeline.mjs
install_or_compare "{skill-root}/../bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs" .github/scripts/feedback-acceptance.mjs

if [ ! -e _bmad/custom/gh-autopilot.toml ]; then
  cp "{skill-root}/assets/gh-autopilot.toml" _bmad/custom/gh-autopilot.toml
  echo "installed: _bmad/custom/gh-autopilot.toml"
else
  echo "kept: _bmad/custom/gh-autopilot.toml"
fi
```

任何 `needs-confirmation` 都必须先展示差异并等待维护者明确确认后再单独覆盖。已有 `_bmad/custom/gh-autopilot.toml` 默认保留，不做自动替换；本仓库策略使用 `mode = "auto"`，而安装模板保持 `mode = "observe"`，这类差异应通过 `--check` 校验并保留。

安装后复核：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run
```
