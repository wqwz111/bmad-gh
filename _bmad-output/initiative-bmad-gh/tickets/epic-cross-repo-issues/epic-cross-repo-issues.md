---
tracker_id: "61"
remote: "https://github.com/wqwz111/bmad-gh/issues/61"
type: epic
title: "独立仓库 Issue 源支持"
parent: initiative-bmad-gh
covers: ["CAP-9"]
okrs: ["OKR-9"]
invariants: ["INV-2", "INV-5", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# 独立仓库 Issue 源支持

## Description

本 epic 将 bmad-gh 的 issue 源仓库与代码仓库解耦：代码、worktree、分支、PR 与 CI 继续留在当前项目仓库，BMAD 工单、Autopilot 状态与外部反馈 issue 可托管在显式配置的独立 GitHub 仓库。规划复用 Sofia 已有的 `[tickets] repo` 与现有外部反馈入口，补齐仓库解析、跨仓 PR 关闭与合并证明、Story Sync workflow/事件桥、Autopilot 跨仓生命周期、最小权限 token 与迁移验证，避免复制第二套 issue 或反馈系统。

## Outcome

维护者可以在不迁移代码仓库的前提下，把工单与外部反馈集中到独立 issue 仓库，并获得跨仓可验证、可审计且失败即停止的发布、同步、自动消费与反馈接纳闭环；默认本仓部署保持兼容。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-9 | 独立仓库 Issue 源的端到端可靠性与权限隔离 | `[tickets] repo` 与部分跨仓雏形存在，但 Story Init/Sync/Workflow/Autopilot/反馈/权限未被统一契约覆盖，仍默认围绕当前仓库 | 显式配置后，Story Init、PR 关联、手工 Story Sync、Autopilot 与外部反馈均在 `issueRepo` 使用 issue、在 `codeRepo` 使用 PR，错误仓库或令牌失败即停止 | 跨仓 Story Sync workflow/事件桥、Autopilot auto-merge 同运行关闭回写与反馈接纳端到端可恢复，默认本仓行为不变 | 所有跨仓操作具备最小权限 token 分离、仓库身份审计、兼容迁移边界与真实边界回归，多项目 workspace 可独立配置不同 issue 仓库 | fake `gh`/`uv`/Codex、真实临时 Git/工单树、token 哨兵、workflow 契约、BMAD trace 与文档一致性 | S1, S2, S3, S4 |

## Invariants

- **INV-2 — 无静默漂移：** 所有跨仓同步 shall 在 dry-run/check 与写回模式复用同一计划；仓库、remote、issue 或 PR 证据不一致时 shall 输出明确差异或失败，不得静默改写本地或远端状态。
- **INV-5 — 显式授权与最小暴露：** 跨仓读写 shall 只作用于已配置的 issue 源仓库或当前代码仓库；所有 token、Deploy Key 和模型密钥 shall 只进入必要 job/阶段，不得写入配置、日志、评论、artifact、Codex 或隔离模型上下文。
- **INV-7 — 共享 GitHub 语义：** 所有跨仓解析、仓库断言、关闭引用、合并证明、PR 检查与错误报告 shall 复用 `github-core.mjs` 及同一安装副本，不得维护第二套仓库或 CI 语义。
- **INV-8 — 外部反馈不可信边界：** 外部 issue 的标题、正文、评论、链接和表单字段 shall 继续按不可信数据处理；独立 issue 仓库不会降低来源校验、限额、未接纳隔离或模型隔离要求。
- **INV-9 — 接纳后无静默改写：** 已接纳外部反馈的来源编辑、关闭或重开 shall 不得静默改写本地工单；跨仓场景继续保留来源 issue 与本地事实源的隔离。
- **INV-10 — 仓库职责分离：** 代码仓库 shall 承载分支、worktree、PR、PR 评论/标签、CI 与合并；issue 源仓库 shall 承载 BMAD issue、issue 标签、状态、类型、里程碑、issue 评论、父子/blocked-by/assignee 与外部反馈来源。任何命令不得在两个仓库之间隐式切换职责。
- **INV-11 — 仓库身份无歧义：** 每个 issue 引用、关系、关闭引用与合并证明 shall 绑定规范化仓库身份和编号；IF `remote`、配置仓库、事件仓库或 PR 关闭引用不一致，THEN 系统 shall fail-closed，不得把相同编号解释为另一仓库的 issue。
- **INV-12 — 跨仓最小权限：** issue 源仓库令牌 shall 只用于 issue 与 metadata 操作；代码仓库令牌/Deploy Key shall 只用于代码、PR 与推送；事件桥令牌 shall 只用于向代码仓库发送受控 dispatch；跨仓场景不得以代码仓库 `GITHUB_TOKEN` 代替 issue 源仓库权限，权限不足时 shall fail-closed。

## Requirements

- **E09-REQ-01 — 配置默认与显式源：** WHEN `[tickets] repo` 为空，系统 shall 将 issue 源解析为当前代码仓库；WHEN 配置 `OWNER/REPO` 或 `HOST/OWNER/REPO`，系统 shall 使用规范化配置并让项目层覆盖 workspace 继承值；IF 配置非法或无法解析，THEN 系统 shall 在写入前 fail-closed。
- **E09-REQ-02 — 单源粒度：** 同一 BMAD 项目 shall 绑定一个 issue 源仓库；同一 initiative、epic 与工单树 shall 不混用多个 issue 仓库；不同 BMAD 项目或 workspace 子项目 shall 可以分别配置不同 issue 仓库。
- **E09-REQ-03 — 仓库职责路由：** WHEN 系统读取或写入 issue 标签、里程碑、评论、关系或 assignee，系统 shall 使用 `issueRepo`；WHEN 系统操作分支、worktree、PR、PR 标签、PR 评论、CI 或合并，系统 shall 使用 `codeRepo`；IF `--repo` 断言不匹配解析结果，THEN 系统 shall 拒绝操作。
- **E09-REQ-04 — Issue 身份与关系：** WHEN 系统解析工单或 issue 引用，系统 shall 以规范化仓库身份、`tracker_id` 与 `remote` 校验目标 issue；父子、blocked-by、milestone、assignee、类型/状态标签和 issue 评论 shall 只在 `issueRepo` 内建立；IF `remote` 或关系指向其他仓库，THEN 系统 shall fail-closed。
- **E09-REQ-05 — PR 关闭引用规则：** WHEN `issueRepo` 与 `codeRepo` 不同，Story Open PR 与 Autopilot shall 在 PR 正文写入带 `OWNER/REPO`（或主机限定）的关闭引用；WHEN 两者相同，系统 shall 继续使用 `Closes #N`；IF 关闭引用指向其他仓库或 PR 非同一代码仓库，THEN 系统 shall 忽略并报告。
- **E09-REQ-06 — 合并证明：** WHEN Story Sync 或 Autopilot 准备把工单写为 `done` 或关闭 issue，系统 shall 同时验证 `codeRepo` 中目标默认分支 PR 已合并、PR 属于可信任代码仓库且 `issueRepo` 中 issue 与关闭引用匹配；IF 只有手工关闭、无已合并 PR、PR 属于其他仓库或 head/分支不匹配，THEN 系统 shall 不写 `done` 并进入需要决定/失败状态。
- **E09-REQ-07 — 手工发布与内容闭环：** WHEN 用户执行 Story Init、Story Build、Story Open PR、GitHub Ops 或内容同步，各入口 shall 在 `issueRepo` 操作 issue 数据、在 `codeRepo` 操作 PR 与代码数据；IF 目标是已接纳外部反馈工单或已有 `tracker_id`，Story Init shall 不创建重复 issue，内容同步 shall 保留来源隔离和 `remote` 校验。
- **E09-REQ-08 — 手工/全量 Story Sync：** WHEN 用户运行全量或单 issue Story Sync，脚本 shall 从 `issueRepo` 读取状态和标签，从 `codeRepo` 获取 PR 合并证据并只更新本地镜像字段；WHEN `--event-repo` 不匹配 `issueRepo`，脚本 shall 跳过或返回明确错误；dry-run 与真实写回 shall 使用同一计划。
- **E09-REQ-09 — Story PR Check：** WHEN 用户在 story worktree 运行 PR Check，入口 shall 只查询 `codeRepo` 当前分支对应 PR、校验完整 head 并保留五态 CI 结果；IF PR 属于其他仓库、跨仓库、关闭或 head 不匹配，THEN 入口 shall 返回非零错误；输出 issue 引用 shall 带源仓库前缀。
- **E09-REQ-10 — Story Sync workflow：** WHEN 同仓运行，Story Sync workflow shall 保持现有 `issues.closed` 行为；WHEN 使用独立 issue 仓库，代码仓库 workflow shall 支持 `workflow_dispatch`、可选 `schedule` 或经校验的 `repository_dispatch`，并用 `issueRepo` 读取 issue、用 `codeRepo` 推送镜像；事件桥 shall 只发送最小关闭事件信息且不得写 issue 仓库。
- **E09-REQ-11 — Autopilot intake/plan：** WHEN Autopilot plan 选择或同步 issue，系统 shall 在 `issueRepo` 读取 issue、标签、评论、来源权限与租约，并在 `codeRepo` 评估 PR、CI、所有权与合并状态；策略文件 shall 不重复配置仓库；IF 事件仓库、配置仓库或 token 身份不匹配，THEN plan shall 零写入并记录结构化原因。
- **E09-REQ-12 — Autopilot consume/自动合并：** WHEN Autopilot consume 执行实现与交付，系统 shall 在 `codeRepo` 创建 worktree/分支/PR、运行 Codex 与合并，并在 `issueRepo` 更新标签、评论、租约、失败/成功 marker 与最终关闭；自动合并成功后同一 plan shall 显式关闭匹配 issue 并回写 `done`；跨仓库 PR shall 不进入所有权、重试或合并路径。
- **E09-REQ-13 — 双仓授权与权限：** WHEN issue 位于独立仓库，issue 作者关联与 collaborator 权限 shall 在 `issueRepo` 评估；任何触发代码执行、写本地工单、合并 PR 或接纳反馈的 `/bmad` 命令 shall 同时要求执行者在 `codeRepo` 具备 `write`、`maintain` 或 `admin` 权限；IF 任一权限无法验证，THEN 系统 shall fail-closed。
- **E09-REQ-14 — 最小权限 token：** 跨仓运行时 shall 使用分离的 issue、代码与事件桥凭据：`TICKET_ISSUE_TOKEN` 仅访问 `issueRepo` 的 issue/metadata，代码令牌/`TICKET_SYNC_DEPLOY_KEY` 仅访问 `codeRepo`，`TICKET_BRIDGE_TOKEN` 仅用于事件 dispatch；跨仓场景 shall 不把 `GITHUB_TOKEN` 回退用于外部 issue 仓库；任何 token/secret shall 不进入配置、日志、评论、artifact、Codex 或隔离模型。
- **E09-REQ-15 — 外部反馈复用与来源身份：** WHEN 外部反馈位于独立 `issueRepo`，现有 Issue Forms、`feedback:*` 标签、来源校验、模型唯一语义分析、隔离 `feedback-analyze`、确定性 writeback 与 `/bmad accept-feedback` shall 继续复用同一契约；反馈来源身份与审计 marker shall 包含规范仓库；`feedback-analyze` shall 保持无 GitHub token、无 checkout、无工具；接纳后的本地工单 shall 将 `tracker_id`/`remote` 指向 `issueRepo` 且不被 Story Init 重复发布。
- **E09-REQ-16 — 向后兼容与迁移：** WHEN 默认 `repo` 为空或显式等于代码仓库，既有发布、同步、Autopilot、反馈与 workflow 行为 shall 不变；WHEN 维护者修改 issue 源仓库，系统 shall 不自动迁移或重映射旧 issue，并在发现 `remote` 不匹配时 fail-closed；旧数值外部反馈 marker 仅在 `remote` 匹配时继续有效。
- **E09-REQ-17 (OKR-9) — 测试、文档与交付边界：** 实现 shall 为同仓、跨仓、GHE 主机、错误仓库/权限、token 哨兵、事件桥与反馈隔离补齐行为测试和工作流契约测试，并同步更新架构、配置、Autopilot、工单树、快速开始、测试与评审文档；实现 shall 不 bump 版本、不打 tag、不创建 Release、不 push、不运行真实 workflow。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** `story-cross-repo-source-boundary` | 建立单一 issue 源配置与代码/issue 仓库边界，完成 Story Init/Open PR/Story Build/GitHub Ops/PR Check/手工 Story Sync 与内容同步的跨仓闭环 | E09-REQ-01, E09-REQ-02, E09-REQ-03, E09-REQ-04, E09-REQ-05, E09-REQ-06, E09-REQ-07, E09-REQ-08, E09-REQ-09, E09-REQ-16 | INV-2, INV-5, INV-7, INV-10, INV-11 | OKR-9 |
| **S2** `story-cross-repo-sync-workflow` | 让代码仓库 Story Sync workflow 在外部 issue 仓库下通过手动、定时或最小事件桥触发，并完成 issue/code token 隔离 | E09-REQ-10, E09-REQ-14 | INV-2, INV-5, INV-7, INV-10, INV-11, INV-12 | OKR-9 |
| **S3** `story-cross-repo-autopilot-lifecycle` | 让 Autopilot 在 issue 位于独立仓库时完成 intake、plan、consume、auto-merge 关闭与命令授权，代码工作仍在当前仓库 | E09-REQ-11, E09-REQ-12, E09-REQ-13 | INV-2, INV-5, INV-7, INV-10, INV-11, INV-12 | OKR-9 |
| **S4** `story-cross-repo-external-feedback` | 让既有外部反馈 form/分析/写回/显式接纳在独立 issue 仓库中复用同一契约，并完成兼容、测试与文档收口 | E09-REQ-15, E09-REQ-17 | INV-2, INV-5, INV-7, INV-8, INV-9, INV-10, INV-11, INV-12 | OKR-9 |

## Done when

- `[tickets] repo` 留空时全部既有路径回归通过；配置独立仓库时，Story Init、PR 关联、手工 Story Sync、Story PR Check、Autopilot 与外部反馈都分别把 issue 与 PR 路由到正确仓库，错误仓库/无权限 fail-closed，满足 OKR-9、E09-REQ-01–E09-REQ-09 与 E09-REQ-16。
- 同仓 Story Sync workflow 行为不变；跨仓场景具备 `workflow_dispatch`、可选 `schedule`/`repository_dispatch` 与最小事件桥，issue/code/bridge token 分离且安装副本一致，满足 E09-REQ-10 与 E09-REQ-14。
- Autopilot 在外部 issue 仓库完成 intake、plan、consume、命令授权与 auto-merge 同运行关闭回写；跨仓 PR、错误事件来源、权限不足和 token 越界均被拒绝，满足 E09-REQ-11–E09-REQ-13。
- 外部反馈表单、`feedback:*` 标签、模型唯一语义分析、隔离 `feedback-analyze`、确定性 writeback 与 `/bmad accept-feedback` 在独立 issue 仓库端到端工作，来源身份限定到仓库，Story Init 不重复发布，满足 E09-REQ-15。
- 同仓、跨仓、GHE、错误仓库/权限、token 哨兵、事件桥与反馈契约均有行为测试和文档；`tickets.py status`/`trace`、`resolve_config.py --check`、`autopilot --check`、`npm run check`、`npm test` 与安装副本比较通过，满足 E09-REQ-17。

## Boundaries

- Non-goal: 不支持将 PR、分支、worktree 或 CI 放到另一个代码仓库；PR 始终属于 `codeRepo`。
- Non-goal: 不支持在同一 BMAD 项目、initiative、epic 或工单树中混用多个 issue 源仓库；多仓库通过独立项目/workspace 配置实现。
- Non-goal: 不支持跨仓库父子、blocked-by、milestone 或跨仓库 PR 证据。
- Non-goal: 不新增第二套外部反馈入口、分类/去重/模型回退或手工接纳流程；继续复用 `bmad-gh-feedback-intake`。
- Non-goal: 不自动迁移、关闭、删除或重开旧 issue；不自动修改仓库设置、分支保护、secret 或 Deploy Key。
- Non-goal: 不弱化 TEA、CI、所有权、路径 guardrails 或 token 隔离；实现不 bump 版本、不打 tag、不创建 Release、不 push、不运行真实 workflow。
- Touch point: skills/bmad-gh-github-ops/scripts/github-core.mjs 与 github-ops.mjs — 共享双仓解析、断言与关闭引用；owner: epic-cross-repo-issues。
- Touch point: skills/bmad-gh-story-context/SKILL.md、story-init、story-build、story-open-pr、story-sync、story-sync-content、story-pr-check — 手工与同步跨仓集成；owner: epic-cross-repo-issues。
- Touch point: skills/bmad-gh-story-sync/assets/bmad-story-sync.yml、.github/workflows/bmad-story-sync.yml、skills/bmad-gh-story-setup-ci/SKILL.md — 跨仓 workflow、事件桥与 Deploy Key；owner: epic-cross-repo-issues。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、assets/bmad-gh-autopilot.yml、assets/gh-autopilot.toml、skills/bmad-gh-story-setup-autopilot/SKILL.md — Autopilot plan/consume/auto-merge 与 token 路由；owner: epic-cross-repo-issues。
- Touch point: skills/bmad-gh-feedback-intake/、skills/bmad-gh-story-build/scripts/feedback-guard.mjs、skills/bmad-gh-story-init/SKILL.md、skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs — 外部反馈跨仓复用与隔离；owner: epic-cross-repo-issues。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities 与 Invariants
- architecture — docs/architecture.md, 单一事实源：`skills/` 与 GitHub Actions 分工
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- reference — docs/reference/autopilot.md, 一仓一策与安全边界
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 自动化测试与真实边界
- review — docs/development/review.md, 共享契约与安全改动

## Notes

- Decision (2026-12-29): 同一 BMAD 项目只绑定一个 issue 源仓库；跨项目/workspace 可配置不同仓库，不在同一 initiative/epic/工单树中混用，以免破坏 GitHub 父子、blocked-by、milestone 与 `tracker_id` 语义。
- Decision (2026-12-29): `codeRepo` 始终承载分支、worktree、PR 与 CI；`issueRepo` 承载 BMAD issue、标签、里程碑、评论、关系与外部反馈来源；所有分支/PR 操作不传 issue 仓库，所有 issue 操作不使用模糊仓库。
- Decision (2026-12-29): 外部反馈复用既有 Issue Forms、模型唯一语义分析、隔离 `feedback-analyze`、确定性 writeback 与显式接纳，不新增第二套 intake；来源身份扩展为仓库限定引用，旧数值 marker 仅在 `remote` 匹配时兼容。
- Decision (2026-12-29): 跨仓 Story Sync workflow 以代码仓库为主执行点；同仓保留 `issues.closed`，跨仓使用 `workflow_dispatch`/可选 `schedule`/经校验的 `repository_dispatch` 与最小 issue 仓库事件桥，不安装获得代码仓库权限的 issue 仓库写流程。
- Decision (2026-12-29): 跨仓权限按仓库拆分：issue 读写在 `issueRepo` 评估，任何会触发代码执行、写工单、合并 PR 或接纳反馈的命令还必须在 `codeRepo` 具备 `write`、`maintain` 或 `admin` 权限；无法验证时 fail-closed。
- Decision (2026-12-29): 四个 story 按 S1 → S2 → S3 → S4 顺序交付并全部设 `hitl=true`，先完成共享解析、token 与测试夹具，再扩展 workflow、Autopilot 和外部反馈，避免同文件冲突与在维护者配置令牌前被自动消费。
- Risk check (high): 实现评审必须额外核对 token 哨兵（`TICKET_ISSUE_TOKEN`/`TICKET_BRIDGE_TOKEN`/`TICKET_SYNC_DEPLOY_KEY`/`AUTOPILOT_GITHUB_TOKEN`/`GITHUB_TOKEN`/`EXTERNAL_FEEDBACK_API_KEY`）和跨仓库 `remote`/事件/关闭引用不匹配时的零写入行为。

## Retrospective

- 2026-12-29：Epic 收尾回顾见 [epic-cross-repo-issues-retro.md](epic-cross-repo-issues-retro.md)，判定 `accepted`；四个 story（#62–#65，PR #68–#71）已合并并完成。
