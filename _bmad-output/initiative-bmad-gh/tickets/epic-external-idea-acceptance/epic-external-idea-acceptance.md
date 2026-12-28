---
tracker_id: "44"
remote: "https://github.com/wqwz111/bmad-gh/issues/44"
type: epic
title: "外部想法显式接纳与可执行工单闭环"
parent: initiative-bmad-gh
covers: ["CAP-8"]
okrs: ["OKR-8"]
invariants: ["INV-2", "INV-5", "INV-7", "INV-8", "INV-9"]
sources: []
companions: []
after: ["epic-external-idea-intake"]
refined: true
risk: high
---

# 外部想法显式接纳与可执行工单闭环

## Description

本 epic 把经提案的外部想法置于可验证的维护者接纳闸门之后：只有默认 `OWNER`/`MEMBER` 或配置允许的维护者显式接纳，才会事务性创建 refined `story`/`spike`/`bug` 工单，写入原有 issue 的 `tracker_id`/`remote` 与 GitHub 父子、依赖、标签和状态镜像。人工 BMAD 与 Autopilot 共享同一确定性接纳核心；未接纳、未完成或高风险事项不进入消费队列，接纳后的外部编辑、关闭与重开不会静默改写本地工单。

## Outcome

维护者能用同一套可审计语义，把外部提案安全地变成可执行工作；未授权、歧义或失败不会留下可消费工单，接纳结果在人工与 Autopilot 路径之间保持一致，并能通过 `skills/` 以保守默认分发到任意 bmad-gh 仓库。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-8 | 外部想法显式接纳到可执行工单的闭环可靠性 | 缺授权接纳闸门、工单树落地、issue 映射与外部变更隔离，人工与 Autopilot 无共享语义 | 默认 OWNER/MEMBER 或配置允许的维护者显式接纳，未授权/歧义/失败 fail-closed，产出 refined 工单与 tracker 映射 | 独立 backlog 与现有 epic 归属、父子/blocked-by/标签/状态镜像、双路径共享核心、重复与并发接纳幂等 | 外部编辑/关闭/重开不静默改写本地工单，策略模板默认关闭或 observe，迁移兼容、最小权限与真实边界测试通过 | 接纳审计 marker 与工单 Notes、GitHub issue/label/blocked-by 校验、CLI 并发/回滚测试、全量检查与 trace | S1, S2, S3, S4 |

## Invariants

- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-5 — 显式授权与最小暴露：** Autopilot 分诊 shall 仅在显式 opt-in、作者权限与确定性规则同时满足时修改 issue 或建立工单；模型密钥不得进入 plan 或不可信 issue 执行路径，推送密钥只允许进入 plan/sync checkout 认证，不得进入 plan/consume 引擎进程环境、Codex 子进程或 artifact。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部想法不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论与表单字段 shall 始终作为不可信数据；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单；模型与密钥 shall 不进入外部内容分析、接纳或不受信执行路径。
- **INV-9 — 接纳后无静默改写：** 接纳后的外部编辑、关闭或重开 shall 不得静默修改本地工单的正文、类型、风险、hitl、依赖或状态；冲突 shall 被显式报告并等待维护者处理。

## Requirements

