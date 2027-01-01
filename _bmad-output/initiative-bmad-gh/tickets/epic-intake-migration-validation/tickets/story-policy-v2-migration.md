---
id: 1
type: story
title: "Story 13.1: v1→v2 策略兼容与迁移 CLI"
parent: epic-intake-migration-validation
covers: ["E13-REQ-01"]
okrs: ["OKR-13"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: ["11.3", "11.1"]
refined: true
hitl: true
risk: high
tracker_id: "88"
remote: "https://github.com/wqwz111/bmad-gh/issues/88"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:c9acdf8f39693f7dfc76b131eb8d9cd6d023fce6330e790a1e567369dc96b96e"
tracker_status: backlog
assignee: ""
---

# Story 13.1: v1→v2 策略兼容与迁移 CLI

## Description

实现 gh-intake.toml v2 规范解析、旧 gh-autopilot.toml 兼容加载与迁移 CLI/strict 校验。

## Requirements

- **E13-REQ-01：** 实现 gh-intake.toml v2 规范解析、旧 gh-autopilot.toml 兼容加载与迁移 CLI/strict 校验。

## Verification

验证 v1→v2 映射、旧 triage 不静默自动建单、模板保守默认与 strict 拒绝旧标签。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-intake-migration-validation/epic-intake-migration-validation.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/88

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/88
- GitHub blocked-by: #82, #84
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
