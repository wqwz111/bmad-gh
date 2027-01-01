---
tracker_id: ""
type: initiative
title: "bmad-gh 插件持续演进"
parent: ""
covers: []
okrs: ["OKR-1", "OKR-2", "OKR-3", "OKR-4", "OKR-5", "OKR-6", "OKR-7", "OKR-8", "OKR-9", "OKR-10", "OKR-11", "OKR-12", "OKR-13"]
sources: []
companions: []
after: []
risk: high
---

# bmad-gh 插件持续演进

## Description

本 initiative 将 bmad-gh 从可用的 BMAD v7 插件推进为具备多宿主兼容验证、可靠 GitHub 同步和可重复发布运营能力的模块，并扩展受控的外部反馈入口，使无写权限用户提交的 bug、功能建议、spike/调研与其他反馈经模型驱动提案与维护者显式接纳后进入同一工单树；同时支持将 issues 托管在独立 GitHub 仓库，而代码、worktree、PR 与 CI 保持当前项目仓库。范围覆盖当前 Codex、OpenCode v2 与 BMAD 模块入口，不引入 BMAD v7 之外的兼容承诺。

## Outcome

维护者能够在每次变更中自动证明现有宿主技能注册保持可用，以统一门禁可靠地同步工单状态和准备 0.2.0 发布，并在不可信外部内容与既有交付流程之间保持隔离，把经配置模型生成、经 schema 校验与维护者显式接纳的外部反馈转化为可执行工单；在需要时以最小权限令牌把 BMAD 工单、Autopilot 状态和外部反馈托管到独立 GitHub issue 仓库。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | 宿主兼容验证的可重复性 | OpenCode v2 真实宿主加载仅能手工验证 | CI 对 OpenCode v2 执行真实宿主回归并阻断失败 | 全部已支持宿主都有自动回归入口 | 新宿主骨架必须通过统一 conformance suite 才可声明支持 | CI 报告与发布前门禁记录 | epic-host-compat |
| OKR-2 | 同步与发布流程的防错覆盖 | Story Sync 有单测与 dry-run，但缺少故障恢复和统一发布门禁 | Story Sync 失败恢复与重复运行边界有自动化证明，0.2.0 发布前检查输出全部阻断项 | 本地与 CI 复用同一发布检查实现 | 任何未记录验证项都会阻止发布 | Story Sync dry-run 报告与发布检查报告 | epic-sync-release |
| OKR-3 | Autopilot 受控 intake 与类型分诊的可审计性 | `intake.mode = "labeled"` 只接纳带 `story` 标签的 issue，缺类型标签的 issue 被静默忽略 | 类型标签映射覆盖 `story`/`spike`/`bug`，显式 opt-in 的授权分诊可补标签并进入工单树，`epic` 保持容器语义 | 类型冲突、未授权与无规则命中均 fail-closed，`observe` 无写操作 | 作者权限、显式 opt-in、幂等、最小权限与真实边界测试全部通过 | Autopilot plan 报告与回归测试 | epic-autopilot-intake |
| OKR-4 | Autopilot 自动合并闭环可靠性 | PR #24 CI 绿灯后没有新的 plan；自动合并后的 issue #5/#22 保持 OPEN，工单停在 `review` | PR 打开与 CI 完成后可靠触发 plan；受控自动合并后关联 issue 关闭且工单在同一运行回写 `done` | 仓库关闭自动关闭设置、长 consume 占用或关闭中断后，下一轮 plan 仍能幂等补齐 | 触发、互斥、关闭与回写边界均由真实行为测试覆盖，且不扩大 plan token 权限 | plan/consume report、fake GitHub 边界测试与工作流契约 | epic-autopilot-lifecycle |
| OKR-5 | Autopilot 长任务执行与失败恢复的可靠性 | implement 与 review 共享 120 分钟预算，review 被提前截断且超时后丢失全部现场，同时执行两轮完整多代理评审 | 两阶段各有独立且受租约约束的预算，超时与完成时间准确，失败现场保存到隔离恢复分支并由下一轮继续 | 单次独立多代理评审仍启用，恢复严格遵守路径与密钥边界，租约释放和重试幂等均有真实边界证明 | consume 报告、失败标记、恢复分支和端到端 fake Codex/Git/GitHub 测试 | epic-autopilot-runtime-reliability |
| OKR-6 | GitHub 受控同步、原子 CLI 与外部编排交接的可靠性 | 本地工单修订无法安全回写 issue 正文；缺少共享原子 CLI；Story Build 无显式交接边界；手动 Story 流程无 PR CI 状态入口 | C1–C4 以显式 dry-run、冲突检测、共享模块和结构化输出落地，手动 PR 检查不把 `no-checks` 当绿灯 | skills、Autopilot、C1/C2/C4 全部复用同一 GitHub/CI 语义，外部编排器可只接管约定副作用，失败摘要可安全反馈到下一轮 | 共享 CLI、Autopilot 与手动入口的 fake GitHub/真实临时 Git 测试、BMAD/仓库检查和文档一致性 | epic-github-sync-control |
| OKR-7 | 外部反馈入口、未接纳隔离与模型驱动提案可审计性 | 无写权限外部用户只能提交无结构 GitHub Issue，缺少可信来源判定、未接纳隔离、模型驱动的 bug/功能/spike 分类去重与可审计中文提案 | bug/feature/spike/其他 Issue Forms、可信元数据来源判定、最小状态标签、限额与未接纳隔离生效，Autopilot 与人工路径均经配置模型生成可读简体中文提案 | 模型直接生成 bug/story/spike/需澄清/疑似重复/拒绝分类、重复候选、摘要、范围/非目标、验收条件、风险/依赖与归属建议，保留复现/环境/严重程度，重复运行幂等且不覆盖人工编辑 | Autopilot 模型只在独立只读上下文运行，无 GitHub 写权限/仓库写 token、无 shell/git/gh/仓库写工具，模型密钥只注入该上下文，输出经 schema/allowlist 校验后交给无模型密钥的写回阶段，失败 fail-closed/跳过且不回退规则；模型不得接纳或写回，observe/dry-run 零写入，旧 intake/triage 语义不变 | Issue Forms/策略与 fake GitHub/真实临时工单树测试、隔离模型与密钥哨兵测试、schema/allowlist 与模型失败无规则回退测试、提案 marker、`tickets.py status/trace` | epic-external-feedback-intake |
| OKR-8 | 外部反馈显式接纳到可执行工单的闭环可靠性 | 缺授权接纳闸门、模型提案到分类型工单的材料化、issue 映射与外部变更隔离，人工与 Autopilot 无共享语义 | 默认 OWNER/MEMBER 或配置允许的维护者通过 `/bmad accept-feedback` 显式接纳经 schema 校验的模型提案，未授权/过期/歧义/模型缺失或校验失败 fail-closed，产出 refined story/spike/bug 与 tracker 映射 | bug 工单保留模型生成并经校验的复现/环境/严重程度与回归验收，spike/story 按类型细化；独立 backlog 与现有 epic 归属、父子/blocked-by/标签/状态镜像、双路径共享非语义接纳核心、重复与并发接纳幂等 | 模型无法接纳或写回；接纳/写回/plan/consume 不接收外部分析模型密钥，分析只在只读隔离上下文运行；接纳后外部编辑/关闭/重开不静默改写本地工单，策略模板默认关闭或 observe，迁移兼容、最小权限与真实边界测试通过 | 接纳审计 marker 与工单 Notes、分类型字段与 GitHub issue/label/blocked-by 校验、CLI 并发/回滚测试、模型与密钥哨兵、全量检查与 trace | epic-external-feedback-acceptance |
| OKR-9 | 独立仓库 Issue 源的端到端可靠性与权限隔离 | `[tickets] repo` 与部分跨仓雏形存在，但 Story Init/Sync/Workflow/Autopilot/反馈/权限未被统一契约覆盖，仍默认围绕当前仓库 | 显式配置后，Story Init、PR 关联、手工 Story Sync、Autopilot 与外部反馈均在 `issueRepo` 使用 issue、在 `codeRepo` 使用 PR，错误仓库或令牌失败即停止 | 跨仓 Story Sync workflow/事件桥、Autopilot auto-merge 同运行关闭回写与反馈接纳端到端可恢复，默认本仓行为不变 | 所有跨仓操作具备最小权限 token 分离、仓库身份审计、兼容迁移边界与真实边界回归，多项目 workspace 可独立配置不同 issue 仓库 | fake `gh`/`uv`/Codex、真实临时 Git/工单树、token 哨兵、workflow 契约、BMAD trace 与文档一致性 | epic-cross-repo-issues |
| OKR-10 | Issue-first 准入与本地物化不变量 | 正式工单可先本地创建再补 Issue，Story Init 承担发布职责，准入来源无法审计 | 所有正式 epic/story/spike/bug/backlog 先有 live Issue，统一 admit/materialize 写来源与哈希，Story Init/Build/Sync 反向拒绝 local-only | 历史迁移仅允许一次性显式 backfill，审计 strict 与真实临时树覆盖缺失/错仓/重复映射 | 所有入口共享同一领域模型与不变量，普通流程不得绕过 live Issue 校验 | 身份/准入/回填边界测试、`tickets.py` 行为、trace 与 live Issue audit | epic-issue-first-admission |
| OKR-11 | 统一 triage、事件 reducer 与无内部标签控制面 | 普通 Issue 关键词 triage、外部反馈 proposal 与 `autopilot:*` 标签各自表达状态 | 显式类型标签走快速路径，缺类型统一走隔离模型 proposal，事件 reducer 双读旧 marker 并确定性派生暂停/失败/重试/lease | 引擎完全停止写内部标签，迁移工具完成旧标签转换与严格校验，模型失败不回退规则 | 新控制面仅由可信评论、公开标签、assignee 与关闭状态组成，乱序/并发/来源缺失均 fail-closed | 纯 reducer、并发 claim、模型失败、标签迁移和源码零写入测试 | epic-unified-triage-control |
| OKR-12 | 统一 Intake 生命周期、权限与跨仓隔离 | plan、proposal、接纳、消费、关闭与反馈写回分散在多个入口，workflow 顶层宽权限扩散 | 单一逻辑控制器串起 observe→decision→admit→claim→consume→reconcile，workflow 按 job 最小授权 | 分析 job 无 GitHub token/checkout；Issue、代码、relay、模型密钥隔离，guardrails/TEA/PR 证明保持 | 跨仓 token 哨兵与错误权限 fail-closed，自动合并/关闭闭环在统一生命周期中保持可审计 | workflow 权限契约、token 哨兵、fake 端到端与既有安全回归 | epic-intake-lifecycle-permissions |
| OKR-13 | 策略迁移、真实边界验证与 dogfood 收尾 | v1 `gh-autopilot.toml` 与旧标签/旧关键词规则仍为规范，默认模板与仓库高权限未清晰隔离 | 新规范为 v2 `gh-intake.toml`，旧配置兼容加载并提示迁移，模板保持保守，本仓高权限由维护者显式保留 | 真实边界矩阵、TEA gate、文档/规则/安装副本一致性、旧标签引用清零与 dogfood 迁移全部落地 | 完整验证、独立评审、PR 交付与结果证据可复现，不通过迁移模板扩散高权限 | policy/migrate CLI、字节一致检查、`npm run check`/`npm test`、TEA 与 GitHub 迁移记录 | epic-intake-migration-validation |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | 宿主兼容与质量保障：以真实宿主回归和可复用适配契约保持现有宿主稳定并降低新宿主接入风险 | epic-host-compat | OKR-1 |
| CAP-2 | 同步可靠性与发布运营：以失败可恢复的 Story Sync 和发布前门禁降低状态漂移与发布遗漏 | epic-sync-release | OKR-2 |
| CAP-3 | Autopilot 受控 Intake 与分诊：以可配置类型映射和授权确定性分诊降低错误接管与遗漏风险 | epic-autopilot-intake | OKR-3 |
| CAP-4 | Autopilot 自动合并生命周期：以可靠触发、短暂 plan 互斥和合并后同运行回写完成受控交付闭环 | epic-autopilot-lifecycle | OKR-4 |
| CAP-5 | Autopilot 长任务执行与失败恢复：以独立阶段预算、准确审计时间和受控 WIP 恢复避免复杂工单重复从零执行 | epic-autopilot-runtime-reliability | OKR-5 |
| CAP-6 | 受控 GitHub 同步与编排交接：以安全正文同步、共享原子 CLI、显式副作用所有权和手动 PR CI 反馈补齐非 Autopilot 交付闭环 | epic-github-sync-control | OKR-6 |
| CAP-7 | 外部反馈入口与模型驱动提案：以 bug/feature/spike Issue Forms、可信元数据来源判定、单一 `feedback:*` 状态族、不可信数据边界与隔离只读模型分析，产出模型直接生成、schema 校验且不覆盖人工编辑的简体中文提案 | epic-external-feedback-intake | OKR-7 |
| CAP-8 | 外部反馈显式接纳与可执行工单闭环：以可验证维护者动作触发模型提案的分类型事务性工单落地、标签切换、协作镜像、消费隔离、外部变更隔离和保守分发 | epic-external-feedback-acceptance | OKR-8 |
| CAP-9 | 独立 Issue 源仓库：以统一配置解析、代码/issue 仓库边界、跨仓 PR 关闭与合并证明、Story Sync workflow/事件桥、Autopilot 生命周期与外部反馈复用，让 issues 可托管在独立 GitHub 仓库而代码、worktree、PR 与 CI 留在当前项目仓库 | epic-cross-repo-issues | OKR-9 |
| CAP-10 | Issue-first 领域模型与统一物化：以仓库限定身份、准入来源、唯一 admit/materialize、Story 流程反向拒绝和一次性历史回填建立 `Ticket ⇒ live Issue` 不变量 | epic-issue-first-admission | OKR-10 |
| CAP-11 | 统一 triage 与事件控制面：以显式类型标签快速路径、隔离模型 proposal、纯事件 reducer、旧 marker 双读和旧标签迁移替代关键词规则与内部标签 | epic-unified-triage-control | OKR-11 |
| CAP-12 | 统一生命周期与最小权限：以单一逻辑控制器、按 job 分权的 workflow、双仓 token 隔离和既有自动合并/TEA/PR 证明完成统一 Intake 编排 | epic-intake-lifecycle-permissions | OKR-12 |
| CAP-13 | 迁移、真实边界验证与 dogfood：以 v2 策略兼容迁移、真实失败矩阵、TEA 门禁、文档同步、旧标签引用清零和本仓显式高权限完成交付 | epic-intake-migration-validation | OKR-13 |

