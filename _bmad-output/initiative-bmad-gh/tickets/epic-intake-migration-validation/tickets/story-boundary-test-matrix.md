---
id: 2
type: story
title: "Story 13.2: 真实边界测试与失败矩阵"
parent: epic-intake-migration-validation
covers: ["E13-REQ-02"]
okrs: ["OKR-13"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: ["12.3", "12.2", "10.4", "10.3"]
refined: true
hitl: true
risk: high
tracker_id: "89"
remote: "https://github.com/wqwz111/bmad-gh/issues/89"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:6b1433513a2030dc86c7d2c51c8fa4159e57751e9e4c495e29518ec3aaebbecd"
tracker_status: backlog
assignee: ""
---

# Story 13.2: 真实边界测试与失败矩阵

## Description

补齐真实临时 Git/工单树、fake GitHub/model 与 token 哨兵的完整失败矩阵和回归验证。

## Requirements

- **E13-REQ-02：** 补齐真实临时 Git/工单树、fake GitHub/model 与 token 哨兵的完整失败矩阵和回归验证。

## Verification

覆盖 issue-first 反向拒绝、旧标签迁移、模型失败、跨仓 token、并发 claim、事件乱序与编辑评论。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-intake-migration-validation/epic-intake-migration-validation.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/89

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/89
- GitHub blocked-by: #80, #81, #86, #87
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
