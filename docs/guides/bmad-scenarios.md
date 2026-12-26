# BMAD 场景使用指南

本指南把 BMAD 官方场景映射为 `L0`–`L4` 五级，并给出每一级的最小够用路径。开工前先按本指南定级，再选择对应的技能、评审深度和跟踪方式；只增加当前任务真正需要的流程。风险上升、需求不清或跨团队决策出现时，再升级到更完整的路径。

BMAD v7 通过 skill 名称调用能力。不同宿主可以使用 `/skill`、`$skill` 或在对话中直接写 skill 名称；下文统一使用 skill 名称，避免绑定单一宿主语法。需要确认下一步时可以问 `bmad`（The BMad Agent）“what's next?”。

### 版本与执行入口

本指南的 L0–L4 策略口径以 BMAD v7.3+ 的 `bmad-agent-dev`（`BUILD`/auto/`ORCHESTRATE`）与 `bmad-code-review`（`low|medium|high`，默认 `medium`）为准。本仓最低支持 BMAD v7.2.1，且 `bmad-gh-story-build` 与 `bmad-gh-autopilot` 当前调用 `bmad-build`：

- BMAD v7.2.1 的 `bmad-agent-dev` 通过 `bmad-build`/`bmad-build-auto` 兼容路径执行，没有 v7.3 的 `BUILD`/auto/`ORCHESTRATE` 工作流。
- `bmad-build`（包括 v7.3 中的兼容别名）只接受 `none|quick|thorough|auto`，不接收 `medium`/`high`；BMAD v7.2.1 的 `bmad-code-review` 只接受 `quick|thorough` 且默认 `thorough`，BMAD v7.3 才使用 `low|medium|high` 且默认 `medium`。
- 不要把 `medium`/`high` 传给 `bmad-build`。在当前 Story Build/Autopilot 的 `bmad-build` 路径上按风险选择 `quick` 或 `thorough`；字面 `review=medium` 是本仓对 BMAD v7.3+ `bmad-agent-dev`/`bmad-code-review` 的策略默认口径，需要时升级或切换到支持该级别的入口，或在 PR 上追加 Story Review。

## 快速判定

| 级别 | 判定信号 | 最小够用路径 | review 默认 | 工单 / Issue / PR 跟踪 |
|---|---|---|---|---|
| **L0** | 明确的低风险配置或文档小改；不改变运行时行为、接口契约、权限、调度或自动化策略 | 直接编辑并运行相关检查；不走 BMAD spec/build/review | 无 BMAD review；以相关检查与普通评审为准 | 不建 ticket/issue；按仓库常规分支、提交和可选 PR 处理 |
| **L1** | 单个清晰、自包含的小改动；一个会话或分支即可完成，不需要独立 backlog 跟踪 | 直接使用 `bmad-agent-dev` 的 `BUILD` | `review=medium` | 不建 ticket/issue；本地分支与提交，必要时开 PR |
| **L2** | 一个独立的 story 或 bug 需要 backlog、GitHub Issue、独立 worktree/PR、并行领取或状态同步 | Sofia 创建 standalone backlog ticket 并发布 GitHub Issue；使用 `bmad-gh-story-build`、按需 `bmad-gh-story-review`、`bmad-gh-story-sync` | `review=medium` | `_bmad-output/backlog/` 工单 ↔ GitHub Issue ↔ PR ↔ Story Sync |
| **L3** | 多个 story、Epic、Initiative 或 Program；存在共享需求、UX、架构或依赖顺序 | Sofia 规划与拆分；`bmad-gh-story-init` 发布；逐 story 构建；完成后 `bmad-retrospective` 并由 Sofia 关闭容器 | `review=medium` 或 `high`，按风险与共享契约决定 | Initiative 对应 milestone；Epic 为父 issue；story/bug/spike 为子 issue；每个 story 一个 PR |
| **L4** | 需要无人值守、批量或按队列持续执行 | 先满足 L2/L3 就绪前提，再使用 `bmad-agent-dev` auto、`ORCHESTRATE`、`bmad-loop` 或 `bmad-gh-autopilot` | 未覆盖时沿用 `review=medium`；高风险与自动合并路径应通过对应 skill 的 `workflow.review` 覆盖或调用参数设为 `high`（`gh-autopilot.toml` 不设置 review depth） | 同 L2/L3，并增加租约、状态评论、命令授权与策略审计 |