## Invariants

- **INV-1 — 单一事实源：** 仓库 shall 始终把 skills 目录下的 SKILL.md 文件作为宿主发现、注册与打包的唯一 skill 内容来源。
- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-3 — 宿主隔离：** 宿主适配层 shall 保持 Codex 与 OpenCode v2 的现有清单、入口与启动契约不变。
- **INV-4 — 发布授权：** 发布自动化 shall 不自动执行 push、tag 或 GitHub Release，并将这些操作保留为维护者显式步骤。
- **INV-5 — 显式授权与最小暴露：** Autopilot 既有 typed-issue intake/triage 与外部反馈处理 shall 仅在显式 opt-in、作者权限与既定授权/限额硬边界满足时修改 issue 或工单树；外部反馈的语义分析唯一由配置模型承担，该模型只可运行在只读、无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具的最小隔离上下文中，其模型密钥只注入该分析上下文，不得进入接纳、授权、工单写回、plan/consume 控制面或 artifact；推送密钥只允许进入 plan/sync checkout 认证，既有 Autopilot consume 为实现/评审注入其自身模型密钥的隔离规则保持不变，且与外部反馈分析密钥分离。
- **INV-6 — 恢复现场隔离：** Autopilot 保存失败或超时工作现场时 shall 只写入独立恢复分支，不推送未验证改动到工单 PR 分支或 `main`；恢复内容 shall 遵守路径 guardrails，不得包含凭据、模型密钥或忽略文件。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。
- **INV-8 — 外部反馈不可信与显式接纳（延续 INV-5）：** 外部 GitHub Issue 的标题、正文、评论、链接、复现步骤、日志与表单字段 shall 始终作为不可信数据；系统 shall 先将其封装为不可信数据信封再交给 INV-5 的隔离只读模型，模型输出仅作为提案数据，经 schema/allowlist/边界校验后由确定性代码写入状态或评论，模型不得自动接纳、拒绝、关闭、授权或修改工单树；IF 未获授权维护者通过可验证的显式动作接纳，THEN 系统 shall 不创建、修改或消费对应工单，接纳前仅按非语义硬边界复核来源元数据、提案 schema/哈希/版本、请求类型与目标引用，不重新执行或回退为规则式语义分类。
- **INV-9 — 接纳后无静默改写：** 接纳后的外部编辑、关闭或重开 shall 不得静默修改本地工单的正文、类型、风险、hitl、复现/环境信息、依赖或状态；冲突 shall 被显式报告并等待维护者处理。
- **INV-10 — 仓库职责分离：** 代码仓库 shall 承载分支、worktree、PR、PR 评论/标签、CI 与合并；issue 源仓库 shall 承载 BMAD issue、issue 标签、状态、类型、里程碑、issue 评论、父子/blocked-by/assignee 与外部反馈来源。任何命令不得在两个仓库之间隐式切换职责。
- **INV-11 — 仓库身份无歧义：** 每个 issue 引用、关系、关闭引用与合并证明 shall 绑定规范化仓库身份和编号；IF `remote`、配置仓库、事件仓库或 PR 关闭引用不一致，THEN 系统 shall fail-closed，不得把相同编号解释为另一仓库的 issue。
- **INV-12 — 跨仓最小权限：** issue 源仓库令牌 shall 只用于 issue 与 metadata 操作；代码仓库令牌/Deploy Key shall 只用于代码、PR 与推送；事件桥令牌 shall 只用于向代码仓库发送受控 dispatch；跨仓场景不得以代码仓库 `GITHUB_TOKEN` 代替 issue 源仓库权限，权限不足时 shall fail-closed。

