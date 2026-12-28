---
tracker_id: "43"
remote: "https://github.com/wqwz111/bmad-gh/issues/43"
type: epic
title: "外部反馈安全入口与可审计提案"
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

# 外部反馈安全入口与可审计提案

## Description

本 epic 为没有仓库写权限的外部 GitHub 用户提供受控的反馈入口，覆盖 bug 报告、功能建议、spike/调研与其他待评估输入，并把外部 Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段始终视为不可信数据。来源判定优先使用 GitHub 可信元数据与已配置的 Issue Form/template 来源特征，标签只保留单一可配置的状态/触发族。纯确定性规则对自由文本外部反馈的分类、复现整理与摘要质量有限，因此提供默认关闭的可选隔离只读模型辅助分析与人工 BMAD 路径；授权、限额、状态机、校验与写回仍是确定性硬边界。维护者显式接纳前，系统不修改工单树，也不把任何未接纳 issue 送入消费队列。

## Outcome

维护者能够安全、可重复地发现和评估外部反馈，获得分类准确、包含缺陷复现与风险信息且不覆盖人工编辑的简体中文提案；未授权、超限、歧义、恶意内容或模型失败不会创建工单、进入队列或泄露模型与仓库凭据。模型只能提供经过确定性校验的建议，不能替代维护者决策。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-7 | 外部反馈入口、未接纳隔离与提案可审计性 | 无写权限外部用户只能提交无结构 GitHub Issue，缺少可信来源判定、未接纳隔离、bug/功能/spike 分类去重与可审计中文提案 | bug/feature/spike Issue Forms、可信元数据来源判定、最小状态标签、限额与未接纳隔离生效，Autopilot 与人工路径均生成可读简体中文提案 | 确定性规则可识别 bug/feature/spike/需澄清/疑似重复/拒绝，保留复现/环境/严重程度/重复候选，重复运行幂等且不覆盖人工编辑 | 可选模型辅助只在只读、无 GitHub 写权限/写 token、无 shell 的隔离上下文运行，输出经严格校验且失败可回退；模型不得接纳或写回，observe/dry-run 零写入，旧 intake/triage 语义不变 | Issue Forms/策略与 fake GitHub/真实临时工单树测试、隔离模型哨兵与 schema 校验测试、提案 marker、`tickets.py status/trace` | S1, S2, S3 |

## Invariants

- **INV-5 — 显式授权与最小暴露：** Autopilot 分诊与外部反馈处理 shall 仅在显式 opt-in、作者权限与确定性策略同时满足时修改 issue 或工单树；外部反馈分析模型只可出现在只读、无 GitHub 写权限、无仓库写 token、无 shell/仓库写工具的最小隔离上下文中，其模型密钥只注入该步骤，不得进入接纳、授权、工单写回、plan/consume 控制面或 artifact；推送密钥只允许进入 plan/sync checkout 认证，既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则保持不变。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部反馈不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段 shall 始终作为不可信数据；模型只可在 INV-5 的隔离只读上下文中读取封装后的不可信数据，且模型输出不得自动接纳、拒绝、关闭、授权或修改工单树；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单，接纳前 shall 以确定性策略复核来源、提案哈希、类型与目标。

## Requirements