表中的 `review=medium`/`medium|high` 表示团队策略默认口径；执行器不支持时按“版本与执行入口”映射到 `quick`/`thorough`。

### 判定顺序

1. 若只改文档或配置，且不会改变行为、契约、权限、安全边界、调度、自动合并或发布流程，定级为 **L0**。
2. 若有一个清晰、自包含的行为改动，不需要独立 Issue/PR 跟踪或并行领取，定级为 **L1**。
3. 若需要独立 backlog 工单、GitHub Issue、专用分支/worktree、PR 关联和合并后状态回写，定级为 **L2**。
4. 若范围包含多个 story/epic、相互依赖、共同需求、UX/架构决策、评审闭环或容器级完成判定，定级为 **L3**。
5. 若要把已就绪的 L2/L3 工作交给无人值守执行或 GitHub issue 队列，定级为 **L4**。L4 是执行方式，不是跳过规划与细化的理由。

任何级别只要出现需求冲突、缺失验收条件、高风险领域、权限/安全变化或无法回滚的外部副作用，就暂停并先澄清，必要时升级级别或提高评审深度。反之，若跟踪与并行并非真实需要，应降回更小的路径。

## L0 · 配置与文档小改

适用于显而易见的低风险编辑：拼写与措辞修正、文档链接、无行为变化的说明更新、注释或格式调整，以及不改变运行效果的配置整理。

- **不走 BMAD**：不运行 BMAD spec、`bmad-agent-dev` build 或 BMAD review 流程，也不创建 ticket/issue。
- **直接修改**：阅读受影响的文档或配置，按仓库规则直接编辑，并运行相关检查，例如链接/格式检查、`npm run check`、相关单测、`uv run _bmad/scripts/resolve_config.py --project-root . --check` 或对应配置解析检查。
- **保持边界**：不修改 setup 管理的 `_bmad/config.toml`；团队定制写入 `_bmad/custom/`，个人定制使用 `.user.toml`。
- **升级信号**：一旦修改会改变运行时行为、接口契约、权限、调度、模型选择、密钥处理、路径 guardrails、自动合并或部署发布，就不再是 L0；按影响面升级到 L1/L2/L3，并在治理或自动化策略变更时使用 `review=high`（不支持该级别的 `bmad-build` 路径选用 `thorough`）。

## L1 · 单次小改

适用于一个明确、自包含且能在一个会话内验证的行为改动，例如修一个边界条件、补一个小测试、调整一个局部交互或完成一个小 bug fix。

- **入口**：直接调用 `bmad-agent-dev`，走 `BUILD`（BMAD v7.3+；v7.2.1 通过 `bmad-build` 兼容路径）。它会读取相关代码与仓库约定，必要时先写 quick spec，再实现、验证、评审并本地提交。
- **默认 `review=medium`**：在 BMAD v7.3+ 上由独立的两遍评审按风险与子系统缩放，检查改动、直接依赖、测试缺口与契约一致性。高风险、安全、迁移、权限或跨区域改动在支持该级别的入口上可显式提高到 `review=high`；`bmad-build` 路径改用 `thorough`。
- **跟踪方式**：不创建 ticket 或 GitHub Issue。使用普通开发分支和本地提交；仓库或用户需要时再开 PR。
- **常用命令/技能**：`bmad-agent-dev`、`bmad-code-review`（需要额外独立评审时）、`bmad-walkthrough`（需要人机逐步走查时）。
- **退出条件**：相关测试、检查和仓库评审规则通过；若改动牵涉多个独立交付物、需要 backlog 跟踪或合并后自动同步状态，升级到 L2/L3。

## L2 · 独立 ticket 闭环

适用于一个需要被明确跟踪的 story 或 bug。它仍是一个独立交付物，但需要 GitHub Issue、专用 worktree/PR、可领取状态以及合并后的工单回写。

