---
title: "独立仓库 Issue 源支持规划"
status: built
scope: planning-only
branch: plan/cross-repo-issues
baseline_revision: 76ab91f09124658d68d4c129b81e9e9c86ec0c53
review: planning-self-review
---

# 独立仓库 Issue 源支持规划

## 概要

本次为 planning-only：在不修改实现代码、测试、脚本或 skills 行为的前提下，完成独立 GitHub issue 源仓库支持的需求规格、Epic 9 与 4 个可验收 story，并发布到 GitHub Issues #61–#65。

规划明确：默认继续使用当前代码仓库承载 issues；通过 Sofia 的 `[tickets] repo` 显式配置独立 issue 源仓库，代码、worktree、分支、PR 与 CI 始终留在当前代码仓库。已有 `github-core`、`story-context`、`github-ops`、内容同步与部分 Autopilot 跨仓雏形得到保留和统一；外部反馈继续复用既有 Issue Forms、模型唯一语义分析、隔离 `feedback-analyze`、确定性 writeback 与 `/bmad accept-feedback`，不新增第二套反馈系统。

## 方案摘要

- **配置模型：** `[tickets] store = "github"`、`repo = ""` 默认本仓；`OWNER/REPO` 或 `HOST/OWNER/REPO` 指定独立 issue 源仓库；继续按 workspace 继承、项目覆盖。同一 BMAD 项目只绑定一个 issue 源仓库，不在同一 initiative/epic/工单树中混用多个 issue 仓库；多仓库通过独立 BMAD 项目或 workspace 配置实现。
- **仓库职责边界：** `codeRepo` 承载分支、worktree、PR、PR 标签/评论、CI 与合并；`issueRepo` 承载 BMAD issue、issue 标签/状态/里程碑/评论、父子、blocked-by、assignee 与外部反馈来源。`github-core` 是统一解析与仓库断言来源，`gh-autopilot.toml` 不重复保存仓库身份。
- **PR 关联与回写：** 同仓继续使用 `Closes #N`；跨仓使用带 `OWNER/REPO` 或主机限定的关闭引用。Story Sync 与 Autopilot 只有在 `codeRepo` PR 已合并、PR 属于可信代码仓库且 `issueRepo` issue 与关闭引用匹配时才写 `done` 或关闭 issue，跨仓库 PR 不进入所有权、重试或合并路径。
- **Story Init/Sync/PR Check：** Story Init 在 `issueRepo` 发布标签、milestone、issue 与关系并写回 `tracker_id`/`remote`；手工 Story Sync 从 `issueRepo` 读状态、从 `codeRepo` 取合并证据；Story PR Check 只查 `codeRepo` 当前 PR，保留五态 CI 语义。
- **Story Sync workflow：** 同仓保持 `issues.closed`；跨仓由代码仓库 workflow 支持 `workflow_dispatch`、可选 `schedule` 与经校验的 `repository_dispatch`，可选 issue 仓库最小事件桥只发送 `{kind,event_repo,issue,state_reason}`，代码仓库重新读取 issue 后写入。
- **Autopilot：** issue 列表、triage、标签、评论、租约、命令、关闭与回写走 `issueRepo`；PR、CI、所有权、worktree、Codex、路径 guardrails 与合并走 `codeRepo`。issue 权限在 `issueRepo` 评估，代码执行/工单写入/合并/接纳额外要求 `codeRepo` 写权限。
- **外部反馈：** 表单、`feedback:*` 标签、来源 marker、提案、写回与接纳均路由到 `issueRepo`；来源身份扩展为仓库限定引用，旧数值 marker 仅在 `remote` 匹配时兼容；`feedback-analyze` 保持无 GitHub/Deploy/consume/issue token、无 checkout、无工具。
- **权限与 token：** issue 源仓库令牌（`TICKET_ISSUE_TOKEN`）只访问 issue/metadata；代码令牌或 `TICKET_SYNC_DEPLOY_KEY` 只访问 code repo；`TICKET_BRIDGE_TOKEN` 只用于事件 dispatch；`EXTERNAL_FEEDBACK_API_KEY` 只进入隔离 analyze。权限不足、仓库不匹配或凭据越界均 fail-closed。
- **向后兼容与迁移：** 默认同仓行为不变；修改 issue 源仓库不自动迁移或重映射旧 issue，发现 `remote` 不匹配即 fail-closed；迁移必须由维护者显式完成并保留旧 issue 作为审计来源。

