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
refined: true
risk: high
---

# 外部反馈显式接纳与可执行工单闭环

## Description

本 epic 把经分析的外部反馈置于可验证的维护者接纳闸门之后：只有默认 `OWNER`/`MEMBER` 或配置允许的维护者通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳，才会事务性创建 refined story/spike/bug 工单，写入原有 issue 的 `tracker_id`/`remote` 与 GitHub 父子、依赖、标签和状态镜像。接纳前会以确定性策略重新校验来源元数据、提案哈希、类型、重复候选与目标；模型输出不能代替维护者决策。人工 BMAD 与 Autopilot 共享同一接纳核心；未接纳、未完成或高风险事项不进入消费队列，接纳后的外部编辑、关闭与重开不会静默改写本地工单。

## Outcome

维护者能用同一套可审计语义，把 bug、功能建议、spike/调研等外部反馈安全地变成可执行工作；未授权、过期、歧义或失败不会留下可消费工单，接纳结果在人工与 Autopilot 路径之间保持一致，并能通过 `skills/` 以保守默认分发到任意 bmad-gh 仓库。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-8 | 外部反馈显式接纳到可执行工单的闭环可靠性 | 缺授权接纳闸门、分类型工单落地、issue 映射与外部变更隔离，人工与 Autopilot 无共享语义 | 默认 OWNER/MEMBER 或配置允许的维护者通过 `/bmad accept-feedback` 显式接纳，未授权/过期/歧义/失败 fail-closed，产出 refined story/spike/bug 与 tracker 映射 | bug 工单保留复现/环境/严重程度与回归验收，spike/story 按类型细化；独立 backlog 与现有 epic 归属、父子/blocked-by/标签/状态镜像、双路径共享核心、重复与并发接纳幂等 | 模型无法接纳或写回；接纳后外部编辑/关闭/重开不静默改写本地工单，策略模板默认关闭或 observe，迁移兼容、最小权限与真实边界测试通过 | 接纳审计 marker 与工单 Notes、分类型字段与 GitHub issue/label/blocked-by 校验、CLI 并发/回滚测试、模型密钥哨兵、全量检查与 trace | S1, S2, S3, S4 |

## Invariants

- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-5 — 显式授权与最小暴露：** Autopilot 分诊与外部反馈处理 shall 仅在显式 opt-in、作者权限与确定性策略同时满足时修改 issue 或工单树；外部反馈分析模型只可出现在只读、无 GitHub 写权限、无仓库写 token、无 shell/仓库写工具的最小隔离上下文中，其模型密钥只注入该步骤，不得进入接纳、授权、工单写回、plan/consume 控制面或 artifact；推送密钥只允许进入 plan/sync checkout 认证，既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则保持不变。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部反馈不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段 shall 始终作为不可信数据；模型只可在 INV-5 的隔离只读上下文中读取封装后的不可信数据，且模型输出不得自动接纳、拒绝、关闭、授权或修改工单树；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单，接纳前 shall 以确定性策略复核来源、提案哈希、类型与目标。
- **INV-9 — 接纳后无静默改写：** 接纳后的外部编辑、关闭或重开 shall 不得静默修改本地工单的正文、类型、风险、hitl、复现/环境信息、依赖或状态；冲突 shall 被显式报告并等待维护者处理。

## Requirements