1. **Sofia 建 standalone backlog ticket**：调用 `bmad-agent-po`，在 `_bmad-output/backlog/` 创建 `story-<slug>.md` 或 `bug-<slug>.md`，写清验收条件、风险、依赖与 `refined: true`。standalone ticket 不虚构 Epic 父项。
2. **由 Sofia 初始化 store 并发布 GitHub Issue**：通过 Sofia（`bmad-agent-po`）配置 GitHub Issues store 并发布该 backlog ticket；store 尚未配置时让 Sofia 执行 GitHub Issues store setup，再发布此 ticket。`bmad-gh-story-init` 面向 active initiative 工单树，不是纯 backlog 的初始化/发布路径。Issue 带类型标签（如 `story`/`bug`）和 `backlog` 状态，工单写回 `tracker_id` 与 `remote`。
3. **构建与 PR**：运行 `bmad-gh-story-build`，可以指定 backlog 文件名/工单或选择下一个就绪项。它同步状态、领取 Issue、创建或复用 `story/<ticket_key>` worktree，调用 `bmad-build`（BMAD v7.3 中为兼容别名；新入口为 `bmad-agent-dev`）完成实现与内置评审，再自动调用 `bmad-gh-story-open-pr` 推送分支、创建 PR、写入 `Closes #N` 并把 Issue 移到 `review`。
4. **按需追加评审**：在 PR 上需要第二轮意见时，在 story worktree 中运行 `bmad-gh-story-review`。它调用 `bmad-code-review`，提交并推送确认的修复；合并仍由人工完成。
5. **合并后同步**：PR 合并并关闭 Issue 后，运行本地 `bmad-gh-story-sync`，它把工单标为 `done`，并清理本机已合并 PR 对应的 worktree 与分支。若已安装 Story Sync CI，它只把 completed 关闭镜像到工单文件并提交，不清理开发机 worktree；需要本地清理时在主检出再运行 `bmad-gh-story-sync`。

- **review 默认与兼容性**：策略口径为 `review=medium`（BMAD v7.3+ `bmad-agent-dev`/`bmad-code-review`）；当前 Story Build 调用的 `bmad-build` 实际使用 `quick`/`thorough`/`auto`。若 ticket 的 `risk` 为 `high`、修改共享契约或触及仓库评审指南中的高风险领域，在 v7.3+ 入口使用 `review=high`，在 `bmad-build` 路径使用 `thorough`。
- **active container 前提**：当前 bmad-gh 通过 `tickets.py` 的 active container 上下文定位 backlog 工单，请将 `core.active_initiative` 指向已有容器，或让输出目录只有一个顶层容器供自动推断；纯 backlog-only 项目应先建立并指定容器。
- **跟踪方式**：`_bmad-output/backlog/<ticket>.md` 是本地事实源；GitHub Issue 是协作镜像；PR 通过 `Closes #N` 绑定；`bmad-gh-story-sync` 把完成状态镜像回本地。
- **升级信号**：一个 ticket 需要拆成多个可独立交付的 story、出现 Epic/Initiative 级共享决策，或需要多个依赖顺序时，升级到 L3。

## L3 · Epic / Initiative

适用于一个完整能力或一组相关能力：多个 story 共享需求、依赖、UX、架构或验收标准，需要 Epic/Initiative 级规划与完成判断。

1. **规划**：调用 `bmad-agent-po`（Sofia）创建 `epic-<slug>/` 或 `initiative-<slug>/`，维护 requirements、invariants、`tickets.toml`、依赖、顺序、风险与 `hitl`。需要产品、UX 或架构输入时，分别先调用 John（`bmad-agent-pm`）、Sally（`bmad-agent-ux-designer`）或 Winston（`bmad-agent-architect`），再交回 Sofia 切片。
2. **发布**：运行 `bmad-gh-story-init`。Initiative 发布为 milestone，Epic 发布为父 issue，story/bug/spike 发布为子 issue，并建立 blocked-by 关系与状态标签。
3. **逐 story 构建**：对每个就绪 story 运行 `bmad-gh-story-build`；它领取 Issue、创建 `story/<ticket_key>` worktree、调用 `bmad-build`（BMAD v7.3 中为兼容别名；新入口为 `bmad-agent-dev`），并打开关联 Issue 的 PR。需要第二轮意见时叠加 `bmad-gh-story-review`。
4. **合并与同步**：每个 PR 合并后由本地 `bmad-gh-story-sync` 回写 `done` 并清理已合并 PR 的 worktree/分支；Story Sync CI 只回写工单状态，不做开发机清理。同步报告会指出已完成的 Epic。
5. **回顾与关闭**：Epic 的所有叶子工单完成后，运行 `bmad-retrospective` 产出回顾与 verdict，再由 Sofia 执行完成检查并关闭 Epic；所有 Epic 完成后由 Sofia 关闭 Initiative。

