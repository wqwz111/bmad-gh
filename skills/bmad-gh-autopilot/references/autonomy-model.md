# 自主执行与人工闸门

本参考说明统一 Issue-first Intake 控制器何时可以自动接纳/执行、何时进入自动重试或人工闸门，以及策略字段、公开控制面与当前引擎行为如何共同决定交付路径。

## 自动执行前提

开始前，工单、依赖与仓库策略必须同时满足以下条件：

- 工单已细化（`refined` 满足），验收条件可验证，且没有阻塞性的开放问题或 `Unknown:` 项。
- `after`/blocked-by 等前置依赖已满足；`tickets.py next --synced` 能把工单识别为 `ready_to_start`，而不是 `ready_to_refine`、`blocked` 或 `in_progress`。
- 新 intake Issue 先有 live GitHub Issue，并满足 `intake.mode`、`admission = "issue_first"` 与 `intake.type_labels`；显式类型标签是快速路径，`epic` 是容器类型，不自动创建叶子工单。缺少类型标签时只接受隔离模型生成并经 schema/allowlist/哈希/来源校验的 proposal，等待 `/bmad admit` 或策略明确自动决策；模型失败时保持未接纳/待人工，不回退关键词规则。已映射工单/已接纳工单带有效 `tracker_id`/`remote`，无需额外 intake 标签，但仍必须满足状态、`scope_labels`/`exclude_labels`、人工 assignee 与 `hitl` 约束。
- 不存在租约冲突、未获批准的人工 assignee，以及事件 reducer 派生的 `paused`/`Failed`/`content_drift_hold`（由 `content-drift` 评论事件派生）、命中 `consume.exclude_labels` 的公开 gate，或 `intake.control.human_gate_labels`（默认 `needs-human`）。只有列入 `consume.exclude_labels` 或 `intake.control.human_gate_labels` 的公开标签会阻断消费；引擎不会自动写任何状态或 gate 标签，`needs-human` 只由策略/维护者作为公开 gate 显式使用。
- 命中策略允许的调度时间窗，并且未超过 `consume.max_parallel`、`consume.max_daily_runs` 与 `consume.max_attempts`。
- 路径与规模 guardrails 已明确：`allowed_paths`、`forbid_paths`、`max_changed_files` 允许本次改动；默认禁止修改 Autopilot 控制面、CI、个人配置密钥等受保护路径。
- 执行边界已配置：`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`（或旧策略回退 `execution_timeout_minutes`）、`max_parallel`、`max_daily_runs`、`retry_backoff_minutes` 与 `models.roles`/`models.profiles` 完整有效，且每个阶段预算严格小于租约 TTL；阶段实际可用时间受当前租约剩余时间约束，并为恢复与释租预留 2 秒至 2 分钟清理余量（租约预算的 10%）。
- 仓库必须安装并配置固定 TEA 门禁：`_bmad/config.toml` 含有效的 `[modules.tea].test_artifacts`（解析到工作树内），runner 的 `CODEX_HOME` 或仓库 skills 目录具备 `bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review` 与 `bmad-tea-trace`。消费仓库未安装/未配置 TEA 时，Autopilot 以 `tea_unavailable` fail-closed，不静默跳过。
- `[intake.external_feedback]` 默认 `enabled = false`、`require_human_acceptance = true`；启用时模型分析必须解析到专用 `model_profile`（优先）或 `models.roles.feedback_analysis`，其 `api_key_env` 与 `triage`/`plan`/`implement`/`review` 分离，并只在 `permissions: { }`、无 checkout 的 `feedback-analyze` job 注入；外部反馈默认人工 `/bmad accept-feedback`，只有显式配置才允许低风险自动接纳。
- 跨仓配置下，`issueRepo` 来自 `[tickets] repo`，`codeRepo` 来自当前代码检出，策略不重复配置仓库；跨仓 Actions 必须具备 `TICKET_ISSUE_TOKEN`，高影响 `/bmad` 命令与自动合并在 `codeRepo` 还必须具备 `write`/`maintain`/`admin`。维护者命令默认允许仓库 `OWNER`/`MEMBER`；事件、`remote` 或 token 身份不匹配时 fail-closed；权限无法查询时不租约、不运行 Codex、不改 issue。
- 工单风险为低或中。高风险、安全、迁移、共享契约等变更不得默认视为可自主执行；维护者必须用 `hitl=true`、排除标签、暂停策略或明确的人工批准把它编码为人工闸门。当前策略 schema 没有独立 `risk` 放行字段，引擎本身不读取工单 `risk` 字段，因此仅写风险说明不会自动阻断消费。

