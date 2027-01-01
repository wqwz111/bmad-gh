---
id: 1
type: story
title: "Story 11.1: 合并模型 triage proposal 与外部反馈分析"
parent: epic-unified-triage-control
covers: ["E11-REQ-01"]
okrs: ["OKR-11"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: ["10.1"]
refined: true
hitl: true
risk: high
tracker_id: "82"
remote: "https://github.com/wqwz111/bmad-gh/issues/82"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:155b808ba9ce3c797912f25b6720b438b139f370ef27b1d4f4db2f183c4ad2d4"
tracker_status: backlog
assignee: ""
---

# Story 11.1: 合并模型 triage proposal 与外部反馈分析

## Description

合并普通 Issue triage 与外部反馈 proposal，删除关键词规则自动分类并保持模型隔离与严格校验。

## Requirements

- **E11-REQ-01：** 合并普通 Issue triage 与外部反馈 proposal，删除关键词规则自动分类并保持模型隔离与严格校验。

## Verification

验证显式类型快速路径、模型 proposal、失败无回退、schema/allowlist/hash/source 拒绝。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-unified-triage-control/epic-unified-triage-control.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/82

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/82
- GitHub blocked-by: #77
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