- **review 默认**：普通 story 的策略默认是 `review=medium`（BMAD v7.3+ 口径），`bmad-build` 路径使用 `quick`/`thorough`；涉及共享 API/数据契约、迁移、安全、权限、并发、Autopilot 控制面、跨区域变更或高业务风险时，在 v7.3+ 入口使用 `review=high`，在 `bmad-build` 路径使用 `thorough`。
- **跟踪方式**：Initiative=Milestone，Epic=父 Issue，Story/Spike/Bug=子 Issue，依赖=blocked-by，PR 通过 `Closes #N` 关闭对应 Issue；本地 `_bmad-output/initiative-*` 是事实源，GitHub Issues 是协作镜像。
- **常用校验**：`uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `... trace`，确认依赖、覆盖关系、上下文路径和容器状态。

## L4 · 无人值守与 Autopilot

适用于已经稳定细化的 L2/L3 工作，需要后台执行、批量推进或根据 GitHub issue 队列自动消费。L4 仍遵循 L2/L3 的工单、Issue、PR 和同步模型，只增加执行器、策略与安全边界。

### 可选执行方式

| 方式 | 适用场景 | 入口与关键约束 |
|---|---|---|
| `bmad-agent-dev` auto（BMAD v7.3+） | 单个清晰 story 或明确限定的改动无人值守执行 | 使用 `workflow.interactive=false`；遇缺失信息、`hitl` 或规格冲突应停下并返回 blocked |
| `bmad-agent-dev` `ORCHESTRATE`（BMAD v7.3+） | 多 story 序列或 Epic，需要保持父会话上下文精简 | 父会话只编排，按依赖前沿委派 fresh workers；深度限制为 1；`hitl` ticket 不授予写权限，直接阻塞；逐项构建后在父层完成集成验证与评审 |
| `bmad-loop` | 需要外部确定性循环驱动 dev → review → verify → commit | 通过 `bmad-loop-setup` 初始化 `.bmad-loop/policy.toml`、hooks 与技能；BMAD v7 工单树模式设置 `[stories] source = "tickets"`；先运行 `bmad-loop validate` 与 `bmad-loop run --dry-run`，再运行 `bmad-loop run`；无人值守写入建议启用 worktree isolation |
| `bmad-gh-autopilot` | 从 GitHub Issue 队列受控消费 story，自动领取、构建、评审、开 PR，并按策略合并/同步 | 由 `bmad-gh-story-setup-autopilot` 安装；一仓一策位于 `_bmad/custom/gh-autopilot.toml`；先用 `--check` 与 `plan --dry-run` 验证；`observe` 只计划不改 Issue，`assist` 仅消费授权批准项，`auto` 在策略窗口与 guardrails 内消费 |

### 进入 L4 前的就绪前提

- **`refined=true`**：ticket 已有完整验收条件，没有阻塞性的 `Unknown:` 或未决开放问题；`tickets.py next --synced` 能把它识别为可开始项。
- **`hitl` 前提**：默认必须 `hitl=false`。需要人工操作、人工审批或人工外部动作的步骤必须标为 `hitl`；`bmad-agent-dev` auto/`ORCHESTRATE` 不得代替人工推进这类 ticket，Autopilot 仅在授权 `/bmad run` 明确批准后可按策略处理 `hitl` issue。
- **依赖已满足**：`after`、blocked-by、前序 PR 状态和工单状态清晰；同一并行批次不编辑相同文件，也不发明冲突接口。
- **已跟踪且可消费**：ticket 已发布并带 `tracker_id`；Issue 类型、状态、assignee 与 intake 标签符合策略；没有 `autopilot:paused`、`autopilot:failed` 等排除标签。
- **策略与 guardrails 已审阅**：`_bmad/custom/gh-autopilot.toml` 的 `mode`、时间窗、并发与每日上限、租约/执行超时、模型 profile、`allowed_paths`/`forbid_paths`、`max_changed_files` 和 `auto_merge` 已确认。自动合并还须满足 CI 绿灯、同仓库/可信作者、非 draft、无冲突、路径 guardrails 通过，并在合并前重新确认 head commit 未变化。
- **环境安全与预检**：模型密钥只注入 consume；Issue 正文按不可信数据处理。只有 `plan --dry-run` 保证不修改 GitHub Issue、不写工单、不调用模型；普通 `plan` 在 `assist`/`auto` 下会执行受控同步与状态写入，在 `observe` 下也可能同步工单但不写 Issue、不消费。按所选 L4 执行器运行对应预检：使用 `bmad-loop` 时先确认 `bmad-loop validate` 与 `bmad-loop run --dry-run`，使用 Autopilot 时先确认 `--check` 与 `plan --dry-run`。

### review 与跟踪

- 未显式覆盖时，BMAD v7.3+ 的 `bmad-agent-dev`/`bmad-code-review` 仍使用 `review=medium`；高风险、控制面、安全、迁移或自动合并路径应在这些入口上通过 `bmad-customize` 覆盖 `workflow.review` 或使用显式参数设为 `review=high`。当前 Story Build/Autopilot 的 `bmad-build` 路径不接收 `medium`/`high`，按风险选用 `quick`/`thorough`。Autopilot 的 review 阶段使用策略中的 `review_model`，但 `gh-autopilot.toml` 不设置 review depth。
- 跟踪链与 L2/L3 相同：本地工单是事实源，GitHub Issue 是镜像，PR 通过 `Closes #N` 关闭 Issue，合并后由 Story Sync 回写 `done`。
- Autopilot 额外通过租约、状态评论、`policy_hash` 与命令审计记录运行；维护者可使用 `/bmad status`、`/bmad run`、`/bmad pause`、`/bmad resume`、`/bmad retry`、`/bmad drop`、`/bmad accept`、`/bmad model <profile>`，具体权限与行为见本地 Autopilot 参考。

