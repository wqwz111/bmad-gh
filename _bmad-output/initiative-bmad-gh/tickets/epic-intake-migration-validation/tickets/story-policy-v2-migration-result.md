---
title: "Story 13.1 交付结果：v1→v2 策略兼容与迁移 CLI"
type: feature
ticket: 1
source: "https://github.com/wqwz111/bmad-gh/pull/91"
created: '2027-01-01'
status: built
interactive: false
review: medium
baseline_revision: "59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6"
covers: ["E13-REQ-01"]
okrs: ["OKR-13"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
---

# Story 13.1 交付结果：v1→v2 策略兼容与迁移 CLI

## Summary

PR #91 已将 `_bmad/custom/gh-intake.toml`（version 2）确立为规范策略，旧 `gh-autopilot.toml` 仅兼容加载并提示迁移；安装模板保持保守默认，本仓 dogfood 策略显式保留高权限。`migrate` CLI 支持 dry-run/确认和严格结构校验。本结果文档只补交付对账证据。

## Verification & AC Proof

| ID | Implementation | Executed verification | Observed result |
| --- | --- | --- | --- |
| E13-REQ-01 | `skills/bmad-gh-autopilot/scripts/intake-core.mjs` 的 `migratePolicyV1ToV2`、`normalizePolicyV2Shape` 与 `assertPolicyKeysV2`；`skills/bmad-gh-autopilot/scripts/autopilot.mjs` 的 `loadPolicy`/`migrate` CLI；`_bmad/custom/gh-intake.toml` 与 `skills/bmad-gh-autopilot/assets/gh-intake.toml` | `tests/bmad-gh/autopilot-policy.test.mjs` 的 v2 schema、模板/本仓策略差异、v1 迁移告警与非法结构用例；`tests/bmad-gh/intake-unification.test.mjs` 的 `migrate --dry-run` 零写入用例；本次 strict policy 检查与 `npm test` | v2 成为规范配置；旧 v1 只兼容加载并提示迁移；非法嵌套表与未知字段被拒绝；模板保持 observe/auto_merge=false，本仓策略保持显式 auto/auto_merge=true |
| OKR-13 | 策略迁移完成 scope 内的规范配置与兼容层 | 上述定向回归、strict policy 检查与本次全量回归 | OKR-13 的策略迁移能力已交付；Story 13.3 仍保留 dogfood 收尾 |
| INV-1 | skills/ 规范源未改；PR #91 保持 14 对安装副本一致 | install-copy 回归 | 保持 |
| INV-2 | 本轮使 leaf、result 与 tracker_status 一致；Story Sync 行为未改 | `tickets.py trace/status` | clean |
| INV-3 | 未改宿主入口、插件与打包契约 | 本次 diff | 保持 |
| INV-4 | 未触发发布自动化、tag 或 Release | 交付边界 | 保持 |
| INV-5 | 未新增密钥或改策略；PR #91 隔离/密钥哨兵回归保持 | `npm test` | 通过 |
| INV-6 | 未改失败现场恢复与恢复分支逻辑 | 本次 diff | 保持 |
| INV-7 | 未改共享 GitHub 原子语义 | `npm test` | 通过 |
| INV-8 | 未改外部反馈不可信数据与显式接纳路径 | `npm test` | 通过 |
| INV-9 | 未改接纳后隔离，外部变更不静默改写本地 | `npm test` | 通过 |
| INV-10 | 未改 issueRepo/codeRepo 职责分离 | `npm test` | 通过 |
| INV-11 | 保留 #92 回填元数据与既有 remote | `audit --strict` | 通过 |
| INV-12 | 未改 issue/code/relay/Deploy/模型 token 边界 | `npm test` | 通过 |

## TEA Gate

- PR #91 的统一交付固定 TEA 4.10.3 门禁以 Story 13.3 为 run target，在交付提交 `01ca121dc50e2118711a4acebdbd45e75273856f` 上执行并通过：test-review 为 `Approve with Comments`，trace 为 `PASS`/`COLLECTED`，覆盖统一 Intake 的 REQ-01..11 与 INV-01..12，无 blockers。
- 仓库未为该 Story 单独保留目标身份匹配的 test-review/trace 产物；本对账按实际证据说明该限制，不伪造或重写 TEA 记录。Story 13.3 仍保持 `backlog`，该统一门禁不用于声明 dogfood 交付完成。

## Review

- 执行等级：`review=medium`（PR #91 实现交付时执行；本次对账未修改实现、测试、workflow 或策略）。
- 评审目标与降级：PR #91 使用 fresh isolated `codex exec` 独立评审；协作子会话消息投递不可用时使用只读隔离进程 fallback。本次对账独立评审与处理记录见 [总体对账结果](../../../ticket-delivery-reconciliation-result.md)。
- Checked：`intake-core.mjs` 的 `migratePolicyV1ToV2`/`normalizePolicyV2Shape`/`assertPolicyKeysV2`、`autopilot.mjs` 的 `loadPolicy`/`migrate`、`_bmad/custom/gh-intake.toml`、v2 模板、`tests/bmad-gh/autopilot-policy.test.mjs`/`intake-unification.test.mjs`。
- 发现分类：PR #91 实现阶段的 CONFIRMED 项已修复并复测；本次对账发现的文档问题已修复，未见未关闭实现级发现；REFUTED 结论见总体对账结果。
- 覆盖缺口：本 story 只覆盖策略兼容与迁移 CLI，Story 13.3 的 dogfood 迁移与最终交付仍为 `backlog`；TEA 产物粒度限制见本文件 `## TEA Gate`。
- 结论：实现证据沿用 PR #91 的 `review=medium` 结论；本对账只恢复交付状态、结果映射与可审计说明。

## Delivery

- 实现交付：PR #91，merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`。
- 本地对账：`tracker_status: done` 与本结果文档在本 PR 中补齐；Epic 13 与 Story 13.3 保持 open/in-progress。
