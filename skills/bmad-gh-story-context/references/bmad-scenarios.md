# BMAD 场景规范

本规范随 `bmad-gh` 分发，供使用仓库在开工前判断 BMAD 工作场景、选择最小够用路径并确定评审与跟踪方式。按场景内容选择路径；只增加当前任务真正需要的流程。需求冲突、验收条件缺失、高风险领域、权限/安全变化或不可回滚的外部副作用出现时，先暂停澄清，再按影响面调整路径与评审范围。

BMAD v7 通过 skill 名称调用能力；不同宿主可使用 `/skill`、`$skill` 或在对话中直接写 skill 名称。需要确认下一步时可以询问 `bmad`（The BMad Agent）“what's next?”。

## 版本与执行入口

- 本规范以 BMAD v7.3+ 的 `bmad-agent-dev`（`BUILD`/auto/`ORCHESTRATE`）与 `bmad-code-review`（`low|medium|high`，默认 `medium`）策略口径为准。
- 本仓库与 `bmad-gh` 最低支持 BMAD v7.2.1。BMAD v7.2.1 的 `bmad-agent-dev` 通过 `bmad-build`/`bmad-build-auto` 兼容路径执行，没有 v7.3 的 `BUILD`/auto/`ORCHESTRATE` 工作流。
- `bmad-gh-story-build` 与 `bmad-gh-autopilot` 当前调用 `bmad-build`；`bmad-build`（包括 v7.3 中的兼容别名）只接受 `none|quick|thorough|auto`，不要直接传 `medium`/`high`。
- BMAD v7.2.1 的 `bmad-code-review` 只接受 `quick|thorough` 且默认 `thorough`；BMAD v7.3+ 才使用 `low|medium|high` 且默认 `medium`。
- 本仓统一要求 `review=medium`（BMAD v7.3+），高风险、安全、迁移、权限、共享契约与治理改动也使用 `medium`，不再因风险升级到 `high`。BMAD v7.2.1 与当前 Story Build/Autopilot 的 `bmad-build` 兼容入口不支持 `medium`，完整评审使用合法兼容映射 `thorough`；v7.2.1 的 `bmad-code-review` 同样使用 `thorough`（默认值）。`bmad-gh-story-review` 调用 `bmad-code-review` 时按宿主版本遵循该映射，保持独立评审与固定 TEA gate。

## 固定 TEA 测试门禁

BMAD 可选模块 TEA（`bmad-tea@bmad` 4.10.3）在 bmad-gh 中是**固定工作流门禁**，不是按需建议。凡通过 Story Build、Story Open PR、Story Review、独立 ticket 或 Autopilot consume 实现并交付，都必须执行以下路径。只有不进入这些流程的纯配置/文档小改可直接编辑；由上述流程交付的文档型工单同样执行固定门禁或人工流程显式 waiver。

1. **实现前测试设计**：必须调用 `bmad-tea-test-design`（或当前 TEA 官方等价入口），基于 story/所属 epic 的验收条件、需求、约束、风险与测试范围产出或更新测试设计。产物写入 `_bmad/config.toml` 的 `[modules.tea]` 所配置的 `{test_artifacts}`（例如 `test-design/test-design-epic-{epic_num}.md` 或系统级官方产物），不得混入源码目录。
2. **实现与自动化**：按测试设计使用 `bmad-tea-automate` 的 red 模式在实现前生成验收测试，或用 expand 模式补齐覆盖，或执行等价的 TDD RED→GREEN。不得跳过、禁用或弱化断言。
3. **PR 前双重 gate**：打开或更新 PR 前必须运行 `bmad-tea-test-review` 检查测试质量并运行 `bmad-tea-trace` 确认 AC/REQ 覆盖；必须修复所有 CONFIRMED 缺口、重跑验证并重跑两个 gate，直到 test-review 的 Recommendation 为 `Approve` 或 `Approve with Comments`，且 trace 的 `gate-decision-*.json` 为 `PASS`（同时存在同一 run 的矩阵与 `e2e-trace-summary-*.json`）。
4. **证据**：在 story result/plan 与 PR 正文记录简洁的简体中文 `## TEA Gate` 结论与执行证据（测试设计、test-review、trace/gate-decision、修复与重跑结果、产物路径）；不得写入内部密钥。
5. **fail-closed 与 waiver**：TEA 未安装、未配置、执行失败、产物缺失或 gate 未满足时，不得静默跳过或把未运行当通过；必须 fail-closed/blocked 并记录具体原因。人工流程中只有维护者显式 waiver，并把原因、批准人、日期、范围与证据记录在 story result/plan 与 PR 正文后才可继续；Autopilot 无人值守路径始终 fail-closed，不自动接受 `WAIVED`。
6. **TEA 路由**：需要 NFR 证据、测试框架/CI 或行为评估的工作，分别按风险与测试设计调用 `bmad-tea-nfr`、`bmad-tea-framework` 或 `bmad-tea-evaluate`，不得用普通单元测试替代要求的门禁。
7. **消费仓库前提**：使用 bmad-gh 的仓库须安装 TEA 4.10.3 并配置 `[modules.tea].test_artifacts`。缺少 TEA 时 fail-closed/blocked；人工路径可由维护者显式 waiver 并记录，Autopilot 不接受 waiver。Autopilot workflow 固定安装 TEA 4.10.3，但不会替消费仓库伪造配置或跳过门禁。

