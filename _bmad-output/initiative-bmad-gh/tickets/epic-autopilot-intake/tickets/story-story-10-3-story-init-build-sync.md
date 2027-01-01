---
id: 10
type: story
title: "Story 10.3: Story Init/Build/Sync 与内容同步改造"
parent: epic-autopilot-intake
after: ["79"]
hitl: false
tracker_id: "80"
remote: "https://github.com/wqwz111/bmad-gh/issues/80"
tracker_status: backlog
---

# Story 10.3: Story Init/Build/Sync 与内容同步改造

## Description

## 范围

Story Init 改为仅初始化/校验/导入既有映射；Story Build、Open PR、PR Check、Story Sync 与内容同步接入统一 `assertAdmitted` 与 reducer，移除 local-first 发布和重复双写。

## 验收

- 缺失映射或 live Issue 不存在时 HALT/报告，不自动补建 Issue。
- 已接纳工单继续以本地规划内容为工作副本，内容漂移按统一策略处理。
- PR 关闭引用、状态镜像和手工修复保留跨仓与合并证明边界。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/80