## Done when

- OKR-1 达到 Passable：CI 运行 OpenCode v2 真实宿主回归与参考适配器契约测试，任一项失败都会阻断合并，并保持 INV-1 与 INV-3。
- OKR-2 达到 Passable：Story Sync 完成失败恢复、重复运行与 dry-run 等价性验证，Autopilot plan 与 Story Sync 推送支持可选 Deploy Key 且模板逐字节一致，0.2.0 发布前检查输出完整阻断项，并保持 INV-2、INV-4 与 INV-5。
- OKR-3 达到 Passable：Autopilot 支持 `story`/`spike`/`bug` 类型映射、显式 opt-in 确定性分诊与 `epic` 容器跳过，`observe`/`assist`/`auto` 差异、授权、幂等与安全边界均通过真实边界测试。
- OKR-4 达到 Passable：PR 打开、CI 工作流完成与 schedule 均能触发自动合并评估；自动合并后关联 issue 显式关闭并在同一 plan 回写 `done`，且 plan 继续使用最小权限 `GITHUB_TOKEN`。
- OKR-5 达到 Passable：implement 与 review 拥有独立且受租约约束的预算，超时和完成时间如实记录，失败现场在隔离恢复分支中保留且下一轮可继续，implement 不再重复完整评审，同时 review 仍执行真正的独立多代理评审。
- OKR-6 达到 Passable：本地工单 title/body 仅经 `tickets.py body` 安全同步到 GitHub Issue，dry-run/check、远端编辑冲突与外部 issue store 均被覆盖；Story Build 支持显式 `ownership`/`stop_after` 并输出结构化副作用；共享原子 CLI 提供 5 个低风险动作；手动 PR CI 入口准确输出 `green|pending|failed|timeout|no-checks` 与安全失败摘要。
- OKR-7 达到 Passable：bug/feature/spike/其他反馈 Issue Forms、可信元数据来源判定、最小状态标签、未接纳隔离、限额与配置模型驱动的提案在 Autopilot 与人工路径复用同一契约；模型直接生成分类、去重候选、摘要、范围/非目标、验收条件、风险/依赖与归属建议，模型缺失/失败/schema 或隔离校验失败均 fail-closed/跳过且不回退规则结果，旧 `intake`/`triage` 行为不变。
- OKR-8 达到 Passable：授权维护者通过 `/bmad accept-feedback` 显式接纳经 schema 校验的模型提案，可事务性创建 refined story/spike/bug backlog 或现有 epic 工单并完成 tracker/GitHub/标签映射，未授权/过期/歧义/模型失败无部分可执行状态，模型无法接纳或写回，接纳后的外部编辑、关闭与重开不静默改写本地工单。
- OKR-9 达到 Passable：同一 BMAD 项目只绑定一个 issue 源仓库；配置留空或等于代码仓库时既有行为不变，配置独立仓库时 Story Init/Open PR/PR 检查/手工同步/workflow/Autopilot/外部反馈均按 `issueRepo` 读写 issue、按 `codeRepo` 处理分支与 PR，错误仓库、权限不足或跨仓 PR 均 fail-closed。
- OKR-10 达到 Passable：所有正式 epic/story/spike/bug/backlog 先有 live Issue，统一 `admit/materialize` 写入来源与哈希，Story Init/Build/Sync/Open PR 反向拒绝 local-only，历史 local-only 仅在显式一次性回填中迁移并随后关闭能力。
- OKR-11 达到 Passable：关键词 triage 与内部状态标签停用，显式类型快速路径、隔离模型 proposal、统一事件 reducer、旧 marker/标签双读迁移与 strict validation 均由真实行为测试证明，模型失败不回退规则。
- OKR-12 达到 Passable：单一逻辑 Intake 生命周期与分权 workflow 落地，分析 job 无 GitHub token/checkout，Issue/代码/relay/Deploy/模型密钥隔离，跨仓权限与自动合并/TEA/PR 证明保持 fail-closed。
- OKR-13 达到 Passable：v2 `gh-intake.toml` 成为规范配置而旧配置兼容加载，模板保守默认与本仓 dogfood 显式高权限分离，边界测试、TEA gate、文档/规则/安装副本一致性与旧标签引用清零完成。
- 外部反馈能力通过 `skills/` 分发且安装模板默认关闭或 `observe`；启用时模型是唯一语义分析引擎，模型密钥只注入独立只读分析上下文，不进入写回、接纳、授权、plan 或 consume；版本 bump、tag、release 与推送仍保留为维护者显式步骤。
- `tickets.py trace` 显示零未覆盖需求、OKR、不变量与上下文；本地工单树的父子关系、blocked-by 与工单元数据保持一致。

