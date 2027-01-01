---
id: 7
type: story
title: "Story 11.2: 统一状态 reducer 与评论控制事件"
parent: epic-autopilot-intake
after: ["77"]
hitl: false
tracker_id: "83"
remote: "https://github.com/wqwz111/bmad-gh/issues/83"
tracker_status: backlog
---

# Story 11.2: 统一状态 reducer 与评论控制事件

## Description

## 范围

实现纯函数状态 reducer：从 live Issue、可信评论命令/marker、assignee、公开标签与 PR 证据派生生命周期、暂停/人工/内容漂移等覆盖条件与租约状态；支持旧 marker 双读与新前缀停写。

## 验收

- `pause/resume/retry/run/accept/drop/admit` 与失败事件按时间/ID 稳定归约。
- 失败与暂停不写内部标签；`needs-human` 仅由策略/维护者显式控制。
- 并发 lease、事件乱序、来源评论缺失或篡改 fail-closed。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/83