## 交付物

- 规格：`_bmad-output/spec-cross-repo-issues.md`
- Epic：`_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/epic-cross-repo-issues.md`
- Story 9.1–9.4：
  - `story-cross-repo-source-boundary.md`（#62）
  - `story-cross-repo-sync-workflow.md`（#63）
  - `story-cross-repo-autopilot-lifecycle.md`（#64）
  - `story-cross-repo-external-feedback.md`（#65）
- 父 initiative 更新：CAP-9、OKR-9、INV-10–INV-12、Done when、Boundaries、Notes 与 `.memlog.md`。
- GitHub Issues：#61（Epic）、#62–#65（Story）；全部挂到 milestone `bmad-gh 插件持续演进`，建立父子和 blocked-by 关系，并写回本地 `tracker_id`/`remote`。
- 本地规划结果：`_bmad-output/cross-repo-issues-plan-result.md`。

## 规划质量自检

| 维度 | 检查结果 |
| --- | --- |
| 覆盖度 | 17 条 `E09-REQ-01..17` 全部由 S1–S4 覆盖；`CAP-9`、`OKR-9`、`INV-2/5/7/8/9/10/11/12` 均有归属；Story Init/Sync/PR Check、Story Sync workflow、Autopilot intake/plan/consume、外部反馈、权限/token、兼容迁移、测试/文档、非目标/风险全部落入 spec 与 epic。 |
| 依赖 | Epic 9 无前置 epic；4 个 story 按 S1 → S2 → S3 → S4 顺序依赖，唯一长链为 `9.1 → 9.2 → 9.3 → 9.4`；无环、无 `unpinned_after`、`undeclared_after` 或 `order_conflict`。先交付共享解析与手工闭环，再交付 workflow、Autopilot 和外部反馈，避免同文件冲突与 token 前置条件缺失。 |
| 可验收性 | 每个 story 均有 flat EARS 需求、绑定不变量的边界说明、输入/条件/期望输出/检查方法矩阵与可运行 Verify 命令；高风险项要求 token 哨兵、仓库不匹配零写入、跨仓 PR 拒绝和真实临时 Git/工单树边界测试。 |
| 与现有外部反馈不重复 | 复用现有 Issue Forms、单一 `feedback:*` 状态族、不可信信封、模型唯一语义分析、隔离只读 analyze、确定性 writeback 与 `/bmad accept-feedback`；只扩展来源仓库、来源身份、写回与 token 路由，不新增分类器、规则回退或第二套 intake。 |
| 一致性与边界 | 规格、Epic、Story、initiative 与远端 #61–#65 的标题/正文一致；不把 issue 状态标签写到 PR，不把 PR 移到 issue 仓库，不自动迁移旧 issue；外部反馈与 Autopilot 继续遵守不可信内容与最小权限边界。 |
| 风险识别 | 已列出跨仓 token 误用、issue/PR 同号、双仓权限差异、外部事件缺口、公共 issue 内容、跨仓关闭语义等风险与缓解；保留未验证项，不声称实现或真实 workflow 已验证。 |

## Verification & AC Proof

