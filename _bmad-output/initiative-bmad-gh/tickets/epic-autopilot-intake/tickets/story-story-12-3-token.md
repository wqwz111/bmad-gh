---
id: 14
type: story
title: "Story 12.3: 跨仓事件桥与双仓 token 边界"
parent: epic-autopilot-intake
after: ["85"]
hitl: false
tracker_id: "87"
remote: "https://github.com/wqwz111/bmad-gh/issues/87"
tracker_status: backlog
---

# Story 12.3: 跨仓事件桥与双仓 token 边界

## Description

## 范围

统一跨仓 Issue 生命周期 relay，覆盖 opened/edited/comment/closed/reopened；payload 只含最小事件标识，执行端重新读取 live Issue；高风险命令校验双仓权限。

## 验收

- relay 无 checkout、无 Issue 写权限，只调 repository_dispatch。
- Issue 与代码操作使用各自 token，错误仓库/权限不足/token 越界均 fail-closed。
- 跨仓 PR 关闭引用与合并证明、Story Sync 关闭事件进入同一 reconcile。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/87