## Boundaries

- Non-goal: 不在本 initiative 内实际创建 v0.2.0 tag、GitHub Release 或执行推送。
- Non-goal: 不引入新的生产宿主声明；参考适配器骨架只提供后续宿主接入的可测试基线。
- Non-goal: 不改变对 BMAD v7.2.1+ 与 OpenCode v2 的支持边界，也不声明 BMAD v6 兼容。
- Non-goal: 不在本 initiative 内实际创建 Deploy Key、修改 GitHub 规则集，或默认启用外部反馈能力及其模型分析。
- Non-goal: 不以关键词/规则分类器、规则去重、规则摘要或任何规则式语义回退替代配置模型的语义分析。
- Non-goal: 不允许模型参与接纳、拒绝、关闭、授权或工单写回，也不向接纳、授权、写回、plan、consume 或不可信执行路径暴露外部反馈分析模型密钥、自动化令牌或部署密钥。
- Non-goal: 不执行外部反馈中的复现命令、脚本、链接或模型指令；不修改 `_bmad/method/scripts/tickets.py` 的既有命令契约；通用外部反馈能力通过 `skills/` 分发并组合既有命令。
- Non-goal: 不支持跨仓库 PR、跨仓库父子/blocked-by/milestone，也不支持在同一 BMAD 项目或 initiative 中混用多个 issue 源仓库；多仓库通过独立项目/workspace 配置实现。
- Non-goal: 不自动迁移或重映射旧 issue，不把代码仓库 `GITHUB_TOKEN` 当作外部 issue 源仓库令牌，也不把事件桥令牌授予代码 checkout 或 issue 写权限。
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
- Touch point: skills/bmad-gh-feedback-intake/（规划新增）— 外部反馈 Issue Forms 资产、模型提案 schema/校验/渲染、隔离只读模型分析 CLI、非语义接纳核心与人工 BMAD 入口；owner: epic-external-feedback-intake、epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs、独立只读分析 job/CLI 与其工作流模板、策略/工作流模板与 _bmad/custom/gh-autopilot.toml — 外部反馈 plan/分析/写回集成、模型 profile/角色、限额、提案/接纳与安全边界；owner: epic-external-feedback-intake、epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-story-init/SKILL.md、skills/bmad-gh-story-sync/、skills/bmad-gh-story-sync-content/ 与 skills/bmad-gh-story-build/SKILL.md — 接纳映射防重复、标签切换、协作镜像与外部变更隔离；owner: epic-external-feedback-acceptance。
- Touch point: skills/bmod-bmad-gh/、README.md、docs/、tests/ 与 _bmad/method/scripts/tickets.py — 技能分发、迁移说明、契约兼容与全量验证；owner: epic-external-feedback-intake、epic-external-feedback-acceptance。
- Touch point: skills/bmad-gh-github-ops/scripts/github-core.mjs、github-ops.mjs、skills/bmad-gh-story-context/SKILL.md 与 story-init/build/open-pr/sync/sync-content/pr-check — 统一 issue/code 仓库解析、跨仓发布与同步；owner: epic-cross-repo-issues。
- Touch point: skills/bmad-gh-story-sync/assets/bmad-story-sync.yml、.github/workflows/bmad-story-sync.yml、skills/bmad-gh-story-setup-ci/SKILL.md 与 skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml — 跨仓 workflow、事件桥与 token 路由；owner: epic-cross-repo-issues。
- Touch point: skills/bmad-gh-feedback-intake/、skills/bmad-gh-story-build/scripts/feedback-guard.mjs 与 skills/bmad-gh-story-sync-content/ — 外部反馈来源身份、写回与接纳的跨仓复用；owner: epic-cross-repo-issues。

