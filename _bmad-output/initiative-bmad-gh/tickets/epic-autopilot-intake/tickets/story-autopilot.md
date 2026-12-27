---
id: 3
type: story
title: "Autopilot 阶段预算、准确时间与失败现场恢复"
parent: epic-autopilot-intake
after: []
hitl: false
tracker_id: "31"
remote: "https://github.com/wqwz111/bmad-gh/issues/31"
tracker_status: in-progress
---

# Autopilot 阶段预算、准确时间与失败现场恢复

## Description

Autopilot 自动消费复杂工单时经常以超时失败，根因包括：implement 与 review 共享同一个执行截止时间（复杂工单 implement 已消耗约 70 分钟，review 只剩约 50 分钟然后被终止）；超时错误与成功 marker 的时间字段不准确；超时/失败后临时 runner 上的 WIP 和未推送提交被丢弃，下一次尝试从头实现；implement 与 review 重复执行完整多代理评审。

本 story 修复复杂工单执行中的这几类根因，并兼容本机 OpenCode v2.6.7 的宿主内置技能 URI。

## Requirements

- **E05-REQ-01 — 独立阶段预算：** `consume` 为 implement 与 review 提供独立可配置的时间预算，每个预算为正整数且严格小于 `lease_ttl_minutes`；第一阶段剩余租约不足时第二阶段只获得当前租约实际剩余时间，旧 `execution_timeout_minutes` 策略继续有效。
- **E05-REQ-02 — 准确阶段超时报告：** 某阶段超时或启动前预算耗尽时，错误消息、失败评论与 report 记录该阶段的配置预算、有效预算、租约限制与真实运行耗时，不再把完整总预算误报为该阶段已运行时间。
- **E05-REQ-03 — 真实完成时间：** 成功 consume 的运行 marker `finished_at` 与 report `succeeded_at` 使用真实完成时刻，同时保留 `started_at`；失败路径继续记录真实 `failed_at`/`finished_at`。
- **E05-REQ-04 — 可恢复工作现场：** 超时、崩溃、Codex 退出或 guardrails 失败前存在允许路径内改动或未推送提交时，恢复路径把最终文件状态保存到独立远端恢复分支，下一 attempt 自动恢复继续；禁止路径与已知密钥被排除，恢复失败保留现场并 fail-closed。
- **E05-REQ-05 — 单次独立多代理评审：** implement 只执行计划、实现、验证与必要提交，把完整评审留给专门的 review 阶段；review 使用 `bmad-code-review` 的 high/thorough 多代理独立评审，不关闭 subagent/collaboration 能力。
- **E05-REQ-06 — 恢复与重试安全边界：** 恢复现场不得绕过路径与改动数量 guardrails、分支所有权重验、`--force-with-lease`、租约唯一性检查或终态 `run_id` 幂等；部分恢复失败不得报告自动重试。

## 补充修复

- 修正成功 marker 与失败评论的时间字段，补充阶段耗时/预算记录。
- 兼容 OpenCode v2.6.7 宿主内置技能的 `skill://<id>/SKILL.md` 路径，同时保留旧版 `/builtin/` 识别；补充混合内置技能与伪造 URI 的回归测试。

## Invariants & Boundaries

- 模型密钥只注入 consume 与选中的 Codex 子进程；恢复路径、报告、评论 marker 与 artifact 不暴露密钥或 GitHub 写入凭据。
- 失败现场只保存到独立 `autopilot-recovery/` 分支；不把未验证改动推送到工单 PR 分支或 `main`。
- 不关闭 subagent/multi-agent，不削弱路径 guardrails、自动合并和分支所有权校验。

## Verification

- `npm run check`、`npx vitest run --testTimeout=15000`（全量 6 文件 512/512 通过）。
- 策略/模板/脚本副本逐字节一致；`node .github/scripts/bmad-gh-autopilot.mjs --check` 通过；`tickets.py trace` clean。
- 真实 OpenCode v2.6.7 与固定版本 v2.0.32 宿主门禁 `npm run test:opencode-v2` 均通过。
- 已完成 `review=high` 四路独立评审、风险专项与 fresh gap sweep，以及 OpenCode 兼容修复的 `review=medium` 两遍评审。
- 未验证项：真实远程 GitHub Actions/GraphQL/SSH 链路与真实 Codex 多代理运行仍需合并后在 GitHub 实际运行确认。


## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/31
