---
tracker_id: "44"
remote: "https://github.com/wqwz111/bmad-gh/issues/44"
type: epic
title: "外部反馈显式接纳与可执行工单闭环"
parent: initiative-bmad-gh
covers: ["CAP-8"]
okrs: ["OKR-8"]
invariants: ["INV-2", "INV-5", "INV-7", "INV-8", "INV-9"]
sources: []
companions: []
after: ["epic-external-feedback-intake"]
status: done
refined: true
risk: high
---

# 外部反馈显式接纳与可执行工单闭环

## Description

本 epic 把经配置模型分析并通过 schema/allowlist/边界校验的外部反馈提案置于可验证的维护者接纳闸门之后：只有默认 `OWNER`/`MEMBER` 或配置允许的维护者通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳，才会事务性创建 refined story/spike/bug 工单，写入原有 issue 的 `tracker_id`/`remote` 与 GitHub 父子、依赖、标签和状态镜像。接纳只执行非语义硬边界：授权、来源元数据、提案 schema/allowlist/哈希/版本、请求类型与目标引用、重复候选处理状态、人工编辑冲突、幂等/锁与原子写回；不重新执行分类、去重、摘要、范围/非目标、验收条件或归属推断，也不回退到关键词/规则结果。模型输出不能代替维护者决策，模型不能接纳、拒绝、关闭、授权、写回或修改工单树。人工 BMAD 与 Autopilot 共享同一非语义接纳核心；未接纳、未完成或高风险事项不进入消费队列，接纳后的外部编辑、关闭与重开不会静默改写本地工单。

## Outcome

维护者能用同一套可审计的非语义接纳语义，把配置模型生成的 bug、功能建议、spike/调研等提案安全地变成可执行工作；未授权、过期、schema 不合规、歧义、模型失败或映射失败不会留下可消费工单，接纳结果在人工与 Autopilot 路径之间保持一致，并能通过 `skills/` 以保守默认分发到任意 bmad-gh 仓库。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-8 | 外部反馈显式接纳到可执行工单的闭环可靠性 | 缺授权接纳闸门、模型提案到分类型工单的材料化、issue 映射与外部变更隔离，人工与 Autopilot 无共享语义 | 默认 OWNER/MEMBER 或配置允许的维护者通过 `/bmad accept-feedback` 显式接纳经 schema 校验的模型提案，未授权/过期/歧义/模型缺失或校验失败 fail-closed，产出 refined story/spike/bug 与 tracker 映射 | bug 工单保留模型生成并经校验的复现/环境/严重程度与回归验收，spike/story 按类型细化；独立 backlog 与现有 epic 归属、父子/blocked-by/标签/状态镜像、双路径共享非语义接纳核心、重复与并发接纳幂等 | 模型无法接纳或写回；接纳/写回/plan/consume 不接收外部分析模型密钥，分析只在只读隔离上下文运行；接纳后外部编辑/关闭/重开不静默改写本地工单，策略模板默认关闭或 observe，迁移兼容、最小权限与真实边界测试通过 | 接纳审计 marker 与工单 Notes、分类型字段与 GitHub issue/label/blocked-by 校验、CLI 并发/回滚测试、模型与密钥哨兵、全量检查与 trace | S1, S2, S3, S4 |

## Invariants

- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-5 — 显式授权与最小暴露：** Autopilot 既有 typed-issue intake/triage 与外部反馈处理 shall 仅在显式 opt-in、作者权限与既定授权/限额硬边界满足时修改 issue 或工单树；外部反馈的语义分析唯一由配置模型承担，该模型只可运行在只读、无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具的最小隔离上下文中，其模型密钥只注入该分析上下文，不得进入接纳、授权、工单写回、plan/consume 控制面或 artifact；推送密钥只允许进入 plan/sync checkout 认证，既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则保持不变，且与外部反馈分析密钥分离。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部反馈不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段 shall 始终作为不可信数据；系统 shall 先将其封装为不可信数据信封再交给 INV-5 的隔离只读模型，模型输出仅作为提案数据，经 schema/allowlist/边界校验后由确定性代码写入状态或评论，模型不得自动接纳、拒绝、关闭、授权或修改工单树；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单，接纳前仅按非语义硬边界复核来源元数据、提案 schema/哈希/版本、请求类型与目标引用，不重新执行或回退为规则式语义分类。
- **INV-9 — 接纳后无静默改写：** 接纳后的外部编辑、关闭或重开 shall 不得静默修改本地工单的正文、类型、风险、hitl、复现/环境信息、依赖或状态；冲突 shall 被显式报告并等待维护者处理。

## Requirements