## 受控无人值守交付路径

在 `intake.mode = "auto"`、`consume.mode = "auto"`、工单 `hitl=false`、风险为低或中、依赖与 guardrails 全部满足、`auto_merge = true` 且 `require_ci_green = true` 时，受控无人值守的正常路径为：

`issue → consume → TEA test-design → implement (TEA automate/TDD) → code review → TEA test-review + trace → PR → CI 绿灯 → auto_merge → 关闭关联 issue 并回写 done`

1. `plan` 从 `tickets.py next --synced` 就绪队列选择 issue，并领取租约。
2. `consume` 在独立 worktree 中运行 implement 与 review 阶段：implement 先按 `modules.tea.test_artifacts` 调用 `bmad-tea-test-design`，再按测试设计使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN 实现；review 先执行 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审，再执行 `bmad-tea-test-review` 与 `bmad-tea-trace`，修复 CONFIRMED 缺口并重跑验证。
3. 父进程校验路径与规模 guardrails 后推送分支，创建带正确仓库前缀 `Closes #N` / `Closes owner/repo#N` 的 PR。
4. PR 打开和显式 PR CI 工作流完成后，`workflow_run` 触发短暂 `plan`；CI 绿灯且自动合并 guardrails 通过时，Autopilot 在重新确认 head commit 未变化后执行 `auto_merge`。
5. 自动合并后，同一 plan 显式关闭关联 issue、移除状态标签并按与 Story Sync 相同字段把本地工单回写为 `done`（同仓使用 `GITHUB_TOKEN`，跨仓使用 `TICKET_ISSUE_TOKEN` 指向 `issueRepo`）；中断时后续 plan 会依据已合并 PR 幂等补齐。Story Sync 继续负责人工或外部关闭的同步。

满足上述条件时，这条正常路径无需人工闸门。`auto_merge = false` 时路径停在 PR 与 CI 之后，等待人工合并；`require_ci_green = false` 不属于受控无人值守的保守默认，模板保持 `true`。

## 固定 TEA 门禁

TEA 4.10.3 在 Autopilot 中是固定门禁，不是可跳过的建议：

