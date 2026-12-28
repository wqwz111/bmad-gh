---
title: "现有 Epic 归属、标签切换与双路径共享核心"
type: feature
ticket: 2
created: '2026-12-28'
status: built
baseline_revision: '73a159dc77de9701577b40159dd23889b3ecf2d5'
branch: "feat/external-feedback-acceptance-finalize"
risk: high
review: medium
review_source: maintainer-waiver
covers: [E08-REQ-05, E08-REQ-06, E08-REQ-07]
okrs: [OKR-8]
invariants: [INV-2, INV-5, INV-7, INV-8]
---

# Story 8.2 交付结果：现有 Epic 归属、标签切换与双路径共享核心

覆盖需求 E08-REQ-05、E08-REQ-06、E08-REQ-07，约束 INV-2、INV-5、INV-7、INV-8，推进 OKR-8。

## Summary

扩展共享 `feedback-acceptance.mjs`：在独立 `backlog` 与已映射现有 epic 之间按已校验模型提案落单，写入 `parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee`，镜像 GitHub 父子 issue、blocked-by、initiative milestone 与类型/风险/`hitl`/状态标签，并在成功后移除 `feedback:*` 状态标签。Story Init 对已有 `tracker_id` 或 `feedback_accepted: true` 的外部接纳工单不重复建 issue。Autopilot 与人工 BMAD 共用同一非语义接纳与映射核心；未接纳、未 refined、`hitl`、暂停或阻塞工单不会进入 `tickets.py next`/Autopilot 消费队列。

## TEA Gate

- 状态：`WAIVED`（维护者显式 waiver；用户在当前紧急任务中授权按时间预算跳过完整 TEA）。
- 未运行 `bmad-tea-test-design`、`bmad-tea-test-review` 与 `bmad-tea-trace`，不记为 PASS。
- 替代证据：新增并通过 Epic 归属真实临时工单树、`tickets.py add/mirror/status/next`、标签切换、blocked-by/milestone、重复接纳 noop 与双路径共享核心测试。

## Verification & AC Proof

- `npx vitest run tests/bmad-gh/feedback-acceptance.test.mjs` — SUCCESS，11/11；覆盖有效/无效 epic、`covers`、`after`/blocked-by、parent/milestone/标签切换、`story-init` 不重复建单、幂等与真实 `tickets.py` 树。
- `npx vitest run tests/bmad-gh/feedback-acceptance.test.mjs tests/bmad-gh/feedback-intake.test.mjs tests/bmad-gh/feedback-pipeline.test.mjs tests/bmad-gh/feedback-pipeline-writeback.test.mjs tests/bmad-gh/feedback-proposal.test.mjs tests/bmad-gh/sync-github-status.test.mjs tests/bmad-gh/sync-issue-content.test.mjs tests/bmad-gh/autopilot-policy.test.mjs` — SUCCESS，231/231。
- `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t "feedback|external|accept-feedback|not planned|reopen|command|drop"` — SUCCESS，30 passed / 218 skipped。
- `npm run check` — SUCCESS（42 files，`biome check .`）。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` — SUCCESS，`ok=true`、`errors=[]`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check` — SUCCESS，`policy_hash=dbbd724aff0d3270b2d2852960d7307a396e5a7452210a5eaa10400c01afca58`。
- `git diff --check` — SUCCESS。

## Review

- 级别：`review=medium`；因 08:00 关闭窗口按维护者授权执行直接代码自审与定向测试，未等待独立评审子代理。
- 自审覆盖：epic 目标解析与 fail-closed、`covers`/依赖映射、GitHub 标签及父子/blocked-by/milestone 镜像、`feedback:*` 清理、共享核心兼容、Story Init 去重与消费隔离。
- 结论：未发现 CONFIRMED 缺陷。

## Unverified Risks

- 未运行完整 TEA 与独立子代理评审；未执行真实 GitHub 远端 epic 绑定演练（使用 fake GitHub + 真实临时 `tickets.py` 树）。
- 未重跑全仓库完整 `npm test`，仅运行相关定向集。

## Delivery

- Branch：`feat/external-feedback-acceptance-finalize`
- 目标：由本次合并 PR 关闭 #48，并作为 #44 Epic 收尾的一部分交付。
