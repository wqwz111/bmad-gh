---
title: "Story 10.2 交付结果：Issue-first admit/materialize 核心"
type: feature
ticket: 2
source: "https://github.com/wqwz111/bmad-gh/pull/91"
created: '2027-01-01'
status: built
interactive: false
review: medium
baseline_revision: "59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6"
covers: ["E10-REQ-02"]
okrs: ["OKR-10"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
---

# Story 10.2 交付结果：Issue-first admit/materialize 核心

## Summary

PR #91 已交付普通 Intake 的唯一 `admitMaterialize` 事务入口：写前复核 live Issue、仓库身份、类型、来源/提案哈希，在锁下写入本地工单、来源元数据与镜像关系，失败时回滚。外部反馈接纳在 `feedback-acceptance.mjs` 中复用 `admissionMetadata`/仓库校验但保留独立锁与写回路径；历史回填在 `intake-migrate.mjs` 中直接创建 Issue 后写入准入元数据，二者未调用 `admitMaterialize` 本体。本结果文档如实记录该共享边界，不修改实现。

## Verification & AC Proof

| ID | Implementation | Executed verification | Observed result |
| --- | --- | --- | --- |
| E10-REQ-02 | `skills/bmad-gh-autopilot/scripts/autopilot.mjs` 的 `admitMaterialize`、`loadBmadRows` 与 `runAssertAdmittedCommand`；`skills/bmad-gh-autopilot/scripts/intake-core.mjs` 的准入元数据/断言；`_bmad/method/scripts/tickets.py` 对无接纳环境的 local-first `add` 拒绝与 mirror 注解；`feedback-acceptance.mjs` 与 `intake-migrate.mjs` 的独立事务边界 | `tests/bmad-gh/intake-unification.test.mjs` 的 materialize、幂等、rollback 与 local-first `tickets.py add` 用例；`tests/bmad-gh/feedback-acceptance.test.mjs` 的真实临时树接纳用例；本次对账 `npm test` | 普通 Intake 的 live Issue 校验、幂等与回滚成立；错仓/本地先行零写入；外部反馈与历史回填只共享准入元数据/仓库校验，未进入 `admitMaterialize` 本体 |
| OKR-10 | 统一准入模型与普通 Intake 事务入口已交付；外部反馈/回填的事务路径未收口 | PR #91 `intake-core`/`autopilot` 测试与本次全量回归 | OKR-10 的普通 Intake 准入与校验已交付，统一事务范围限制列入风险 |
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
- Checked：`autopilot.mjs` 的 `admitMaterialize`/`runAssertAdmittedCommand`、`intake-core.mjs` 的准入元数据、`_bmad/method/scripts/tickets.py` 的 add/mirror、`feedback-acceptance.mjs` 与 `intake-migrate.mjs` 的事务边界、`tests/bmad-gh/intake-unification.test.mjs`/`feedback-acceptance.test.mjs`。
- 发现分类：PR #91 实现阶段的 CONFIRMED 项已修复并复测；本次对账发现的文档问题已修复，未见未关闭实现级发现；REFUTED 结论见总体对账结果。
- 覆盖缺口：真实 GitHub Actions 与真实模型供应商调用未在本地执行；外部反馈与历史回填的事务路径未复用 `admitMaterialize` 本体，限制见总体对账结果；TEA 产物粒度限制见本文件 `## TEA Gate`。
- 结论：实现证据沿用 PR #91 的 `review=medium` 结论；本对账只恢复交付状态、结果映射与可审计说明。

## Delivery

- 实现交付：PR #91，merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`。
- 本地对账：`tracker_status: done` 与本结果文档在本 PR 中补齐。