- **E08-REQ-01 — 授权显式接纳：** WHEN 维护者通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳准备就绪的外部反馈提案，接纳核心 shall 仅在执行者 `author_association`/仓库权限属于配置允许列表（默认 `OWNER`/`MEMBER`，外部关联永不允许）且动作来源评论真实存在时执行接纳。
- **E08-REQ-02 — 接纳前复核与 fail-closed：** IF 接纳未授权、来源/作者元数据无法验证、提案缺失/过期/与当前来源哈希不一致、类型/目标歧义、存在未处理的高置信重复候选或人工编辑冲突，THEN 接纳核心 shall 拒绝并记录结构化原因，且不修改工单、标签、评论或 issue 状态。
- **E08-REQ-03 — 审计、幂等与并发：** WHEN 接纳运行，接纳核心 shall 通过共享锁串行化人工与 Autopilot 动作，每个来源 issue 最多创建一个工单，并在可信审计 marker 与本地工单 Notes 记录执行者、`author_association`、时间、提案哈希/版本、分析模式/profile、请求类型、目标与工单 ref。
- **E08-REQ-04 — 事务性分类型工单落地：** WHEN 接纳通过复核，接纳核心 shall 在共享锁下于独立 `backlog` 创建对应类型工单并在 tracker 映射与 GitHub 镜像成功前保持 `refined: false` 与不可执行，成功后原子切换为 refined，bug 工单包含清洗后的复现/预期/实际/环境版本/日志摘要、严重程度与回归验收条件，spike 工单包含问题/时间盒/决策产出，story 工单包含范围/非目标与 EARS 验收条件。
- **E08-REQ-05 — 现有 Epic 归属、标签切换与协作镜像：** WHEN 提案目标为有效现有 epic 且 `covers` 需求 ID 合法，接纳核心 shall 创建该 epic 子项并写入正确的 `parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee`，在映射成功后移除接纳前 `feedback:*` 状态标签并同步 type/risk/`hitl`/status 标签、父子 issue、blocked-by 与 initiative milestone，且 `bmad-gh-story-init` 不得重复创建 issue。
- **E08-REQ-06 — 消费隔离：** WHEN 外部反馈未接纳，或已接纳工单仍未 refined、为 `hitl`、被暂停、阻塞或不完整，`tickets.py next` 与 Autopilot 选择 shall 将其排除在可执行/可消费队列之外。
- **E08-REQ-07 — 双路径单一语义与后向兼容：** WHEN 人工 BMAD（`bmad-gh-feedback-intake`/Sofia/Story Init）或 Autopilot 接纳同一外部反馈，两条路径 shall 复用同一确定性接纳、分类型材料化、标签切换与映射核心，并保持既有 `intake`、`triage`、`tickets.py`、`story-init`、`sync-content`、`github-ops` 与非外部交付契约兼容。
- **E08-REQ-08 — 接纳后外部内容隔离：** WHEN 已接纳 issue 的标题、正文、评论、标签、复现信息或环境字段在接纳流程之外被编辑，系统 shall 保持本地工单的正文、refinement、type、risk、`hitl`、复现/环境信息、依赖与状态不变，并报告冲突或暂停而不是应用外部变更。
- **E08-REQ-09 — 未接纳关闭/拒绝/去重/重开：** IF 一个未接纳的外部反馈被关闭、被授权维护者通过既有 `/bmad drop` 或显式拒绝动作拒绝、或因重复候选被关闭，THEN 接纳核心 shall 不创建工单、记录审计而不新增 `feedback:*` 终止标签，并要求任何重开后重新分析与生成新提案。
- **E08-REQ-10 — 接纳后关闭/重开边界：** WHEN 已接纳 issue 被非维护者以 not planned 关闭、重开，或未通过 merged PR 完成关闭，系统 shall 保持本地工单状态不变，并要求维护者显式 `/bmad drop`、Story Sync `--accept-closed` 或 merged PR 完成后再更新为 done/dropped/reopened。
- **E08-REQ-11 — 策略、模板、Issue Forms、文档与迁移：** WHEN 外部反馈能力通过 `skills/` 分发，共享策略 schema、保守安装默认（`enabled = false` 或 `observe`）、bug/feature/spike/other Issue Forms、文档与迁移说明 shall 保持缺失/禁用配置下的旧行为，并要求 Issue Forms/状态标签只在支持未接纳隔离的版本部署后安装，将仓库专属启用留在本地策略。
- **E08-REQ-12 — 最小权限与模型/密钥隔离：** WHEN 接纳、授权、标签切换、工单写回或消费路径执行，系统 shall 不接收也不调用外部反馈分析模型密钥，不新增 workflow 写权限，不向这些路径的不可信内容、shell、评论、报告或 artifact 暴露外部反馈分析模型密钥、自动化令牌或 Deploy Key，并保持现有 Autopilot consume 的模型密钥隔离不变。
- **E08-REQ-13 (OKR-8) — 集成验证与测量：** WHEN 实现完成，自动化与真实边界验证 shall 证明人工/Autopilot 一致性、授权 fail-closed、story/spike/bug 分类型材料化、事务映射、接纳后隔离与迁移兼容，确保未接纳或重复消费为零、`tickets.py status`/`trace` 清洁并记录 OKR-8 指标。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-feedback-acceptance-and-materialization | 显式接纳闸门、审计/幂等与事务性分类型 backlog 落地 | E08-REQ-01, E08-REQ-02, E08-REQ-03, E08-REQ-04 | INV-5, INV-7, INV-8 | OKR-8 |
| **S2** story-feedback-epic-placement-and-shared-core | 现有 epic 归属、标签切换、协作镜像、消费隔离与双路径共享核心 | E08-REQ-05, E08-REQ-06, E08-REQ-07 | INV-2, INV-5, INV-7, INV-8 | OKR-8 |
| **S3** story-accepted-feedback-change-isolation | 接纳后外部变更隔离、拒绝/去重/关闭/重开状态边界 | E08-REQ-08, E08-REQ-09, E08-REQ-10 | INV-2, INV-5, INV-7, INV-9 | OKR-8 |
| **S4** story-feedback-policy-distribution-and-least-privilege | 策略/模板/Issue Forms/文档/迁移、最小权限与端到端验证 | E08-REQ-11, E08-REQ-12, E08-REQ-13 | INV-5, INV-7, INV-8 | OKR-8 |