- **E08-REQ-01 — 授权显式接纳：** WHEN 维护者通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳准备就绪的外部反馈提案，接纳核心 shall 仅在执行者 `author_association`/仓库权限属于配置允许列表（默认 `OWNER`/`MEMBER`，外部关联永不允许）且动作来源评论真实存在时执行接纳。
- **E08-REQ-02 — 接纳前非语义硬边界复核与 fail-closed：** IF 接纳未授权、来源/作者元数据无法验证、模型提案缺失/过期/不符合共享 schema 或 allowlist、来源哈希/策略版本不一致、请求类型与提案类型不符、目标引用无效、存在未处理的高置信重复候选或人工编辑冲突，THEN 接纳核心 shall 拒绝并记录结构化原因，且不修改工单、标签、评论或 issue 状态；接纳不重新执行分类、去重、摘要、范围/非目标/验收条件生成或归属推断，也不回退到规则语义结果。
- **E08-REQ-03 — 审计、幂等与并发：** WHEN 接纳运行，接纳核心 shall 通过共享锁串行化人工与 Autopilot 动作，每个来源 issue 最多创建一个工单，并在可信审计 marker 与本地工单 Notes 记录执行者、`author_association`、时间、提案哈希/版本、schema 版本、模型 profile/角色、请求类型、目标与工单 ref。
- **E08-REQ-04 — 事务性分类型工单落地：** WHEN 接纳通过复核，接纳核心 shall 在共享锁下于独立 `backlog` 创建对应类型工单并在 tracker 映射与 GitHub 镜像成功前保持 `refined: false` 与不可执行，成功后原子切换为 refined；工单内容来自经校验的模型提案（bug 含复现/预期/实际/环境版本/日志摘要/严重程度与回归验收，spike 含问题/时间盒/决策产出，story 含范围/非目标与 EARS 验收），接纳只校验必需字段与结构，不重新生成这些语义字段。
- **E08-REQ-05 — 现有 Epic 归属、标签切换与协作镜像：** WHEN 模型提案给出可解析的现有 epic 目标且接纳核心校验后确认 `covers` 需求 ID 合法，接纳核心 shall 创建该 epic 子项并写入正确的 `parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee`，在映射成功后移除接纳前 `feedback:*` 状态标签并同步 type/risk/`hitl`/status 标签、父子 issue、blocked-by 与 initiative milestone，且 `bmad-gh-story-init` 不得重复创建 issue。
- **E08-REQ-06 — 消费隔离：** WHEN 外部反馈未接纳，或已接纳工单仍未 refined、为 `hitl`、被暂停、阻塞或不完整，`tickets.py next` 与 Autopilot 选择 shall 将其排除在可执行/可消费队列之外。
- **E08-REQ-07 — 双路径共享接纳核心与后向兼容：** WHEN 人工 BMAD（`bmad-gh-feedback-intake`/Sofia/Story Init）或 Autopilot 接纳同一外部反馈，两条路径 shall 复用同一非语义接纳、分类型材料化、标签切换与映射核心，并保持既有 `intake`、`triage`、`tickets.py`、`story-init`、`sync-content`、`github-ops` 与非外部交付契约兼容；模型输出仅作为提案输入，接纳核心不得重新生成语义结果或回退规则分析。
- **E08-REQ-08 — 接纳后外部内容隔离：** WHEN 已接纳 issue 的标题、正文、评论、标签、复现信息或环境字段在接纳流程之外被编辑，系统 shall 保持本地工单的正文、refinement、type、risk、`hitl`、复现/环境信息、依赖与状态不变，并报告冲突或暂停而不是应用外部变更。
- **E08-REQ-09 — 未接纳关闭/拒绝/去重/重开：** IF 一个未接纳的外部反馈被关闭、被授权维护者通过既有 `/bmad drop` 或显式拒绝动作拒绝、或因重复候选被关闭，THEN 接纳核心 shall 不创建工单、记录审计而不新增 `feedback:*` 终止标签，并要求任何重开后由配置模型重新分析并生成新提案；模型失败时保持未接纳且不得回退规则结果。
- **E08-REQ-10 — 接纳后关闭/重开边界：** WHEN 已接纳 issue 被非维护者以 not planned 关闭、重开，或未通过 merged PR 完成关闭，系统 shall 保持本地工单状态不变，并要求维护者显式 `/bmad drop`、Story Sync `--accept-closed` 或 merged PR 完成后再更新为 done/dropped/reopened。
- **E08-REQ-11 — 策略、模板、Issue Forms、文档与迁移：** WHEN 外部反馈能力通过 `skills/` 分发，共享策略 schema、保守安装默认（`[external_feedback].enabled = false` 或 `observe`）、bug/feature/spike/other Issue Forms、文档与迁移说明 shall 保持缺失/禁用配置下的旧行为，要求启用时显式配置有效 model profile/角色，并要求 Issue Forms/状态标签只在支持未接纳隔离的版本部署后安装，将仓库专属启用留在本地策略。
- **E08-REQ-12 — 最小权限与模型/密钥隔离：** WHEN 外部反馈分析、接纳、授权、标签切换、工单写回、plan 或 consume 路径执行，系统 shall 保持最小权限并隔离密钥：分析模型只在独立只读上下文运行且无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具，模型密钥只注入该分析上下文；写回/接纳/授权/plan/consume 不接收外部反馈分析模型密钥，不新增 workflow 写权限，不向这些路径的不可信内容、shell、评论、报告或 artifact 暴露模型、自动化或 Deploy Key 密钥，并保持既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则不变。
- **E08-REQ-13 (OKR-8) — 集成验证与测量：** WHEN 实现完成，自动化与真实边界验证 shall 证明人工宿主模型与 Autopilot 模型 profile/角色均经同一提案契约、授权 fail-closed、story/spike/bug 分类型材料化、事务映射、接纳后隔离、模型缺少/失败不回退规则以及密钥隔离与迁移兼容，确保未接纳或重复消费为零、`tickets.py status`/`trace` 清洁并记录 OKR-8 指标。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-feedback-acceptance-and-materialization | 显式接纳闸门、非语义复核、审计/幂等与事务性分类型 backlog 落地 | E08-REQ-01, E08-REQ-02, E08-REQ-03, E08-REQ-04 | INV-5, INV-7, INV-8 | OKR-8 |
| **S2** story-feedback-epic-placement-and-shared-core | 现有 epic 归属、标签切换、协作镜像、消费隔离与双路径共享接纳核心 | E08-REQ-05, E08-REQ-06, E08-REQ-07 | INV-2, INV-5, INV-7, INV-8 | OKR-8 |
| **S3** story-accepted-feedback-change-isolation | 接纳后外部变更隔离、拒绝/去重/关闭/重开状态边界与模型重分析 | E08-REQ-08, E08-REQ-09, E08-REQ-10 | INV-2, INV-5, INV-7, INV-9 | OKR-8 |
| **S4** story-feedback-policy-distribution-and-least-privilege | 策略/模板/Issue Forms/文档/迁移、最小权限、模型隔离与密钥哨兵 | E08-REQ-11, E08-REQ-12, E08-REQ-13 | INV-5, INV-7, INV-8 | OKR-8 |

