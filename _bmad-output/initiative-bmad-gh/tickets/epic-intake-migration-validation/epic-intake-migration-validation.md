---
tracker_id: "76"
remote: "https://github.com/wqwz111/bmad-gh/issues/76"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:9d1e07598c2cc234e59d91899a6742fc9ff7a8fde39a6fc6b718f9247f83afd6"
type: epic
title: "Epic 13: 迁移、真实边界验证与 dogfood 切换"
parent: initiative-bmad-gh
covers: ["CAP-13"]
okrs: ["OKR-13"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Epic 13: 迁移、真实边界验证与 dogfood 切换

## Description

交付 v2 配置兼容迁移、真实边界测试矩阵、dogfood 迁移、文档同步与正式交付。

## Outcome

完成本 epic 的全部 story 后，统一 issue-first Intake 契约、最小权限 workflow 与可审计迁移能力可被维护者直接验证和交付。

## OKRs

- **OKR-13：** 对应 Epics A–D 讨论稿的交付目标、边界与失败矩阵。

## Requirements

- **E13-REQ-01 — 策略迁移（OKR-13）：** 新规范配置 shall 为 v2 `gh-intake.toml`，旧 `gh-autopilot.toml` 兼容加载并提示迁移，模板保持保守默认。
- **E13-REQ-02 — 真实边界矩阵（OKR-13）：** 测试 shall 覆盖 issue-first 反向拒绝、旧标签迁移、模型失败、跨仓 token 隔离、并发 claim 与事件乱序。
- **E13-REQ-03 — dogfood 与交付（OKR-13）：** 本仓 shall 完成策略/标签/工单迁移、文档与安装副本同步、TEA、独立评审和 PR 交付证据。

## Invariants

- 遵循 _bmad-output/spec-autopilot-triage-unification.md 中的 INV-1 至 INV-12。

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/76
- Admission: issue-first；创建 Issue 后才物化本地 epic 容器。
- Delivery status (2027-01-01): Stories 13.1–13.2（#88–#89）已由 PR #91 交付并对账为完成；Story 13.3（#90）完成 triage 密钥兼容、文档/安装副本同步、dogfood/标签/历史证据、TEA、独立评审与本 PR 交付，Epic 13 收尾。