## BMAD 官方场景与最小路径

BMAD 官方材料把常见入口分为以下场景。选择最小够用路径，再按需要增加澄清、规划或治理技能。

| 官方场景 | 最小起点 | 本仓分级与路径 |
|---|---|---|
| 明显的低风险编辑（拼写、标签、格式） | 直接让编码工具修改 | **L0**；不走 BMAD spec/build/review |
| 一个清晰、自包含的改动或小应用 | `bmad-agent-dev` | **L1** 起步；应用发展为多 story 能力时升级到 L3 |
| 清晰但包含多个关联部分、尚无计划的想法 | Sofia（`bmad-agent-po`） | **L3**；Sofia 先写 Initiative/Epic 并切片 |
| 对话或 brainstorm 中形成的决定 | `bmad-distill` → Sofia | **L3**；先沉淀决策与动作项，再由 Sofia 写成工单 |
| 已验证想法的快速原型 | 直接原型 + John/Sally/Winston（按需）→ Sofia | 先明确保留、重写或放弃原型，再进入 **L2/L3** |
| 多人必须先达成一致的功能 | John（PRD）→ Sally（UX）/Winston（架构，按需）→ Sofia | **L3**；共享文档进入 companion，再逐 story 构建 |
| 多个相关 Initiative 或跨团队 Program | Sofia | **L3**；用 Program/Initiative 组织，故事就绪后可选择 **L4** 执行 |
| 能运行但没有书面决策的现有代码库 | `bmad-project-context` / `bmad-walkthrough` / `bmad-deep-recon` | 先补上下文与事实；小改走 **L1**，多 story 规划走 **L3** |
| 原始笔记、模糊想法或是否值得做的疑问 | `bmad-distill`、Mary/John/Sally/Winston 等澄清入口 | 先澄清目标与非目标，再进入 **L0–L3** 中最小可用路径 |
| 已有 Initiative，需要知道下一步 | 问 Sofia “what's next?” 或 `tickets.py next` | 按就绪 story 进入 **L2/L3**，满足前提后可进入 **L4** |
| Epic 已完成或飞行中需求变化 | `bmad-retrospective` + Sofia replan | **L3**；回顾 verdict、更新剩余 story 或经 owning agent 修订上游文档 |
| 团队有统一规则、模板或自定义能力 | `bmad-customize` / `bmad-project-context` / `bmad-retrospective` / `bmad-toolsmith` | 按变更影响走 **L0–L3**；治理与规则文件变更提高评审深度 |