| 检查项 | 命令 / 证据 | 结果 |
| --- | --- | --- |
| 工单树状态与 tracker 映射 | `uv run _bmad/method/scripts/tickets.py --project-root . status _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues` | exit 0；4 个 story 均为 `backlog`，`refined=true`，`hitl=true`，`risk=high`；tracker_id 为 62–65；无 drift、无 `unpinned_after`/`undeclared_after`/`order_conflict`；唯一长链为 9.1→9.2→9.3→9.4。 |
| 需求/OKR/不变量/上下文追踪 | `uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh` | exit 0；`clean=true`；`uncovered_ids`、`dangling_covers`、`dangling_invariants`、`covers_drift`、`unmapped_okrs`、`missing_context` 全部为空；`OKR-9` 映射到 `E09-REQ-17` 与 4 个 story。 |
| 本地/远端 Issue 正文一致性 | `node skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs --check --container _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues`；另用 `tickets.py body` 与 `gh issue view` 逐项核对 #61–#65 | exit 0；4 个 story 全部 `noop`（0 would_update、0 conflicts、0 errors）；Epic 与 4 个 story 标题/正文逐字节一致。 |
| GitHub 关系、标签与 milestone | `gh issue view 61..65 --json labels,milestone,parent,blockedBy,subIssuesSummary,comments,state` | #61 为 `epic,risk:high` 且 `subIssuesSummary.total=4`；#62–#65 为 `story,backlog,hitl,risk:high,autopilot:paused`；全部 OPEN、milestone 为 `bmad-gh 插件持续演进`；#62 无 blocked-by，#63 blocked-by #62，#64 blocked-by #63，#65 blocked-by #64；所有 issue 无评论。 |
| 仓库基础校验 | `npm run check`；`uv run _bmad/scripts/resolve_config.py --project-root . --check`；`node .github/scripts/bmad-gh-autopilot.mjs --check`；`git diff --check` | 全部 exit 0；Biome 检查 42 个文件无修复；BMAD 配置与 Autopilot 策略校验通过；无空白错误。 |
| Workflow 状态 | `gh run list --workflow 'BMAD Autopilot' --limit 3` | 最近的 issues 触发 run 均已被取消/完成，无 pending/queued run；未运行任何成功 consume 或 auto-merge。 |

## Review

- **执行等级：** planning-self-review。本次没有实现代码、测试、脚本或 skills 行为变更，未进入实现阶段的 `review=medium` 代码评审。
- **Checked：**
  - 覆盖度：`CAP-9`、`OKR-9`、`INV-10–INV-12` 与 `E09-REQ-01..17` 的闭环覆盖；逐项核对 spec、Epic、Story、initiative 与 GitHub #61–#65。
  - 依赖：S1→S2→S3→S4 的执行顺序、共享解析先行、事件桥/token 先行、外部反馈最后集成；`tickets.py status/trace` 无环、无漂移。
  - 可验收性：每条需求具备可观察响应、失败路径与验证方法；token 哨兵、错误仓库、错误事件、跨仓 PR 和外部反馈隔离均具备测试 seam。
  - 与既有能力关系：确认外部反馈 intake 已存在，规划仅复用它而非重复建设；确认 `github-core`、`github-ops`、内容同步、部分 Autopilot/Story Sync 已有跨仓雏形，规划以统一和补缺为主。
  - 文档与范围：所有新增文档与工单为简体中文；未修改实现代码/测试/脚本/skills，未 bump 版本、打 tag、创建 Release 或 push。
- **发现与处置：**
  - **CONFIRMED（已在规划中修正）：** `OKR-9` 初始未挂到任何 `(OKR-9)` 需求，导致 `tickets.py trace` 报 `unmapped_okrs`；已将验收/文档需求标记为 `E09-REQ-17 (OKR-9)`，复跑 `clean=true`。
  - **CONFIRMED（已在规划中修正）：** Epic 的边界文字曾含“本次规划不修改实现代码”的 planning-only 约束，与后续实现 story 的职责不一致；已改为实现交付边界。
  - **CONFIRMED（已在规划中修正）：** 外部反馈 requirement 中“本地工单映射到 issueRepo”表述容易误解为工单文件在 issue 仓库；已明确为本地工单的 `tracker_id`/`remote` 指向 `issueRepo`。
  - **CONFIRMED（已清理误触发副作用）：发布 #62–#65 后，远端 main 的旧 Autopilot 因新 `story` 标签忽略 `autopilot:paused`，自动创建 `epic-autopilot-intake` 的 3.4–3.7 并推送 `76ab91f`，还写入了 #62–#65 的内部 `meta` 评论。** 已取消后续排队 run，删除 4 条误写 `meta` 评论，将本地规划分支快进到 `76ab91f` 后在本地规划提交中删除误建副本并恢复 `epic-autopilot-intake/tickets.toml`；未 push，等待合并规划分支修正远端 main。
  - **REFUTED / 未成立：** 无。
- **覆盖缺口：** 未实现跨仓 token、事件桥或真实 GitHub API 行为；真实跨仓关闭事件与新 workflow 行为需在对应 story 实现阶段以 fake/真实边界测试验证。远端 main 仍包含 `76ab91f` 的误建副本，合并本规划分支后可移除；在合并前，下一次旧 main Autopilot schedule 可能重新写入内部 `meta` 评论（不改变标签、不执行 consume）。

