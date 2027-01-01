---
tracker_id: "73"
remote: "https://github.com/wqwz111/bmad-gh/issues/73"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:f56221e3fbc83d3d08a7e49387ab6cad5344f7a9a277b1639cdf56a430f133f8"
type: epic
title: "Epic 10: Issue-first 工单准入与本地物化契约"
parent: initiative-bmad-gh
covers: ["CAP-10"]
okrs: ["OKR-10"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Epic 10: Issue-first 工单准入与本地物化契约

## Description

建立 issue-first 领域模型、统一 admit/materialize、Story 流程改造与历史 local-only 迁移工具。

## Outcome

完成本 epic 的全部 story 后，统一 issue-first Intake 契约、最小权限 workflow 与可审计迁移能力可被维护者直接验证和交付。

## OKRs

- **OKR-10：** 对应 Epics A–D 讨论稿的交付目标、边界与失败矩阵。

## Requirements

- **E10-REQ-01 — Issue-first 领域模型（OKR-10）：** 系统 shall 以仓库限定 Issue 身份、准入来源与 `Ticket ⇒ live GitHub Issue` 不变量拒绝 local-only 正式工单。
- **E10-REQ-02 — 唯一 admit/materialize（OKR-10）：** 正式物化 shall 仅经统一事务入口，复核 live Issue、仓库、类型、提案哈希并幂等写入来源元数据。
- **E10-REQ-03 — Story 流程改造（OKR-10）：** Story Init/Build/Open PR/Sync/Content 流程 shall 校验已接纳 live Issue，不再从本地树补建 Issue。
- **E10-REQ-04 — 历史回填（OKR-10）：** 历史 local-only 工单 shall 仅在显式 dry-run 与确认后执行一次回填，迁移完成后关闭该能力。

## Invariants

- 遵循 _bmad-output/spec-autopilot-triage-unification.md 中的 INV-1 至 INV-12。

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/73
- Admission: issue-first；创建 Issue 后才物化本地 epic 容器。
- Completion (2027-01-01): 交付由 PR #91（merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`）完成；Stories 10.1–10.4（#77、#79–#81）已由 PR #91 交付并完成本地对账。
