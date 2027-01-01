---
tracker_id: "75"
remote: "https://github.com/wqwz111/bmad-gh/issues/75"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:7c61df28c7d0d5b7d663cac163995adc4bff3476800fb272b2bf83b3500e4321"
type: epic
title: "Epic 12: 统一 Intake 生命周期、workflow 与最小权限"
parent: initiative-bmad-gh
covers: ["CAP-12"]
okrs: ["OKR-12"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Epic 12: 统一 Intake 生命周期、workflow 与最小权限

## Description

合并统一 Intake 生命周期与 workflow，按 observe/analyze/apply/consume/relay 拆分权限和密钥，并保持跨仓边界。

## Outcome

完成本 epic 的全部 story 后，统一 issue-first Intake 契约、最小权限 workflow 与可审计迁移能力可被维护者直接验证和交付。

## OKRs

- **OKR-12：** 对应 Epics A–D 讨论稿的交付目标、边界与失败矩阵。

## Requirements

- **E12-REQ-01 — 统一生命周期与 workflow（OKR-12）：** observe、proposal、decision、admit、claim/lease、consume 与 reconcile shall 由单一逻辑控制器和按 job 分权的 workflow 承载。
- **E12-REQ-02 — 权限与密钥分层（OKR-12）：** workflow 顶层 shall 无写权限，分析 job 无 GitHub token/checkout，Issue/代码/Deploy/模型密钥 shall 相互隔离。
- **E12-REQ-03 — 跨仓事件与 token 边界（OKR-12）：** relay shall 仅发送最小事件标识，执行端重新读取 live Issue，Issue 与代码操作 shall 使用各自 token 且错误身份 fail-closed。

## Invariants

- 遵循 _bmad-output/spec-autopilot-triage-unification.md 中的 INV-1 至 INV-12。

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/75
- Admission: issue-first；创建 Issue 后才物化本地 epic 容器。
- Completion (2027-01-01): 交付由 PR #91（merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`）完成；Stories 12.1–12.3（#85–#87）已由 PR #91 交付并完成本地对账。
