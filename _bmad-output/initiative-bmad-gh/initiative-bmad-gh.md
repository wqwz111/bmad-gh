---
tracker_id: ""
type: initiative
title: "bmad-gh 插件持续演进"
parent: ""
covers: []
okrs: ["OKR-1", "OKR-2", "OKR-3", "OKR-4", "OKR-5", "OKR-6", "OKR-7", "OKR-8"]
sources: []
companions: []
after: []
risk: high
---

# bmad-gh 插件持续演进

## Description

本 initiative 将 bmad-gh 从可用的 BMAD v7 插件推进为具备多宿主兼容验证、可靠 GitHub 同步和可重复发布运营能力的模块，并扩展受控的外部反馈入口，使无写权限用户提交的 bug、功能建议、spike/调研与其他反馈经安全提案与维护者显式接纳后进入同一工单树。范围覆盖当前 Codex、OpenCode v2 与 BMAD 模块入口，不引入 BMAD v7 之外的兼容承诺。

## Outcome

维护者能够在每次变更中自动证明现有宿主技能注册保持可用，以统一门禁可靠地同步工单状态和准备 0.2.0 发布，并在不可信外部内容与既有交付流程之间保持隔离，把经显式接纳的外部反馈转化为可执行工单。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | 宿主兼容验证的可重复性 | OpenCode v2 真实宿主加载仅能手工验证 | CI 对 OpenCode v2 执行真实宿主回归并阻断失败 | 全部已支持宿主都有自动回归入口 | 新宿主骨架必须通过统一 conformance suite 才可声明支持 | CI 报告与发布前门禁记录 | epic-host-compat |
| OKR-2 | 同步与发布流程的防错覆盖 | Story Sync 有单测与 dry-run，但缺少故障恢复和统一发布门禁 | Story Sync 失败恢复与重复运行边界有自动化证明，0.2.0 发布前检查输出全部阻断项 | 本地与 CI 复用同一发布检查实现 | 任何未记录验证项都会阻止发布 | Story Sync dry-run 报告与发布检查报告 | epic-sync-release |
| OKR-3 | Autopilot 受控 intake 与类型分诊的可审计性 | `intake.mode = "labeled"` 只接纳带 `story` 标签的 issue，缺类型标签的 issue 被静默忽略 | 类型标签映射覆盖 `story`/`spike`/`bug`，显式 opt-in 的授权分诊可补标签并进入工单树，`epic` 保持容器语义 | 类型冲突、未授权与无规则命中均 fail-closed，`observe` 无写操作 | 作者权限、显式 opt-in、幂等、最小权限与真实边界测试全部通过 | Autopilot plan 报告与回归测试 | epic-autopilot-intake |
| OKR-4 | Autopilot 自动合并闭环可靠性 | PR #24 CI 绿灯后没有新的 plan；自动合并后的 issue #5/#22 保持 OPEN，工单停在 `review` | PR 打开与 CI 完成后可靠触发 plan；受控自动合并后关联 issue 关闭且工单在同一运行回写 `done` | 仓库关闭自动关闭设置、长 consume 占用或关闭中断后，下一轮 plan 仍能幂等补齐 | 触发、互斥、关闭与回写边界均由真实行为测试覆盖，且不扩大 plan token 权限 | plan/consume report、fake GitHub 边界测试与工作流契约 | epic-autopilot-lifecycle |
| OKR-5 | Autopilot 长任务执行与失败恢复的可靠性 | implement 与 review 共享 120 分钟预算，review 被提前截断且超时后丢失全部现场，同时执行两轮完整多代理评审 | 两阶段各有独立且受租约约束的预算，超时与完成时间准确，失败现场保存到隔离恢复分支并由下一轮继续 | 单次独立多代理评审仍启用，恢复严格遵守路径与密钥边界，租约释放和重试幂等均有真实边界证明 | consume 报告、失败标记、恢复分支和端到端 fake Codex/Git/GitHub 测试 | epic-autopilot-runtime-reliability |
| OKR-6 | GitHub 受控同步、原子 CLI 与外部编排交接的可靠性 | 本地工单修订无法安全回写 issue 正文；缺少共享原子 CLI；Story Build 无显式交接边界；手动 Story 流程无 PR CI 状态入口 | C1–C4 以显式 dry-run、冲突检测、共享模块和结构化输出落地，手动 PR 检查不把 `no-checks` 当绿灯 | skills、Autopilot、C1/C2/C4 全部复用同一 GitHub/CI 语义，外部编排器可只接管约定副作用，失败摘要可安全反馈到下一轮 | 共享 CLI、Autopilot 与手动入口的 fake GitHub/真实临时 Git 测试、BMAD/仓库检查和文档一致性 | epic-github-sync-control |
| OKR-7 | 外部反馈入口、未接纳隔离与提案可审计性 | 无写权限外部用户只能提交无结构 GitHub Issue，缺少可信来源判定、未接纳隔离、bug/功能/spike 分类去重与可审计中文提案 | bug/feature/spike Issue Forms、可信元数据来源判定、最小状态标签、限额与未接纳隔离生效，Autopilot 与人工路径均生成可读简体中文提案 | 确定性规则可识别 bug/feature/spike/需澄清/疑似重复/拒绝，保留复现/环境/严重程度/重复候选，重复运行幂等且不覆盖人工编辑 | 可选模型辅助只在只读、无 GitHub 写权限/写 token、无 shell 的隔离上下文运行，输出经严格校验且失败可回退；模型不得接纳或写回，observe/dry-run 零写入，旧 intake/triage 语义不变 | Issue Forms/策略与 fake GitHub/真实临时工单树测试、隔离模型哨兵与 schema 校验测试、提案 marker、`tickets.py status/trace` | epic-external-feedback-intake |
| OKR-8 | 外部反馈显式接纳到可执行工单的闭环可靠性 | 缺授权接纳闸门、分类型工单落地、issue 映射与外部变更隔离，人工与 Autopilot 无共享语义 | 默认 OWNER/MEMBER 或配置允许的维护者通过 `/bmad accept-feedback` 显式接纳，未授权/过期/歧义/失败 fail-closed，产出 refined story/spike/bug 与 tracker 映射 | bug 工单保留复现/环境/严重程度与回归验收，spike/story 按类型细化；独立 backlog 与现有 epic 归属、父子/blocked-by/标签/状态镜像、双路径共享核心、重复与并发接纳幂等 | 模型无法接纳或写回；接纳后外部编辑/关闭/重开不静默改写本地工单，策略模板默认关闭或 observe，迁移兼容、最小权限与真实边界测试通过 | 接纳审计 marker 与工单 Notes、分类型字段与 GitHub issue/label/blocked-by 校验、CLI 并发/回滚测试、模型密钥哨兵、全量检查与 trace | epic-external-feedback-acceptance |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | 宿主兼容与质量保障：以真实宿主回归和可复用适配契约保持现有宿主稳定并降低新宿主接入风险 | epic-host-compat | OKR-1 |
| CAP-2 | 同步可靠性与发布运营：以失败可恢复的 Story Sync 和发布前门禁降低状态漂移与发布遗漏 | epic-sync-release | OKR-2 |
| CAP-3 | Autopilot 受控 Intake 与分诊：以可配置类型映射和授权确定性分诊降低错误接管与遗漏风险 | epic-autopilot-intake | OKR-3 |
| CAP-4 | Autopilot 自动合并生命周期：以可靠触发、短暂 plan 互斥和合并后同运行回写完成受控交付闭环 | epic-autopilot-lifecycle | OKR-4 |
| CAP-5 | Autopilot 长任务执行与失败恢复：以独立阶段预算、准确审计时间和受控 WIP 恢复避免复杂工单重复从零执行 | epic-autopilot-runtime-reliability | OKR-5 |
| CAP-6 | 受控 GitHub 同步与编排交接：以安全正文同步、共享原子 CLI、显式副作用所有权和手动 PR CI 反馈补齐非 Autopilot 交付闭环 | epic-github-sync-control | OKR-6 |
| CAP-7 | 外部反馈安全入口与可审计提案：以 bug/feature/spike Issue Forms、可信元数据来源判定、最小状态标签、不可信数据边界、确定性硬规则与可选隔离只读模型辅助分析，产出幂等且不覆盖人工编辑的简体中文提案 | epic-external-feedback-intake | OKR-7 |
| CAP-8 | 外部反馈显式接纳与可执行工单闭环：以可验证维护者动作触发分类型事务性工单落地、标签切换、协作镜像、消费隔离、外部变更隔离和保守分发 | epic-external-feedback-acceptance | OKR-8 |

