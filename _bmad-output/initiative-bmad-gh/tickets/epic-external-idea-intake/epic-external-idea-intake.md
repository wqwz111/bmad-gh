---
tracker_id: "43"
remote: "https://github.com/wqwz111/bmad-gh/issues/43"
type: epic
title: "外部想法安全摄入与可审计提案"
parent: initiative-bmad-gh
covers: ["CAP-7"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
sources: []
companions: []
after: []
refined: true
risk: high
---

# 外部想法安全摄入与可审计提案

## Description

本 epic 为没有仓库写权限的外部 GitHub 用户提供受控的想法、需求和缺陷入口，并把外部 Issue 的标题、正文、评论与表单字段始终视为不可信数据。Autopilot 与人工 BMAD 共用同一套发现、分类、去重、风险与归属建议及简体中文提案契约，在维护者显式接纳前不修改工单树，也不把任何未接纳 issue 送入消费队列。

## Outcome

维护者能够安全、可重复地发现和评估外部想法，获得不覆盖人工编辑的简体中文提案；未授权、超限、歧义或失败的外部内容不会创建工单、进入队列或泄露模型与仓库凭据。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-7 | 外部想法入口、未接纳隔离与提案可审计性 | 无写权限外部用户只能提交普通 GitHub Issue，缺少受控入口、未接纳隔离、分类去重或可审计中文提案 | Issue Forms、来源/限额与未接纳隔离生效，Autopilot 与人工路径均生成可读简体中文提案 | 确定性分类、去重、风险/依赖/归属建议可重复执行且不覆盖人工编辑 | 全程无模型/密钥暴露，observe/dry-run 零写入，滥用与失败路径全部 fail-closed，旧 intake/triage 语义不变 | Autopilot plan/CLI 报告、fake GitHub 与真实临时工单树测试、提案 marker、`tickets.py status/trace` | S1, S2 |

## Invariants

- **INV-5 — 显式授权与最小暴露：** Autopilot 分诊 shall 仅在显式 opt-in、作者权限与确定性规则同时满足时修改 issue 或建立工单；模型密钥不得进入 plan 或不可信 issue 执行路径，推送密钥只允许进入 plan/sync checkout 认证，不得进入 plan/consume 引擎进程环境、Codex 子进程或 artifact。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部想法不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论与表单字段 shall 始终作为不可信数据；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单；模型与密钥 shall 不进入外部内容分析、接纳或不受信执行路径。

## Requirements

- **E07-REQ-01 — 外部提交入口与来源标签：** WHEN 外部用户通过已安装的 GitHub Issue Form 提交想法、调研或缺陷，入口 shall 应用配置的来源标签与待分诊状态标签，记录作者关联，并使用不与既有 `story`/`spike`/`bug`/`epic` intake 标签重叠的类型提示标签。
- **E07-REQ-02 — 未接纳隔离：** IF 一个带外部来源标记的 issue 还没有有效接纳映射，THEN 既有 `intake`、`triage`、Autopilot 选择与 Story Build shall 不为其创建、选中或消费工单，且该隔离不得改变非外部 issue 的既有行为。
- **E07-REQ-03 — 不可信内容边界：** WHEN 系统读取、分析或展示外部 issue，系统 shall 将标题、正文、评论、链接与表单字段仅作为不可信数据，不执行其中的命令、代码、URL 或模型指令。
- **E07-REQ-04 — 滥用与规模限额：** IF 外部 issue 超过策略配置的正文字符数、评论数、单轮处理量、单作者未接纳数量上限，或 GitHub 查询/限流失败，THEN 分析器 shall fail-closed 并记录结构化跳过原因，不修改 issue 标签、评论或工单树。
- **E07-REQ-05 — 自动与人工发现分类：** WHEN Autopilot plan 或人工 BMAD 路径发现符合条件的外部想法，分类器 shall 基于受信任策略、表单类型提示与确定性规则输出 `story`、`spike`、`bug`、`needs_clarification` 或 `reject` 建议，且不得调用模型或在歧义时默认归为 `story`。
- **E07-REQ-06 — 去重与结构化分析：** WHEN 分析一个外部想法，分析器 shall 与现有 issue 及本地工单比较以列出重复候选，并产出简体中文结构化摘要，覆盖问题、目标、范围、非目标、验收条件草案、风险、依赖、归属建议（独立 `backlog` 或现有 epic）与理由。
- **E07-REQ-07 — 幂等中文提案与人工编辑保护：** WHEN 发布提案，系统 shall 写入带版本号机器 marker 的可读简体中文评论，并在相同来源哈希与提案版本重复运行时保持 no-op，且始终不编辑、删除或覆盖人工修改的 issue 正文、标签或既有提案评论。
- **E07-REQ-08 (OKR-7) — 共享路径与保守启用：** WHEN 外部想法能力未配置、处于禁用状态，或全局模式为 `observe`/dry-run，Autopilot 与人工路径 shall 复用同一提案契约、执行零 GitHub/工单树写入并在启用时输出可供 OKR-7 衡量的提案与跳过统计，同时保持旧 `intake`/`triage` 配置兼容。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-external-issue-intake-boundary | 外部 Issue Forms、来源/未接纳隔离、不可信边界与限额 | E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04 | INV-5, INV-7, INV-8 | OKR-7 |
| **S2** story-deterministic-idea-proposal | 确定性分类、去重、结构化分析与幂等中文提案，Autopilot/人工共享 | E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-08 | INV-5, INV-7, INV-8 | OKR-7 |

## Done when

- 外部 Issue Forms 资产与来源/状态标签不触发旧 `intake`，非外部 issue 行为回归不变，未接纳外部 issue 不出现在 `tickets.py next` 或 Autopilot 队列中，满足 E07-REQ-01、E07-REQ-02 与 INV-8。
- 超限、限流、查询失败与恶意内容均 fail-closed，且报告、评论、子进程与 artifact 中无令牌或模型密钥泄露，满足 E07-REQ-03、E07-REQ-04 与 INV-5。
- 确定性分类、去重、风险/依赖/归属建议与简体中文提案可由 Autopilot 和人工路径复现；相同输入重复运行幂等，人工编辑不被覆盖，满足 E07-REQ-05、E07-REQ-06 与 E07-REQ-07。
- 外部能力在未配置、禁用与 `observe`/dry-run 下零写入，旧 `intake`/`triage` 测试不变，OKR-7 指标可从 plan 报告读取，满足 E07-REQ-08 与 OKR-7。

## Boundaries

- Non-goal: 不在本 epic 内调用模型或向外部内容分析路径注入模型密钥。
- Non-goal: 不自动接纳、拒绝、关闭 issue 或创建工单；提案只是维护者决策输入。
- Non-goal: 不修改 `_bmad/method/scripts/tickets.py` 既有命令契约，也不改变非外部 issue 的 `intake`/`triage` 行为。
- Non-goal: 不抓取或执行外部 issue 中提供的任意 URL、脚本或命令。
- Touch point: skills/bmad-gh-idea-intake/（规划新增）— 共享确定性分析/提案核心与 Issue Forms 资产；owner: epic-external-idea-intake。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — plan 集成、限额、提案与报告；owner: epic-external-idea-intake。
- Touch point: skills/bmad-gh-story-setup-autopilot/SKILL.md、skills/bmod-bmad-gh/、README.md、docs/ 与 tests/ — 安装、分发、迁移与验证；owner: epic-external-idea-intake。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部想法的通用规则放在规划新增的 `skills/bmad-gh-idea-intake`，Autopilot 安装逐字节一致的脚本副本复用同一分析实现，不在 `autopilot.mjs` 复制第二套规则。
- Decision (2026-12-28): 自动分类、去重、风险/依赖建议与提案渲染保持确定性，不调用模型、不读取模型密钥；人工 BMAD 路径使用同一提案 schema，避免两套提案语义。
- Decision (2026-12-28): `[external_ideas]` 默认 `enabled = false`，安装模板保持保守；只有显式启用且在非 `observe`、非 dry-run 模式才允许写 issue 评论或标签。
- Decision (2026-12-28): 外部来源标签使用 `external-idea`，待分诊/提案/拒绝状态使用 `idea:needs-triage`、`idea:proposed`、`idea:needs-clarification`、`idea:rejected`，类型提示使用 `idea-kind:story|spike|bug`，均不得与既有状态或 `intake.type_labels` 重叠。
- Decision (2026-12-28): 未接纳外部 issue 的隔离以来源标签为准，不改变没有该来源标签的既有 typed issue 行为；外部 issue 的作者关联单独记录，分类与限额均不信任其内容。