## 现有代码库

- **`bmad-project-context`**：建立、接管、刷新或审计精简的 `AGENTS.md`（约 60–120 行），只保留始终生效的验证命令、约束与一跳指针，把长篇标准留在仓库文档中。适用于不熟悉代码库、代理反复出错或规则文件需要重写时。
- **`bmad-walkthrough`**：面向人的逐步走查，一次讲解一个 block，适合不熟悉的文件/目录、提交或 PR；它帮助人做判断和评审，不替代自动缺陷搜索。
- **`bmad-deep-recon`**：针对有边界的事实问题，从代码、Git 历史、文档、数据或公开来源收集证据，输出带引用的报告和 claims ledger；它不下架构结论，结论仍由人或对应 agent 决定。
- 典型顺序：先用 `bmad-project-context` 固定验证命令和边界；未知机制用 `bmad-walkthrough` 或 `bmad-deep-recon`；小的验证性改动直接走 **L1**；形成多个 story 时把报告链接到 Sofia 的 Initiative/Epic `context:` 或 `sources:`，进入 **L3**。

## 澄清、对话与原型

- **`bmad-distill`**：把完整会议纪要、对话记录、线程或长报告整理成带来源引用的笔记；需要决策与行动项时选择 coordination 目的，需要提炼要点时选择 understanding 目的。它适合作为 Sofia/John 的上游输入，而不是替人做决定。
- **Sofia（`bmad-agent-po`）**：把清晰输入变成 Program、Initiative、Epic 或 standalone backlog ticket，维护 requirements、依赖、风险、`hitl` 与拆分顺序。开放产品问题应留给 John/Sally，不以实现假设填补。
- **John（`bmad-agent-pm`）**：处理产品需求、PRD、pitch、原型计划和发布计划；多人协作的功能通常先用 John 对齐 PRD，再交 Sofia 切片。
- **Sally（`bmad-agent-ux-designer`）**：处理用户目标与触发地图、品牌、`DESIGN.md`/`EXPERIENCE.md`、视觉方向、页面/流程、外部设计交接与 UI 审计；用户界面工作在真实风险下应先获得 UX 输入。
- **Winston（`bmad-agent-architect`）**：处理架构脊柱、跨 Epic 技术决策、API/数据契约、ADR、迁移、安全与 agent readiness 评估；需要共享架构约束时先让 Winston 定契约，再由 Sofia 拆分。
- **原型路径**：一次性验证可让编码工具直接做 throwaway prototype；需要结构化记录时可用 John 的原型计划或 Sally/Winston 的专门产物。原型结束后明确选择保留代码并纳入正常规划、丢弃代码但保留经验，或放弃想法；不要默认把原型升级为生产代码。

## 独立 PR 与代码评审

- **`bmad-code-review`**：评审未提交改动、分支、PR、文件、result 或现有代码，默认 `medium`，可显式选择 `low`、`medium` 或 `high`；它验证真实代码与测试，区分可直接修复的问题与需要决策的问题，可按 `fixes=apply|handoff` 决定修复还是只交付报告。适合独立 PR 审查、合并前复核和缺陷审计。
- **`bmad-walkthrough`**：适合需要人主导的变更走查，按 Intent、Broad strokes、Slices、Periphery 等 block 逐步确认；人对每个 block 明确接受后才算完成。
- **`bmad-review` 与 lenses**：用于 diff、PR、ticket、计划或文档的多角度评审。默认 lens 包括 `adversarial`、`edge-case-hunter`、`verification-gap`（代码）以及 `structure`、`prose`（文档）；lens 集合可通过 `customize.toml` 定制。它适合规格/文档评审、对抗式检查和跨 lens 结构化意见，不替代 `bmad-agent-dev` 内置评审或 `bmad-code-review` 的代码缺陷验证。
- **如何选**：开发中的内置评审沿用 L1–L4 默认值；开放 PR 需要额外一轮时用 `bmad-gh-story-review` 或直接调用 `bmad-code-review`；需要人机共读时用 `bmad-walkthrough`；需要多 lens 审视文档或产物时用 `bmad-review`。

