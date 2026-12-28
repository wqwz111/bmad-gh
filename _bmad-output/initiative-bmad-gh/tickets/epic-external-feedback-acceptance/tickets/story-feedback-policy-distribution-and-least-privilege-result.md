---
title: "外部反馈策略分发、最小权限与迁移验证"
type: feature
ticket: 4
created: '2026-12-28'
status: built
baseline_revision: '73a159dc77de9701577b40159dd23889b3ecf2d5'
branch: "feat/external-feedback-acceptance-finalize"
risk: high
review: medium
review_source: maintainer-waiver
covers: [E08-REQ-11, E08-REQ-12, E08-REQ-13]
okrs: [OKR-8]
invariants: [INV-5, INV-7, INV-8]
---

# Story 8.4 交付结果：外部反馈策略分发、最小权限与迁移验证

覆盖需求 E08-REQ-11、E08-REQ-12、E08-REQ-13，约束 INV-5、INV-7、INV-8，推进 OKR-8。

## Summary

通过 `skills/` 分发四类 Issue Forms、保守默认 `external_feedback.enabled = false` / `mode = "observe"`、独立 feedback model profile/密钥隔离、三段最小权限 workflow、迁移顺序与 OKR-8 指标。启用时缺失/无效 model profile 或与 consume 密钥重叠直接 fail-closed；分析 job 权限为 `{}` 且无 GitHub/Deploy/consume 密钥，写回 job 仅 `contents: read` 与 `issues: write`。人工与 Autopilot 复用同一提案/接纳/映射契约，模型失败不回退规则结果；OKR-8 统计通过 `feedbackAcceptance.buildOkr8Metrics` 写入 Autopilot 报告。

## TEA Gate

- 状态：`WAIVED`（维护者显式 waiver；用户在当前紧急任务中授权按时间预算跳过完整 TEA）。
- 未运行 `bmad-tea-test-design`、`bmad-tea-test-review` 与 `bmad-tea-trace`，不记为 PASS。
- 替代证据：策略/模板/Issue Forms/安装副本/最小权限/密钥哨兵/迁移顺序/OKR-8 指标与双路径共享契约定向测试。

## Verification & AC Proof

- `npx vitest run tests/bmad-gh/feedback-intake.test.mjs tests/bmad-gh/feedback-pipeline.test.mjs tests/bmad-gh/autopilot-policy.test.mjs` — SUCCESS；覆盖默认关闭/observe、Issue Forms 无类型标签、有效 model profile、独立密钥、三段 workflow 权限、迁移顺序、安装副本与 OKR-8 指标。
- `npx vitest run tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs tests/bmad-gh/github-ops.test.mjs` — SUCCESS，202/202；覆盖技能分发、包内容、文档链接、模板与安装副本一致性，以及共享 GitHub CLI 回归。
- `npm run check` — SUCCESS（42 files）；`uv run _bmad/scripts/resolve_config.py --project-root . --check` — SUCCESS；`node .github/scripts/bmad-gh-autopilot.mjs --check` — SUCCESS。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace` — SUCCESS，最终收尾检查见 Epic retro。

## Review

- 级别：`review=medium`；按维护者授权执行直接代码自审与定向测试，未等待独立评审子代理。
- 自审覆盖：策略默认值、Issue Forms 标签约束、模型配置 fail-closed、密钥/权限哨兵、迁移顺序、OKR-8 指标、安装副本一致性与既有契约兼容。
- 结论：未发现 CONFIRMED 缺陷。

## Unverified Risks

- 未运行完整 TEA 与独立子代理评审；未重跑全仓库完整 `npm test`；未在真实 GitHub Actions 与真实模型 provider 上做端到端执行。

## Delivery

- Branch：`feat/external-feedback-acceptance-finalize`
- 目标：由本次合并 PR 关闭 #50，并作为 #44 Epic 收尾的一部分交付。
