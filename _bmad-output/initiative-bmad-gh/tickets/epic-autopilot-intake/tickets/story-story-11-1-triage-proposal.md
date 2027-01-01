---
id: 8
type: story
title: "Story 11.1: 合并模型 triage proposal 与外部反馈分析"
parent: epic-autopilot-intake
after: ["77"]
hitl: false
tracker_id: "82"
remote: "https://github.com/wqwz111/bmad-gh/issues/82"
tracker_status: backlog
---

# Story 11.1: 合并模型 triage proposal 与外部反馈分析

## Description

## 范围

统一模型 proposal schema、隔离输入信封、模型 profile/角色、schema/allowlist/哈希/来源校验；显式类型标签走快速路径，无类型与外部反馈走模型 proposal；删除关键词规则自动分类。

## 验收

- 模型输出只能是 proposal，不能接纳、写回或执行命令。
- 模型失败/schema 不合规/哈希过期保持未接纳或待人工，无规则回退。
- 外部反馈仍默认人工接纳，仅显式配置允许低风险自动接纳。

## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/82
