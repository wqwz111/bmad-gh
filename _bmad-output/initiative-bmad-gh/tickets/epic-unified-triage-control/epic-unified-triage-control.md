---
tracker_id: "74"
remote: "https://github.com/wqwz111/bmad-gh/issues/74"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:69e6b2e6429c116b3d033172d90ff27a81f12cdbc724d9ed87ab399f25147370"
type: epic
title: "Epic 11: 统一 triage、状态归约与无内部标签控制面"
parent: initiative-bmad-gh
covers: ["CAP-11"]
okrs: ["OKR-11"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Epic 11: 统一 triage、状态归约与无内部标签控制面

## Description

统一模型 triage proposal、纯函数状态 reducer 与评论控制事件，彻底停止内部标签并完成迁移校验。

## Outcome

完成本 epic 的全部 story 后，统一 issue-first Intake 契约、最小权限 workflow 与可审计迁移能力可被维护者直接验证和交付。

## OKRs

- **OKR-11：** 对应 Epics A–D 讨论稿的交付目标、边界与失败矩阵。

## Requirements

- **E11-REQ-01 — 统一模型 proposal（OKR-11）：** 显式类型标签 shall 作为快速路径；缺类型与外部反馈 shall 走隔离模型 proposal、schema/allowlist/来源与哈希校验，失败不回退关键词规则。
- **E11-REQ-02 — 事件 reducer（OKR-11）：** 暂停、恢复、重试、失败、人工 gate、内容漂移与租约冲突 shall 由纯 reducer 从可信事件确定性派生。
- **E11-REQ-03 — 无内部标签（OKR-11）：** 引擎 shall 停止创建或写入任何 `autopilot:*` 标签，提供旧 marker/标签双读、显式转换与 strict validation，并保留 `feedback:*` 状态族。

## Invariants

- 遵循 _bmad-output/spec-autopilot-triage-unification.md 中的 INV-1 至 INV-12。

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/74
- Admission: issue-first；创建 Issue 后才物化本地 epic 容器。
- Completion (2027-01-01): 交付由 PR #91（merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`）完成；Stories 11.1–11.3（#82–#84）已由 PR #91 交付并完成本地对账。
