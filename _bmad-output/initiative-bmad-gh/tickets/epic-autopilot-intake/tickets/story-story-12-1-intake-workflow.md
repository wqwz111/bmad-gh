---
id: 11
type: story
title: "Story 12.1: 单一逻辑 Intake 生命周期与 workflow"
parent: epic-autopilot-intake
after: ["83", "79"]
hitl: false
tracker_id: "85"
remote: "https://github.com/wqwz111/bmad-gh/issues/85"
tracker_status: backlog
---

# Story 12.1: 单一逻辑 Intake 生命周期与 workflow

## Description

## 范围

把 observe、triage/proposal、decision、admit、claim/lease、consume 与 reconcile 收口到单一逻辑 Intake 控制器和 workflow，消除 Autopilot 与 Story Sync 双写。

## 验收

- workflow 触发统一处理 Issue、评论、PR、CI 与 schedule，不出现两套状态写者。
- 既有自动合并 guardrails、TEA 门禁、PR 可信证明与跨仓关闭逻辑保持有效。
- observe/assist/auto 与 intake/consume 权限分离清晰可审计。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/85
