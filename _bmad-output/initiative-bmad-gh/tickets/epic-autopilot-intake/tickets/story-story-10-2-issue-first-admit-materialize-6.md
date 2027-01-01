---
id: 6
type: story
title: "Story 10.2: Issue-first admit/materialize 核心"
parent: epic-autopilot-intake
after: ["77"]
hitl: false
tracker_id: "79"
remote: "https://github.com/wqwz111/bmad-gh/issues/79"
tracker_status: backlog
---

# Story 10.2: Issue-first admit/materialize 核心

## Description

## 范围

实现唯一 `admit/materialize` 事务入口：重新读取 live Issue，校验仓库/类型/决策哈希/提案哈希，创建本地工单并写入 `tracker_id`、`remote`、`origin`、`admitted_at`、`admitted_from_hash`，失败回滚。

## 验收

- 普通 Issue 与外部反馈共用同一接纳核心。
- 重复调用幂等，部分失败不留不可恢复状态，Issue 缺失或仓库不匹配零写入。
- 原始本地 `tickets.py add` 在 GitHub store 下不能被当作正式准入路径。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/79
