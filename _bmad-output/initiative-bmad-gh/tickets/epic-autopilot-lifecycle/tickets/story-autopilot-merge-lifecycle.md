---
tracker_id: "28"
id: 1
type: story
title: "Autopilot 自动合并闭环可靠性"
parent: epic-autopilot-lifecycle
covers: ["E04-REQ-01", "E04-REQ-02", "E04-REQ-03", "E04-REQ-04", "E04-REQ-05", "E04-REQ-06"]
okrs: ["OKR-4"]
invariants: ["INV-5"]
context: [".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-autopilot/references/autonomy-model.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "docs/reference/autopilot.md", "docs/architecture.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: []
assignee: ""
refined: true
hitl: false
risk: high
tracker_status: review
remote: "https://github.com/wqwz111/bmad-gh/issues/28"
---

# Autopilot 自动合并闭环可靠性

## Description

本 story 让 Autopilot 的自动合并从 PR 打开、CI 完成到 issue 关闭与工单回写形成可靠闭环。修复范围包括 GitHub Actions 触发语义、plan/consume 并发隔离、自动合并后的显式关闭与同运行 `done` 镜像，以及中断后的幂等恢复。

## Requirements

- **E04-REQ-01 — 可靠触发：** WHEN 同一仓库 PR 被打开、同步、重开、转为可评审或关闭，或配置的 CI 工作流在 PR/非默认分支上完成，Autopilot workflow shall 触发 `plan`；工作流 shall 不再依赖不会为 GitHub Actions 检查套件触发的 `check_suite`，且 `workflow_run` 只能监听显式列出的 CI 工作流并排除 `BMAD Autopilot` 自身与默认分支镜像推送。
- **E04-REQ-02 — 短暂 plan 互斥与 issue 串行：** Autopilot shall 在仓库维度串行执行短暂的 `plan` job，且 `consume` shall 使用按 `matrix.issue` 的独立 concurrency group，既不让持续数小时的 `consume` job 阻塞或取消 PR 完成与 schedule 触发的 plan，也阻止同一 issue 的恢复任务与旧 consume job 并发。
- **E04-REQ-03 — 合并后显式关闭：** WHEN 受控自动合并把非 dropped、目标默认分支、issue 与工单均为 review 且无暂停/排除标签的受信任 PR 合入，且 PR 的关闭引用对应当前分支唯一匹配的 BMAD 工单 issue，Autopilot shall 使用 plan 现有 `GITHUB_TOKEN` 显式以 completed 关闭该 issue，即使仓库关闭了合并链接 PR 自动关闭 issue 的设置；PR 标题与正文 shall 中和 closing keyword。
- **E04-REQ-04 (OKR-4) — 同运行工单回写：** WHEN 自动合并关闭关联 issue，或 `plan` 发现关联 issue 仍为 open 但对应受信任 PR 已合入默认分支，Autopilot shall 在同一运行中移除状态标签、镜像 `tracker_status: done`、记录生命周期与清理建议，并触发工单文件提交；不得等待 `GITHUB_TOKEN` 无法触发的第二个 workflow。
- **E04-REQ-05 — 幂等与失败恢复：** IF 自动合并后关闭或工单回写中断，THEN 后续 `plan` shall 依据已合并 PR 与工单状态幂等补齐；重复运行不得再次合并、重复关闭、添加 `autopilot:paused` 或因旧 PR 重新关闭已重开/活动租约/backlog issue、重复 ref 歧义工单或重开后人工 completed 关闭；旧 PR 早于最近重开/运行（含 timeline）时不得作为 open 或 closed completed 候选；`observe` 与 dry-run 不得执行关闭或合并写入。
- **E04-REQ-06 — 安全与文档分发：** VERIFY plan 引擎环境继续使用 `GH_TOKEN: ${{ github.token }}`，不接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥；`TICKET_SYNC_DEPLOY_KEY` 只用于 plan/sync checkout 的 `ssh-key` 认证；workflow/template/引擎/技能与文档 shall 同步说明可靠触发、plan/consume 互斥、自动合并关闭与回写边界，并保持安装副本逐字节一致。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）
- Must not change: 自动合并仍须满足 CI 绿灯、同仓库/分支匹配/目标默认分支/可信所有权、非 dropped、非 draft、无冲突、路径 guardrails 与合并前 head commit 重验。
- Must not change: `workflow_run` 不得监听 `BMAD Autopilot`；plan 引擎环境不得接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥，`TICKET_SYNC_DEPLOY_KEY` 只用于 checkout `ssh-key`。
- Must not change: 人工或不可信 PR 不得因本修复获得自动合并或自动关闭权限。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-01 | PR opened 但 CI pending；CI `workflow_run` completed 且绿灯；schedule 运行 | opened 不合并；CI 完成和 schedule 均评估并合并受信任 PR；工作流无 `check_suite` 且不监听自身 | fake gh/uv 真实 CLI 测试与 workflow 契约测试 |
| E04-REQ-02 | 长 consume 与 PR/schedule 并发 | plan 使用仓库级 concurrency；consume 使用按 issue 的独立组；schedule/PR plan 不被 consume 阻塞且同一 issue 新旧 job 不重叠 | workflow 结构契约与并发语义审查 |
| E04-REQ-03 | 受信任 PR 自动合并，仓库未自动关闭 issue | 同一 plan 调用 `gh issue close --reason completed`，issue 变为 CLOSED/COMPLETED | fake gh/uv 真实 CLI 测试 |
| E04-REQ-04 | 自动合并或发现 open issue 对应已合并 PR | 同一运行移除状态标签、镜像 `done`、记录 completed_close/清理建议与 changed_files | fake gh/uv 真实 CLI 与工单文件断言 |
| E04-REQ-05 | 重复 plan、关闭中断恢复、重开/活动租约、backlog/paused、重复 ref、dropped、非默认分支、不可信 PR、observe/dry-run | 幂等无重复写入；需要恢复时补齐；不满足条件时 fail-closed 不关闭 | 正反向真实 CLI 边界测试 |
| E04-REQ-06 | workflow/plan 环境、模板与安装副本、skills/docs | plan 引擎无自动化/模型密钥；Deploy Key 仅 checkout ssh-key；副本逐字节一致；文档与行为一致 | 密钥隔离、字节一致与文档契约测试 |

Verify: 在隔离 PATH 用 fake `gh`/`uv` 运行真实 `.github/scripts/bmad-gh-autopilot.mjs plan`，覆盖上述场景并核对 JSON report、GitHub 调用、issue 状态与工单文件；再运行全量测试、Biome、策略校验、配置校验和工单 trace。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-lifecycle/epic-autopilot-lifecycle.md, Requirements
- architecture — docs/architecture.md, GitHub Actions 分工
- reference — docs/reference/autopilot.md, 生命周期与安全边界
- testing — docs/development/testing.md, Autopilot 回归

## Notes

- Decision (2026-12-26): `workflow_run` 只监听仓库实际产生 PR 检查的工作流；本仓为 `CI` 与 `OpenCode v2 Host Regression`，接受 `pull_request` 与非默认分支 `push` 以覆盖 push/PR 双触发时最后完成的检查，并过滤默认分支镜像推送。
- Decision (2026-12-26): plan 仍使用现有 `GH_TOKEN` 权限执行合并与关闭；关闭后由同一 plan 写回 `done` 并提交工单，不依赖 GITHUB_TOKEN 不会产生的第二次 workflow。
