---
id: 1
type: story
title: "Story 12.1: 单一逻辑 Intake 生命周期与 workflow"
parent: epic-intake-lifecycle-permissions
covers: ["E12-REQ-01"]
okrs: ["OKR-12"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: ["11.2", "10.2"]
refined: true
hitl: true
risk: high
tracker_id: "85"
remote: "https://github.com/wqwz111/bmad-gh/issues/85"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:f6cbe602d12112b457997a67b66cba6f2225e7d1db26b4692b091a297090634b"
tracker_status: backlog
assignee: ""
---

# Story 12.1: 单一逻辑 Intake 生命周期与 workflow

## Description

把 observe、proposal、decision、admit、claim/lease、consume 与 reconcile 收口到单一逻辑控制器和 workflow。

## Requirements

- **E12-REQ-01：** 把 observe、proposal、decision、admit、claim/lease、consume 与 reconcile 收口到单一逻辑控制器和 workflow。

## Verification

验证单一状态写者、触发矩阵、observe/assist/auto 与既有自动合并/TEA/PR 证明。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-intake-lifecycle-permissions/epic-intake-lifecycle-permissions.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/85

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/85
- GitHub blocked-by: #79, #83
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