- **预检**：引擎在领取/执行前校验安装版本必须为 `bmad-tea@bmad` 4.10.3，读取 `modules.tea.test_artifacts` 并使用规范化真实路径确认其严格位于当前 worktree 内的独立产物根下（`_bmad-output` 或 `artifacts`/`test-artifacts`/`qa-artifacts` 等；拒绝 symlink 逃逸、worktree 根、工单树与源码/测试/控制目录），再检查 `bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review`、`bmad-tea-trace` 与 `bmod-tea`。缺失、版本不符或配置无效时以不可重试的 `tea_unavailable` fail-closed；workflow 模板固定安装 `bmad-tea@bmad` 4.10.3，消费仓库仍需提供 `[modules.tea]`。
- **隔离执行**：每次 Codex 阶段创建临时 `CODEX_HOME` 时，引擎会把选中的 TEA 模块 skills（含 `bmod-tea` 知识目录）复制到临时 `CODEX_HOME/skills` 并重新核查版本；复制或校验失败即 fail-closed，避免出现“预检通过但子进程看不到 TEA skill”。
- **implement 后检查**：按内容哈希确认 `bmad-tea-test-design` 在配置的 `{test_artifacts}/test-design/` 下新写入/更新官方最终设计（`test-design-epic-*.md`、`test-design-architecture.md` 或 `test-design-qa.md`）；progress/checkpoint 不能替代最终产物。缺失时以 `tea_gate_failed` 停止，不进入 review 或 PR，并在进入 review 前建立新的产物基线。
- **review 后检查**：只接受 review 基线之后写入/更新的产物，并要求 review 的代码/测试改动已经本地提交（`_bmad-output` 下的故事结果记录除外），否则 fail-closed，避免 `source_sha` 指向提交前的树。`bmad-tea-test-review` 必须在 Executive Summary 与 `## Decision` 给出相同且允许的 `Recommendation`（`Approve` 或 `Approve with Comments`），`runKey` 匹配当前 `story-<story_key>`；`bmad-tea-trace` 必须为当前 story/run 写入非空 `traceability-matrix-*.md`、`e2e-trace-summary-*.json` 与 `gate-decision-*.json`，满足 `target.id` 等于 TEA `story_id`、runKey 等于 `story-<story_key>`、`gate_status=PASS`、`collection_status=COLLECTED`、`gate_basis=priority_thresholds`、全 `MET` gate criteria、`critical_open=0`、零 blockers、summary `source_sha` 等于当前代码/测试 HEAD、矩阵报告 `Gate Decision: PASS`。还须重新确认 implement 的最终测试设计仍存在且非空，并扫描产物路径与内容不含已知密钥。任何缺失、不一致、解析失败、`CONCERNS`/`FAIL` 或无人值守 `WAIVED` 都以 `tea_gate_failed` fail-closed，不推送 story 分支、不发布恢复分支、不创建 PR。
- **无自动 waiver**：Autopilot 不自动接受 waiver，也不把缺失/失败当成通过。人工流程统一运行 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs`；只有维护者在当前人工会话中显式批准，并将原因、批准人、日期、范围和证据写入 story result 与 PR 正文后，才可带 `--allow-manual-waiver` 校验通过。
- **TEA 路由**：NFR 证据、测试框架/CI、行为评估工作分别按测试设计与风险使用 `bmad-tea-nfr`、`bmad-tea-framework` 或 `bmad-tea-evaluate`，不能用普通测试替代。

## 自动重试、排队与人工闸门

外部反馈模型分析是独立于 issue consume 的路径：collect 只读生成不可信输入信封，analyze 在权限 `{}`、无 checkout 的隔离上下文中只持有外部分析密钥，writeback 在无模型密钥的最小 `issues: write` 权限下重新校验并落盘提案。模型失败、schema/allowlist/哈希/引用/隔离校验失败时直接 skip 或 fail-closed，不回退规则、不产生部分写入；`observe`/dry-run 保持零 GitHub/工单树写入。详细字段与 CLI 见 `docs/reference/autopilot.md` 与 `skills/bmad-gh-feedback-intake/SKILL.md`。

### 自动重试与排队边界

以下情况会限制或打断单次自动尝试，但不立即要求人工决定：

- 并发、每日真实尝试上限、调度窗口或退避时间未到属于排队与背压，系统等待下一窗口或下一次计划；短暂 `plan` 使用仓库级 concurrency，`consume` 使用按 `matrix.issue` 的独立 concurrency，避免长运行阻塞 PR/schedule plan 或同一 issue 恢复任务重叠；`pr-<n>` / `pr-<n>-<attempt>` 合成 CI/关闭失败 marker 不占每日额度。
- guardrail 违反或 CI 失败/超时在剩余尝试内进入自动重试：如果失败前存在允许路径内的本地改动或未推送提交，引擎先按路径与密钥 guardrails 生成增量快照，并在刷新确认当前租约仍唯一有效后使用 workflow token 保存到独立 `autopilot-recovery/` 分支，推送后再次确认租约仍归当前 run；若所有权丢失或失败 marker 写入失败，则不修改 issue 且不移除工作树；下一 attempt 校验 branch、head、父提交、文件数，并对累积恢复树相对当前 base 校验当前 guardrails 后继续，后续普通失败 marker 会保留该恢复元数据直至成功。现场恢复成功或没有改动时，引擎把 issue 退回 `backlog`，按 `retry_backoff_minutes` 退避并在下一轮重新领取。恢复分支缺失、metadata 不完整、head/base/文件数不一致、允许改动数超过 `max_changed_files`、不满足当前路径/密钥 guardrails、与可信 PR 分支合并冲突或快照推送失败时 fail-closed，不静默从零重跑。
- 合并前 head 变化会跳过当次 `auto_merge`；后续计划重新读取 head、CI 与合并状态，只有新 head 仍满足全部条件才会合并。
- PR 冲突会阻止自动合并并记录冲突生命周期；若分支状态恢复为可合并，后续计划可重新评估。

### 人工闸门触发条件

以下情况会停止正常无人路径或要求人工决定：

- 工单 `hitl=true`，且没有该 issue 的授权 `/bmad run` 批准。
- 高风险、安全、迁移或共享契约变更未编码为 `hitl=true`、排除标签或明确的人工批准；策略与维护者未放行时不得按普通自动任务处理。
- 工单未细化、仍有阻塞开放问题，或 `after`/blocked-by 未满足。
- guardrail 违反或 CI 失败/超时在无法自动恢复、超过重试次数或达到 `max_attempts` 后；PR 冲突未解除、合并前 head 变化后仍无法通过校验，或 lease 恢复出现 `recovery_skipped` 时。
- `tea_unavailable`（TEA 未安装、版本不符、未配置或测试产物目录无效）不可自动重试，立即标记人工处理；`tea_gate_failed`（测试设计/评审/追踪 gate 未通过）按退避重试，达到 `max_attempts` 后转人工。不得静默跳过或伪造 gate。
- 策略处于 `consume.mode = "assist"`，只能消费已获授权 `/bmad run` 的 Issue。
- Issue 带 `consume.exclude_labels` 中的公开 gate（安装模板包含 `needs-human`）、事件 reducer 派生暂停/失败/内容漂移 hold；此外存在未获批准的人工 assignee 也会阻断。
- 达到重试上限后引擎记录终态失败事件并保持 `Failed`/待人工，不写任何内部标签；需要人工检查后使用 `/bmad retry` 追加控制事件恢复。

## HITL 语义

`hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。`hitl=false` 的已细化低/中风险工单可以在 guardrails 内自主执行；`hitl=true` 只阻止该工单未经批准被消费，维护者可通过授权 `/bmad run` 为当前 issue 提供人工批准。`hitl=false` 不会绕过依赖、排除标签、租约或路径 guardrails。