## 团队治理与定制

- **`bmad-customize`**：统一管理 `_bmad/custom/` 下的 per-skill 覆盖、跨 skill `rules.toml`、中央 `config.toml` 覆盖、模板与模块设置。它先发现可定制项、展示完整 TOML 差异并等待确认，再写入并用 resolver 校验；不要直接编辑安装目录中的 skill，也不要手工编辑 setup 管理的 `_bmad/config.toml`。
- **`bmad-retrospective`**：从一次会话、分支、story、Epic 或项目中提炼真实摩擦，提出自动检查、测试、评审指南、`CONTRIBUTING.md`、`AGENTS.md` 或规则更新；Epic 收尾时生成 verdict，不直接改工单状态。
- **`bmad-toolsmith` 与 `bmad-eval`**：用于创建、修改、评审、打包自定义 skill、agent、模板或 BMOD 模块，并用 `bmad-eval` 测量质量与触发准确性。调整现有安装的配置或规则应先用 `bmad-customize`；只有需要新能力或改 skill 行为时才用 Toolsmith。
- **团队规则与个人规则**：团队共享改动提交到 `_bmad/custom/rules.toml`、`_bmad/custom/<skill>.toml` 或 `_bmad/custom/config.toml`；个人偏好放在被忽略的 `rules.user.toml`、`<skill>.user.toml` 与 `config.user.toml`。
- **评审深度**：只改说明文字时可走 L0；修改团队规则、`AGENTS.md`、权限、自动化策略、PR 生命周期或共享契约会影响所有后续运行，应按 L1/L2/L3 执行并在治理风险下使用 `review=high`。

## 配置文件分层

BMAD 的配置由“只读基线 + 团队层 + 个人层”合并。不要修改安装目录中的默认文件来承载项目定制。

| 层 | 路径 | 作用 |
|---|---|---|
| 出厂基线 | `<skill-dir>/customize.toml` | 安装 skill 自带的 schema 与默认值；升级时会被覆盖，只读使用 |
| 跨 skill 团队规则 | `_bmad/custom/rules.toml` | 用 `match`、`surface` 和 `persistent_facts` 等把同一规则应用到多个 skill |
| 单 skill 团队覆盖 | `_bmad/custom/<skill>.toml` | 只覆盖一个 agent/workflow 的配置项 |
| 中央与模块团队覆盖 | `_bmad/custom/config.toml` | 覆盖 `[core]` 与 `[modules.<code>]` 设置 |
| 仓库团队配置 | `_bmad/custom/ticketing-store-config.toml`、`_bmad/custom/gh-autopilot.toml` | Sofia GitHub Issues store 与 bmad-gh 一仓一策 |
| setup 默认配置 | `_bmad/config.toml` | 由 `bmad` setup 创建和升级；不要手工编辑 |
| 跨 skill 个人规则 | `_bmad/custom/rules.user.toml` | 个人规则，默认 gitignored |
| 单 skill 个人覆盖 | `_bmad/custom/<skill>.user.toml` | 个人偏好，默认 gitignored |
| 中央个人覆盖 | `_bmad/custom/config.user.toml` | 个人 `[core]` 与 `[modules.<code>]` 覆盖，默认 gitignored |
| 渲染缓存 | `_bmad/render/` | `render_skill.py` 的本地输出，不提交 |

### 合并与优先级