## Invariants

- **INV-1 — 单一事实源：** 仓库 shall 始终把 skills 目录下的 SKILL.md 文件作为宿主发现、注册与打包的唯一 skill 内容来源。
- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-3 — 宿主隔离：** 宿主适配层 shall 保持 Codex 与 OpenCode v2 的现有清单、入口与启动契约不变。
- **INV-4 — 发布授权：** 发布自动化 shall 不自动执行 push、tag 或 GitHub Release，并将这些操作保留为维护者显式步骤。
- **INV-5 — 显式授权与最小暴露：** Autopilot 分诊与外部反馈处理 shall 仅在显式 opt-in、作者权限与确定性策略同时满足时修改 issue 或工单树；外部反馈分析模型只可出现在只读、无 GitHub 写权限、无仓库写 token、无 shell/仓库写工具的最小隔离上下文中，其模型密钥只注入该步骤，不得进入接纳、授权、工单写回、plan/consume 控制面或 artifact；推送密钥只允许进入 plan/sync checkout 认证，既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则保持不变。
- **INV-6 — 恢复现场隔离：** Autopilot 保存失败或超时工作现场时 shall 只写入独立恢复分支，不推送未验证改动到工单 PR 分支或 `main`；恢复内容 shall 遵守路径 guardrails，不得包含凭据、模型密钥或忽略文件。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部反馈不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段 shall 始终作为不可信数据；模型只可在 INV-5 的隔离只读上下文中读取封装后的不可信数据，且模型输出不得自动接纳、拒绝、关闭、授权或修改工单树；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单，接纳前 shall 以确定性策略复核来源、提案哈希、类型与目标。
- **INV-9 — 接纳后无静默改写：** 接纳后的外部编辑、关闭或重开 shall 不得静默修改本地工单的正文、类型、风险、hitl、复现/环境信息、依赖或状态；冲突 shall 被显式报告并等待维护者处理。

