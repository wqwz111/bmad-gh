---
id: 6
type: story
title: "跨仓 Autopilot 生命周期与授权隔离"
parent: epic-autopilot-intake
after: ["63"]
hitl: false
tracker_id: "64"
remote: "https://github.com/wqwz111/bmad-gh/issues/64"
tracker_status: backlog
---

# 跨仓 Autopilot 生命周期与授权隔离

## Description

本 story 让 Autopilot 在 issue 位于独立仓库时，仍以当前代码仓库执行 worktree、分支、Codex 实现/评审、PR、CI 与合并，同时把 intake、状态标签、评论、租约、命令、关闭与回写留在 issue 源仓库。维护者负责配置双仓凭据、外部事件桥及命令执行者的代码仓库权限；本 story 不改变默认同仓 Autopilot，也不支持跨仓库 PR。

## Requirements

- **E09-REQ-11 — Autopilot intake/plan：** WHEN Autopilot plan 选择或同步 issue，系统 shall 在 `issueRepo` 读取 issue、标签、评论、来源权限与租约，并在 `codeRepo` 评估 PR、CI、所有权与合并状态；策略文件 shall 不重复配置仓库；IF 事件仓库、配置仓库或 token 身份不匹配，THEN plan shall 零写入并记录结构化原因。
- **E09-REQ-12 — Autopilot consume/自动合并：** WHEN Autopilot consume 执行实现与交付，系统 shall 在 `codeRepo` 创建 worktree/分支/PR、运行 Codex 与合并，并在 `issueRepo` 更新标签、评论、租约、失败/成功 marker 与最终关闭；自动合并成功后同一 plan shall 显式关闭匹配 issue 并回写 `done`；跨仓库 PR shall 不进入所有权、重试或合并路径。
- **E09-REQ-13 — 双仓授权与权限：** WHEN issue 位于独立仓库，issue 作者关联与 collaborator 权限 shall 在 `issueRepo` 评估；任何触发代码执行、写本地工单、合并 PR 或接纳反馈的 `/bmad` 命令 shall 同时要求执行者在 `codeRepo` 具备 `write`、`maintain` 或 `admin` 权限；IF 任一权限无法验证，THEN 系统 shall fail-closed。

## Invariants & Boundaries

