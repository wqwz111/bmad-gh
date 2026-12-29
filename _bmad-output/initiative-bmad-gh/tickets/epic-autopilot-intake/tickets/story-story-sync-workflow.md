---
id: 5
type: story
title: "跨仓 Story Sync workflow 与最小事件桥"
parent: epic-autopilot-intake
after: ["62"]
hitl: false
tracker_id: "63"
remote: "https://github.com/wqwz111/bmad-gh/issues/63"
tracker_status: backlog
---

# 跨仓 Story Sync workflow 与最小事件桥

## Description

本 story 让独立 issue 仓库中的已完成关闭能够通过代码仓库的 Story Sync workflow 可靠同步，同时保留同仓 `issues.closed` 的原有行为。维护者负责在代码仓库配置 issue 源仓库读写令牌，并在启用即时事件时在 issue 仓库安装只负责发送 `repository_dispatch` 的最小 relay workflow；本 story 不在 issue 仓库授予代码 checkout 或 issue 写权限。

## Requirements

- **E09-REQ-10 — Story Sync workflow：** WHEN 同仓运行，Story Sync workflow shall 保持现有 `issues.closed` 行为；WHEN 使用独立 issue 仓库，代码仓库 workflow shall 支持 `workflow_dispatch`、可选 `schedule` 或经校验的 `repository_dispatch`，并用 `issueRepo` 读取 issue、用 `codeRepo` 推送镜像；事件桥 shall 只发送最小关闭事件信息且不得写 issue 仓库。
- **E09-REQ-14 — 最小权限 token：** 跨仓运行时 shall 使用分离的 issue、代码与事件桥凭据：`TICKET_ISSUE_TOKEN` 仅访问 `issueRepo` 的 issue/metadata，代码令牌/`TICKET_SYNC_DEPLOY_KEY` 仅访问 `codeRepo`，`TICKET_BRIDGE_TOKEN` 仅用于事件 dispatch；跨仓场景 shall 不把 `GITHUB_TOKEN` 回退用于外部 issue 仓库；任何 token/secret shall 不进入配置、日志、评论、artifact、Codex 或隔离模型。

## Invariants & Boundaries

- Binding invariants: `INV-2`（无静默漂移）, `INV-5`（显式授权与最小暴露）, `INV-7`（共享 GitHub 语义）, `INV-10`（仓库职责分离）, `INV-11`（仓库身份无歧义）, `INV-12`（跨仓最小权限）。
- Must not change: 同仓 `issues.closed` 触发器、completed 守卫、状态标签清理、`changed_files` 精确提交、`TICKET_SYNC_DEPLOY_KEY` 的 SSH/HTTPS 选择与现有 PR/Issue 权限。
- Must not change: 代码仓库 workflow 不得把外部 issue 仓库的 `issues` 事件当作本仓事件；事件 payload、正文或评论不得成为写操作授权。
- Security boundary: `TICKET_ISSUE_TOKEN` 只进 issue 操作步骤，`TICKET_BRIDGE_TOKEN` 只放在 issue 仓库 relay，Deploy Key 只进 checkout 的 SSH 认证；所有凭据不得进入 artifact、日志、评论、Codex 或模型上下文。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-10 | `issueRepo == codeRepo` 的关闭事件 | 现有 `issues.closed` workflow 行为与权限不变，`--issue`/`--event-repo` 正常工作 | workflow 契约与 `sync-github-status` CLI 回归 |
| E09-REQ-10 | 外部 issue 仓库、`workflow_dispatch`、可选 `schedule` | 代码仓库 workflow 能全量或单 issue 读取 `issueRepo`；无事件仍可通过手动/定时同步 | fake `gh` 与 workflow 配置测试 |
| E09-REQ-10 | issue 仓库 relay 的 `issues.closed` `completed`、非 completed 或 payload 篡改 | relay 只发送最小 `{kind,event_repo,issue,state_reason}`；代码仓库重新读取并校验 issueRepo；非 completed/不匹配零写入 | relay 模板契约、fake GitHub API 与 `repository_dispatch` 测试 |
| E09-REQ-14 | 分别设置 issue/code/bridge/deploy token 哨兵 | 每个 job 只收到所需 token；外部 issue 场景不用 `GITHUB_TOKEN` 代替；任何日志、报告、artifact、评论均不含哨兵 | job/step env 与 artifact 序列化测试、安装副本比较 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`uv run _bmad/method/scripts/tickets.py --project-root . trace`、`node .github/scripts/bmad-gh-autopilot.mjs --check`，并比较 Story Sync/共享模块/事件桥安装副本与 `skills/` 源文件。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/epic-cross-repo-issues.md, Requirements
- architecture — docs/architecture.md, `.github/workflows/bmad-story-sync.yml`
- reference — docs/reference/configuration.md, Story Sync 参数
- guide — docs/guides/getting-started.md, Issues 位于其他仓库
- testing — docs/development/testing.md, Story Sync 与 workflow 契约
- covers — **E09-REQ-10 — Story Sync workflow：** WHEN 同仓运行，Story Sync workflow shall 保持现有 `issues.closed` 行为；WHEN 使用独立 issue 仓库，代码仓库 workflow shall 支持 `workflow_dispatch`、可选 `schedule` 或经校验的 `repository_dispatch`，并用 `issueRepo` 读取 issue、用 `codeRepo` 推送镜像；事件桥 shall 只发送最小关闭事件信息且不得写 issue 仓库。
- covers — **E09-REQ-14 — 最小权限 token：** 跨仓运行时 shall 使用分离的 issue、代码与事件桥凭据：`TICKET_ISSUE_TOKEN` 仅访问 `issueRepo` 的 issue/metadata，代码令牌/`TICKET_SYNC_DEPLOY_KEY` 仅访问 `codeRepo`，`TICKET_BRIDGE_TOKEN` 仅用于事件 dispatch；跨仓场景 shall 不把 `GITHUB_TOKEN` 回退用于外部 issue 仓库；任何 token/secret shall 不进入配置、日志、评论、artifact、Codex 或隔离模型。

## Notes

- Decision (2026-12-29): 代码仓库是 Story Sync workflow 的主执行点；同仓保留 `issues.closed`，跨仓使用 `workflow_dispatch`/可选 `schedule`/经校验的 `repository_dispatch`。
- Decision (2026-12-29): 事件桥模板只部署在 issue 仓库，仅提交最小关闭事件并以 `TICKET_BRIDGE_TOKEN` 向代码仓库发送 `repository_dispatch`；不得获得 issue 写权限或代码 checkout 权限。
- Hitl: 维护者配置代码仓库 `TICKET_ISSUE_TOKEN`、按需配置 `TICKET_BRIDGE_TOKEN` 与 issue 仓库 relay，并确认分支保护/Deploy Key 与目标 issue 仓库权限。
- Risk check (high): 评审必须验证同仓无新增必需 secret、跨仓 token 不泄漏、事件 payload 不绕过 issue 状态与仓库校验。


## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/63
