---
id: 4
type: story
title: "Story 10.4: 历史 local-only 工单迁移工具"
parent: epic-issue-first-admission
covers: ["E10-REQ-04"]
okrs: ["OKR-10"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [2]
refined: true
hitl: true
risk: high
tracker_id: "81"
remote: "https://github.com/wqwz111/bmad-gh/issues/81"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:11e9f0dbb04c947561f96e712ffaae21d3c2a1ff3c9c125f0661b1b9fe42dcd1"
tracker_status: backlog
assignee: ""
---

# Story 10.4: 历史 local-only 工单迁移工具

## Description

实现一次性 backfill_legacy_issues --dry-run 与显式确认回填，迁移完成后关闭例外。

## Requirements

- **E10-REQ-04：** 实现一次性 backfill_legacy_issues --dry-run 与显式确认回填，迁移完成后关闭例外。

## Verification

验证 dry-run 零写入、无确认拒绝、来源 legacy_backfill、普通流程不可调用。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-issue-first-admission/epic-issue-first-admission.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/81

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/81
- GitHub blocked-by: #79
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
