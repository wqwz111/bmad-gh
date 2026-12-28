---
title: "显式接纳闸门与分类型事务性落地"
type: feature
ticket: 1
created: '2026-12-28'
status: built
baseline_revision: 'fba6dcaee940db70b7baa5553db65234ab0a9d39'
branch: "story/8.1-显式接纳闸门与分类型事务性落地"
risk: high
review: medium
review_source: direct-self-review
---

# 显式接纳闸门与分类型事务性落地

覆盖需求 E08-REQ-01、E08-REQ-02、E08-REQ-03、E08-REQ-04，约束 INV-5、INV-7、INV-8，推进 OKR-8。

## Summary

新增共享 `feedback-acceptance.mjs` 接纳核心与 `/bmad accept-feedback <story|spike|bug>` Autopilot 命令接线。接纳仅做非语义硬边界复核，在物理 store 锁下幂等创建独立 `backlog` 暂存工单，先写 `refined:false`，在 `tickets.py mirror` 映射与 GitHub 标签镜像成功后原子切换 `refined:true`，并写入 `bmad-gh-feedback:accept` 审计 marker 与工单 Notes。

## TEA Gate

- 状态：PASS
- 测试设计：`_bmad-output/test-artifacts/test-design/test-design-epic-8.md`
- test-review：`Approve with Comments`；报告 `_bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e8-s1.md`（Executive Summary 与 Decision 一致）
- trace：`PASS`；矩阵 `_bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e8-s1.md`、summary `_bmad-output/test-artifacts/trace/e2e-trace-summary-story-bmad-gh--e8-s1.json`、decision `_bmad-output/test-artifacts/trace/gate-decision-story-bmad-gh--e8-s1.json`
- 覆盖结论：E08-REQ-01..04 全部 `MET`，当前 story/run `story-bmad-gh--e8-s1`，目标 `8.1`，无 blockers。
- CONFIRMED 缺口：无。测试设计与自动化在实现前完成，RED 基线为 6/6 失败；实现后定向测试、真实 `tickets.py` 树与 Autopilot plan 接线均通过。

## Verification & AC Proof

- `npx vitest run tests/bmad-gh/feedback-acceptance.test.mjs` — SUCCESS，9/9。覆盖授权矩阵、缺失/篡改/过期/类型/目标/重复候选 fail-closed、bug/spike/story 材料化、mirror/label 失败重试、真实 `tickets.py add/mirror/status/trace`、`/bmad accept-feedback` Autopilot plan 接线、审计 marker/Notes、幂等与并发锁。
- `npx vitest run tests/bmad-gh/feedback-acceptance.test.mjs tests/bmad-gh/feedback-intake.test.mjs tests/bmad-gh/feedback-proposal.test.mjs tests/bmad-gh/feedback-pipeline-writeback.test.mjs tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs` — SUCCESS，289/289。
- `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t "parses all /bmad commands|external feedback|trusted-marker|keeps disabled|keeps observe and dry-run|never executes or forwards|blocks Story Build|blocks direct consume|isolates unaccepted|isolates closed|accepts explicit /bmad accept"` — SUCCESS，12 passed / 233 skipped。
- `npm run check` — SUCCESS（42 files，`biome check .`）。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` — SUCCESS，工单树无问题；`8.1` 位于 ready_entries。
- `uv run _bmad/method/scripts/tickets.py --project-root . trace` — SUCCESS，`clean=true`。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` — SUCCESS，`ok=true`、`errors=[]`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check` — SUCCESS，`policy_hash=dbbd724aff0d3270b2d2852960d7307a396e5a7452210a5eaa10400c01afca58`。
- `git diff --check` — SUCCESS。
- 安装副本校验：`feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs`、`feedback-pipeline.mjs`、`feedback-acceptance.mjs` 与 `bmad-gh-autopilot.mjs` 均与 `skills/` 源文件逐字节一致；模板与仓库策略除既有允许差异外结构一致。

## Review

- 级别：`review=medium`（当前规范）；按用户时间预算执行直接代码自审/单轮代码审查，未等待独立评审子代理。
- 检查范围：授权与命令接线、提案哈希/策略/模型身份复核、人工编辑与高置信重复处理、共享锁与幂等、两阶段 `refined:false → true`、失败回滚、GitHub 标签/审计 marker、安装副本与文档一致性。
- 结论：无 CONFIRMED 缺陷；未发现 E08-REQ-01..04 的行为缺口。
- 已知限制：未重跑全量 `npm test`（组合回归超过 3 分钟时间预算后中止）；已以 289 个相关测试、12 个 Autopilot 外部反馈/命令回归测试和真实 `tickets.py` 集成测试覆盖本 story 及关键既有契约。

## Unverified Risks

- 全仓库 `npm test` 未在本次最终 HEAD 上重跑；当前仅依赖相关定向套件与既有全量通过基线，极端跨模块回归风险保留为未验证项。
- 真实 GitHub 远端边界演练未在本地执行（使用 fake GitHub + 真实临时 `tickets.py` 树验证同一协议），合并后需由维护者按仓库流程确认。

## Delivery

- Branch：`story/8.1-显式接纳闸门与分类型事务性落地`
- Implementation commit：`e3cb5320dcd74cd674565da4916d19896cfe1b66`
- Result commit：`b5cf5ba`
- PR：[#59 — feat(feedback): 实现显式接纳闸门与分类型事务性落地](https://github.com/wqwz111/bmad-gh/pull/59)
- Issue #47：已移至 `review`，PR 正文包含 `Closes #47`；按指令未合并 PR、未创建 tag/release、未修改版本号。