## Done when

- 授权维护者只能通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳；模型、标签或外部评论不能触发接纳，模型不能接纳、拒绝、关闭、授权、写回或修改工单树；未授权、过期、schema 不合规、类型/目标歧义或未处理高置信重复均 fail-closed，满足 E08-REQ-01、E08-REQ-02 与 INV-8。
- 接纳核心只做非语义硬边界复核，在共享锁下记录审计并事务性创建 refined story/spike/bug 工单；bug 工单保留模型生成并经校验的复现/环境/严重程度与回归验收，spike/story 按类型细化；tracker 映射与 GitHub 镜像成功前不可执行，重复/并发接纳最多产生一个工单，满足 E08-REQ-03、E08-REQ-04 与 INV-5。
- 人工 BMAD 与 Autopilot 复用同一模型提案 schema、校验器与非语义接纳核心；有效现有 epic 归属、父子/blocked-by/milestone、标签切换与消费隔离均一致，既有 `/bmad accept`、`tickets.py`、`intake`/`triage` 契约兼容，满足 E08-REQ-05 至 E08-REQ-07。
- 原始外部 issue 保留为来源，本地工单是事实源；接纳后外部编辑/关闭/重开不静默改写本地工单，未接纳关闭/拒绝/去重/重开不创建工单并要求配置模型重新分析，模型失败不回退规则结果，满足 E08-REQ-08 至 E08-REQ-10 与 INV-9。
- 外部反馈分析只在独立只读上下文运行，模型密钥只注入该上下文，不进入接纳、授权、写回、plan 或 consume；写回阶段无模型密钥且只按非语义边界校验；不新增 workflow 写权限，既有 Autopilot consume 模型密钥隔离保持不变，满足 E08-REQ-12 与 INV-5。
- 通用能力通过 `skills/` 分发且安装模板默认关闭或 `observe`，启用时必须配置有效 model profile/角色且没有规则分析模式/规则回退配置；迁移顺序、Issue Forms/状态标签安装与 OKR-8 指标可验证，`tickets.py status`/`trace` 清洁，满足 E08-REQ-11、E08-REQ-13 与 OKR-8。

## Boundaries

