---
tracker_id: "92"
remote: "https://github.com/wqwz111/bmad-gh/issues/92"
origin: legacy_backfill
admitted_at: "2027-01-01T06:42:32Z"
admitted_from_hash: "sha256:0b7313f85bac91ed1fde828e79b4df47540b4ade66843b1faac99c0175eddfdd"
issue_repo: "wqwz111/bmad-gh"
type: epic
title: "Autopilot 长任务执行与失败恢复"
parent: initiative-bmad-gh
covers: ["CAP-5"]
okrs: ["OKR-5"]
invariants: ["INV-5", "INV-6"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Autopilot 长任务执行与失败恢复

## Description

本 epic 修复 Autopilot 在复杂工单上的执行预算与失败恢复问题：让 implement 与 review 各自拥有可配置、受租约剩余时间约束的时间预算；让超时错误、阶段耗时和完成时间如实记录；在超时或失败后保存可审计、可继续的工作现场；并消除 implement 与 review 之间重复的完整多代理评审。

## Outcome

复杂工单不会因 implement 消耗共享预算而在 review 中途被错误截断；报告与运行 marker 的时间准确；临时 runner 结束或工作树清理后，下一轮仍能继续已完成但未验证的工作；同时保留一次真正的独立多代理评审，不关闭子代理能力，也不绕过路径、租约或密钥边界。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-5 | Autopilot 长任务执行与失败恢复的可靠性 | implement 与 review 共享 120 分钟预算，超时报告误称 review 超过 120 分钟，且失败后丢失 WIP；两阶段重复完整多代理评审 | 独立阶段预算与准确时间报告生效，WIP 保存到隔离恢复分支且下一轮继续，且仅 review 阶段执行独立多代理评审 | 恢复遵守路径 guardrails 与密钥隔离，租约释放、幂等重试、冲突恢复均保持原安全边界 | 端到端 fake Codex/Git/GitHub 行为测试和真实 CLI 报告验证 | S1 |

## Invariants

- **INV-5 — 显式授权与最小暴露：** 模型密钥只注入 consume 与选中的 Codex 子进程；恢复路径、报告、评论 marker 与 artifact 不得暴露密钥或 GitHub 写入凭据。
- **INV-6 — 恢复现场隔离：** 失败或超时现场只可保存到独立的 `autopilot-recovery/` 分支；不得把未验证改动直接推送到工单 PR 分支或 `main`，不得保存被路径 guardrails 禁止或包含已知密钥的文件。

## Requirements

- **E05-REQ-01 — 独立阶段预算：** `consume` shall 为 implement 与 review 提供独立可配置的时间预算，每个预算为正整数且严格小于 `lease_ttl_minutes`；第一阶段剩余租约不足时第二阶段 shall 只获得当前租约实际剩余时间，旧 `execution_timeout_minutes` 策略 shall 继续有效。
- **E05-REQ-02 — 准确阶段超时报告：** WHEN 某阶段超时或启动前预算耗尽，错误消息、失败评论与 report shall 记录该阶段的配置预算、有效预算、租约限制与真实运行耗时，不得把完整总预算误报为该阶段已运行时间。
- **E05-REQ-03 — 真实完成时间：** WHEN 一次 consume 成功完成，运行 marker 的 `finished_at` 与 report 的 `succeeded_at` shall 使用真实完成时刻，同时保留 `started_at` 为步骤开始时刻；失败路径继续记录真实 `failed_at`/`finished_at`。
- **E05-REQ-04 — 可恢复工作现场：** WHEN 超时、崩溃、Codex 退出或 guardrails 失败前工作树存在已验证路径内的本地改动或未推送提交，恢复路径 shall 将最终文件状态保存到独立远端恢复分支，并在下一 attempt 中自动恢复继续；禁止路径与已知密钥文件 shall 被排除，恢复失败 shall 保留现场并 fail-closed，不得静默从零重试。
- **E05-REQ-05 — 单次独立多代理评审：** implement 阶段 shall 只执行计划、实现、验证与必要提交，并明确把完整评审留给专门的 review 阶段；review 阶段 shall 使用 `bmad-code-review` 的 high/thorough 多代理独立评审。两个阶段均不得禁用 Codex 子代理或 collaboration 能力；仅宿主确实不提供 subagent 工具时才允许按 BMAD fallback 记录缺口。
- **E05-REQ-06 (OKR-5) — 恢复与重试安全边界：** 恢复现场不得绕过路径与改动数量 guardrails、分支所有权重验、`--force-with-lease`、租约唯一性检查或终态 `run_id` 幂等；部分恢复失败不得报告自动重试，人工 assignee 与排除标签语义保持不变。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-stage-budget-and-recovery | 独立阶段预算、准确时间报告、隔离恢复分支继续执行与单次多代理评审 | E05-REQ-01, E05-REQ-02, E05-REQ-03, E05-REQ-04, E05-REQ-05, E05-REQ-06 | INV-5, INV-6 | OKR-5 |

## Done when

- 策略校验接受新旧预算配置并拒绝无效或与租约冲突的阶段预算；本仓策略、安装模板与文档一致。
- 超时消息与报告准确区分阶段配置预算、租约剩余上限和实际耗时；成功 marker 与报告使用真实完成时间。
- 脏工作树或未推送提交在超时/失败后保存至独立恢复分支，下一 attempt 自动继续，且禁用路径与密钥不会进入恢复分支。
- implement 不再执行完整评审，review 仍执行独立多代理评审；subagent 能力未被禁用。
- 全量测试、静态检查、BMAD 配置/技能验证与 `review=high` 完成。

## Boundaries

- Non-goal: 不推送、不创建 GitHub Issue/PR/tag/release，不修改仓库设置、规则集、Deploy Key 或 secret。
- Non-goal: 不通过关闭子代理、多代理或降低评审等级来缩短时间。
- Non-goal: 不把未验证恢复内容作为 PR 分支或 `main` 推送，也不绕过现有路径、分支所有权或自动合并 guardrails。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs、.github/scripts/bmad-gh-autopilot.mjs — 执行预算、时间、恢复与 prompt；owner: epic-autopilot-runtime-reliability。
- Touch point: skills/bmad-gh-autopilot/assets/gh-intake.toml、_bmad/custom/gh-intake.toml — 阶段预算与保守默认；owner: epic-autopilot-runtime-reliability。
- Touch point: skills/bmad-gh-autopilot/SKILL.md、references/autonomy-model.md、docs/reference/autopilot.md、docs/development/review.md、docs/development/testing.md — 分发边界与验证说明；owner: epic-autopilot-runtime-reliability。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- reference — docs/reference/autopilot.md, 消费执行与失败恢复
- testing — docs/development/testing.md, Autopilot 回归
- review — docs/development/review.md, BMAD review=high 适用场景

## Notes

- Decision (2026-12-26): 阶段预算采用 `implement_timeout_minutes` 与 `review_timeout_minutes`；`execution_timeout_minutes` 保留为旧策略每阶段默认值兼容字段。
- Decision (2026-12-26): 恢复现场保存到独立远端分支，并通过失败 marker 白名单字段关联到下一 attempt；不把 WIP 写入 PR 分支或 `main`。
- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/92
- Admission (2027-01-01): 历史回填 `legacy_backfill`；本 epic 原于 2026-12-26 完成并经 PR #32 合入，story #31 为唯一子项。该 issue 仅补齐 issue-first 身份与父子关系。
