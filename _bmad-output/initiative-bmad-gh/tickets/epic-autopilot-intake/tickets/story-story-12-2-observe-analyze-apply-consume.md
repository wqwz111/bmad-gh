---
id: 15
type: story
title: "Story 12.2: Observe/analyze/apply/consume 权限与密钥分层"
parent: epic-autopilot-intake
after: ["85"]
hitl: false
tracker_id: "86"
remote: "https://github.com/wqwz111/bmad-gh/issues/86"
tracker_status: backlog
---

# Story 12.2: Observe/analyze/apply/consume 权限与密钥分层

## Description

## 范围

按 observe、triage-input、triage-analyze、intake-apply、consume、relay 拆分 job 权限和 secrets；模型分析 job 无 GitHub token、无 checkout、无工具，写回/接纳无模型密钥。

## 验收

- workflow 顶层去除广泛写权限，逐 job 声明最小权限。
- 代码 token、Issue token、relay token、Deploy Key、各模型密钥隔离且不进入 artifacts/日志/Codex。
- 失败兜底不再直接写任何标签。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/86
