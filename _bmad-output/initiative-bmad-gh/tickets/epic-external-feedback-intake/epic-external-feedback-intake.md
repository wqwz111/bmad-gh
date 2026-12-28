---
tracker_id: "43"
remote: "https://github.com/wqwz111/bmad-gh/issues/43"
type: epic
title: "外部反馈入口与模型驱动提案"
parent: initiative-bmad-gh
covers: ["CAP-7"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# 外部反馈入口与模型驱动提案

## Description

本 epic 为没有仓库写权限的外部 GitHub 用户提供受控的反馈入口，覆盖 bug 报告、功能建议、spike/调研与其他待评估输入，并把外部 Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段始终视为不可信数据。来源判定优先使用 GitHub 可信元数据与已配置的 Issue Form/template 来源特征，标签只保留单一可配置的 `feedback:*` 状态/触发族。外部反馈的全部语义分析由配置模型直接承担：分类、去重候选、摘要、范围/非目标、验收条件、风险/依赖与归属建议均不由关键词、规则分类器、规则去重或规则摘要生成。系统仅保留授权、限额、不可信内容隔离、schema/allowlist 校验、幂等、状态机与原子写回、密钥隔离等非语义硬边界；模型只在隔离只读上下文中输出提案数据，不能接纳、拒绝、关闭、授权或修改工单树。维护者显式接纳前，系统不修改工单树，也不把任何未接纳 issue 送入消费队列。现有 Autopilot `plan` 不接收模型密钥；外部反馈由独立只读收集-分析-写回步骤/job/CLI 处理，分析上下文不持有 GitHub/Deploy/consume 密钥，结构化提案交给无模型密钥的写回阶段。

## Outcome

维护者能够安全、可重复地发现和评估外部反馈，获得由配置模型直接生成、经 schema/allowlist/边界校验且不覆盖人工编辑的简体中文提案；未授权、超限、歧义、恶意内容、模型失败、输出不合规或隔离边界不满足时均 fail-closed 或跳过并记录原因（可重试模型），不会回退到规则分析，也不会创建工单、进入队列或泄露模型与仓库凭据。模型只能提供提案数据，不能替代维护者决策。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-7 | 外部反馈入口、未接纳隔离与模型驱动提案可审计性 | 无写权限外部用户只能提交无结构 GitHub Issue，缺少可信来源判定、未接纳隔离、模型驱动的 bug/功能/spike 分类去重与可审计中文提案 | bug/feature/spike/其他 Issue Forms、可信元数据来源判定、最小状态标签、限额与未接纳隔离生效，Autopilot 与人工路径均经配置模型生成可读简体中文提案 | 模型直接生成 bug/story/spike/需澄清/疑似重复/拒绝分类、重复候选、摘要、范围/非目标、验收条件、风险/依赖与归属建议，保留复现/环境/严重程度，重复运行幂等且不覆盖人工编辑 | Autopilot 模型只在独立只读上下文运行，无 GitHub 写权限/仓库写 token、无 shell/git/gh/仓库写工具，模型密钥只注入该上下文，输出经 schema/allowlist 校验后交给无模型密钥的写回阶段，失败 fail-closed/跳过且不回退规则；模型不得接纳或写回，observe/dry-run 零写入，旧 intake/triage 语义不变 | Issue Forms/策略与 fake GitHub/真实临时工单树测试、隔离模型与密钥哨兵测试、schema/allowlist 与模型失败无规则回退测试、提案 marker、`tickets.py status/trace` | S1, S2, S3 |

## Invariants

- **INV-5 — 显式授权与最小暴露：** Autopilot 既有 typed-issue intake/triage 与外部反馈处理 shall 仅在显式 opt-in、作者权限与既定授权/限额硬边界满足时修改 issue 或工单树；外部反馈的语义分析唯一由配置模型承担，该模型只可运行在只读、无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具的最小隔离上下文中，其模型密钥只注入该分析上下文，不得进入接纳、授权、工单写回、plan/consume 控制面或 artifact；推送密钥只允许进入 plan/sync checkout 认证，既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则保持不变，且与外部反馈分析密钥分离。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部反馈不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段 shall 始终作为不可信数据；系统 shall 先将其封装为不可信数据信封再交给 INV-5 的隔离只读模型，模型输出仅作为提案数据，经 schema/allowlist/边界校验后由确定性代码写入状态或评论，模型不得自动接纳、拒绝、关闭、授权或修改工单树；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单，接纳前仅按非语义硬边界复核来源元数据、提案 schema/哈希/版本、请求类型与目标引用，不重新执行或回退为规则式语义分类。

## Requirements

- **E07-REQ-01 — 外部反馈 Issue Forms 与不可信字段：** WHEN 仓库启用外部反馈入口，系统 shall 提供至少 bug、功能建议、spike/调研与其他 Issue Forms，并将提交中的复现步骤、预期/实际、环境/版本、日志、问题、目标、时间盒与决策问题等表单字段仅作为不可信数据保存与解析。
- **E07-REQ-02 — 可信来源判定与最小状态标签：** WHEN 入口识别外部反馈，系统 shall 优先依据 `author_association`、作者仓库权限、仓库/issue 元数据与已配置的 Issue Form/template 来源特征判定来源，并仅以单一可配置状态标签族（`feedback:new`、`feedback:proposed`、`feedback:needs-clarification`，每 issue 至多一个）作为用户可见触发/状态标记，不以标签作为授权依据，也不在接纳前写入 `story`/`spike`/`bug`/`epic`/`triage` 或重复类型标签。
- **E07-REQ-03 — 未接纳隔离与兼容：** IF 外部反馈尚无有效接纳映射，THEN 既有 `intake`、`triage`、Autopilot 选择与 Story Build shall 不创建、选中或消费对应工单，即使该 issue 被人工添加类型标签或状态标签被移除；禁用该能力或非外部反馈 issue 保持原有行为。
- **E07-REQ-04 — 不可信内容与禁止执行：** WHEN 系统读取、分析、展示或转发外部反馈，系统 shall 将标题、正文、评论、链接、复现步骤、日志与表单字段仅作为不可信数据封装，不执行其中的命令、脚本、URL 或模型指令，也不将其作为系统指令或可信策略输入。
- **E07-REQ-05 — 限额与失败 fail-closed：** IF 外部反馈超过策略配置的正文字符数、评论数、单轮处理量或单作者未接纳数量上限，或 GitHub 查询/限流/来源元数据查询失败，THEN 反馈核心 shall fail-closed、记录结构化跳过原因，且不修改 issue 标签、评论或工单树。
- **E07-REQ-06 — 模型唯一语义分析与缺陷结构化：** WHEN 外部反馈通过限额与来源校验，系统 shall 仅由已配置模型直接生成 `story`/`spike`/`bug`/`needs_clarification`/`duplicate_suspected`/`reject` 分类、摘要、范围/非目标、验收条件、风险/`hitl`、依赖与归属建议，并为 bug 生成复现步骤、预期/实际、环境/版本、日志摘要、严重程度提示与可验证回归验收草案；关键词匹配、规则分类器、规则去重、规则摘要或任何规则回退不得生成或补全这些字段。
- **E07-REQ-07 — 模型去重、风险与归属建议：** WHEN 模型分析外部反馈，模型 shall 对照只读的既有 issue 与本地工单生成带理由和置信度的重复候选，并给出风险、`hitl`、依赖与目标位置建议（默认独立 `backlog` 或已存在且需求可验证的 epic），且不得自动关闭、合并、拒绝或接纳。
- **E07-REQ-08 — 模型失败与校验失败 fail-closed：** IF 模型未配置或配置无效、调用失败或超时、输出不符合共享 JSON schema/allowlist、隔离边界不满足或安全校验失败，THEN 系统 shall fail-closed 或跳过并记录结构化原因，允许按策略重试模型，但不得套用关键词/规则分类、规则去重、规则摘要或任何规则回退结果，也不得产生部分写入。
- **E07-REQ-09 — 幂等中文提案与人工编辑保护：** WHEN 发布提案，系统 shall 写入带版本号机器 marker 的可读简体中文提案（含模型生成的分类、摘要、缺陷复现/环境/严重程度、重复候选、风险/`hitl`、依赖、目标与理由），在来源哈希、策略哈希、模型 profile/角色与 schema 版本相同时保持 no-op，且不编辑、删除或覆盖人工修改的 issue 正文、标签或既有评论。
- **E07-REQ-10 — 隔离只读模型执行与写回交接：** WHEN Autopilot 调用外部反馈分析模型，系统 shall 在独立只读分析步骤/job/CLI 中执行，该上下文无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具且不接收 GitHub/Deploy/consume 密钥，模型密钥只注入该分析上下文，全部输入封装为不可信数据，模型输出仅作为提案数据交给无模型密钥的确定性写回阶段校验后写入状态或评论，模型不得直接接纳、拒绝、关闭、授权或修改工单树。
- **E07-REQ-11 — 双路径共享模型提案契约：** WHEN 人工 BMAD 或 Autopilot 路径处理外部反馈，两条路径 shall 复用同一模型驱动的提案 schema、schema/allowlist 校验器、状态机与渲染器；人工路径使用宿主模型，Autopilot 路径使用显式配置的 model profile/role，写回阶段仅按非语义硬边界校验并落盘模型提案。
- **E07-REQ-12 (OKR-7) — 保守启用、零写入与测量：** WHEN 外部反馈能力未配置、被禁用或处于 `observe`/dry-run，系统 shall 保持旧 `intake`/`triage` 行为并执行零 GitHub/工单树写入；启用时未配置有效 model profile/role 则 fail-closed，并输出可供 OKR-7 衡量的提案、分类、跳过、模型重试与 schema 拒绝统计。

## State Machine

| 状态 | 进入条件 | 允许转换 | 写回边界 |
| --- | --- | --- | --- |
| `feedback:new` | Issue Form 提交、来源变化、未接纳重开或先前模型分析失败待重试 | 模型返回有效提案 → `feedback:proposed`；模型判断需澄清 → `feedback:needs-clarification`；模型失败、输出不合规、隔离或安全校验失败 → 保持 `feedback:new` 并记录跳过原因（可重试模型） | `observe`/dry-run 只输出报告；失败不写提案、标签或评论，不套用规则结果 |
| `feedback:needs-clarification` | 模型输出有效但信息不足、类型/信号冲突或目标不清 | 澄清后模型重跑有效 → `feedback:proposed`；授权维护者拒绝或按重复关闭 → closed；模型运行失败 → 保持当前状态并记录跳过 | 不允许接纳；模型失败、超限、限流或查询失败不写入 |
| `feedback:proposed` | 已发布通过 schema/allowlist/边界校验的模型提案，含分类、摘要、缺陷字段、重复候选、风险与目标 | 授权维护者执行 `/bmad accept-feedback` 并指定 story/spike/bug → accepted（移除 `feedback:*` 并切换正常类型/风险/状态标签）；维护者拒绝或按重复关闭 → closed；来源、策略、模型 profile/角色或 schema 变化 → 标记过期并回到 `feedback:new` 重新由模型分析 | 模型、标签或普通评论不能触发状态变更；旧提案过期后不可接纳；人工编辑保留 |
| accepted | 接纳映射与 GitHub 镜像成功 | 进入本地工单生命周期 | 外部编辑、关闭或重开不静默改写；冲突时报告或暂停 |
| closed | 未接纳被拒绝、按重复关闭或外部关闭 | 未接纳重开 → `feedback:new` 并由模型重新分析；已接纳重开按 INV-9 | 未接纳关闭不创建工单，不新增 `feedback:*` 终止标签 |

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-feedback-intake-boundary | bug/feature/spike/其他 Issue Forms、可信元数据来源判定、最小状态标签、未接纳隔离、不可信边界与限额 | E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05 | INV-5, INV-7, INV-8 | OKR-7 |
| **S2** story-feedback-analysis-and-proposal | 模型直接生成分类、bug 复现/环境/严重程度、摘要、范围/非目标、验收条件、去重候选、风险/依赖与归属建议，失败 fail-closed，幂等中文提案 | E07-REQ-06, E07-REQ-07, E07-REQ-08, E07-REQ-09 | INV-5, INV-7, INV-8 | OKR-7 |
| **S3** story-isolated-model-feedback-analysis | 独立只读模型分析步骤/job/CLI、结构化写回交接、人工 BMAD 与 Autopilot 共享提案契约、模型密钥隔离与保守启用 | E07-REQ-10, E07-REQ-11, E07-REQ-12 | INV-5, INV-7, INV-8 | OKR-7 |

## Done when

- bug/feature/spike/其他 Issue Forms 与单一可配置 `feedback:*` 状态族生效，来源判定优先使用可信元数据且标签不是唯一边界；接纳前不写类型标签，未接纳外部反馈不会被旧 `intake`/`triage`/队列消费，非反馈与禁用配置行为不变，满足 E07-REQ-01 至 E07-REQ-03 与 INV-8。
- 超限、限流、元数据查询失败与恶意内容均 fail-closed，且不执行外部命令/脚本/URL，报告、评论、子进程与 artifact 中无令牌或模型密钥泄露，满足 E07-REQ-04、E07-REQ-05 与 INV-5。
- 配置模型是唯一语义分析引擎，直接生成分类、摘要、范围/非目标、验收条件、风险/依赖、归属建议与 bug 复现/环境/严重程度及重复候选；模型缺失、失败、schema 不合规、隔离或安全校验失败均 fail-closed/跳过并记录原因，不回退关键词/规则结果；Autopilot 与人工路径复用同一提案契约，重复运行幂等且人工编辑不被覆盖，满足 E07-REQ-06 至 E07-REQ-09 与 E07-REQ-11。
- Autopilot 外部反馈分析在独立只读上下文运行，无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具，模型密钥只注入该上下文；结构化结果交给无模型密钥的写回阶段，模型不能接纳、拒绝、关闭、授权或修改工单树；既有 Autopilot consume 模型密钥隔离保持不变，满足 E07-REQ-10 与 INV-5。
- 外部能力在未配置、禁用与 `observe`/dry-run 下零写入，启用但缺少有效 model profile/role 时 fail-closed，旧配置与测试兼容，OKR-7 指标可从 plan/CLI 报告读取，满足 E07-REQ-12 与 OKR-7。

## Boundaries

- Non-goal: 不在本 epic 内自动接纳、拒绝、关闭 issue 或创建工单；模型不得直接写回 GitHub、参与授权或修改工单树。
- Non-goal: 不保留关键词/规则分类器、规则去重、规则摘要或任何规则式语义回退，也不以这类结果补全模型失败时的提案。
- Non-goal: 不执行外部反馈中的复现命令、脚本、链接或模型指令，也不抓取外部 URL。
- Non-goal: 不引入多族来源/类型提示标签，不修改 `_bmad/method/scripts/tickets.py` 既有命令契约，也不改变非外部 issue 的 `intake`/`triage` 行为。
- Non-goal: 不在分析步骤之外注入外部反馈模型密钥，不向写回、接纳、授权、plan 或 consume 路径暴露该密钥，不改变现有 Autopilot consume 的模型密钥隔离原则。
- Touch point: skills/bmad-gh-feedback-intake/（规划新增）— 外部反馈 Issue Forms 资产、模型提案 schema/allowlist 校验与渲染、隔离只读模型分析 CLI、非语义状态/写回核心与人工 BMAD 入口；owner: epic-external-feedback-intake。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、独立只读分析 job/CLI 与工作流模板、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — plan 集成、独立分析/写回交接、模型 profile/角色、限额、提案与安全边界；owner: epic-external-feedback-intake。
- Touch point: skills/bmad-gh-story-setup-autopilot/SKILL.md、skills/bmod-bmad-gh/、README.md、docs/ 与 tests/ — 安装、分发、迁移与验证；owner: epic-external-feedback-intake。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射、模型 profile、密钥隔离与安全边界
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部反馈范围覆盖 bug、功能建议、spike/调研与其他待评估输入；Issue Forms 至少提供 bug（复现步骤、预期/实际、环境/版本、日志、严重程度提示）、功能建议、spike/调研与通用反馈，所有字段只作为不可信数据。
- Decision (2026-12-28): 外部反馈的语义分析唯一由配置模型承担；分类、去重候选、摘要、范围/非目标、验收条件、风险/依赖、bug 复现/环境/严重程度与归属建议全部由模型直接生成，不保留关键词/规则分类器、规则去重、规则摘要或规则回退。
- Decision (2026-12-28): 仅保留必要的非语义硬边界——授权（仅维护者显式接纳）、输入规模/频率限额、不可信内容隔离、结构化输出 schema/allowlist 校验、幂等、状态机与原子写回、密钥隔离；它们不得承担分类、去重、摘要、范围/非目标、验收条件或归属判断。
- Decision (2026-12-28): 人工 BMAD 路径使用宿主模型，Autopilot 使用显式配置的 model profile/角色；两条路径复用同一模型提案 schema、schema/allowlist 校验器、状态机与渲染器，写回阶段只做非语义校验与落盘。
- Decision (2026-12-28): Autopilot 现有 plan 不接收模型密钥；外部反馈采用独立只读分析 job/CLI 与无模型密钥的写回阶段：只读收集步骤生成封装后的不可信输入 artifact，隔离分析步骤只持有外部反馈专用模型密钥且无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具、不接收 GitHub/Deploy/consume 密钥，输出严格 JSON proposal artifact 后由最小权限写回阶段校验并写状态或评论；写回 job 仅授予更新提案状态/评论所需的 `issues: write`，不授予 `contents: write` 或模型密钥。既有 Autopilot consume 为其实现/评审注入自身模型密钥的隔离规则保持不变，且与外部反馈分析密钥分离。
- Decision (2026-12-28): 模型失败、输出不符合 schema/allowlist、隔离边界不满足或安全校验失败时直接 fail-closed/跳过并记录原因，可按策略重试模型；不得套用规则结果或产生部分标签、评论、工单树写入。
- Decision (2026-12-28): 来源判定优先使用 GitHub 可信元数据（`author_association`、作者仓库权限、仓库/issue 元数据）与已配置的 Issue Form/template 来源特征；若宿主 API 不提供不可伪造的模板 ID，则固定字段结构仅作为不可信来源提示，不能绕过作者元数据校验。标签只保留单一可配置状态族 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification`，每 issue 至多一个，不新增来源标签或类型提示标签，也不把标签作为授权依据。
- Decision (2026-12-28): `[external_feedback]` 默认 `enabled = false`，配置状态标签、来源作者关联、大小/评论/单轮/单作者限额、接纳允许列表与 `[external_feedback.analysis]`；已启用时必须配置有效 model profile/角色，否则 fail-closed；不提供规则分析模式或规则回退配置；只有显式启用且非 `observe`/dry-run 才允许写 issue 评论或状态标签。
- Decision (2026-12-28): 外部提供的 P0-P3/blocker/high 等严重程度仅作为不可信提示，不自动套用既有严重程度标签；模型提案给出风险/`hitl` 建议与理由，接纳时由维护者确认，安全、数据丢失、严重回归或范围不清建议高风险与 `hitl=true`。
- Decision (2026-12-28): 未接纳隔离由可信反馈 marker、状态标签、表单来源特征与接纳映射共同维持；移除单个标签不会把已有外部反馈记录放回旧 `intake`/`triage` 队列；模型失败时保持未接纳状态且不生成规则提案。