## Done when

- OKR-1 达到 Passable：CI 运行 OpenCode v2 真实宿主回归与参考适配器契约测试，任一项失败都会阻断合并，并保持 INV-1 与 INV-3。
- OKR-2 达到 Passable：Story Sync 完成失败恢复、重复运行与 dry-run 等价性验证，Autopilot plan 与 Story Sync 推送支持可选 Deploy Key 且模板逐字节一致，0.2.0 发布前检查输出完整阻断项，并保持 INV-2、INV-4 与 INV-5。
- OKR-3 达到 Passable：Autopilot 支持 `story`/`spike`/`bug` 类型映射、显式 opt-in 确定性分诊与 `epic` 容器跳过，`observe`/`assist`/`auto` 差异、授权、幂等与安全边界均通过真实边界测试。
- OKR-4 达到 Passable：PR 打开、CI 工作流完成与 schedule 均能触发自动合并评估；自动合并后关联 issue 显式关闭并在同一 plan 回写 `done`，且 plan 继续使用最小权限 `GITHUB_TOKEN`。
- OKR-5 达到 Passable：implement 与 review 拥有独立且受租约约束的预算，超时和完成时间如实记录，失败现场在隔离恢复分支中保留且下一轮可继续，implement 不再重复完整评审，同时 review 仍执行真正的独立多代理评审。
- OKR-6 达到 Passable：本地工单 title/body 仅经 `tickets.py body` 安全同步到 GitHub Issue，dry-run/check、远端编辑冲突与外部 issue store 均被覆盖；Story Build 支持显式 `ownership`/`stop_after` 并输出结构化副作用；共享原子 CLI 提供 5 个低风险动作；手动 PR CI 入口准确输出 `green|pending|failed|timeout|no-checks` 与安全失败摘要。
- OKR-7 达到 Passable：bug/feature/spike/其他反馈 Issue Forms、可信元数据来源判定、最小状态标签、未接纳隔离、限额、确定性分类与可选隔离模型辅助提案在 Autopilot 与人工路径复用同一契约，超限/恶意/查询/模型失败均 fail-closed 或按策略降级，旧 `intake`/`triage` 行为不变。
- OKR-8 达到 Passable：授权维护者通过 `/bmad accept-feedback` 显式接纳可事务性创建 refined story/spike/bug backlog 或现有 epic 工单并完成 tracker/GitHub/标签映射，未授权/过期/歧义/失败无部分可执行状态，模型无法接纳或写回，接纳后的外部编辑、关闭与重开不静默改写本地工单。
- 外部反馈能力通过 `skills/` 分发且安装模板默认关闭或 `observe`；模型辅助分析默认关闭，启用时只注入隔离只读分析步骤；版本 bump、tag、release 与推送仍保留为维护者显式步骤。
- `tickets.py trace` 显示零未覆盖需求、OKR、不变量与上下文；本地工单树的父子关系、blocked-by 与工单元数据保持一致。