- **E07-REQ-01 — 外部反馈 Issue Forms 与不可信字段：** WHEN 仓库启用外部反馈入口，系统 shall 提供至少 bug、功能建议、spike/调研与其他 Issue Forms，并将提交中的复现步骤、预期/实际、环境/版本、日志、问题、目标、时间盒与决策问题等表单字段仅作为不可信数据保存与解析。
- **E07-REQ-02 — 可信来源判定与最小状态标签：** WHEN 入口识别外部反馈，系统 shall 优先依据 `author_association`、作者仓库权限、仓库/issue 元数据与已配置的 Issue Form/template 来源特征判定来源，并仅以单一可配置状态标签族（`feedback:new`、`feedback:proposed`、`feedback:needs-clarification`，每 issue 至多一个）作为用户可见触发/状态标记，不以标签作为授权依据，也不在接纳前写入 `story`/`spike`/`bug`/`epic`/`triage` 或重复类型标签。
- **E07-REQ-03 — 未接纳隔离与兼容：** IF 外部反馈尚无有效接纳映射，THEN 既有 `intake`、`triage`、Autopilot 选择与 Story Build shall 不创建、选中或消费对应工单，即使该 issue 被人工添加类型标签或状态标签被移除；禁用该能力或非外部反馈 issue 保持原有行为。
- **E07-REQ-04 — 不可信内容与禁止执行：** WHEN 系统读取、分析、展示或转发外部反馈，系统 shall 将标题、正文、评论、链接、复现步骤、日志与表单字段仅作为不可信数据封装，不执行其中的命令、脚本、URL 或模型指令。
- **E07-REQ-05 — 限额与失败 fail-closed：** IF 外部反馈超过策略配置的正文字符数、评论数、单轮处理量或单作者未接纳数量上限，或 GitHub 查询/限流/来源元数据查询失败，THEN 反馈核心 shall fail-closed、记录结构化跳过原因，且不修改 issue 标签、评论或工单树。
- **E07-REQ-06 — 确定性分类与缺陷结构化：** WHEN 外部反馈通过限额与来源校验，确定性分析器 shall 基于受信任策略、表单结构与规则输出 `story`、`spike`、`bug`、`needs_clarification`、`duplicate_suspected` 或 `reject` 建议，并为 bug 提取复现步骤、预期/实际、环境/版本、日志摘要、影响/严重程度提示与可验证验收条件草案；字段缺失、信号冲突或分类歧义时输出 `needs_clarification`，不得默认归为 `story`。
- **E07-REQ-07 — 去重、风险与归属建议：** WHEN 分析外部反馈，分析器 shall 与现有 issue 及本地工单比较并列出带理由和置信度的重复候选，给出风险、`hitl`、依赖与目标位置建议（默认独立 `backlog` 或已存在且需求可验证的 epic），且不得自动关闭、合并、拒绝或接纳。
- **E07-REQ-08 — 可选隔离模型辅助分析：** WHEN 维护者启用并配置模型辅助分析，模型 shall 仅在只读、无 GitHub 写权限/仓库写 token、无 shell/仓库写工具的最小隔离上下文中分析封装后的不可信数据，模型密钥只注入该步骤，输出须经严格 JSON schema、allowlist 与确定性策略校验，失败时回退确定性结果或跳过，且模型不得接纳、拒绝、关闭、授权或修改工单树。
- **E07-REQ-09 — 幂等中文提案与人工编辑保护：** WHEN 发布提案，系统 shall 写入带版本号机器 marker 的可读简体中文提案（含分类、缺陷复现/环境/严重程度、重复候选、风险/`hitl`、依赖、目标与理由），在来源哈希、策略哈希、分析模式与 profile 相同时保持 no-op，且不编辑、删除或覆盖人工修改的 issue 正文、标签或既有评论。
- **E07-REQ-10 — 双路径共享契约与人工 BMAD：** WHEN Autopilot 或人工 BMAD 路径处理外部反馈，两条路径 shall 复用同一提案 schema、确定性校验器、状态机和渲染器；人工路径可使用宿主模型起草或细化提案，但不得绕过不可信内容边界、严格校验与维护者显式接纳。
- **E07-REQ-11 (OKR-7) — 保守启用、零写入与测量：** WHEN 外部反馈能力未配置、被禁用或处于 `observe`/dry-run，系统 shall 保持旧 `intake`/`triage` 行为并执行零 GitHub/工单树写入；模型辅助关闭但功能已显式启用时仍执行确定性提案路径，并输出可供 OKR-7 衡量的提案、分类、跳过、回退与模型校验统计。

## State Machine

| 状态 | 进入条件 | 允许转换 | 写回边界 |
| --- | --- | --- | --- |
| `feedback:new` | Issue Form 提交、来源变化或未接纳 issue 重开 | 分析有效 → `feedback:proposed`；字段缺失、类型冲突或目标不清 → `feedback:needs-clarification` | `observe`/dry-run 只输出报告，不写标签、评论或工单 |
| `feedback:needs-clarification` | schema 不完整、类型/信号冲突、目标不清或无法形成可决策提案 | 澄清后重跑有效 → `feedback:proposed`；授权维护者拒绝或按重复关闭 → closed | 不允许接纳；超限、限流或查询失败不写入 |
| `feedback:proposed` | 已发布通过校验的提案，含分类、缺陷字段、重复候选、风险与目标 | 授权维护者执行 `/bmad accept-feedback` 并指定 story/spike/bug → accepted（移除 `feedback:*` 并切换正常类型/风险/状态标签）；维护者拒绝或按重复关闭 → closed；来源或策略变化 → `feedback:new`/`feedback:needs-clarification` | 模型、标签或普通评论不能触发状态变更；人工编辑保留 |
| accepted | 接纳映射与 GitHub 镜像成功 | 进入本地工单生命周期 | 外部编辑、关闭或重开不静默改写；冲突时报告或暂停 |
| closed | 未接纳被拒绝、按重复关闭或外部关闭 | 未接纳重开 → `feedback:new` 并重新分析；已接纳重开按 INV-9 | 未接纳关闭不创建工单，不新增 `feedback:*` 终止标签 |

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-feedback-intake-boundary | bug/feature/spike/其他 Issue Forms、可信元数据来源判定、最小状态标签、未接纳隔离、不可信边界与限额 | E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05 | INV-5, INV-7, INV-8 | OKR-7 |
| **S2** story-feedback-analysis-and-proposal | 确定性分类（含 bug 复现/环境/严重程度与验收草案）、去重、风险/归属与幂等中文提案 | E07-REQ-06, E07-REQ-07, E07-REQ-09 | INV-5, INV-7, INV-8 | OKR-7 |
| **S3** story-isolated-model-feedback-analysis | 可选隔离只读模型辅助分析、严格校验/回退、人工 BMAD/Autopilot 共享契约与保守启用 | E07-REQ-08, E07-REQ-10, E07-REQ-11 | INV-5, INV-7, INV-8 | OKR-7 |

