---
tracker_id: "27"
remote: "https://github.com/wqwz111/bmad-gh/issues/27"
type: epic
title: "Autopilot 自动合并闭环可靠性"
parent: initiative-bmad-gh
covers: ["CAP-4"]
okrs: ["OKR-4"]
invariants: ["INV-5"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Autopilot 自动合并闭环可靠性

## Description

本 epic 修复 Autopilot 从“PR 已打开且 CI 绿灯”到“PR 自动合并、关联 issue 关闭、工单回写 done”之间的断点。触发必须基于 GitHub 可靠投递的事件，plan 必须与长时间 consume 解耦，自动合并后的关闭与回写必须在同一最小权限运行中完成。

## Outcome

维护者在 PR 打开或 CI 工作流完成并变绿后，无需手动 `workflow_dispatch` 即可让 Autopilot 自动合并受信任 PR，并在不依赖仓库自动关闭设置或二次 workflow 触发的情况下把关联 issue 与 BMAD 工单可靠推进到完成状态。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-4 | Autopilot 自动合并闭环可靠性 | PR #24 CI 绿灯后无新 plan；PR #23/#24 自动合并后 issue #5/#22 保持 OPEN，工单停在 `review` | PR 打开与 CI 完成后可靠触发 plan；自动合并后关联 issue 关闭并在同一 plan 回写 `done` | 仓库关闭自动关闭设置、长 consume 占用或关闭中断后，下一轮 plan 仍能幂等补齐 | 触发、互斥、关闭与回写边界均由真实行为测试覆盖，且不扩大 plan token 权限 | plan/consume report、fake GitHub 边界测试与工作流契约 | S1 |

## Invariants

- **INV-5 — 显式授权与最小暴露：** Autopilot 自动合并闭环 shall 继续使用既有 `GITHUB_TOKEN` 权限和可信所有权边界；模型密钥与 `AUTOPILOT_GITHUB_TOKEN` 不得进入 plan 引擎环境，`TICKET_SYNC_DEPLOY_KEY` 只允许用于 plan/sync checkout 的 `ssh-key` 认证，不得进入 plan 引擎环境、Codex 子进程、评论或 artifact。

## Requirements

- **E04-REQ-01 — 可靠触发：** WHEN 同一仓库 PR 被打开、同步、重开、转为可评审或关闭，或配置的 CI 工作流在 PR/非默认分支上完成，Autopilot workflow shall 触发 `plan`；工作流 shall 不再依赖不会为 GitHub Actions 检查套件触发的 `check_suite`，且 `workflow_run` 只能监听显式列出的 CI 工作流并排除 `BMAD Autopilot` 自身与默认分支镜像推送。
- **E04-REQ-02 — 短暂 plan 互斥与 issue 串行：** Autopilot shall 在仓库维度串行执行短暂的 `plan` job，且 `consume` shall 使用按 `matrix.issue` 的独立 concurrency group，既不让持续数小时的 `consume` job 阻塞或取消 PR 完成与 schedule 触发的 plan，也阻止同一 issue 的恢复任务与旧 consume job 并发。
- **E04-REQ-03 — 合并后显式关闭：** WHEN 受控自动合并把非 dropped、目标默认分支、issue 与工单均为 review 且无暂停/排除标签的受信任 PR 合入，且 PR 的关闭引用对应当前分支唯一匹配的 BMAD 工单 issue，Autopilot shall 使用 plan 现有 `GITHUB_TOKEN` 显式以 completed 关闭该 issue，即使仓库关闭了合并链接 PR 自动关闭 issue 的设置；PR 标题与正文 shall 中和 closing keyword。
- **E04-REQ-04 (OKR-4) — 同运行工单回写：** WHEN 自动合并关闭关联 issue，或 `plan` 发现关联 issue 仍为 open 但对应受信任 PR 已合入默认分支，Autopilot shall 在同一运行中移除状态标签、镜像 `tracker_status: done`、记录生命周期与清理建议，并触发工单文件提交；不得等待 `GITHUB_TOKEN` 无法触发的第二个 workflow。
- **E04-REQ-05 — 幂等与失败恢复：** IF 自动合并后关闭或工单回写中断，THEN 后续 `plan` shall 依据已合并 PR 与工单状态幂等补齐；重复运行不得再次合并、重复关闭、添加 `autopilot:paused` 或因旧 PR 重新关闭已重开/活动租约/backlog issue、重复 ref 歧义工单或重开后人工 completed 关闭；旧 PR 早于最近重开/运行（含 timeline）时不得作为 open 或 closed completed 候选；`observe` 与 dry-run 不得执行关闭或合并写入。
- **E04-REQ-06 — 安全与文档分发：** VERIFY plan 引擎环境继续使用 `GH_TOKEN: ${{ github.token }}`，不接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥；`TICKET_SYNC_DEPLOY_KEY` 只用于 plan/sync checkout 的 `ssh-key` 认证；workflow/template/引擎/技能与文档 shall 同步说明可靠触发、plan/consume 互斥、自动合并关闭与回写边界，并保持安装副本逐字节一致。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-autopilot-merge-lifecycle | 以可靠触发、plan 级互斥、自动合并后显式关闭与同运行 done 回写形成可恢复闭环 | E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-04, E04-REQ-05, E04-REQ-06 | INV-5 | OKR-4 |

## Done when

- PR `opened` 与 CI `workflow_run` completed 能触发 plan，schedule 不被长 consume 阻塞，consume 按 issue 串行，且 workflow 不含 `check_suite` 或对 `BMAD Autopilot` 的 `workflow_run` 监听，满足 E04-REQ-01、E04-REQ-02 与 OKR-4。
- 自动合并受信任 PR 后，关联 issue 在无仓库自动关闭设置的条件下变为 CLOSED/COMPLETED，工单文件在同一 plan 内写为 `done` 并从状态标签清理，满足 E04-REQ-03、E04-REQ-04 与 OKR-4。
- 已合并 PR 的恢复、重复 plan、重开/活动租约、重复 ref、dropped 工单、非默认分支、不可信 PR 与 observe/dry-run 均保持幂等或 fail-closed，满足 E04-REQ-05。
- plan token 与密钥隔离、模板/安装副本字节一致、skills/docs 与真实 fake `gh`/`uv` 行为测试全部通过，满足 E04-REQ-06 与 INV-5。

## Boundaries

- Non-goal: 不修改 GitHub 仓库的自动关闭 issue 设置、分支保护、规则集、Deploy Key 或 Actions secret。
- Non-goal: 不向 plan 引擎环境注入 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥，也不把 `TICKET_SYNC_DEPLOY_KEY` 用于 checkout `ssh-key` 之外的路径；不通过扩大权限绕过 `GITHUB_TOKEN` 的事件限制。
- Non-goal: 不修改人工 PR 的自动关闭语义；自动关闭只针对分支匹配且所有权可信的 Autopilot PR。
- Touch point: .github/workflows/bmad-gh-autopilot.yml 与 skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml — 可靠触发、plan 级仓库互斥与 consume 按 issue concurrency；owner: epic-autopilot-lifecycle。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs 与 .github/scripts/bmad-gh-autopilot.mjs — 自动合并后的 issue 关闭、合并 PR 恢复与 done 回写；owner: epic-autopilot-lifecycle。
- Touch point: skills/bmad-gh-autopilot/SKILL.md、skills/bmad-gh-story-setup-autopilot/SKILL.md 与 docs/ — 分发说明和安全边界；owner: epic-autopilot-lifecycle。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, GitHub Actions 分工
- reference — docs/reference/autopilot.md, 策略字段与安全边界
- testing — docs/development/testing.md, Autopilot 回归

## Notes

- Decision (2026-12-26): 使用 `workflow_run` 监听显式列出的 CI 工作流，替代 GitHub Actions 检查套件不会触发的 `check_suite`；接受 `pull_request` 与非默认分支 `push` 完成，覆盖 push/PR 双触发时最后完成的检查，并排除 `BMAD Autopilot` 与默认分支镜像推送。
- Decision (2026-12-26): 将 concurrency 从 workflow 级下移到 `plan` job；consume 不再持有 plan 互斥，仍由租约和活跃尝试计数维护全局 `max_parallel`。
- Decision (2026-12-26): 自动合并后由同一 plan 使用现有 `GITHUB_TOKEN` 显式关闭 issue 并回写 done，同时以下一轮合并 PR 扫描补偿中断，不扩大 plan 密钥边界。
