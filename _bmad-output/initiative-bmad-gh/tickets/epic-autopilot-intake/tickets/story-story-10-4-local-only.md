---
id: 9
type: story
title: "Story 10.4: 历史 local-only 工单迁移工具"
parent: epic-autopilot-intake
after: ["79"]
hitl: false
tracker_id: "81"
remote: "https://github.com/wqwz111/bmad-gh/issues/81"
tracker_status: backlog
---

# Story 10.4: 历史 local-only 工单迁移工具

## Description

## 范围

实现一次性 `backfill_legacy_issues --dry-run` 与显式确认回填：冻结快照、创建 Issue、映射父子/blocked-by、写 `origin = legacy_backfill`，迁移完成后关闭例外并禁止用于新工单。

## 验收

- dry-run 不产生任何本地或远端写入，输出精确清单与计划。
- 只有显式确认参数才能执行；普通 Story Init/通用 intake 永远不能调用。
- 严格 issue-first 审计和测试拒绝未回填 local-only 工单。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/81
