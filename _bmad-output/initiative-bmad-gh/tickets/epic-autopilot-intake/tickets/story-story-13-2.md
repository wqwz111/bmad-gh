---
id: 16
type: story
title: "Story 13.2: 真实边界测试与失败矩阵"
parent: epic-autopilot-intake
after: ["87", "86", "81", "80"]
hitl: false
tracker_id: "89"
remote: "https://github.com/wqwz111/bmad-gh/issues/89"
tracker_status: backlog
---

# Story 13.2: 真实边界测试与失败矩阵

## Description

## 范围

补齐真实临时 Git/工单树、fake GitHub/model 与 token 哨兵的端到端测试，覆盖 issue-first 反向拒绝、旧标签迁移、模型失败、跨仓 token 隔离、并发 claim 与事件乱序。

## 验收

- 上述失败矩阵均有先失败后修复的真实行为测试。
- 验证 workflow 权限、安装副本逐字节一致、无旧标签写入与无密钥越界。
- 全量 `npm run check`、`npm test`、ticket/trace/config/autopilot --check 通过。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/89