## References

- architecture — docs/architecture.md, 宿主适配层
- architecture — docs/architecture.md, 扩展新宿主
- testing — docs/development/testing.md, Story Sync 本地 dry-run
- reference — docs/reference/autopilot.md, Issue 类型与统一模型 Proposal
- reference — docs/reference/configuration.md, Intake v2 策略配置
- guide — docs/guides/ticket-tree.md, 接纳前与接纳后的职责
- governance — CONTRIBUTING.md, 版本号一致性与 0.x 语义化
- governance — docs/development/review.md, BMAD review=medium 适用场景

## Notes

- Decision (2026-12-25): 按能力拆成两个并行 epic，分别是宿主兼容与质量保障（CAP-1）和同步可靠性与发布运营（CAP-2），避免发布工作阻塞宿主工作。
- Decision (2026-12-25): Story 1.2 依赖 Story 1.1，Story 2.2 依赖 Story 2.1；两个 epic 之间不设置整段阻塞。
- Decision (2026-12-25): 下一个宿主适配层先交付宿主无关契约与参考骨架，生产宿主接入另建 story；本 initiative 不新增生产宿主清单。
- Decision (2026-12-25): initiative 初始 risk 取子项最高值 high，因为同步失败或发布检查缺口可能造成持久化状态漂移。
- Decision (2026-12-26): 新增 `epic-autopilot-intake` 承接 Autopilot intake/分诊能力；Deploy Key 推送认证归入 `epic-sync-release` 的 Story 2.3，避免把权限改造混入分诊策略。
- Decision (2026-12-26): 既有非外部 typed-issue 分诊采用 plan 阶段规则与显式 opt-in，不调用 `models.roles.triage`，确保模型密钥不进入 plan 或不可信 issue 内容路径；该历史决策仅保留给既有 intake/triage，不适用于外部反馈语义分析。
- Decision (2026-12-26): 新增 `epic-autopilot-lifecycle`（CAP-4 / OKR-4），独立承接 PR/CI 触发、plan 互斥与自动合并后 issue/工单闭环；该能力不复用已完成的 intake 工单。
- Decision (2026-12-26): 新增 `epic-autopilot-runtime-reliability`（CAP-5 / OKR-5）承接跨阶段超时预算、准确时间报告、WIP 恢复与去重后的独立多代理评审；顺延编号以保留 main 已发布的 Epic 4 / Story 4.1，不修改 GitHub Issues、仓库设置或发布状态。
- Decision (2026-12-27): 新增 `epic-github-sync-control`（CAP-6 / OKR-6），将竞品分析确认吸收的 C1–C4 作为一个受控 GitHub 同步与编排交接 epic 交付；C5 暂不推进，C6 暂缓，C7/C8 明确排除。
- Decision (2026-12-27): 上游 Sofia GitHub store 仅提供写回 `gh issue edit --body-file`，没有安全正文更新或冲突检测契约；C1 复用 `tickets.py body` 与 store 的 repo 解析，不另造正文格式器。
- Decision (2026-12-27): C2 使用每次调用显式传入的 `ownership`/`stop_after`，不使用持久化 marker 或环境变量静默切换副作用；C3/C4 共享 `skills/bmad-gh-github-ops/scripts/github-core.mjs`。
- Decision (2026-12-28): 新增 CAP-7/OKR-7/Epic 7 承接外部反馈入口、未接纳隔离与模型驱动提案，新增 CAP-8/OKR-8/Epic 8 承接显式接纳、事务性分类型工单落地、消费隔离与保守分发；不改写已完成 Epic 1–6 的需求与状态。
- Decision (2026-12-28): 能力范围从单一“想法”泛化为外部反馈，覆盖 bug、功能建议、spike/调研与其他待评估输入；分类、去重候选、摘要、范围/非目标、验收条件、风险/依赖与归属建议全部由配置模型直接生成，且不执行外部复现命令、脚本或链接。
- Decision (2026-12-28): 外部来源优先依据 GitHub 可信元数据（`author_association`、作者仓库权限、仓库/issue 元数据与已配置的 Issue Form/template 来源特征）判断；标签只保留单一可配置 `feedback:*` 状态/触发族（`new`/`proposed`/`needs-clarification`，至多一个），不得作为唯一授权边界，也不在接纳前写入 `story`/`spike`/`bug`/`epic`/`triage`。
- Decision (2026-12-28): 仅保留必要的非语义硬边界：维护者显式授权、输入规模/频率限额、不可信内容隔离、结构化输出 schema/allowlist 校验、幂等、状态机与原子写回、密钥隔离；它们不得承担分类、去重、摘要、范围/非目标、验收条件或归属判断。
- Decision (2026-12-28): 外部反馈的语义分析唯一由配置模型承担；人工 BMAD 使用宿主模型，Autopilot 使用可配置的 model profile/role 在独立只读分析步骤/job/CLI 中运行，两条路径复用同一提案 schema、校验器、状态机与渲染器。模型失败、schema/allowlist 不合规、隔离或安全校验失败直接 fail-closed/跳过并记录原因（可重试模型），不得套用关键词/规则结果。
- Decision (2026-12-28): Autopilot 外部反馈分析上下文无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具且不接收 GitHub/Deploy/consume 密钥，模型密钥只注入该上下文；输入全部封装为不可信数据，模型输出仅作为提案数据交给无模型密钥的写回阶段校验后写入状态或评论，模型不得直接接纳、拒绝、关闭、授权或修改工单树。现有 Autopilot plan 保持无模型密钥，由独立分析 job/CLI 产出结构化结果再进入最小权限写回；既有 consume 的实现/评审模型密钥隔离保持不变，两类模型密钥分离。
- Decision (2026-12-28): 通用能力放进规划新增的 `skills/bmad-gh-feedback-intake`，Autopilot 安装逐字节一致的脚本副本复用同一实现；既有 `/bmad accept` 语义保持不变，外部反馈接纳使用 `/bmad accept-feedback <story|spike|bug>`，默认仅 `OWNER`/`MEMBER` 可执行。
- Decision (2026-12-28): 接纳只在共享锁下事务性创建 refined 工单、映射既有 issue 并移除接纳前 `feedback:*` 状态标签；原始外部 issue 正文保留为来源记录，本地工单是事实源，外部后续编辑/关闭/重开不得静默改写本地工单。
- Decision (2026-12-29): 新增 `epic-cross-repo-issues`（CAP-9 / OKR-9 / INV-10–INV-12），以统一 `[tickets] repo` 解析、代码/issue 仓库边界、跨仓 PR 关闭与合并证明、Story Sync workflow/事件桥、Autopilot 跨仓生命周期与外部反馈复用支持独立 issue 源仓库。
- Decision (2026-12-29): 同一项目只绑定一个 issue 源仓库，跨项目/workspace 可分别配置；跨仓自动化以代码仓库为主执行点，issue 仓库关闭/命令事件通过最小 `repository_dispatch` 桥或 schedule/manual 触发，issue 与代码令牌分离。
- Decision (2026-12-29): 外部反馈继续复用既有模型唯一语义分析、未接纳隔离与 `/bmad accept-feedback`，不新增第二套反馈入口；旧数值来源 marker 仅在 `remote` 与当前 issue 仓库匹配时兼容。
- Decision (2027-01-01): 接纳用户确认的《Autopilot 与 Issue 自动分诊统一 intake 方案》全部推荐意见，将 Issue-first 准入、统一 proposal/reducer、彻底停写 `autopilot:*` 标签、分权 workflow、v2 `gh-intake.toml` 与一次性历史回填作为 Epic 10–13 交付范围。
- Decision (2027-01-01): 本仓 dogfood 策略由维护者显式保留 `intake.mode = "auto"`、`consume.mode = "auto"` 与 `auto_merge = true`；安装模板继续保持 `observe`、`auto_merge = false`、外部反馈关闭与 `intake.triage.mode = "off"`，迁移工具不得扩散本仓高权限。
- Completion (2026-12-29): Epic 9（独立仓库 Issue 源支持）已完成，Story 9.1–9.4（#62–#65，PR #68–#71）均已合并并完成；OKR-9 达到 Passable，E09-REQ-01 至 E09-REQ-17 全部覆盖，收尾回顾见 [epic-cross-repo-issues-retro.md](tickets/epic-cross-repo-issues/epic-cross-repo-issues-retro.md)。
- Completion (2027-01-01): Epics 10–12（#73–#75）与 PR #91 实际交付的 Stories 10.1–13.2（#77、#79–#89）已完成本地交付对账；Epic 13（#76）与 Story 13.3（#90）保留为 dogfood 迁移与最终交付收尾项，#78 保持已关闭重复项。
- Completion (2027-01-01): Epic 13 的 Story 13.3（#90）完成 triage 密钥回退兼容、skills/模板/docs 同步、dogfood 迁移证据、旧标签引用清零与历史评论未改写核对、TEA gate、独立评审与最终 PR 交付；安装模板继续保守默认，本仓 dogfood 继续显式保留 `auto` 与 `auto_merge = true`。