## 场景判定

### 配置与文档小改

适用于拼写、措辞、文档链接、无行为变化的说明、注释、格式整理，以及不改变运行效果的配置整理；前提是不改变行为、接口契约、权限、调度、自动化策略、自动合并或发布流程。

- 不走 BMAD：不运行 BMAD spec、build 或 review 流程，也不创建 ticket/Issue。
- 直接阅读受影响的文档或配置，按仓库规则修改并运行相关检查，例如 `npm run check`、相关单测、`uv run _bmad/scripts/resolve_config.py --project-root . --check` 或对应配置解析检查。
- 不修改 setup 管理的 `_bmad/config.toml`；团队定制写入 `_bmad/custom/`，个人定制使用 `.user.toml`。
- 一旦改动涉及运行时行为、接口契约、权限、调度、模型选择、密钥处理、路径 guardrails、自动合并或发布流程，就改用单次小改或更完整的场景，并按该场景的统一 `review=medium` 要求覆盖治理或高风险领域。

### 单次小改

适用于一个清晰、自包含且能在一个会话内验证的行为改动，例如修一个边界条件、补一个小测试、调整局部交互或完成一个小 bug fix。

- 入口：直接使用 `bmad-agent-dev` 的 `BUILD`（BMAD v7.3+；v7.2.1 通过 `bmad-build` 兼容路径）。它读取相关代码与仓库约定，必要时先写 quick spec，再实现、验证、评审并本地提交。
- 统一使用 `review=medium`（BMAD v7.3+）：由独立的两遍评审按风险与子系统缩放，检查改动、直接依赖、测试缺口与契约一致性；高风险、安全、迁移、权限、跨区域、共享契约或治理改动不升级到 `high`。不支持 `medium` 的 `bmad-build`/v7.2.1 兼容路径使用 `thorough` 兼容映射。
- 不创建 ticket 或 GitHub Issue；使用普通开发分支和本地提交。仓库或用户需要时再开 PR。
- 常用补充入口：`bmad-code-review`（额外独立评审）、`bmad-walkthrough`（人机逐步走查）。
- 若改动牵涉多个独立交付物、需要 backlog 跟踪、专用 worktree/PR 或合并后自动同步状态，改用独立 ticket 闭环或 Epic/Initiative。

### 独立 ticket 闭环

适用于一个需要被明确跟踪的 story 或 bug：需要 GitHub Issue、专用 worktree/PR、可领取状态以及合并后的工单回写。

