---
title: "Story 12.2 交付结果：Observe/analyze/apply/consume 权限与密钥分层"
type: feature
ticket: 2
source: "https://github.com/wqwz111/bmad-gh/pull/91"
created: '2027-01-01'
status: built
interactive: false
review: medium
baseline_revision: "59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6"
covers: ["E12-REQ-02"]
okrs: ["OKR-12"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
---

# Story 12.2 交付结果：Observe/analyze/apply/consume 权限与密钥分层

## Summary

PR #91 已将 workflow 顶层设为 `permissions: {}`，并按 observe/analyze/apply/consume/relay 拆分 job 权限与密钥。triage/feedback 分析 job 无 GitHub token、无 checkout、仅接收各自模型密钥；模型密钥、Issue token、代码 token、Deploy Key 与 relay token 相互隔离。本结果文档只补交付对账证据。

## Verification & AC Proof

| ID | Implementation | Executed verification | Observed result |
| --- | --- | --- | --- |
| E12-REQ-02 | `.github/workflows/bmad-gh-autopilot.yml` 与安装模板的顶层/job 权限和 secret 路由；`triage-pipeline.mjs`、`feedback-{pipeline,analysis}.mjs` 与 `autopilot.mjs` 的最小环境/密钥隔离 | `tests/bmad-gh/skills.test.mjs` 的 analyze `permissions: {}`、无 checkout、secret 路由与 token sentinel；`tests/bmad-gh/intake-unification.test.mjs` 的 triage token stripping；`tests/bmad-gh/feedback-pipeline.test.mjs` 的隔离分析；`autopilot-engine.test.mjs` 的 secret sentinel；本次对账 `npm test` | 顶层无写权限；分析 job 无 GitHub 凭据/代码；模型、Issue、代码、Deploy、relay 密钥只进入必要边界；未启用任何新密钥或修改本仓策略 |
| OKR-12 | 权限与密钥分层是统一 Intake 的安全基线 | 上述定向回归与本次全量回归 | OKR-12 的最小权限要求已交付 |
| INV-1 | skills/ 规范源未改；PR #91 保持 14 对安装副本一致 | install-copy 回归 | 保持 |
| INV-2 | 本轮使 leaf、result 与 tracker_status 一致；Story Sync 行为未改 | `tickets.py trace/status` | clean |
| INV-3 | 未改宿主入口、插件与打包契约 | 本次 diff | 保持 |
| INV-4 | 未触发发布自动化、tag 或 Release | 交付边界 | 保持 |
| INV-5 | 未新增密钥或改策略；PR #91 隔离/密钥哨兵回归保持 | `npm test` | 通过 |
| INV-6 | 未改失败现场恢复与恢复分支逻辑 | 本次 diff | 保持 |
| INV-7 | 未改共享 GitHub 原子语义 | `npm test` | 通过 |
| INV-8 | 未改外部反馈不可信数据与显式接纳路径 | `npm test` | 通过 |
| INV-9 | 未改接纳后隔离，外部变更不静默改写本地 | `npm test` | 通过 |
| INV-10 | 未改 issueRepo/codeRepo 职责分离 | `npm test` | 通过 |
| INV-11 | 保留 #92 回填元数据与既有 remote | `audit --strict` | 通过 |
| INV-12 | 未改 issue/code/relay/Deploy/模型 token 边界 | `npm test` | 通过 |

## TEA Gate

- PR #91 的统一交付固定 TEA 4.10.3 门禁以 Story 13.3 为 run target，在交付提交 `01ca121dc50e2118711a4acebdbd45e75273856f` 上执行并通过：test-review 为 `Approve with Comments`，trace 为 `PASS`/`COLLECTED`，覆盖统一 Intake 的 REQ-01..11 与 INV-01..12，无 blockers。
- 仓库未为该 Story 单独保留目标身份匹配的 test-review/trace 产物；本对账按实际证据说明该限制，不伪造或重写 TEA 记录。Story 13.3 仍保持 `backlog`，该统一门禁不用于声明 dogfood 交付完成。

## Review

- 执行等级：`review=medium`（PR #91 实现交付时执行；本次对账未修改实现、测试、workflow 或策略）。
- 评审目标与降级：PR #91 使用 fresh isolated `codex exec` 独立评审；协作子会话消息投递不可用时使用只读隔离进程 fallback。本次对账独立评审与处理记录见 [总体对账结果](../../../ticket-delivery-reconciliation-result.md)。
- Checked：`.github/workflows/bmad-gh-autopilot.yml` 与 skill 模板、`triage-pipeline.mjs`、`feedback-{pipeline,analysis}.mjs`、`autopilot.mjs`、`tests/bmad-gh/skills.test.mjs`/`intake-unification.test.mjs`/`feedback-pipeline.test.mjs`/`autopilot-engine.test.mjs`。
- 发现分类：PR #91 实现阶段的 CONFIRMED 项已修复并复测；本次对账发现的文档问题已修复，未见未关闭实现级发现；REFUTED 结论见总体对账结果。
- 覆盖缺口：真实 GitHub Actions secret masking 与真实 provider 调用未在本地执行；TEA 产物粒度限制见本文件 `## TEA Gate`。
- 结论：实现证据沿用 PR #91 的 `review=medium` 结论；本对账只恢复交付状态、结果映射与可审计说明。

## Delivery

- 实现交付：PR #91，merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`。
- 本地对账：`tracker_status: done` 与本结果文档在本 PR 中补齐。