- Non-goal: 模型不得接纳、拒绝、关闭、授权、直接写回 GitHub 或修改工单树；最终接纳只能由授权维护者的显式动作触发。
- Non-goal: 接纳与写回不得重新执行或替代模型语义分析（分类、去重、摘要、范围/非目标、验收条件、风险/依赖、归属建议），也不得回退到规则结果。
- Non-goal: 不执行外部反馈中的复现命令、脚本、链接或模型指令，也不抓取外部 URL；不修改 `_bmad/method/scripts/tickets.py` 既有命令契约或 `/bmad accept` 语义。
- Non-goal: 不在接纳、授权、工单写回、plan 或 consume 路径注入外部反馈分析模型密钥；不改变现有 Autopilot consume 为实现/评审注入自身模型密钥的隔离规则。
- Non-goal: 不自动 bump 版本、创建 tag/release 或推送；仓库专属启用与 Issue Forms/标签安装由维护者在隔离版本部署后显式决定。
- Touch point: _bmad/method/scripts/tickets.py — 复用既有 `add`/`pull`/`mirror`/`status` 契约与物理 store 锁；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-feedback-intake/（规划新增）— 模型提案契约校验、非语义接纳核心、审计/幂等/原子写回、Issue Forms/策略分发与人工 BMAD 入口；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、独立只读分析 job/CLI 与写回/工作流模板、_bmad/custom/gh-autopilot.toml — 接纳/写回集成、模型 profile/角色、密钥隔离与迁移；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-story-init/SKILL.md、skills/bmad-gh-story-sync/、skills/bmad-gh-story-sync-content/ 与 skills/bmad-gh-story-build/SKILL.md — 接纳映射防重复、标签切换、协作镜像与外部变更隔离；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmod-bmad-gh/、README.md、docs/、tests/ — 技能分发、迁移说明、契约兼容与全量验证；owner: epic-external-feedback-acceptance。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 人工命令与权限
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- guide — docs/guides/ticket-tree.md, GitHub 布局
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部反馈的显式接纳使用新增 `/bmad accept-feedback <story|spike|bug>`，必须携带权威维护者评论，不改变既有 `/bmad accept`（无 merged PR 的 completed 关闭）语义；模型建议、标签或外部作者评论均不构成接纳。
- Decision (2026-12-28): 默认接纳允许列表为 `[external_feedback.acceptance] author_associations = ["OWNER", "MEMBER"]`；`COLLABORATOR` 仅可显式 opt-in，`NONE`/`CONTRIBUTOR`/`FIRST_TIME_CONTRIBUTOR`/`FIRST_TIMER` 等外部关联在策略校验阶段直接拒绝。
- Decision (2026-12-28): 接纳采用两阶段事务：先以 `refined: false` 且不可消费的暂存状态创建/映射工单，确认 tracker 映射与 GitHub 标签/关系写入成功后原子切到 `refined: true`；映射成功后移除 `feedback:*` 状态标签并切换正常类型/风险/状态标签，失败保持可重试的非可执行状态或回滚，不允许部分可消费。
- Decision (2026-12-28): 接纳前只做非语义硬边界校验：来源元数据、提案 schema/allowlist、来源哈希、策略版本、schema 版本、请求类型、目标引用与重复候选处理状态；提案过期、人工编辑冲突、模型未配置或高置信重复未明确处理时 fail-closed。接纳不得重新分类、去重、摘要或推断归属，也不得用规则结果补齐模型输出。
- Decision (2026-12-28): 不修改 `_bmad/method/scripts/tickets.py`。共享核心组合其既有 `add`/`pull`/`mirror`/`status` 契约并以物理 store 锁串行化，最终用 `status`/`trace` 验证树完整性。
- Decision (2026-12-28): 现有 epic 归属只接受模型提案中有效且已存在的 epic 与 `covers` 需求 ID；不得为外部反馈虚构 requirement ID，目标无效或歧义时 fail-closed。默认独立 `backlog`，不得自动创建新 epic。
- Decision (2026-12-28): 原始外部 issue 正文保持为来源记录，未接纳时不会变成工单；接纳后本地工单是事实源，issue 作为标签/状态/依赖/评论协作镜像，禁止任何远端到本地正文的自动写回。
- Decision (2026-12-28): 人工 BMAD（宿主模型）与 Autopilot（配置 model profile/角色）都只产出模型提案；人工与 Autopilot 共用 `skills/bmad-gh-feedback-intake` 的非语义接纳/映射核心，Autopilot 安装同字节脚本副本。接纳/授权/写回步骤不接收外部反馈分析模型密钥，也不调用模型；既有 Autopilot consume 的模型密钥隔离保持不变且与外部反馈分析密钥分离。
- Decision (2026-12-28): `hitl = true` 用于高风险、spike、安全/数据丢失/严重回归或需人工决策的接纳结果；本规划新增的实现工单全量设置为 `hitl: true` 并在 GitHub 标记 `hitl` 与 `autopilot:paused`，防止实施前被自动消费。
