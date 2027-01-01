---
id: 2
type: story
title: "Story 12.2: Observe/analyze/apply/consume 权限与密钥分层"
parent: epic-intake-lifecycle-permissions
covers: ["E12-REQ-02"]
okrs: ["OKR-12"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [1]
refined: true
hitl: true
risk: high
tracker_id: "86"
remote: "https://github.com/wqwz111/bmad-gh/issues/86"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:6329f0e5c63852f643cf29d0d24d0737d50cc611ca132f6ab3efb6b73533c3fe"
tracker_status: backlog
assignee: ""
---

# Story 12.2: Observe/analyze/apply/consume 权限与密钥分层

## Description

按 job 拆分 observe、analyze、apply、consume、relay 权限和 secrets，移除模型 job 的 GitHub 凭据与工具。

## Requirements

- **E12-REQ-02：** 按 job 拆分 observe、analyze、apply、consume、relay 权限和 secrets，移除模型 job 的 GitHub 凭据与工具。

## Verification

验证 workflow 顶层权限、每 job 最小权限、token/密钥哨兵、artifact 与 Codex 环境隔离。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-intake-lifecycle-permissions/epic-intake-lifecycle-permissions.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/86

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/86
- GitHub blocked-by: #85
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