## Review 与人工参与解耦

代码评审由代理独立执行，不依赖人工参与才能完成。BMAD v7.3+ 的 `bmad-agent-dev`/`bmad-code-review` 统一使用 `review=medium`，高风险、安全、迁移、共享契约或治理变更也不升级到 `high`；BMAD v7.2.1 与当前 Story Build/Autopilot 的 `bmad-build` 路径接受 `none|quick|thorough|auto`，不直接传 `medium`/`high`，需要等价完整评审时使用 `thorough` 兼容映射。`gh-intake.toml` 不设置 review depth；本仓与模板默认 implement/review 均使用 `deepseek-flash`，review 可通过 `review_model` 覆盖。Autopilot 的 implement 阶段只执行计划、实现、验证和本地提交，明确不运行完整评审；专门的 review 阶段使用 `bmad-code-review` 的 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）多代理独立评审并修复确认问题。两阶段都不得关闭 subagent 或 collaboration 能力，只有宿主确实不提供 subagent 工具时才按 BMAD 规则记录 fallback；不要为了缩短时间而重复执行两轮完整评审或降低评审独立性。

TEA 门禁独立于 review depth：即使代码评审使用 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容），也必须在实现前执行 `bmad-tea-test-design`、按测试设计使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN，并在 PR 前完成 `bmad-tea-test-review` 与 `bmad-tea-trace`。review 阶段修改代码或测试后必须重新运行两个 TEA gate，不能沿用过期报告。

`bmad-gh-story-review` 调用 `bmad-code-review`；追加一轮 Story Review 遵循 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）映射，高风险变更也不升级到 `high`。

`bmad-agent-dev auto` 只负责实现、验证与独立评审，正常停在 `built`，不会自行完成端到端交付。端到端无人交付由 Autopilot 的 implement/review 两阶段、PR 创建、CI 绿灯、`auto_merge`、显式关闭关联 issue 与同运行 `done` 回写共同完成；人工参与只在人工闸门触发或策略显式关闭自动合并时介入。

## 策略字段与保守模板默认

