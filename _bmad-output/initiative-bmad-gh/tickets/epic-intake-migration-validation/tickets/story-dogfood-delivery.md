---
id: 3
type: story
title: "Story 13.3: Dogfood 迁移、文档同步与交付"
parent: epic-intake-migration-validation
covers: ["E13-REQ-03"]
okrs: ["OKR-13"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [1, 2]
refined: true
hitl: true
risk: high
tracker_id: "90"
remote: "https://github.com/wqwz111/bmad-gh/issues/90"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:2a84edcc7be29573bb67cbe3c00607822bc835a500c79d0f14812175f7c9c50b"
tracker_status: in-progress
assignee: "wqwz111"
---

# Story 13.3: Dogfood 迁移、文档同步与交付

## Description

完成本仓 dogfood 迁移、标签引用清零清理、skills/模板/docs/rules 同步、TEA gate、独立评审与 PR 交付。

## Requirements

- **E13-REQ-03：** 完成本仓 dogfood 迁移、标签引用清零清理、skills/模板/docs/rules 同步、TEA gate、独立评审与 PR 交付。

## Verification

验证本仓 auto 策略保留、模板保守、历史评论未改写、标签定义引用清零、全套检查与 TEA gate。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-intake-migration-validation/epic-intake-migration-validation.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/90

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/90
- GitHub blocked-by: #88, #89
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