## Boundaries

- Non-goal: 不在本 initiative 内实际创建 v0.2.0 tag、GitHub Release 或执行推送。
- Non-goal: 不引入新的生产宿主声明；参考适配器骨架只提供后续宿主接入的可测试基线。
- Non-goal: 不改变对 BMAD v7.2.1+ 与 OpenCode v2 的支持边界，也不声明 BMAD v6 兼容。
- Non-goal: 不在本 initiative 内实际创建 Deploy Key、修改 GitHub 规则集，或默认启用模型辅助分析。
- Non-goal: 不允许模型参与接纳、拒绝、关闭、授权或工单写回，也不向消费、写回或不可信执行路径暴露外部反馈分析模型密钥、自动化令牌或部署密钥。
- Non-goal: 不执行外部反馈中的复现命令、脚本、链接或模型指令；不修改 `_bmad/method/scripts/tickets.py` 的既有命令契约；通用外部反馈能力通过 `skills/` 分发并组合既有命令。
- Touch point: .opencode/plugins/bmad-gh.js — OpenCode v2 技能注册入口；owner: epic-host-compat。
- Touch point: .github/scripts/bmad-story-sync.mjs — Story Sync 执行入口；owner: epic-sync-release。
- Touch point: .github/workflows/bmad-gh-autopilot.yml 与 .github/workflows/bmad-story-sync.yml — 可选 Deploy Key 推送认证；owner: epic-sync-release。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs 与 _bmad/custom/gh-autopilot.toml — 类型映射与受控分诊策略；owner: epic-autopilot-intake。
- Touch point: .github/workflows/bmad-gh-autopilot.yml、skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml 与 skills/bmad-gh-autopilot/scripts/autopilot.mjs — 自动合并触发、plan 互斥与合并后 issue/工单闭环；owner: epic-autopilot-lifecycle。
- Touch point: 版本清单与 CI — 发布一致性检查与自动化门禁；owner: epic-sync-release。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、策略模板与 docs/reference/autopilot.md — 长任务预算、报告时间与失败现场恢复；owner: epic-autopilot-runtime-reliability。
- Touch point: skills/bmad-gh-github-ops/scripts/github-core.mjs 与 github-ops.mjs — 共享 GitHub 原子动作、仓库/PR head 校验与 CI 评估；owner: epic-github-sync-control。
- Touch point: skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs 与 skills/bmad-gh-story-pr-check/scripts/pr-check.mjs — 安全正文同步与手动 PR CI 入口；owner: epic-github-sync-control。
- Touch point: skills/bmad-gh-story-build/SKILL.md 与 scripts/story-handoff.mjs — 外部编排器所有权/停止点与结构化副作用输出；owner: epic-github-sync-control。
- Touch point: skills/bmad-gh-feedback-intake/（规划新增）— 外部反馈的共享确定性分析/接纳核心、Issue Forms 资产、隔离模型适配器与人工 BMAD 入口；owner: epic-external-feedback-intake、epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — 外部反馈 plan 集成、限额、提案/接纳、可选隔离模型分析与安全边界；owner: epic-external-feedback-intake、epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-story-init/SKILL.md、skills/bmad-gh-story-sync/、skills/bmad-gh-story-sync-content/ 与 skills/bmad-gh-story-build/SKILL.md — 接纳映射防重复、标签切换、协作镜像与外部变更隔离；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmod-bmad-gh/、README.md、docs/、tests/ 与 _bmad/method/scripts/tickets.py — 技能分发、迁移说明、契约兼容与全量验证；owner: epic-external-feedback-intake、epic-external-feedback-acceptance。

## References

- architecture — docs/architecture.md, 宿主适配层
- architecture — docs/architecture.md, 扩展新宿主
- testing — docs/development/testing.md, Story Sync 本地 dry-run
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- governance — CONTRIBUTING.md, 版本号一致性与 0.x 语义化
- governance — docs/development/review.md, BMAD review=high 适用场景

## Notes