- 单个 `_bmad` root 内的 per-skill 自定义从低到高：`customize.toml` < `rules.toml` < `<skill>.toml` < `rules.user.toml` < `<skill>.user.toml`。
- 同时存在外部 workspace 与当前仓库两个 `_bmad` root 时，所有团队层先按 root 顺序合并，再按 root 顺序合并所有个人层：shipped < 外层 `rules.toml` < 外层 `<skill>.toml` < 内层 `rules.toml` < 内层 `<skill>.toml` < 外层 `rules.user.toml` < 外层 `<skill>.user.toml` < 内层 `rules.user.toml` < 内层 `<skill>.user.toml`。因此内层仓库的 `rules.toml` 覆盖外层 workspace 的 `<skill>.toml`，而外层个人层仍覆盖内层团队层。
- 标量由高优先级覆盖；表按 key 递归合并；带 `code`/`id` 的数组表按 key 替换或追加；`persistent_facts`、`activation_steps_*`、`principles` 等数组按优先级追加。
- 单个 `_bmad` root 内的中央配置从低到高：模块 `[bmod.config_defaults]` < `_bmad/config.toml` < `_bmad/custom/config.toml` < `_bmad/custom/config.user.toml`；多 root 时同样先按 root 顺序合并基础/团队配置，再按 root 顺序合并个人配置。
- 跨 skill 规则只能使用目标 skill 实际暴露的字段；`--check` 会报告不匹配或类型不兼容的键。
- 本仓 `_bmad/custom/rules.toml` 的团队级 `persistent_facts` 已声明简体中文规则、L0 配置与文档小改不走 BMAD、L1 默认 `review=medium` 以及本指南的 L0–L4 分级依据。

### 校验命令

```bash
uv run _bmad/scripts/resolve_config.py --project-root . --check
uv run _bmad/scripts/resolve_customization.py --skill <skill-dir> --project-root . --check
uv run _bmad/scripts/resolve_customization.py --skill <skill-dir> --project-root . --key agent --key workflow
```

## 来源与参考

官方资料：

- [How BMad Works](https://docs.bmad-method.org/start/how-bmad-works/)：四项活动、角色分工、官方场景入口与工单模型。
- [Build and Verify](https://docs.bmad-method.org/build/build-and-verify/)：直接构建、独立评审、走查与无人值守入口。
- [Autonomous Development Loops](https://docs.bmad-method.org/build/autonomous-development-loops/) 与 [Autonomous Loop Orchestrator Contract](https://docs.bmad-method.org/reference/autonomous-loop-contract/)：`bmad-agent-dev` auto/`ORCHESTRATE` 与外部 loop 的契约、`hitl`/`refined` 前提。
- [Change an Existing Codebase](https://docs.bmad-method.org/scenarios/change-an-existing-codebase/) 与 [Set and Maintain Project Context](https://docs.bmad-method.org/existing-codebases/set-and-maintain-project-context/)：现有代码库、`AGENTS.md` 与代码走查。
- [Clarify the Idea](https://docs.bmad-method.org/clarify/clarify-the-idea/)：`bmad-distill`、分析、研究、原型与产品/UX/架构入口。
- [Review a Change](https://docs.bmad-method.org/build/review-a-change/) 与 [Walk Through a Change](https://docs.bmad-method.org/build/walk-through-a-change/)：独立代码评审与人机走查。
- [Learn and Adjust](https://docs.bmad-method.org/learn/learn-and-adjust/)：回顾、Epic 关闭、飞行中变更与团队规则改进。
- [Customize BMad](https://docs.bmad-method.org/customize/customize-bmad/) 与 [Adopt BMad Across a Team](https://docs.bmad-method.org/customize/adopt-bmad-across-a-team/)：配置分层、跨 skill 规则与团队落地。
- [Toolsmith](https://docs.bmad-method.org/toolsmith/toolsmith/)：自定义 skill、agent、模板与模块。
- [BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD) 与 [bmad-loop](https://github.com/bmad-code-org/bmad-loop)：官方仓库与外部无人值守编排器。

本仓资料：

- [文档索引](../README.md)
- [仓库代理指南](../../AGENTS.md)
- [贡献指南](../../CONTRIBUTING.md)
- [本地工单树与 GitHub Issues](ticket-tree.md)
- [BMAD Autopilot 参考](../reference/autopilot.md)
- [配置参考](../reference/configuration.md)
- [评审指南](../development/review.md)
