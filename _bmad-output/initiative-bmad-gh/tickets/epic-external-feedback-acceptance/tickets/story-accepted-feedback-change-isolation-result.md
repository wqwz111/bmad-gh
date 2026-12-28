---
title: "接纳后外部变更隔离与关闭重开边界"
type: feature
ticket: 3
created: '2026-12-28'
status: built
baseline_revision: '73a159dc77de9701577b40159dd23889b3ecf2d5'
branch: "feat/external-feedback-acceptance-finalize"
risk: high
review: medium
review_source: maintainer-waiver
covers: [E08-REQ-08, E08-REQ-09, E08-REQ-10]
okrs: [OKR-8]
invariants: [INV-2, INV-5, INV-7, INV-9]
---

# Story 8.3 交付结果：接纳后外部变更隔离与关闭重开边界

覆盖需求 E08-REQ-08、E08-REQ-09、E08-REQ-10，约束 INV-2、INV-5、INV-7、INV-9，推进 OKR-8。

## Summary

接纳后以本地工单为事实源：Autopilot 检测已接纳来源 issue 的标题/正文/评论变更后报告 `external_feedback_change_conflict` 并暂停；Story Sync 不把外部标签编辑、not planned 关闭、未通过 merged PR 的 completed 关闭或重开回流到本地状态；内容同步对已接纳来源默认返回 `external_feedback_source_isolated`，仅显式 `--allow-external-update` 才允许人工写回。未接纳 issue 的关闭、拒绝、去重不建单、不新增 `feedback:*` 终止标签；重开后旧提案失效并要求配置模型重新生成新提案，模型失败不回退规则结果。

## TEA Gate

- 状态：`WAIVED`（维护者显式 waiver；用户在当前紧急任务中授权按时间预算跳过完整 TEA）。
- 未运行 `bmad-tea-test-design`、`bmad-tea-test-review` 与 `bmad-tea-trace`，不记为 PASS。
- 替代证据：新增并通过外部编辑冲突、Story Sync 状态冲突、未接纳关闭/拒绝/重开、merged PR/`--accept-closed` 完成边界、内容同步来源隔离与重分析写回测试。

## Verification & AC Proof

- `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t "feedback|external|accept-feedback|not planned|reopen|command|drop"` — SUCCESS，30 passed / 218 skipped；覆盖接纳后编辑暂停、not planned/未合并关闭、重开保持本地状态、无 merged PR 冲突、`/bmad drop` 与未接纳关闭审计。
- `npx vitest run tests/bmad-gh/sync-github-status.test.mjs tests/bmad-gh/sync-issue-content.test.mjs` — SUCCESS（含 `external_feedback_source_isolated`、显式 override 与 15/15 内容同步用例）。
- `npx vitest run tests/bmad-gh/feedback-pipeline-writeback.test.mjs` — SUCCESS，包含重开后重新分析、模型失败零写入与强制新提案写回。
- `npm run check` — SUCCESS（42 files）；`git diff --check` — SUCCESS。

## Review

- 级别：`review=medium`；按维护者授权执行直接代码自审与定向测试，未等待独立评审子代理。
- 自审覆盖：来源哈希隔离、冲突事件、Story Sync `needs_decision`、未接纳关闭/拒绝/去重、重开重分析、模型失败 fail-closed、重复事件幂等。
- 结论：未发现 CONFIRMED 缺陷。

## Unverified Risks

- 未运行完整 TEA 与独立子代理评审；未在真实 GitHub 远端演练 not planned/重开与 merged PR 边界（使用 fake GitHub + 临时树）。
- 未重跑全仓库完整 `npm test`。

## Delivery

- Branch：`feat/external-feedback-acceptance-finalize`
- 目标：由本次合并 PR 关闭 #49，并作为 #44 Epic 收尾的一部分交付。