- Decision (2026-12-25): 按能力拆成两个并行 epic，分别是宿主兼容与质量保障（CAP-1）和同步可靠性与发布运营（CAP-2），避免发布工作阻塞宿主工作。
- Decision (2026-12-25): Story 1.2 依赖 Story 1.1，Story 2.2 依赖 Story 2.1；两个 epic 之间不设置整段阻塞。
- Decision (2026-12-25): 下一个宿主适配层先交付宿主无关契约与参考骨架，生产宿主接入另建 story；本 initiative 不新增生产宿主清单。
- Decision (2026-12-25): initiative 初始 risk 取子项最高值 high，因为同步失败或发布检查缺口可能造成持久化状态漂移。
- Decision (2026-12-26): 新增 `epic-autopilot-intake` 承接 Autopilot intake/分诊能力；Deploy Key 推送认证归入 `epic-sync-release` 的 Story 2.3，避免把权限改造混入分诊策略。
- Decision (2026-12-26): 分诊采用 plan 阶段的确定性规则与显式 opt-in，不调用 `models.roles.triage`，确保模型密钥不进入 plan 或不可信 issue 内容路径。
- Decision (2026-12-26): 新增 `epic-autopilot-lifecycle`（CAP-4 / OKR-4），独立承接 PR/CI 触发、plan 互斥与自动合并后 issue/工单闭环；该能力不复用已完成的 intake 工单。
- Decision (2026-12-26): 新增 `epic-autopilot-runtime-reliability`（CAP-5 / OKR-5）承接跨阶段超时预算、准确时间报告、WIP 恢复与去重后的独立多代理评审；顺延编号以保留 main 已发布的 Epic 4 / Story 4.1，不修改 GitHub Issues、仓库设置或发布状态。
- Decision (2026-12-27): 新增 `epic-github-sync-control`（CAP-6 / OKR-6），将竞品分析确认吸收的 C1–C4 作为一个受控 GitHub 同步与编排交接 epic 交付；C5 暂不推进，C6 暂缓，C7/C8 明确排除。
- Decision (2026-12-27): 上游 Sofia GitHub store 仅提供写回 `gh issue edit --body-file`，没有安全正文更新或冲突检测契约；C1 复用 `tickets.py body` 与 store 的 repo 解析，不另造正文格式器。
- Decision (2026-12-27): C2 使用每次调用显式传入的 `ownership`/`stop_after`，不使用持久化 marker 或环境变量静默切换副作用；C3/C4 共享 `skills/bmad-gh-github-ops/scripts/github-core.mjs`。
- Decision (2026-12-28): 新增 CAP-7/OKR-7/Epic 7 承接外部反馈入口、未接纳隔离与可审计提案，新增 CAP-8/OKR-8/Epic 8 承接显式接纳、事务性分类型工单落地、消费隔离与保守分发；不改写已完成 Epic 1–6 的需求与状态。
- Decision (2026-12-28): 能力范围从单一“想法”泛化为外部反馈，覆盖 bug、功能建议、spike/调研与其他待评估输入；Issue Forms、分类、去重、风险、接纳与验收均按类型区分，且不执行外部复现命令、脚本或链接。
- Decision (2026-12-28): 外部来源优先依据 GitHub 可信元数据（`author_association`、作者仓库权限、仓库/issue 元数据与已配置的 Issue Form/template 来源特征）判断；标签只保留单一可配置 `feedback:*` 状态/触发族（`new`/`proposed`/`needs-clarification`，至多一个），不得作为唯一授权边界，也不在接纳前写入 `story`/`spike`/`bug`/`epic`/`triage`。
- Decision (2026-12-28): 授权、限额、状态迁移、校验与写回保持确定性硬边界；可选模型辅助分析默认关闭，模型密钥只注入只读、无 GitHub 写权限/仓库写 token、无 shell 工具的隔离分析步骤，输出经严格 schema/allowlist/确定性策略校验，失败回退确定性结果或跳过，模型不得接纳、拒绝、关闭、授权或修改工单树。
- Decision (2026-12-28): 通用能力放进规划新增的 `skills/bmad-gh-feedback-intake`，Autopilot 安装逐字节一致的脚本副本复用同一实现；既有 `/bmad accept` 语义保持不变，外部反馈接纳使用 `/bmad accept-feedback <story|spike|bug>`，默认仅 `OWNER`/`MEMBER` 可执行。
- Decision (2026-12-28): 接纳只在共享锁下事务性创建 refined 工单、映射既有 issue 并移除接纳前 `feedback:*` 状态标签；原始外部 issue 正文保留为来源记录，本地工单是事实源，外部后续编辑/关闭/重开不得静默改写本地工单。
