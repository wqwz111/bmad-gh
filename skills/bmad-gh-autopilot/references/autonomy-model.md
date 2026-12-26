# 自主执行与人工闸门

本参考说明 BMAD Autopilot 何时可以自主执行、何时进入自动重试或人工闸门，以及策略字段、工单属性与当前引擎行为如何共同决定交付路径。它描述现有实现，不新增执行器行为。

## 自动执行前提

开始前，工单、依赖与仓库策略必须同时满足以下条件：

- 工单已细化（`refined` 满足），验收条件可验证，且没有阻塞性的开放问题或 `Unknown:` 项。
- `after`/blocked-by 等前置依赖已满足；`tickets.py next --synced` 能把工单识别为 `ready_to_start`，而不是 `ready_to_refine`、`blocked` 或 `in_progress`。
- 新 intake issue 满足 `intake.mode` 与 `require_labels`，并通过 `intake.type_labels` 映射为 `story`/`spike`/`bug` 叶子类型；缺少类型标签的 issue 只有在 `intake.triage.mode = "opt_in"`、带显式 opt-in 标签、作者关联在 `OWNER`/`MEMBER` 等白名单内且确定性规则唯一命中时才会补标签进入 intake。`epic` 是容器类型，不自动进入叶子队列。已映射工单带有效 `tracker_id`，无需额外 intake 标签，但仍必须满足消费状态、`scope_labels`/`exclude_labels`、人工 assignee 与 `hitl` 约束。
- 不存在租约冲突、未获批准的人工 assignee，以及 `autopilot:paused`、`autopilot:failed` 或命中 `consume.exclude_labels` 的排除标签。安装模板的 `consume.exclude_labels` 包含 `needs-human`；只有列入 `consume.exclude_labels` 的标签（包括 `needs-human`）才会作为可配置排除标签阻断消费。
- 命中策略允许的调度时间窗，并且未超过 `consume.max_parallel`、`consume.max_daily_runs` 与 `consume.max_attempts`。
- 路径与规模 guardrails 已明确：`allowed_paths`、`forbid_paths`、`max_changed_files` 允许本次改动；默认禁止修改 Autopilot 控制面、CI、个人配置密钥等受保护路径。
- 执行边界已配置：`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`（或旧策略回退 `execution_timeout_minutes`）、`max_parallel`、`max_daily_runs`、`retry_backoff_minutes` 与 `models.roles`/`models.profiles` 完整有效，且每个阶段预算严格小于租约 TTL；阶段实际可用时间受当前租约剩余时间约束，并为恢复与释租预留 2 秒至 2 分钟清理余量（租约预算的 10%）。
- 工单风险为低或中。高风险、安全、迁移、共享契约等变更不得默认视为可自主执行；维护者必须用 `hitl=true`、排除标签、暂停策略或明确的人工批准把它编码为人工闸门。当前策略 schema 没有独立 `risk` 放行字段，引擎本身不读取工单 `risk` 字段，因此仅写风险说明不会自动阻断消费。

## 受控无人值守交付路径

在 `mode = "auto"`、工单 `hitl=false`、风险为低或中、依赖与 guardrails 全部满足、`auto_merge = true` 且 `require_ci_green = true` 时，受控无人值守的正常路径为：

`issue → consume → build → review → PR → CI 绿灯 → auto_merge → 关闭关联 issue 并回写 done`

1. `plan` 从 `tickets.py next --synced` 就绪队列选择 issue，并领取租约。
2. `consume` 在独立 worktree 中运行 implement 与 review 阶段，完成构建、验证和独立评审。
3. 父进程校验路径与规模 guardrails 后推送分支，创建带 `Closes #N` 的 PR。
4. PR 打开和显式 PR CI 工作流完成后，`workflow_run` 触发短暂 `plan`；CI 绿灯且自动合并 guardrails 通过时，Autopilot 在重新确认 head commit 未变化后执行 `auto_merge`。
5. 自动合并后，同一 plan 使用现有 `GITHUB_TOKEN` 显式关闭关联 issue、移除状态标签并按与 Story Sync 相同字段把本地工单回写为 `done`；中断时后续 plan 会依据已合并 PR 幂等补齐。Story Sync 继续负责人工或外部关闭的同步。

满足上述条件时，这条正常路径无需人工闸门。`auto_merge = false` 时路径停在 PR 与 CI 之后，等待人工合并；`require_ci_green = false` 不属于受控无人值守的保守默认，模板保持 `true`。

## 自动重试、排队与人工闸门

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
- 策略处于 `mode = "assist"`，只能消费已获授权 `/bmad run` 的 issue。
- issue 带内部 `autopilot:paused`，或带 `consume.exclude_labels` 中的标签（安装模板包含 `needs-human`）；此外存在未获批准的人工 assignee 也会阻断。
- 达到重试上限后引擎添加 `autopilot:failed` 并暂停；需要人工检查后使用 `/bmad retry` 恢复。

## HITL 语义

`hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。`hitl=false` 的已细化低/中风险工单可以在 guardrails 内自主执行；`hitl=true` 只阻止该工单未经批准被消费，维护者可通过授权 `/bmad run` 为当前 issue 提供人工批准。`hitl=false` 不会绕过依赖、排除标签、租约或路径 guardrails。

## Review 与人工参与解耦

代码评审由代理独立执行，不依赖人工参与才能完成。BMAD v7.3+ 的 `bmad-agent-dev`/`bmad-code-review` 默认 `review=medium`，高风险、安全、迁移、共享契约或治理变更使用 `review=high`；BMAD v7.2.1 与当前 Story Build/Autopilot 的 `bmad-build` 路径接受 `none|quick|thorough|auto`，常规评审按风险使用 `quick` 或 `thorough`，不直接传 `medium`/`high`。`gh-autopilot.toml` 不设置 review depth。Autopilot 的 implement 阶段只执行计划、实现、验证和本地提交，明确不运行完整评审；专门的 review 阶段使用 `bmad-code-review` 的 high/thorough 多代理独立评审并修复确认问题。两阶段都不得关闭 subagent 或 collaboration 能力，只有宿主确实不提供 subagent 工具时才按 BMAD 规则记录 fallback；不要为了缩短时间而重复执行两轮完整评审或降低评审独立性。

`bmad-gh-story-review` 调用 `bmad-code-review`；追加一轮 Story Review 不会自动把默认 `medium` 提升为 `high`，高风险变更必须确保使用 high 或对应的 thorough 级评审。

`bmad-agent-dev auto` 只负责实现、验证与独立评审，正常停在 `built`，不会自行完成端到端交付。端到端无人交付由 Autopilot 的 implement/review 两阶段、PR 创建、CI 绿灯、`auto_merge`、显式关闭关联 issue 与同运行 `done` 回写共同完成；人工参与只在人工闸门触发或策略显式关闭自动合并时介入。

## 策略字段与保守模板默认

| 字段或属性 | 对自主执行与人工闸门的作用 |
|---|---|
| `mode` | `observe` 只计划与同步，不修改 issue、不消费；`assist` 仅消费授权 `/bmad run` 的 issue；`auto` 才在策略窗口与 guardrails 内自动消费。 |
| `intake.mode`、`require_labels`、`intake.type_labels`、`intake.triage` | `require_labels` 保持既有 AND 门禁；显式 `type_labels` 白名单映射 `story`/`spike`/`bug` 叶子类型与 `epic` 容器类型。`triage.mode = "opt_in"` 仅在 `intake.mode = "labeled"` 且显式配置 `type_labels` 时有效，只对带显式 opt-in 标签、作者关联允许且恰好命中一条规则的无类型 issue 补标签；未授权、无规则、类型冲突或 `epic` 均 fail-closed，`observe` 不修改 issue。 |
| `consume.auto_merge` | 默认 `false`，交付停在 PR 等待人工合并；显式设为 `true` 后，仅在 CI 绿灯、目标默认分支、同仓库且分支匹配、可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、路径 guardrails 与 head 重验均通过时自动合并；合入默认分支后在同一 plan 显式关闭关联 issue 并回写 `done`，历史合并 PR 不会重新关闭重开/活动租约或非 review 工单。 |
| `consume.require_ci_green` | 保守默认 `true`；受控无人值守要求 CI 绿灯，自动合并前仍会重新读取 CI 与合并状态。 |
| `consume.allowed_paths`、`forbid_paths`、`max_changed_files` | 限制可自动修改的范围与规模；违反时本次交付失败并进入失败恢复，无法自动重试时转人工。 |
| `consume.max_parallel`、`max_daily_runs`、`max_attempts`、`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`、`execution_timeout_minutes` | 限制并发、每日真实 consume 尝试（lease/run 按 `run_id` 去重，排除 `pr-*` 合成失败 marker）、重试、租约与独立阶段预算。各阶段有效预算取配置与“当前租约剩余时间减清理余量”的较小值（清理余量为租约预算 10%，限制在 2 秒至 2 分钟）；旧 `execution_timeout_minutes` 仅作为未显式配置阶段字段时的回退。恢复现场只进入独立 `autopilot-recovery/` 分支，不进入 PR/main。 |
| `consume.exclude_labels` | 命中列表中的标签时阻断自动消费；安装模板包含 `needs-human`，但该阻断依赖于它仍在策略列表中。 |
| `models.roles`、`models.profiles` | 指定 triage/plan/implement/review 使用的 profile；确定性分诊不调用 `models.roles.triage`，模型密钥只注入 consume，review 阶段使用对应 `review_model`；`gh`、`uv` 与普通本地 `git` 子进程使用清理后的环境，不继承模型或 GitHub 密钥。 |
| `schedule` | 限制自动执行的时间窗、周期与窗口外动作；高峰或窗口外按策略暂停。 |
| `hitl`（工单属性，不在 `gh-autopilot.toml`） | 为 `true` 时该 issue 需要授权 `/bmad run` 才能消费；不是全局模式开关。 |
| `risk`（工单属性，不在 `gh-autopilot.toml`） | 引擎本身不读取工单 `risk` 字段；高风险人工闸门必须通过 `hitl=true`、排除标签、暂停策略或人工批准执行。 |

安装模板保持保守默认：`mode = "observe"`、`auto_merge = false`、`require_ci_green = true`，分诊采用显式 `opt_in` 标签与 `OWNER`/`MEMBER` 作者白名单，且不调用模型。维护者必须先审阅 `--check` 与 `plan --dry-run`、配置模型密钥和 guardrails，再显式调整 `mode` 与 `auto_merge`，才会进入受控无人值守交付。
