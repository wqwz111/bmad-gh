---
tracker_id: "31"
id: 1
type: story
title: "Autopilot 阶段预算、准确时间与失败现场恢复"
parent: epic-autopilot-runtime-reliability
covers: ["E05-REQ-01", "E05-REQ-02", "E05-REQ-03", "E05-REQ-04", "E05-REQ-05", "E05-REQ-06"]
okrs: ["OKR-5"]
invariants: ["INV-5", "INV-6"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-autopilot/references/autonomy-model.md", "docs/reference/autopilot.md", "docs/development/review.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/bmad-gh/opencode-v2-host.test.mjs"]
after: []
assignee: ""
refined: true
hitl: true
risk: high
tracker_status: review
remote: "https://github.com/wqwz111/bmad-gh/issues/31"
---

# Autopilot 阶段预算、准确时间与失败现场恢复

## Description

本 story 修复 Autopilot 复杂工单执行中的四类根因：共享执行预算导致 review 被提前截断；超时错误与完成时间失真；超时或失败后脏工作树与未推送提交在临时 runner 上丢失；implement 与 review 重复运行完整多代理评审。修复保持既有租约、分支所有权、路径 guardrails、自动合并和密钥隔离边界。

## Requirements

- **E05-REQ-01 — 独立阶段预算：** `consume` shall 为 implement 与 review 提供独立可配置的时间预算，每个预算为正整数且严格小于 `lease_ttl_minutes`；第一阶段剩余租约不足时第二阶段 shall 只获得当前租约实际剩余时间，旧 `execution_timeout_minutes` 策略 shall 继续有效。
- **E05-REQ-02 — 准确阶段超时报告：** WHEN 某阶段超时或启动前预算耗尽，错误消息、失败评论与 report shall 记录该阶段的配置预算、有效预算、租约限制与真实运行耗时，不得把完整总预算误报为该阶段已运行时间。
- **E05-REQ-03 — 真实完成时间：** WHEN 一次 consume 成功完成，运行 marker 的 `finished_at` 与 report 的 `succeeded_at` shall 使用真实完成时刻，同时保留 `started_at` 为步骤开始时刻；失败路径继续记录真实 `failed_at`/`finished_at`。
- **E05-REQ-04 — 可恢复工作现场：** WHEN 超时、崩溃、Codex 退出或 guardrails 失败前工作树存在允许路径内的本地改动或未推送提交，恢复路径 shall 将最终文件状态保存到独立远端恢复分支，并在下一 attempt 中自动恢复继续；禁止路径与已知密钥文件 shall 被排除，恢复失败 shall 保留现场并 fail-closed，不得静默从零重试。
- **E05-REQ-05 — 单次独立多代理评审：** implement 阶段 shall 只执行计划、实现、验证与必要提交，并明确把完整评审留给专门的 review 阶段；review 阶段 shall 使用 `bmad-code-review` 的 high/thorough 多代理独立评审。两个阶段均不得禁用 Codex 子代理或 collaboration 能力；仅宿主确实不提供 subagent 工具时才允许按 BMAD fallback 记录缺口。
- **E05-REQ-06 (OKR-5) — 恢复与重试安全边界：** 恢复现场不得绕过路径与改动数量 guardrails、分支所有权重验、`--force-with-lease`、租约唯一性检查或终态 `run_id` 幂等；部分恢复失败不得报告自动重试，人工 assignee 与排除标签语义保持不变。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-6（恢复现场隔离）
- Must not change: 不推送未验证恢复到 PR 分支或 `main`；不关闭 subagent/multi-agent；不削弱模型密钥、GitHub 凭据、路径 guardrails、自动合并或分支所有权校验。
- Security boundary: 恢复分支只包含通过路径 guardrails 且未命中已知密钥的内容；所有报告、评论和 artifact 继续先脱敏再截断。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-01 | 独立实现/评审预算、短租约与旧策略 | 两阶段各自取配置值与租约剩余时间的较小值；非法预算被拒绝；旧配置保持可用 | 策略测试 + 真实 consume 计时测试 |
| E05-REQ-02 | review 在租约上限或阶段预算内超时 | API 错误/评论/报告显示实际耗时、有效预算与配置预算，不把总预算说成耗时 | 进程内超时与报告断言 |
| E05-REQ-03 | 成功 consume 前有真实延迟 | 成功 marker `finished_at` 与 report `succeeded_at` 晚于 `started_at`，不再等于 `--now` | CLI 端到端时间断言 |
| E05-REQ-04 | implement 留下未推送提交或脏文件后 review 超时/失败 | 独立恢复分支保存允许路径；下一 attempt 恢复并继续；禁止路径与密钥不进入恢复分支；临时 worktree 可安全清理 | 真实临时 Git 仓库两轮端到端测试 |
| E05-REQ-05 | implement 与 review 两个 Codex 调用 | implement 明确不执行完整评审；review 调用 `bmad-code-review` high/thorough 独立多代理；Codex 参数不禁用 subagent | prompt 与调用参数行为测试 |
| E05-REQ-06 | 并发远端更新、竞争租约、恢复推送失败与终态 run 重跑 | force-with-lease、租约释放、部分恢复 fail-closed、幂等和人工 assignee 语义保持 | 真实 Git/GitHub fake 回归 |

Verify: 运行 `npm run check`、`npm test`、策略/策略模板/安装脚本一致性检查、`node .github/scripts/bmad-gh-autopilot.mjs --check`、BMAD validators、`resolve_config.py --check`、`tickets.py trace` 与 `git diff --check`。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-runtime-reliability/epic-autopilot-runtime-reliability.md, Requirements
- reference — docs/reference/autopilot.md, 消费执行与失败恢复
- testing — docs/development/testing.md, Autopilot 回归
- review — docs/development/review.md, BMAD review=high 适用场景

## Notes

- Decision (2026-12-26): 新增 `implement_timeout_minutes` 与 `review_timeout_minutes`；旧 `execution_timeout_minutes` 作为未显式配置阶段预算时的兼容回退。
- Decision (2026-12-26): 现场恢复采用独立 `autopilot-recovery/` 远端分支，失败 marker 只记录白名单元数据，下一 attempt 校验分支与 head 后复用。
- Decision (2026-12-26): 保留一次 high/thorough `bmad-code-review` 多代理独立评审，由 dedicated review 阶段执行；implement 只做计划、实现、验证与提交。
- Decision (2026-12-27): PR #32 合并前已清理误投到 Epic 3 / Story 3.3 的 issue #31 映射，并将该 issue 唯一关联到本 Story；合并基线为 `origin/main` `ec921a910140e2f22405cf467ba5ade92811a18a`（本任务起点 `1a9d1bf2b51ae5d027d28d4850c19558aa7ce028`）。
