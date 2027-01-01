---
id: 2
type: story
title: "Story 10.2: Issue-first admit/materialize 核心"
parent: epic-issue-first-admission
covers: ["E10-REQ-02"]
okrs: ["OKR-10"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [1]
refined: true
hitl: true
risk: high
tracker_id: "79"
remote: "https://github.com/wqwz111/bmad-gh/issues/79"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:d9702004f4e69b6b1ebed0966a9197d18bd73b30b3861eaae3bacfe3cf72e72b"
tracker_status: backlog
assignee: ""
---

# Story 10.2: Issue-first admit/materialize 核心

## Description

实现唯一 admit/materialize 事务入口，校验 live Issue、仓库、类型、提案哈希并幂等写入来源元数据。

## Requirements

- **E10-REQ-02：** 实现唯一 admit/materialize 事务入口，校验 live Issue、仓库、类型、提案哈希并幂等写入来源元数据。

## Verification

用 fake GitHub 与真实临时工单树验证幂等、回滚、仓库不匹配零写入与本地 add 阻断。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-issue-first-admission/epic-issue-first-admission.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/79

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/79
- GitHub blocked-by: #77
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