1. **Sofia 建 standalone backlog ticket**：调用 `bmad-agent-po`（Sofia），在 `_bmad-output/backlog/` 创建 `story-<slug>.md` 或 `bug-<slug>.md`，写清验收条件、风险、依赖与 `refined: true`。standalone ticket 不虚构 Epic 父项。
2. **发布 GitHub Issue**：由 Sofia（`bmad-agent-po`）配置 GitHub Issues store 并发布该 backlog ticket；store 尚未配置时先执行 GitHub Issues store setup。`bmad-gh-story-init` 面向 active initiative 工单树，不是纯 backlog 的初始化/发布路径。Issue 带类型标签（如 `story`/`bug`）和 `backlog` 状态，工单写回 `tracker_id` 与 `remote`。
3. **构建与 PR**：运行 `bmad-gh-story-build`，指定 backlog 文件名/工单或选择下一个就绪项。它同步状态、领取 Issue、创建或复用 `story/<ticket_key>` worktree，先完成固定 TEA 测试设计，再调用 `bmad-build`（BMAD v7.3 中为兼容别名；新入口为 `bmad-agent-dev`）完成实现与内置评审，并在 PR 前完成 `bmad-tea-test-review` 与 `bmad-tea-trace`、修复 CONFIRMED 缺口并记录结果；随后自动调用 `bmad-gh-story-open-pr` 推送分支、创建 PR、写入 `Closes #N`（跨仓为 `Closes owner/repo#N`）并把 Issue 移到 `review`。
4. **按需检查 CI 与追加评审**：需要当前 PR 的 CI 状态或失败摘要时运行 `bmad-gh-story-pr-check`；它复用 `bmad-gh-github-ops` 的共享模块，输出 `green|pending|failed|timeout|no-checks`，默认不长时间阻塞，`no-checks` 不得当绿灯。需要第二轮代码意见时再运行 `bmad-gh-story-review`。
5. **合并后同步**：PR 合并并关闭 Issue 后，运行本地 `bmad-gh-story-sync` 把工单标为 `done`，并清理本机已合并 PR 对应的 worktree 与分支。Story Sync CI 只回写 completed 关闭的工单状态并提交，不清理开发机 worktree；需要本地清理时在主检出再运行 `bmad-gh-story-sync`。

- **默认 review**：统一使用 `review=medium`（BMAD v7.3+ `bmad-agent-dev`/`bmad-code-review`）；当前 Story Build 调用的 `bmad-build` 只接受 `quick`/`thorough`/`auto`，完整评审使用 `thorough` 兼容映射。即使工单 `risk` 为 `high`、修改共享契约或触及高风险领域，也不升级到 `high`。
- **active container 前提**：当前 `bmad-gh` 通过 `tickets.py` 的 active container 上下文定位 backlog 工单。请把 `core.active_initiative` 指向已有容器，或让输出目录只有一个顶层容器供自动推断；纯 backlog-only 项目应先建立并指定容器。
- **跟踪链**：`_bmad-output/backlog/<ticket>.md` 是本地事实源；GitHub Issue 是协作镜像；PR 通过 `Closes #N`（跨仓为 `Closes owner/repo#N`）绑定；`bmad-gh-story-sync` 把完成状态镜像回本地。
- **正文与状态分离**：本地工单 refine 后用 `bmad-gh-story-sync-content` 将 title/body 安全同步到 Issue；它复用 `tickets.py body`，支持 dry-run/check，遇到远端编辑或本地/远端双改会停下报告冲突。Story Sync 永不改正文。

### Epic/Initiative

适用于一个完整能力或一组相关能力：多个 story 共享需求、依赖、UX、架构或验收标准，需要 Epic/Initiative 级规划与完成判断。

1. **规划**：调用 `bmad-agent-po`（Sofia）创建 `epic-<slug>/` 或 `initiative-<slug>/`，维护 requirements、invariants、`tickets.toml`、依赖、顺序、风险与 `hitl`。需要产品、UX 或架构输入时，分别先调用 John（`bmad-agent-pm`）、Sally（`bmad-agent-ux-designer`）或 Winston（`bmad-agent-architect`），再交回 Sofia 切片。
2. **发布**：运行 `bmad-gh-story-init`。Initiative 发布为 milestone，Epic 发布为父 issue，story/bug/spike 发布为子 issue，并建立 blocked-by 关系与状态标签。
3. **逐 story 构建**：对每个就绪 story 运行 `bmad-gh-story-build`；它领取 Issue、创建 `story/<ticket_key>` worktree，先按固定 TEA 门禁产出/更新测试设计，再用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN 配合 `bmad-build` 实现，PR 前运行 `bmad-tea-test-review` 与 `bmad-tea-trace` 并记录 `## TEA Gate`。需要第二轮意见时叠加 `bmad-gh-story-review`，其修复后必须重跑并刷新 TEA gate。
   - 外部编排器可显式传入 `ownership=bmad-gh|caller` 与 `stop_after=claim|worktree|build`；未传参数时保持完整默认流程。停止点输出结构化副作用、branch 与 head，不使用持久化 marker。
   - 需要底层 issue/PR 动作时统一调用 `bmad-gh-github-ops` 的 5 个 JSON 动作，不在调用方复制 `gh` 或 CI 评估逻辑。
