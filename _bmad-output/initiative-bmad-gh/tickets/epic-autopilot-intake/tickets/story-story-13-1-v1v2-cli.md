---
id: 13
type: story
title: "Story 13.1: v1→v2 策略兼容与迁移 CLI"
parent: epic-autopilot-intake
after: ["84", "82"]
hitl: false
tracker_id: "88"
remote: "https://github.com/wqwz111/bmad-gh/issues/88"
tracker_status: backlog
---

# Story 13.1: v1→v2 策略兼容与迁移 CLI

## Description

## 范围

实现 `_bmad/custom/gh-intake.toml` v2 规范解析，保留 `gh-autopilot.toml` 兼容加载和迁移提示；提供 `migrate --dry-run`、标签转换、local-only 审计/回填命令与严格校验。

## 验收

- v1 旧 triage 规则迁移时不静默自动建单，要求显式选择模型 profile 或保持人工。
- v2 strict 校验拒绝旧内部标签与未知内部字段。
- 安装模板保持 observe、不自动合并、外部反馈关闭。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/88
