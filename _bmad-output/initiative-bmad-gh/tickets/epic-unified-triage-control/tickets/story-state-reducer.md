---
id: 2
type: story
title: "Story 11.2: 统一状态 reducer 与评论控制事件"
parent: epic-unified-triage-control
covers: ["E11-REQ-02"]
okrs: ["OKR-11"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: ["10.1"]
refined: true
hitl: true
risk: high
tracker_id: "83"
remote: "https://github.com/wqwz111/bmad-gh/issues/83"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:db4c622c4d4b7fda391595d36248cb3ca378601fc324d076b95c0af223926d80"
tracker_status: backlog
assignee: ""
---

# Story 11.2: 统一状态 reducer 与评论控制事件

## Description

实现纯函数 Intake reducer 与评论控制事件，覆盖 pause/resume/retry/run/admit/drop/accept、失败与 lease。

## Requirements

- **E11-REQ-02：** 实现纯函数 Intake reducer 与评论控制事件，覆盖 pause/resume/retry/run/admit/drop/accept、失败与 lease。

## Verification

验证事件乱序、双读旧 marker、新前缀停写、并发 lease 冲突与来源缺失 fail-closed。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-unified-triage-control/epic-unified-triage-control.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/83

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/83
- GitHub blocked-by: #77
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