- Binding invariants: `INV-2`（无静默漂移）, `INV-5`（显式授权与最小暴露）, `INV-7`（共享 GitHub 语义）, `INV-10`（仓库职责分离）, `INV-11`（仓库身份无歧义）, `INV-12`（跨仓最小权限）。
- Must not change: 同仓 Autopilot 的 `observe`/`assist`/`auto` 语义、租约/尝试上限、TEA 固定门禁、PR 所有权与 head 校验、路径 guardrails、自动合并后同一 plan 关闭与回写行为。
- Must not change: `AUTOPILOT_GITHUB_TOKEN` 只用于代码仓库 push/PR；任何 issue marker、评论、租约与关闭必须由 issue 仓库身份完成，不能根据父进程 token 猜测身份。
- Security boundary: issue 与代码仓库维护者权限分别校验；Issue 文本、PR 检查与失败摘要仍按不可信数据隔离；Codex、uv、git 与模型子进程不得继承 GitHub、Deploy 或事件桥密钥。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-11 | 外部 issue 仓库中的 typed issue、triage、命令评论、租约与 PR/CI 选择 | issue 列表、标签、评论、租约和来源权限走 `issueRepo`；PR、CI、所有权和合并状态走 `codeRepo`；策略文件无仓库字段 | fake `gh`/`uv`/`codex`、临时 Git/工单树与 plan 报告断言 |
| E09-REQ-11 | `--event-repo`、配置仓库或 token 身份不匹配；外部 issue 事件经 relay/schedule 进入 | 不匹配时零写入并记录结构化原因；合法 dispatch/schedule 重新读取 issue 后才处理 | plan CLI 故障注入、事件桥 payload 与 workflow 契约测试 |
| E09-REQ-12 | consume 创建分支/PR、实现/评审、CI 通过、自动合并；PR 来自其他仓库/跨仓/fork | 代码工作全部在 `codeRepo`；issue 操作在 `issueRepo`；合并后同一 plan 显式关闭并回写 `done`；跨仓 PR 不进入所有权/重试/合并 | fake `gh`/`uv`/`codex` 端到端与 PR 生命周期测试 |
| E09-REQ-13 | issue 仓库 OWNER/MEMBER/CONTRIBUTOR 与代码仓库无写权限/有写权限组合；`/bmad run`、`/bmad retry`、`/bmad drop`、`/bmad accept`、自动合并 | issue 授权按 `issueRepo`；代码执行/写工单/合并/接纳缺少 `codeRepo` 写权限时 fail-closed；无法查询权限时不租约、不运行 Codex、不改 issue | 权限矩阵测试、命令解析与租约/消费选择测试 |
| INV-12 / token isolation | 设置 `TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`GITHUB_TOKEN` 哨兵 | 各 job/阶段只获得所需凭据；Codex/模型/artifact/评论/报告不出现哨兵；跨仓 issue 操作不使用代码仓库 `GITHUB_TOKEN` | token 哨兵与环境白名单测试、workflow 契约测试 |

Verify: 运行 `npm run check`、`npm test`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`tickets.py status`/`trace`，并比较 `.github/scripts/bmad-gh-autopilot.mjs`、`.github/scripts/github-core.mjs` 与 `skills/` 源文件逐字节一致。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/epic-cross-repo-issues.md, Requirements
- reference — docs/reference/autopilot.md, 一仓一策与安全边界
- reference — docs/reference/configuration.md, Autopilot intake 与 token 说明
- architecture — docs/architecture.md, GitHub Actions 分工
- guide — docs/guides/getting-started.md, 安装 Autopilot
- covers — **E09-REQ-11 — Autopilot intake/plan：** WHEN Autopilot plan 选择或同步 issue，系统 shall 在 `issueRepo` 读取 issue、标签、评论、来源权限与租约，并在 `codeRepo` 评估 PR、CI、所有权与合并状态；策略文件 shall 不重复配置仓库；IF 事件仓库、配置仓库或 token 身份不匹配，THEN plan shall 零写入并记录结构化原因。
- covers — **E09-REQ-12 — Autopilot consume/自动合并：** WHEN Autopilot consume 执行实现与交付，系统 shall 在 `codeRepo` 创建 worktree/分支/PR、运行 Codex 与合并，并在 `issueRepo` 更新标签、评论、租约、失败/成功 marker 与最终关闭；自动合并成功后同一 plan shall 显式关闭匹配 issue 并回写 `done`；跨仓库 PR shall 不进入所有权、重试或合并路径。
- covers — **E09-REQ-13 — 双仓授权与权限：** WHEN issue 位于独立仓库，issue 作者关联与 collaborator 权限 shall 在 `issueRepo` 评估；任何触发代码执行、写本地工单、合并 PR 或接纳反馈的 `/bmad` 命令 shall 同时要求执行者在 `codeRepo` 具备 `write`、`maintain` 或 `admin` 权限；IF 任一权限无法验证，THEN 系统 shall fail-closed。

## Notes

- Decision (2026-12-29): Autopilot 策略只描述运行规则，issue/code 仓库由共享解析器提供；每份报告记录解析后的两个仓库与 `same_repo`。
- Decision (2026-12-29): 外部 issue 事件通过 schedule 或最小 `repository_dispatch` 桥进入代码仓库 workflow；代码仓库收到事件后重新读取并验证 issueRepo，不信任 payload 中的状态或正文。
- Decision (2026-12-29): 代码执行与本地工单写入属于代码仓库高权限动作；actor 必须在 `issueRepo` 满足命令策略且在 `codeRepo` 具备 `write`、`maintain` 或 `admin`，任一不可验证即 fail-closed。
- Hitl: 维护者配置 issue/code/Deploy/模型密钥、确认外部事件桥、为 actor 配置双仓权限并审阅 `observe` dry-run 后才切换自动模式。
- Risk check (high): 评审必须额外验证跨仓 PR/同号 issue 不可混淆、双仓权限不能互相替代、issue token 不进入 Codex/model/artifact。


## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/64