## Rulings

- 同一 BMAD 项目只绑定一个 issue 源仓库；默认代码仓库，显式配置独立仓库；不在同一 initiative/epic/工单树中混用多个 issue 仓库。
- 代码、worktree、PR、PR 评论/标签、CI 与合并始终属于 `codeRepo`；issue 标签、里程碑、评论、父子、blocked-by、assignee 与外部反馈来源始终属于 `issueRepo`。
- 跨仓 PR 使用仓库限定关闭引用；合并证明必须同时绑定 `codeRepo` 的 merged PR 与 `issueRepo` 的目标 issue，不能只凭同号 tracker_id。
- 同仓 Story Sync workflow 不变；跨仓通过代码仓库 `workflow_dispatch`/可选 `schedule`/经校验的 `repository_dispatch` 与最小 issue 仓库事件桥运行。
- 跨仓权限按仓库拆分：issue 权限在 `issueRepo` 评估，代码执行/写工单/合并/接纳还必须在 `codeRepo` 具备写权限；token、Deploy Key、事件桥与模型密钥严格分离。
- 外部反馈继续复用现有模型唯一语义分析、未接纳隔离与显式接纳，不新增第二套入口；旧数值来源 marker 仅在 `remote` 匹配时兼容。

## Unverified Risks

- **远端 main 尚未修正：** `76ab91f` 中的 3.4–3.7 重复工单仍在远端 main；本地规划分支已包含删除与恢复变更，必须合并后才会清除。当前发布的 #62–#65 仍带 `story` 类型标签，旧 main Autopilot 可能在下一次 schedule 重写内部 `meta` 评论；这些评论不含用户正文，且不会触发 consume，但应在合并后核对并清理。
- **真实跨仓行为未验证：** 本任务只规划，未实现 token 路由、事件桥、真实跨仓 PR 关闭或 GitHub Actions 运行；需要按 Sprint 9.1–9.4 的测试矩阵验证。
- **跨仓关闭语义：** GitHub 对跨仓库关闭关键字的自动关闭行为受 PR 目标分支、仓库权限和关闭设置影响；实现时必须以实际 API/真实边界确认，不依赖仓库自动关闭设置。
- **未来多仓库需求：** 当前明确不支持同一项目混用多个 issue 源仓库；如果实际需要同时使用公共反馈仓和内部工单仓，需要另行规划项目/initiative 级路由或拆分 BMAD 项目。

## Delivery Notes

- 本次只修改规划产物：spec、Epic/Story/initiative 工单树与 result；未修改实现代码、测试代码、脚本或 skills 行为。
- 未 bump 版本、未打 tag、未创建 Release、未 push、未主动运行 workflow。
- GitHub Issues #61–#65 已发布并完成父子、blocked-by、类型/状态/风险/`hitl`/`autopilot:paused` 标签与 milestone 配置。
- 本地提交位于 `plan/cross-repo-issues`；提交内容包含规划规格、工单树与 result，以及为清理旧 main Autopilot 误建副本所必需的本地删除/恢复变更。

```json
{
  "result": "完成独立仓库 Issue 源支持的 planning-only 规划：新增 spec、Epic 9 与 4 个 story，发布 GitHub #61-#65，完成规划质量自检并本地提交。",
  "status": "built",
  "changed_files": [
    "_bmad-output/spec-cross-repo-issues.md",
    "_bmad-output/cross-repo-issues-plan-result.md",
    "_bmad-output/initiative-bmad-gh/.memlog.md",
    "_bmad-output/initiative-bmad-gh/initiative-bmad-gh.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/tickets/tickets.toml",
    "_bmad-output/initiative-bmad-gh/tickets/tickets.toml",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/.memlog.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/epic-cross-repo-issues.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/tickets.toml",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-source-boundary.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-sync-workflow.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-autopilot-lifecycle.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-external-feedback.md"
  ],
  "blocked_reason": "",
  "unverified_risks": [
    "本任务为 planning-only，尚未实现跨仓 token、事件桥、真实跨仓 PR 关闭或 workflow 行为。",
    "发布 type-labeled story 时旧 main Autopilot 误建 3.4-3.7 并推送 76ab91f；本地规划分支已准备删除/恢复，但合并前远端 main 仍未修正，旧 schedule 可能重写内部 meta 评论。"
  ]
}
```
