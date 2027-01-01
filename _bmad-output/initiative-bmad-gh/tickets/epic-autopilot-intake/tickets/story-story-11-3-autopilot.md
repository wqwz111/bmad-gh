---
id: 12
type: story
title: "Story 11.3: 彻底停止 autopilot:* 标签并完成转换校验"
parent: epic-autopilot-intake
after: ["83"]
hitl: false
tracker_id: "84"
remote: "https://github.com/wqwz111/bmad-gh/issues/84"
tracker_status: backlog
---

# Story 11.3: 彻底停止 autopilot:* 标签并完成转换校验

## Description

## 范围

移除旧内部标签的创建、写入、策略引用与 workflow 兜底；提供双读、dry-run 转换、显式迁移与引用清零后删除定义；加入 strict validation 与模板/CI 阻断。

## 验收

- 仓库源码、模板、workflow 与策略不再创建或写入旧内部标签。
- 历史 Issue 旧标签可转换并移除，历史评论与审计证据保持不变。
- strict 校验和测试拒绝重新引入旧标签，标签定义仅在引用清零后删除。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/84
