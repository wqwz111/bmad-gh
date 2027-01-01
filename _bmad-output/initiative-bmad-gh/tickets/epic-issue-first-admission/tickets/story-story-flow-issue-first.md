---
id: 3
type: story
title: "Story 10.3: Story Init/Build/Sync 与内容同步改造"
parent: epic-issue-first-admission
covers: ["E10-REQ-03"]
okrs: ["OKR-10"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [2]
refined: true
hitl: true
risk: high
tracker_id: "80"
remote: "https://github.com/wqwz111/bmad-gh/issues/80"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:bedc2e14cbd1a3f967f279dee5f79e2c23a5c3554225a23dd4f568d117acfadb"
tracker_status: backlog
assignee: ""
---

# Story 10.3: Story Init/Build/Sync 与内容同步改造

## Description

改造 Story Init/Build/Sync、Open PR、PR Check 与内容同步，移除 local-first 发布与重复双写。

## Requirements

- **E10-REQ-03：** 改造 Story Init/Build/Sync、Open PR、PR Check 与内容同步，移除 local-first 发布与重复双写。

## Verification

验证缺失映射、缺失 live Issue、remote 不匹配、内容漂移与合并证明边界。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-issue-first-admission/epic-issue-first-admission.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/80

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/80
- GitHub blocked-by: #79
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
