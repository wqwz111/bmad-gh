---
id: 1
type: story
title: "Story 10.1: 统一 Intake 领域模型、库存与不变量"
parent: epic-issue-first-admission
covers: ["E10-REQ-01"]
okrs: ["OKR-10"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: []
refined: true
hitl: true
risk: high
tracker_id: "77"
remote: "https://github.com/wqwz111/bmad-gh/issues/77"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:d7b147a4deb6cc627d71ad5404a87d9d34e6c00bea53ae4526c6a6e7d8f49c78"
tracker_status: backlog
assignee: ""
---

# Story 10.1: 统一 Intake 领域模型、库存与不变量

## Description

定义仓库限定 Issue 身份、来源字段、生命周期状态与证据表，落地 Ticket ⇒ live GitHub Issue 不变量。

## Requirements

- **E10-REQ-01：** 定义仓库限定 Issue 身份、来源字段、生命周期状态与证据表，落地 Ticket ⇒ live GitHub Issue 不变量。

## Verification

用共享模块测试与临时工单树验证身份、来源、strict 拒绝和无 live Issue 时 fail-closed。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-issue-first-admission/epic-issue-first-admission.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/77

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/77
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