- **E08-REQ-01 — 授权显式接纳：** WHEN 维护者通过受支持的显式动作接纳一个准备就绪的外部提案，接纳核心 shall 仅在执行者作者关联属于配置允许列表（默认 `OWNER`/`MEMBER`，外部关联永不允许）时记录并执行接纳。
- **E08-REQ-02 — 接纳 fail-closed：** IF 接纳动作未授权、身份无法验证、提案缺失/过期/歧义，或与人工编辑/目标位置冲突，THEN 接纳核心 shall 拒绝并记录审计原因，且不修改工单、标签或正文。
- **E08-REQ-03 — 审计、幂等与并发：** WHEN 接纳运行，接纳核心 shall 对人工与 Autopilot 并发执行串行化，每个来源 issue 最多创建一个工单，并在可信审计 marker 与本地工单 Notes 中记录执行者、作者关联、来源动作、时间、提案哈希/版本、目标与工单 ref。
- **E08-REQ-04 — 事务性可执行工单落地：** WHEN 准备就绪的提案被接纳，接纳核心 shall 在共享锁下于独立 `backlog` 创建对应类型的 refined 工单（含 EARS 验收条件、范围/非目标、risk、hitl、依赖与 context/references），并在 tracker 映射与 GitHub 镜像写入成功前保持不可执行。
- **E08-REQ-05 — 现有 Epic 归属、协作镜像与关系：** WHEN 准备就绪的提案目标为现有 epic 且 `covers`/需求引用有效，接纳核心 shall 创建该 epic 子项并写入正确的 `parent`/`covers`/`after`、`tracker_id`/`remote`/`tracker_status`/`assignee`，同步 type/risk/hitl/status 标签、子 issue 父项、blocked-by 与 initiative milestone，且 `bmad-gh-story-init` 不得重复创建 issue。
- **E08-REQ-06 — 消费隔离：** WHEN 外部 idea 未接纳，或已接纳工单仍未 refined、为 `hitl`、被暂停、阻塞或不完整，`tickets.py next` 与 Autopilot 选择 shall 将其排除在可执行/可消费队列之外。
- **E08-REQ-07 — 双路径单一语义与后向兼容：** Autopilot plan 与人工 BMAD（`bmad-gh-idea-intake`/Sofia/Story Init） shall 调用同一确定性接纳与工单落地核心及映射规则，并保持现有 `intake`、`triage`、`tickets.py`、`story-init`、`sync-content`、`github-ops` 与非外部交付契约兼容。
- **E08-REQ-08 — 接纳后外部内容隔离：** WHEN 已接纳 issue 的标题、正文、评论或标签在接纳流程之外被编辑，系统 shall 保持本地工单的正文、refinement、type、risk、hitl、依赖与状态不变，并报告冲突或暂停而不是应用外部变更。
- **E08-REQ-09 — 未接纳关闭/拒绝/重开：** IF 一个未接纳的外部 idea 被关闭或被授权维护者通过显式 `/bmad drop`/拒绝动作拒绝，THEN 接纳核心 shall 不创建工单，记录关闭/拒绝审计（显式拒绝时写入 `idea:rejected`），并要求任何重开后重新生成提案与接纳。
- **E08-REQ-10 — 接纳后关闭/重开边界：** WHEN 已接纳 issue 被非维护者以 not planned 关闭、重开，或未通过 merged PR 完成关闭，系统 shall 保持本地工单状态不变，并要求维护者显式 `/bmad drop`、Story Sync `--accept-closed` 或 merged PR 完成后再更新为 done/dropped/reopened。
- **E08-REQ-11 — 策略、模板、Issue Forms、文档与迁移：** 外部想法的通用策略 schema、保守安装默认（`enabled = false`/observe）、GitHub Issue Forms 资产、文档与迁移说明 shall 通过 `skills/` 分发，仓库专属启用留在本地策略，缺失或禁用配置保持旧行为。
- **E08-REQ-12 — 最小权限与密钥隔离：** Autopilot 中的外部想法分析、提案与接纳 shall 在现有不接收模型的 plan 控制面运行，不新增 workflow 权限，也不向不可信内容、shell 拼接、Codex、评论、报告或 artifact 暴露模型、自动化或部署密钥。
- **E08-REQ-13 (OKR-8) — 集成验证与测量：** WHEN 实现完成，自动化与真实边界验证 shall 证明人工/Autopilot 一致性、授权 fail-closed、事务映射、接纳后隔离与迁移兼容，确保未接纳或重复消费为零、`tickets.py status`/`trace` 清洁并记录 OKR-8 指标。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-explicit-acceptance-and-materialization | 显式接纳闸门、审计/幂等与事务性 backlog 工单落地 | E08-REQ-01, E08-REQ-02, E08-REQ-03, E08-REQ-04 | INV-5, INV-7, INV-8 | OKR-8 |
| **S2** story-epic-placement-and-shared-intake-core | 现有 epic 归属、协作镜像、消费隔离与双路径共享核心 | E08-REQ-05, E08-REQ-06, E08-REQ-07 | INV-2, INV-5, INV-7, INV-8 | OKR-8 |
| **S3** story-accepted-idea-change-isolation | 接纳后外部变更隔离、拒绝/关闭/重开状态边界 | E08-REQ-08, E08-REQ-09, E08-REQ-10 | INV-2, INV-5, INV-7, INV-9 | OKR-8 |
| **S4** story-policy-distribution-and-least-privilege | 策略/模板/Issue Forms/文档/迁移、最小权限与端到端验证 | E08-REQ-11, E08-REQ-12, E08-REQ-13 | INV-5, INV-7, INV-8 | OKR-8 |

## Done when

