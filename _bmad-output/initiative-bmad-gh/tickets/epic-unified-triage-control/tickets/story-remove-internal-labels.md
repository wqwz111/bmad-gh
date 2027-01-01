---
id: 3
type: story
title: "Story 11.3: 彻底停止 autopilot:* 标签并完成转换校验"
parent: epic-unified-triage-control
covers: ["E11-REQ-03"]
okrs: ["OKR-11"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["_bmad-output/autopilot-triage-unification-plan-result.md", "_bmad-output/spec-autopilot-triage-unification.md", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-feedback-intake/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [2]
refined: true
hitl: true
risk: high
tracker_id: "84"
remote: "https://github.com/wqwz111/bmad-gh/issues/84"
origin: planned_issue
admitted_at: "2027-01-01T01:30:00Z"
admitted_from_hash: "sha256:40fc7da037761adadd1b376acb50874a6f52bd54177e8b06c1facbe6281e9518"
tracker_status: backlog
assignee: ""
---

# Story 11.3: 彻底停止 autopilot:* 标签并完成转换校验

## Description

移除旧内部标签的所有创建、写入、策略引用与 workflow 兜底，提供停写、迁移转换、strict validation。

## Requirements

- **E11-REQ-03：** 移除旧内部标签的所有创建、写入、策略引用与 workflow 兜底，提供停写、迁移转换、strict validation。

## Verification

验证源码/模板/workflow 零写入、旧标签 dry-run/转换、历史评论不变、引用清零后删定义。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-unified-triage-control/epic-unified-triage-control.md
- spec — _bmad-output/spec-autopilot-triage-unification.md
- source issue — https://github.com/wqwz111/bmad-gh/issues/84

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/84
- GitHub blocked-by: #83
- Admission: issue-first；来源哈希绑定创建 Issue 快照，本地工单作为接纳后规划工作副本。