## Done when

- 默认仅 `OWNER`/`MEMBER` 或显式配置的允许关联可通过 `/bmad accept-feedback <story|spike|bug>` 接纳；外部作者、未授权、过期/哈希不一致、歧义、未处理重复候选或失败动作 fail-closed 且无部分可执行状态，满足 E08-REQ-01、E08-REQ-02 与 INV-8。
- 接纳在共享锁下幂等创建唯一 refined story/spike/bug 工单，写入对应类型字段、完整 EARS/风险/hitl/依赖/context、`tracker_id`/`remote`/状态与审计，移除 `feedback:*` 状态标签并切换正常类型/风险/状态标签；独立 backlog 与现有 epic 两种目标均通过 `tickets.py status`/`trace`，满足 E08-REQ-03、E08-REQ-04 与 E08-REQ-05。
- 未接纳或未完成事项不会出现在 `tickets.py next`/Autopilot 选择中；`hitl`、暂停、阻塞与依赖门禁一致生效，满足 E08-REQ-06 与 INV-8。
- 人工 BMAD 与 Autopilot 路径从同一提案得到一致工单树和 GitHub 镜像，既有 `intake`/`triage`/`tickets.py`/`story-init`/`sync-content`/`github-ops` 契约回归通过，满足 E08-REQ-07 与 INV-7。
- 接纳后外部编辑、未授权关闭与重开不静默改写本地工单；拒绝/去重/重开和无 merged PR 关闭有明确维护者边界，满足 E08-REQ-08、E08-REQ-09、E08-REQ-10 与 INV-9。
- 策略/模板默认关闭或 observe、Issue Forms/文档/迁移通过 `skills/` 分发，模型/密钥隔离、最小权限与全量检查、OKR-8 指标完成，满足 E08-REQ-11、E08-REQ-12、E08-REQ-13 与 OKR-8。

## Boundaries

- Non-goal: 不允许模型或外部作者接纳、拒绝、关闭或修改工单树；不允许没有明确维护者动作的状态变更。
- Non-goal: 不改变既有 `/bmad accept`（仅用于无 merged PR 的 completed 关闭）或 `tickets.py` 既有命令契约。
- Non-goal: 不自动覆盖外部 issue 原文；原始 issue 保留为来源记录与协作镜像，本地工单是事实源。
- Non-goal: 不新增 workflow 写权限或模型/自动化/Deploy Key secret，也不向接纳、授权、写回、消费或不可信 issue 执行路径注入外部反馈模型密钥。
- Touch point: skills/bmad-gh-feedback-intake/（规划新增）— 显式接纳、分类型工单材料化、审计、隔离模型适配器与人工 BMAD 入口；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — plan 接纳、隔离模型编排、消费闸门与最小权限；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-story-init/、skills/bmad-gh-story-sync/、skills/bmad-gh-story-sync-content/、skills/bmad-gh-story-build/ 与 skills/bmad-gh-github-ops/ — 已有 issue 映射防重复、标签切换、协作镜像和外部变更隔离；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmod-bmad-gh/、README.md、docs/、tests/ 与 _bmad/method/scripts/tickets.py — 分发、迁移、契约兼容与全量验证；owner: epic-external-feedback-acceptance。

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
- Decision (2026-12-28): 接纳前必须确定性复核来源元数据、提案 schema、来源哈希、策略版本、请求类型、目标与重复候选；提案过期、人工编辑冲突或高置信重复未明确处理时 fail-closed，不能用模型结果绕过。
- Decision (2026-12-28): 不修改 `_bmad/method/scripts/tickets.py`。共享核心组合其既有 `add`/`pull`/`mirror`/`status` 契约并以物理 store 锁串行化，最终用 `status`/`trace` 验证树完整性。
- Decision (2026-12-28): 现有 epic 归属只接受有效且已存在的 epic 与 `covers` 需求 ID；不得为外部反馈虚构 requirement ID，目标无效或歧义时 fail-closed。默认独立 `backlog`，不得自动创建新 epic。
- Decision (2026-12-28): 原始外部 issue 正文保持为来源记录，未接纳时不会变成工单；接纳后本地工单是事实源，issue 作为标签/状态/依赖/评论协作镜像，禁止任何远端到本地正文的自动写回。
- Decision (2026-12-28): 人工与 Autopilot 共用 `skills/bmad-gh-feedback-intake` 的确定性接纳/映射核心；Autopilot 安装逐字节一致的脚本副本，接纳、授权和写回步骤不接收模型密钥或调用模型。
- Decision (2026-12-28): `hitl = true` 用于高风险、spike、安全/数据丢失/严重回归或需人工决策的接纳结果；本规划新增的实现工单全量设置为 `hitl: true` 并在 GitHub 标记 `hitl` 与 `autopilot:paused`，防止实施前被自动消费。