| 字段或属性 | 对自主执行与人工闸门的作用 |
|---|---|
| `intake.mode` / `consume.mode` | Intake 与 consume 分权：`off` 关闭；`observe` 只读计划/同步；`assist` 仅处理显式授权或 `/bmad admit`；`auto` 才在策略窗口与 guardrails 内自动消费。 |
| `intake.type_labels`、`intake.triage` | 显式类型标签快速路径；无类型 Issue 只走 `triage.mode = "off|proposal|auto"` 的隔离模型 proposal 与 schema/allowlist/哈希/来源校验，删除关键词规则；模型失败保持未接纳/待人工，不回退规则。 |
| `consume.auto_merge` | 默认 `false`，交付停在 PR 等待人工合并；显式设为 `true` 后，仅在 CI 绿灯、目标默认分支、同仓库且分支匹配、可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、路径 guardrails 与 head 重验均通过时自动合并；合入默认分支后在同一 plan 显式关闭关联 issue 并回写 `done`，历史合并 PR 不会重新关闭重开/活动租约或非 review 工单。 |
| `consume.require_ci_green` | 保守默认 `true`；受控无人值守要求 CI 绿灯，自动合并前仍会重新读取 CI 与合并状态。 |
| `consume.allowed_paths`、`forbid_paths`、`max_changed_files` | 限制可自动修改的范围与规模；违反时本次交付失败并进入失败恢复，无法自动重试时转人工。 |
| `consume.max_parallel`、`max_daily_runs`、`max_attempts`、`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`、`execution_timeout_minutes` | 限制并发、每日真实 consume 尝试（lease/run 按 `run_id` 去重，排除 `pr-*` 合成失败 marker）、重试、租约与独立阶段预算。各阶段有效预算取配置与“当前租约剩余时间减清理余量”的较小值（清理余量为租约预算 10%，限制在 2 秒至 2 分钟）；旧 `execution_timeout_minutes` 仅作为未显式配置阶段字段时的回退。恢复现场只进入独立 `autopilot-recovery/` 分支，不进入 PR/main。 |
| `consume.exclude_labels`、`intake.control.human_gate_labels` | 仅允许公开可见 gate 标签（模板包含 `needs-human`）；失败/暂停/内容漂移由评论事件派生，不使用内部标签。 |
| `models.roles`、`models.profiles` | 指定 `triage/plan/implement/review` 与可选 `feedback_analysis` profile；triage 模型只在隔离分析 job 使用，策略中的密钥环境名必须与 consume 角色分离；`triage-analyze` 优先读取独立 `TRIAGE_API_KEY`，仅当所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该 job 内回退已有 `DEEPSEEK_API_KEY` 并仍以 `TRIAGE_API_KEY` 传给分析器；反馈模型使用独立 `EXTERNAL_FEEDBACK_API_KEY`；consume 模型密钥只注入 consume；子进程使用清理后的环境。 |
| `intake.external_feedback` | 默认 `enabled = false`、`require_human_acceptance = true`；仅显式关闭人工闸门时允许低风险自动接纳；`feedback:*` 保留为用户可见状态族，模型失败/校验失败保持未接纳且不回退规则。 |
| `schedule` | 限制自动执行的时间窗、周期与窗口外动作；高峰或窗口外按策略暂停。 |
| `hitl`（工单属性，不在 `gh-intake.toml`） | 为 `true` 时该 issue 需要授权 `/bmad run` 才能消费；不是全局模式开关。 |
| `risk`（工单属性，不在 `gh-intake.toml`） | 引擎本身不读取工单 `risk` 字段；高风险人工闸门必须通过 `hitl=true`、排除标签、暂停策略或人工批准执行。 |

安装模板默认集成并启用：`enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、`require_ci_green = true`、外部反馈关闭。新仓库经 Story Init 安装后即可自动接纳和消费就绪工单，但交付停在 PR/CI 等待人工合并；自动合并仍需显式设为 `auto_merge = true`。显式 opt-out 使用顶层 `enabled = false` 或模式 `off`，已有策略和自定义控制面文件由安装器原样保留。`triage-analyze` 优先读取独立 `TRIAGE_API_KEY`，仅当所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该隔离 job 内回退已有 `DEEPSEEK_API_KEY`，不改变策略校验，也不扩展到外部反馈分析。维护者仍应先审阅 `--check`、`plan --dry-run`、密钥与 guardrails；本仓 dogfood 的 `auto_merge = true` 由维护者显式保留，不复制到模板。