## Done when

- bug/feature/spike/其他 Issue Forms 与单一可配置 `feedback:*` 状态族生效，来源判定优先使用可信元数据且标签不是唯一边界；接纳前不写类型标签，未接纳外部反馈不会被旧 `intake`/`triage`/队列消费，非反馈与禁用配置行为不变，满足 E07-REQ-01 至 E07-REQ-03 与 INV-8。
- 超限、限流、元数据查询失败与恶意内容均 fail-closed，且不执行外部命令/脚本/URL，报告、评论、子进程与 artifact 中无令牌或模型密钥泄露，满足 E07-REQ-04、E07-REQ-05 与 INV-5。
- 确定性分析可区分 bug/story/spike/需澄清/疑似重复/拒绝，保留缺陷复现、环境/版本、严重程度、重复候选、风险与归属建议；Autopilot 与人工路径复现同一提案，重复运行幂等且人工编辑不被覆盖，满足 E07-REQ-06、E07-REQ-07、E07-REQ-09 与 E07-REQ-10。
- 可选模型辅助分析默认关闭；启用时只在无写权限/写 token/shell 的隔离只读步骤运行，模型密钥不进入接纳、写回或消费路径，输出经严格校验并可按策略回退确定性结果或跳过，模型不能接纳或修改工单树，满足 E07-REQ-08、E07-REQ-10 与 INV-5。
- 外部能力在未配置、禁用与 `observe`/dry-run 下零写入，旧配置与测试兼容，OKR-7 指标可从 plan/CLI 报告读取，满足 E07-REQ-11 与 OKR-7。

## Boundaries

- Non-goal: 不在本 epic 内自动接纳、拒绝、关闭 issue 或创建工单；模型不得直接写回 GitHub 或修改工单树。
- Non-goal: 不执行外部反馈中的复现命令、脚本、链接或模型指令，也不抓取外部 URL。
- Non-goal: 不引入多族来源/类型提示标签，不修改 `_bmad/method/scripts/tickets.py` 既有命令契约，也不改变非外部 issue 的 `intake`/`triage` 行为。
- Non-goal: 不在分析步骤之外注入外部反馈模型密钥，不改变现有 Autopilot consume 的模型密钥隔离原则。
- Touch point: skills/bmad-gh-feedback-intake/（规划新增）— 外部反馈表单资产、共享确定性分析/状态/提案核心、隔离模型适配器与人工 BMAD 入口；owner: epic-external-feedback-intake。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — plan 集成、限额、提案、可选隔离分析步骤与报告；owner: epic-external-feedback-intake。
- Touch point: skills/bmad-gh-story-setup-autopilot/SKILL.md、skills/bmod-bmad-gh/、README.md、docs/ 与 tests/ — 安装、分发、迁移与验证；owner: epic-external-feedback-intake。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部反馈范围覆盖 bug、功能建议、spike/调研与其他待评估输入；Issue Forms 至少提供 bug（复现步骤、预期/实际、环境/版本、日志、严重程度提示）、功能建议、spike/调研与通用反馈，所有字段只作为不可信数据。
- Decision (2026-12-28): 通用规则放在规划新增的 `skills/bmad-gh-feedback-intake`，Autopilot 安装逐字节一致的脚本副本复用同一分析实现，不在 `autopilot.mjs` 复制第二套规则。
- Decision (2026-12-28): 来源判定优先使用 GitHub 可信元数据（`author_association`、作者仓库权限、仓库/issue 元数据）与已配置的 Issue Form/template 来源特征；若宿主 API 不提供不可伪造的模板 ID，则固定字段结构仅作为不可信来源提示，不能绕过作者元数据校验。标签只保留单一可配置状态族 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification`，每 issue 至多一个，不新增来源标签或类型提示标签。
- Decision (2026-12-28): `[external_feedback]` 默认 `enabled = false`，并配置状态标签、来源作者关联、大小/评论/单轮/单作者限额与 `[external_feedback.analysis]`；只有显式启用且非 `observe`/dry-run 才允许写 issue 评论或状态标签。
- Decision (2026-12-28): 授权、限额、状态迁移、校验和写回保持确定性；模型辅助分析可选且默认关闭，只注入隔离只读步骤，模型输出不得直接发布，失败回退确定性结果或跳过。
- Decision (2026-12-28): 外部提供的 P0-P3/blocker/high 等严重程度仅作为不可信提示，不自动套用既有严重程度标签；提案给出建议风险/`hitl` 与理由，接纳时由确定性策略和维护者确认。
- Decision (2026-12-28): 未接纳隔离由可信反馈 marker、状态标签、表单来源特征与接纳映射共同维持；移除单个标签不会把已有外部反馈记录放回旧 `intake`/`triage` 队列。