4. **合并与同步**：Autopilot 自动合并的受信任 PR 会在同一 plan 显式关闭关联 issue 并回写 `done`；人工或外部合并后由本地 `bmad-gh-story-sync` 回写 `done` 并清理已合并 PR 的 worktree/分支；Story Sync CI 只回写工单状态，不清理开发机 worktree。同步报告会指出已完成的 Epic。
5. **回顾与关闭**：Epic 的所有叶子工单完成后，运行 `bmad-retrospective` 产出回顾与 verdict，再由 Sofia 执行完成检查并关闭 Epic；所有 Epic 完成后由 Sofia 关闭 Initiative。

- **默认 review**：所有 story 统一使用 `review=medium`（BMAD v7.3+），`bmad-build` 路径使用 `thorough` 兼容映射；共享 API/数据契约、迁移、安全、权限、并发、Autopilot 控制面、跨区域或高业务风险改动仍使用 `review=medium`，通过独立评审与覆盖范围处理风险，不升级到 `high`。
- **跟踪方式**：Initiative=Milestone，Epic=父 Issue，Story/Spike/Bug=子 Issue，依赖=blocked-by，PR 通过 `Closes #N`（跨仓为 `Closes owner/repo#N`）关闭对应 Issue；本地 `_bmad-output/initiative-*` 是事实源，GitHub Issues 是协作镜像。
- **常用校验**：`uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `... trace`，确认依赖、覆盖关系、上下文路径和容器状态。

### 受控无人值守与 Autopilot

适用于已经细化、依赖明确、需要后台执行或按 GitHub Issue 队列持续交付的工单。无人值守不跳过规划与细化。

- **执行入口**：`bmad-agent-dev` auto（BMAD v7.3+，正常停在 `built`，遇缺失信息、`hitl` 或规格冲突应停下）；`ORCHESTRATE`（多 story 或 Epic，由父会话委派 fresh workers，编排深度限制为 1，`hitl` 工单不授予写权限）；`bmad-loop`（外部确定性循环，先配置 policy/hooks，`[stories] source = "tickets"`，运行 validate 与 `run --dry-run`，无人写入建议启用 worktree isolation）；`bmad-gh-autopilot`（从 GitHub Issue 队列消费、评审、开 PR，并按策略 auto_merge、显式关闭关联 issue 与同运行回写 `done`）。
- **就绪前提**：`refined=true`，验收条件可验证且无阻塞开放问题，`after`/blocked-by 已满足，`tickets.py next --synced` 可识别为 `ready_to_start`；默认 `hitl=false`，`hitl=true` 工单需授权 `/bmad run` 或人工处理；无租约冲突、暂停/排除标签与未批准人工 assignee。
- **统一 Intake 策略**：一仓一策位于 v2 `_bmad/custom/gh-intake.toml`（旧 `gh-autopilot.toml` 只兼容加载）；Story Init 默认安装并启用该集成，先用 `--check --strict` 与 `plan --dry-run` 审阅。所有正式工单必须先有 live GitHub Issue，经统一 `admit/materialize` 建立本地工作副本；显式类型标签走快速路径，缺类型走统一模型 proposal，模型失败保持未接纳且不回退关键词规则。安装模板默认 `intake.mode = "auto"`、`consume.mode = "auto"`，但保持 `auto_merge = false` 与外部反馈关闭；显式开启 `auto_merge = true` 后才进入无人合并路径，显式 opt-out 使用 `enabled = false` 或模式 `off`。
- **无人交付与人工闸门**：受控路径为 issue → consume → TEA design/automate → review → TEA test-review/trace → PR → CI 绿灯 → auto_merge → 关闭关联 issue 并回写 `done`；`hitl=true`、高风险/安全/迁移/共享契约未获放行、未细化、guardrail 或 CI 失败无法恢复、冲突、head 变化后仍不能通过、超过重试、`mode="assist"`、事件派生的 paused/Failed、`needs-human` 或策略排除标签会阻断或转人工。引擎不写入任何 `autopilot:*` 标签；详细字段与引擎边界见 `bmad-gh-autopilot` skill 的发行参考。
- **Autopilot 的 TEA 固定路径**：implement prompt 必须在实现前执行 `bmad-tea-test-design`，并使用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN；review prompt 必须先完成 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审，再以 `headless: true`、明确 `review_files` 运行 `bmad-tea-test-review` 与 `bmad-tea-trace`、修复 CONFIRMED 并重跑。引擎在 Codex 前校验 TEA 4.10.3、`[modules.tea].test_artifacts` 的规范化工作树边界与四个必需 skill，并把 TEA 模块复制到隔离临时 `CODEX_HOME`；implement 后按内容哈希确认官方最终 `test-design/` 产物，再建立新的 review 基线；review 后校验两处一致的 Recommendation、同一 story/run 的矩阵、summary 与 `gate-decision-*.json`、`gate_status=PASS`、`collection_status=COLLECTED`、`source_sha=HEAD`、零 blockers 与产物密钥扫描。任一缺失、失败、目标不符或 symlink 逃逸都以 `tea_unavailable`/`tea_gate_failed` fail-closed，不自动 waiver，也不推送或打开 PR。

### 现有代码库

适用于能运行但缺少书面决策、验证命令或结构认知的代码库。

- 先用 `bmad-project-context` 固定项目根、验证命令、目录边界与团队标准；未知机制或难以理解的流程用 `bmad-walkthrough` 或 `bmad-deep-recon` 调查。
- 小的验证性改动在补齐必要上下文后按单次小改处理；形成多个 story 时，把报告链接到 Sofia 的 Initiative/Epic `context:` 或 `sources:`，再按 Epic/Initiative 规划。
- 调查结论应落到可复查的文档或工单上下文，避免只留在一次性对话中。

### 澄清、对话与原型

适用于原始笔记、模糊想法、是否值得做的疑问、对话或 brainstorm 中形成的决定，以及已验证想法的快速原型。

- 先用 `bmad-distill` 沉淀目标、非目标、决定与动作项；需要产品、UX、架构或工单判断时，分别引入 John（`bmad-agent-pm`）、Sally（`bmad-agent-ux-designer`）、Winston（`bmad-agent-architect`）或 Sofia（`bmad-agent-po`）。
- 已验证想法的原型先明确保留、重写、放弃还是产品化，再由 Sofia 写成 standalone ticket 或 Epic/Initiative 工单。
- 多人必须先达成一致的功能，由 John 先写 PRD，按需经过 Sally/Winston，再交 Sofia；共享文档进入 companion，再逐 story 构建。

### PR 与代码评审

- **内置评审**：开发过程中的内置评审统一使用 `review=medium`（BMAD v7.3+）；`bmad-build` 路径使用 `thorough` 合法兼容映射。高风险、安全、迁移、共享契约或治理改动同样不升级到 `high`。
- **固定 TEA gate**：PR 评审前必须已经完成 `bmad-tea-test-review` 与 `bmad-tea-trace`；追加 `bmad-code-review` 后修改代码/测试时，先修复 CONFIRMED 缺口并重跑到 `gate-decision` 为 `PASS`，再刷新 story result 与 PR 正文的 `## TEA Gate`。
- **开放 PR 额外评审**：需要第二轮意见时使用 `bmad-gh-story-review`，或直接调用 `bmad-code-review` 审 PR/分支；确认的问题应修复、验证并推送。追加评审使用 `review=medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容），高风险 PR 也不升级到 `high`，不能省略独立评审。
- **走查**：需要人机逐步理解代码或变更时使用 `bmad-walkthrough`。
- **多视角审视**：文档、规划产物或共享规范需要多个 lens 时使用 `bmad-review`，按任务选择 lenses。

### 团队治理与定制

- 统一规则、模板、配置或跨 skill 持久事实时使用 `bmad-customize`；修改团队规则、`AGENTS.md`、权限、自动化策略、PR 生命周期或共享契约会影响后续所有运行，按影响面选择场景并统一使用 `review=medium`（BMAD v7.2.1 兼容入口使用 `thorough`）。
- 飞行中需求变化、Epic 完成或规则改进使用 `bmad-retrospective`，由 Sofia replan 或 owning agent 修订上游文档。
- 创建或维护自定义 skill、agent、模板或模块时使用 `bmad-toolsmith`。
- 团队持久事实可参考同目录的[团队场景规则模板](rules-template.toml)，按目标仓库实际暴露 `persistent_facts` 的 skill 合并到 `_bmad/custom/rules.toml`。

## Review 默认

- BMAD v7.3+ 的 `bmad-agent-dev` 与 `bmad-code-review` 统一使用 `review=medium`；单次小改、独立 ticket、Epic/Initiative、PR 与治理改动均遵循该等级，高风险、安全、迁移、共享契约或治理要求不升级到 `high`。
- 评审保持独立性：`bmad-code-review` 继续执行其独立评审流程；Autopilot review 阶段继续使用独立多代理评审，两个 Codex 阶段都不得关闭 subagent 或多代理能力，宿主不提供 subagent 工具时按 BMAD fallback 记录覆盖缺口。
- BMAD v7.2.1 与当前 Story Build/Autopilot 的 `bmad-build` 路径只接受 `none|quick|thorough|auto`；不要向 `bmad-build` 传 `medium`/`high`。需要等价完整评审时使用 `thorough` 兼容映射；BMAD v7.2.1 的 `bmad-code-review` 只接受 `quick|thorough`（默认 `thorough`），同样使用 `thorough` 映射。
- `bmad-gh-story-review` 调用 `bmad-code-review` 时遵循 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）映射，不因高风险升级到 `high`；修改代码/测试后仍须重跑固定 TEA gate。
- `gh-intake.toml` 不设置 review depth。Autopilot 的 implement 阶段只计划、实现、验证并跳过 `bmad-build` 的完整评审；专门的 review 阶段使用 `bmad-code-review` 的 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）执行一次独立多代理评审，策略通过 `models.roles`/`models.profiles` 选择模型 profile；本仓与模板默认 implement/review 均使用 `deepseek-flash`。两阶段都不得关闭 Codex subagent 或多代理能力。
- TEA 门禁是独立于 review depth 的固定门槛：无论 review 深度如何，都不得跳过 `bmad-tea-test-design`、`bmad-tea-automate`/TDD、`bmad-tea-test-review` 与 `bmad-tea-trace`；gate 未通过时使用 fail-closed/blocked，而不是用更高 review depth 替代。
- `bmad-agent-dev auto` 正常停在 `built`；端到端无人交付由 Autopilot 的 `auto_merge`、同运行关闭关联 issue 与 `done` 回写完成，人工或外部关闭仍由 Story Sync 同步，自主执行前提与人工闸门遵循其发行参考。

## 工单、Issue 与 PR 跟踪

- 本地 `_bmad-output/initiative-*` 或 `_bmad-output/backlog/` 是事实源；GitHub Issues 是协作镜像。Initiative 对应 milestone，Epic 对应父 issue，story/bug/spike 对应子 issue。
- standalone ticket 与 Epic/Initiative 的发布、领取和 PR 关联分别由 `bmad-gh-story-init`、`bmad-gh-story-build`、`bmad-gh-story-open-pr`、`bmad-gh-story-review` 与 `bmad-gh-story-sync` 串成闭环。
- PR 通过 `Closes #N`（跨仓为 `Closes owner/repo#N`）关联 Issue；PR 合并并 completed 关闭 issue 后，Story Sync 才会回写 `done`。没有已合并 PR 的人工完成关闭需要明确批准。
- Story Sync CI 只回写 completed 关闭的工单状态并提交，不清理开发机 worktree；本地清理由开发者在主检出运行 `bmad-gh-story-sync`。
- 开始或交付前运行 `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `... trace`，确认依赖、覆盖、上下文路径与容器状态。

## 配置分层与校验

- 单个 `_bmad` root 内的 per-skill 自定义从低到高：`customize.toml` < `rules.toml` < `<skill>.toml` < `rules.user.toml` < `<skill>.user.toml`。
- 同时存在外部 workspace 与当前仓库两个 `_bmad` root 时，所有团队层先按 root 顺序合并，再按 root 顺序合并所有个人层：shipped < 外层 `rules.toml` < 外层 `<skill>.toml` < 内层 `rules.toml` < 内层 `<skill>.toml` < 外层 `rules.user.toml` < 外层 `<skill>.user.toml` < 内层 `rules.user.toml` < 内层 `<skill>.user.toml`。
- 单个 `_bmad` root 内的中央配置从低到高：模块 `[bmod.config_defaults]` < `_bmad/config.toml` < `_bmad/custom/config.toml` < `_bmad/custom/config.user.toml`；多 root 时同样先按 root 顺序合并基础/团队配置，再按 root 顺序合并个人配置。
- 标量由高优先级覆盖；表按 key 递归合并；带 `code`/`id` 的数组表按 key 替换或追加；`persistent_facts`、`activation_steps_*`、`principles` 等数组按优先级追加。
- 跨 skill 规则只能使用目标 skill 实际暴露的字段；`--check` 会报告不匹配或类型不兼容的键。
- 团队规则写入 `_bmad/custom/rules.toml`，个人规则写入 `rules.user.toml`；个人 `*.user.toml`、`bmad-state.user.toml` 与 `_bmad/render/` 不提交。
- TEA 固定门禁读取 `[modules.tea].test_artifacts`（默认 `{project-root}/_bmad-output/test-artifacts`）；缺少或解析到 worktree 外时，Story Build/Review/Open PR 与 Autopilot consume 必须 fail-closed，产物不得写入源码目录。

校验命令：

```bash
uv run _bmad/scripts/resolve_config.py --project-root . --check
uv run _bmad/scripts/resolve_customization.py --skill <skill-dir> --project-root . --check
uv run _bmad/method/scripts/tickets.py --project-root . status
uv run _bmad/method/scripts/tickets.py --project-root . trace
```

## 官方来源

- [How BMad Works](https://docs.bmad-method.org/start/how-bmad-works/)：四项活动、角色分工、官方场景入口与工单模型。
- [Build and Verify](https://docs.bmad-method.org/build/build-and-verify/)：直接构建、独立评审、走查与无人值守入口。
- [Autonomous Development Loops](https://docs.bmad-method.org/build/autonomous-development-loops/) 与 [Autonomous Loop Orchestrator Contract](https://docs.bmad-method.org/reference/autonomous-loop-contract/)：`bmad-agent-dev` auto/`ORCHESTRATE` 与外部 `bmad-loop` 的契约、`hitl`/`refined` 前提。
- [Change an Existing Codebase](https://docs.bmad-method.org/scenarios/change-an-existing-codebase/) 与 [Set and Maintain Project Context](https://docs.bmad-method.org/existing-codebases/set-and-maintain-project-context/)：现有代码库、`AGENTS.md` 与代码走查。
- [Clarify the Idea](https://docs.bmad-method.org/clarify/clarify-the-idea/)：`bmad-distill`、分析、研究、原型与产品/UX/架构入口。
- [Review a Change](https://docs.bmad-method.org/build/review-a-change/) 与 [Walk Through a Change](https://docs.bmad-method.org/build/walk-through-a-change/)：独立代码评审与人机走查。
- [Learn and Adjust](https://docs.bmad-method.org/learn/learn-and-adjust/)：回顾、Epic 关闭、飞行中变更与团队规则改进。
- [Customize BMad](https://docs.bmad-method.org/customize/customize-bmad/) 与 [Adopt BMad Across a Team](https://docs.bmad-method.org/customize/adopt-bmad-across-a-team/)：配置分层、跨 skill 规则与团队落地。
- [Toolsmith](https://docs.bmad-method.org/toolsmith/toolsmith/)：自定义 skill、agent、模板与模块。
- [BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD) 与 [bmad-loop](https://github.com/bmad-code-org/bmad-loop)：官方仓库与外部无人值守编排器。
