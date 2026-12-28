---
id: 3
type: story
title: "接纳后外部变更隔离与状态边界"
parent: epic-external-idea-acceptance
covers: ["E08-REQ-08", "E08-REQ-09", "E08-REQ-10"]
okrs: ["OKR-8"]
invariants: ["INV-2", "INV-5", "INV-7", "INV-9"]
context: ["_bmad/method/scripts/tickets.py", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-story-sync/scripts/sync-github-status.mjs", "skills/bmad-gh-story-sync-content/SKILL.md", "skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs", "skills/bmad-gh-story-build/SKILL.md", "docs/guides/ticket-tree.md", "docs/reference/autopilot.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/sync-github-status.test.mjs", "tests/bmad-gh/sync-issue-content.test.mjs"]
after: [2]
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "49"
remote: "https://github.com/wqwz111/bmad-gh/issues/49"
tracker_status: backlog
---

# 接纳后外部变更隔离与状态边界

## Description

本 story 保证外部想法一旦被接纳，后续由外部作者或未授权流程产生的标题/正文/评论/标签编辑、not planned 关闭、completed 关闭或重开都不会静默改写本地工单。原始 issue 保留为来源记录与协作镜像，本地工单是事实源；内容同步继续执行本地到远端的冲突检测，状态变更必须来自 merged PR 或维护者显式动作，未接纳 issue 的拒绝/关闭/重开不创建工单且重开需要重新分析。

该 story 需要维护者决定外部编辑冲突后的处理与关闭/重开争议，并验证人工同步路径只显式执行本地到远端或状态转换。

## Requirements

- **E08-REQ-08 — 接纳后外部内容隔离：** WHEN 已接纳 issue 的标题、正文、评论或标签在接纳流程之外被编辑，系统 shall 保持本地工单的正文、refinement、type、risk、hitl、依赖与状态不变，并报告冲突或暂停而不是应用外部变更。
- **E08-REQ-09 — 未接纳关闭/拒绝/重开：** IF 一个未接纳的外部 idea 被关闭或被授权维护者通过显式 `/bmad drop`/拒绝动作拒绝，THEN 接纳核心 shall 不创建工单，记录关闭/拒绝审计（显式拒绝时写入 `idea:rejected`），并要求任何重开后重新生成提案与接纳。
- **E08-REQ-10 — 接纳后关闭/重开边界：** WHEN 已接纳 issue 被非维护者以 not planned 关闭、重开，或未通过 merged PR 完成关闭，系统 shall 保持本地工单状态不变，并要求维护者显式 `/bmad drop`、Story Sync `--accept-closed` 或 merged PR 完成后再更新为 done/dropped/reopened。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）, INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-9（接纳后无静默改写）
- Must not change: 普通非外部 ticket 的 Story Sync 状态/assignee 语义和本地到远端内容同步行为。
- Must not change: 外部 issue 的原始正文不得被自动覆盖；不得从远端正文自动生成或修改本地工单，也不得重复接纳同一来源 issue。
- Security boundary: 外部作者关闭/重开或编辑内容不构成状态授权；只有 merged PR、维护者显式 `/bmad drop`/`/bmad accept` 或显式同步命令才改变本地工单或关闭结果。
- Security boundary: 冲突报告和评论只展示清洗、截断后的安全差异，不复制完整不可信正文、不写入令牌或模型密钥。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-08 | 接纳后外部作者修改 issue 标题/正文/评论/标签 | 本地正文、frontmatter、type/risk/hitl/deps/status 不变；状态同步/内容同步报告冲突或设置暂停，人工显式同步才可写远端 | fake GitHub + 真实临时工单树 + `sync-issue-content` 冲突测试 |
| E08-REQ-09 | 未接纳 issue 被外部关闭、被维护者显式 `/bmad drop`/拒绝、随后重开 | 关闭/拒绝不创建工单并写审计（显式拒绝写 `idea:rejected`）；重开后要求新的 proposal 与接纳，不复活旧接纳 | fake `gh` 事件测试 + 临时工单树断言 |
| E08-REQ-10 | 已接纳 issue 被外部 not planned 关闭/重开/无 merged PR 完成；维护者显式 `/bmad drop`/`--accept-closed` 或 merged PR 完成 | 外部动作不改变本地状态并报告；维护者显式动作或 merged PR 正确更新；重复事件幂等 | `sync-github-status` / Autopilot 生命周期测试 + fake GitHub |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake GitHub 与真实临时工单树执行外部编辑/关闭/重开与维护者显式动作场景。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-idea-acceptance/epic-external-idea-acceptance.md, Requirements
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- reference — docs/reference/autopilot.md, 安全边界
- reference — docs/reference/configuration.md, 内容同步、原子 CLI 与编排交接
- testing — docs/development/testing.md, Story Sync 本地 dry-run

## Notes

- Decision (2026-12-28): 接纳后的外部 issue 保留原始正文作为来源记录，issue 继续作为标签、状态、依赖和评论的协作镜像；本地工单是唯一事实源，禁止任何自动的远端到本地正文改写。
- Decision (2026-12-28): 外部来源工单在 Notes/隐藏 marker 中记录来源与接纳元数据；Story Sync/Autopilot 识别该来源后，不把外部 not planned/duplicate/无 merged PR 关闭或重开局转成本地 `dropped`/`done`/`backlog`，而是报告冲突并等待维护者显式处理。
- Decision (2026-12-28): 维护者显式 `/bmad drop`、授权拒绝动作、Story Sync `--accept-closed`、merged PR 完成与内容同步命令继续作为明确本地状态变更入口；未接纳显式拒绝写 `idea:rejected`，每个事件去重，重复运行无额外写入。
