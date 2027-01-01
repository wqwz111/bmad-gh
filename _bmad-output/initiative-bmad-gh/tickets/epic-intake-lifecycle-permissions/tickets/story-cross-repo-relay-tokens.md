---
id: 3
type: story
title: "Story 12.3: 跨仓事件桥与双仓 token 边界"
parent: epic-intake-lifecycle-permissions
covers: ["E12-REQ-03"]
okrs: ["OKR-12"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [1]
refined: true
hitl: true
risk: high
tracker_id: "87"
remote: "https://github.com/wqwz111/bmad-gh/issues/87"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:d19036a4f656bbda512265b9e77b168a0c81799d1254b76317e9c23636891ab6"
tracker_status: backlog
assignee: ""
---

# Story 12.3: 跨仓事件桥与双仓 token 边界

## Description

统一跨仓事件 relay 与双仓 token 边界，payload 最小化且执行端重新读取 live Issue。

## Requirements

- **E12-REQ-03：** 统一跨仓事件 relay 与双仓 token 边界，payload 最小化且执行端重新读取 live Issue。

## Verification

验证 relay 无 checkout/写权限、opened/edited/comment/closed/reopened 覆盖与错误仓库 fail-closed。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-intake-lifecycle-permissions/epic-intake-lifecycle-permissions.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/87

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/87
- GitHub blocked-by: #85
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