- 默认仅 `OWNER`/`MEMBER` 或显式配置的允许关联可通过 `/bmad accept-idea` 接纳；外部作者、未授权、歧义、过期或失败动作 fail-closed 且无部分可执行状态，满足 E08-REQ-01、E08-REQ-02 与 INV-8。
- 接纳在共享锁下幂等创建唯一 refined `story`/`spike`/`bug` 工单，写入完整 EARS/风险/hitl/依赖/context、`tracker_id`/`remote`/状态与审计，独立 backlog 与现有 epic 两种目标均通过 `tickets.py status`/`trace`，满足 E08-REQ-03、E08-REQ-04 与 E08-REQ-05。
- 未接纳或未完成事项不会出现在 `tickets.py next`/Autopilot 选择中；`hitl`、暂停、阻塞与依赖门禁一致生效，满足 E08-REQ-06 与 INV-8。
- 人工 BMAD 与 Autopilot 路径从同一提案得到一致工单树和 GitHub 镜像，既有 `intake`/`triage`/`tickets.py`/`story-init`/`sync-content`/`github-ops` 契约回归通过，满足 E08-REQ-07 与 INV-7。
- 接纳后外部编辑、未授权关闭与重开不静默改写本地工单；拒绝/重开和无 merged PR 关闭有明确维护者边界，满足 E08-REQ-08、E08-REQ-09、E08-REQ-10 与 INV-9。
- 策略/模板默认关闭或 observe、Issue Forms/文档/迁移通过 `skills/` 分发，最小权限与密钥隔离测试、全量检查和 OKR-8 指标完成，满足 E08-REQ-11、E08-REQ-12、E08-REQ-13 与 OKR-8。

## Boundaries

- Non-goal: 不允许外部作者或未显式配置的非维护者接纳；不允许模型辅助接纳或自动合并/关闭。
- Non-goal: 不改变既有 `/bmad accept`（仅用于无 merged PR 的 completed 关闭）或 `tickets.py` 既有命令契约。
- Non-goal: 不自动覆盖外部 issue 原文；原始 issue 保留为来源记录与协作镜像，本地工单是事实源。
- Non-goal: 不新增 workflow 权限或模型/自动化/Deploy Key secret，也不向不可信 issue 内容执行路径注入 Codex。
- Touch point: skills/bmad-gh-idea-intake/（规划新增）— 显式接纳、工单落地、审计与人工 BMAD 入口；owner: epic-external-idea-acceptance。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — plan 接纳、消费闸门与最小权限；owner: epic-external-idea-acceptance。
- Touch point: skills/bmad-gh-story-init/、skills/bmad-gh-story-sync/、skills/bmad-gh-story-sync-content/、skills/bmad-gh-story-build/ 与 skills/bmad-gh-github-ops/ — 已有 issue 映射防重复、协作镜像和外部变更隔离；owner: epic-external-idea-acceptance。
- Touch point: skills/bmod-bmad-gh/、README.md、docs/、tests/ 与 _bmad/method/scripts/tickets.py — 分发、迁移、契约兼容与全量验证；owner: epic-external-idea-acceptance。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 人工命令与权限
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- guide — docs/guides/ticket-tree.md, GitHub 布局
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部想法的显式接纳使用新增 `/bmad accept-idea`，不改变既有 `/bmad accept`（无 merged PR 的 completed 关闭）语义；`idea:accepted` 是接纳成功后由系统写入的受保护状态标签，不单独作为未验证的接纳触发器。
- Decision (2026-12-28): 默认接纳允许列表为 `[external_ideas.acceptance] author_associations = ["OWNER", "MEMBER"]`；`COLLABORATOR` 仅可显式 opt-in，`NONE`/`CONTRIBUTOR`/`FIRST_TIME_CONTRIBUTOR`/`FIRST_TIMER` 等外部关联在策略校验阶段直接拒绝。
- Decision (2026-12-28): 接纳采用两阶段事务：先以 `refined: false` 且不可消费的暂存状态创建/映射工单，确认 tracker 映射与 GitHub 标签/关系写入成功后原子切到 `refined: true`；失败保留可重试的非可执行状态或回滚，不允许部分可消费。
- Decision (2026-12-28): 不修改 `_bmad/method/scripts/tickets.py`。共享核心组合其既有 `add`/`pull`/`mirror`/`status` 契约并以物理 store 锁串行化，最终用 `status`/`trace` 验证树完整性。
- Decision (2026-12-28): 现有 epic 归属只接受有效且已存在的 epic 与 `covers` 需求 ID；不得为外部想法虚构 requirement ID，目标无效或歧义时 fail-closed。默认独立 `backlog`，不得自动创建新 epic。
- Decision (2026-12-28): 原始外部 issue 正文保持为来源记录，未接纳时不会变成工单；接纳后本地工单是事实源，issue 作为标签/状态/依赖/评论协作镜像，禁止任何远端到本地正文的自动写回。
- Decision (2026-12-28): 人工与 Autopilot 共用 `skills/bmad-gh-idea-intake` 的确定性接纳/映射核心；Autopilot 安装逐字节一致的脚本副本，不新增模型调用、workflow 权限或 secret，模型密钥仍只属于 consume。
- Decision (2026-12-28): `hitl = true` 用于高风险、spike 或需人工决策的接纳结果；本规划新增的实现工单全量设置为 `hitl: true` 并在 GitHub 标记 `hitl` 与 `autopilot:paused`，防止实施前被自动消费。
