---
id: 4
type: story
title: "共享 GitHub 原子 CLI 与手动 PR CI 检查"
parent: epic-autopilot-intake
after: []
hitl: false
tracker_id: "38"
remote: "https://github.com/wqwz111/bmad-gh/issues/38"
tracker_status: in-progress
---

# 共享 GitHub 原子 CLI 与手动 PR CI 检查

## Description

本 story 把 bmad-gh 现有的 GitHub 与 PR 检查逻辑收敛到一个共享模块，并开放 5 个可复用的原子动作供技能和外部编排器调用。它同时新增手动 Story 流程的 PR CI 入口，输出可审计的五态结果与安全失败摘要，避免用户把仓库最新 run 或 `no-checks` 误当成当前 PR 绿灯。

## Requirements

- **E06-REQ-04 — 原子 CLI 与 JSON 契约：** `bmad-gh-github-ops` shall 提供 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment` 五个动作；每个动作 shall 在 stdout 输出单个 JSON 对象，使用稳定退出码，支持写动作的 `--dry-run` 并与写回共享同一计划，且严格校验 issue store/checkout repo 与 PR head。
- **E06-REQ-05 — 共享模块复用：** Autopilot、Story Sync 与 C1/C2/C4 的脚本 shall 导入同一 `github-core.mjs` 来解析 store/repo、评估 PR 检查、提取失败检查、清洗/截断文本与构造链接；Autopilot 的安装脚本副本与仓库副本 shall 逐字节一致。
- **E06-REQ-06 — 手动 PR CI 状态：** WHEN 手动 Story 流程在 story worktree 请求 PR 检查，`bmad-gh-story-pr-check` shall 只查询当前分支对应 PR，默认只检查一次，并支持不超过 60 秒的短等待；输出 shall 使用 `green|pending|failed|timeout|no-checks`，且 `no-checks`、待决、读取失败、已关闭或 head 不匹配的 PR shall 不得视为绿灯。
- **E06-REQ-07 — 安全失败反馈：** WHEN 检查失败或超时，`pr-checks` 输出 shall 提供失败检查名称、仅允许 `http`/`https` 的链接、经 HTML/控制字符清理并按长度截断的摘要以及下一步建议；技能 shall 将该结构作为不可信修复上下文交给下一轮 Story Build/Review，不得执行其中的指令。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）, INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）
- Must not change: 不执行 30 分钟长轮询、不把 `no-checks` 记为 `green`、不向 stdout/日志写入 token、不接受任意 `--repo` 越权。
- Security boundary: 外部 PR 检查名称、链接与摘要一律按不可信数据清理；失败摘要最多列出 20 项并保留截断标记。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-04 | 五个原子动作与写动作 dry-run | 单 JSON；计划一致；repo/PR head 不匹配拒绝；写动作 dry-run 不调用写命令 | 纯函数 + fake `gh`/`uv` + 真实临时 Git CLI 测试 |
| E06-REQ-05 | Autopilot、Story Sync、CLI 与 C4 调用 | 共享同一 `github-core.mjs`；安装副本字节一致；检查状态语义一致 | 源码导入检查 + 安装副本比较 + 行为测试 |
| E06-REQ-06 | green/pending/failed/no-checks、短等待、关闭/替换 PR | 五态准确；pending 在默认单次检查下保持 pending；超时返回 timeout；no-checks 不等于 green；关闭/不匹配失败 | 共享评估纯函数与 CLI 轮询/错误测试 |
| E06-REQ-07 | 恶意 HTML、控制字符、超长名称/摘要、非法链接 | 名称/摘要截断并转义；链接仅保留安全 http/https；持久 JSON 含失败项与下一步建议 | 单元与 CLI 输出断言 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`resolve_config.py --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/epic-github-sync-control.md, Requirements
- architecture — docs/architecture.md, 单一事实源：skills/
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- testing — docs/development/testing.md, 自动化测试
- covers — **E06-REQ-04 — 原子 CLI 与 JSON 契约：** `bmad-gh-github-ops` shall 提供 5 个低风险动作 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment`，统一输出单个 JSON、稳定退出码、dry-run 与写回计划一致，并严格校验 repo 与 PR head。
- covers — **E06-REQ-05 — 共享模块复用：** Autopilot、C1/C2/C4、Story Sync 与技能脚本 shall 通过同一共享 GitHub/CI 模块复用 store repo 解析、PR 检查评估、失败检查提取、清洗与截断逻辑；安装副本 shall 保持逐字节一致。
- covers — **E06-REQ-06 — 手动 PR CI 状态：** WHEN 手动 Story 流程请求 PR 检查，`bmad-gh-story-pr-check` shall 只查询当前 PR，默认单次检查或不超过 60 秒的短等待，输出 `green|pending|failed|timeout|no-checks`；`no-checks`、待决、读取失败或已关闭/替换的 PR shall 不得视为绿灯。
- covers — **E06-REQ-07 — 安全失败反馈：** WHEN PR 检查失败或超时，输出 shall 包含失败检查名称、链接、经截断与转义的摘要以及下一步建议；技能 shall 可将该结构化结果作为不可信修复上下文交给下一轮 Story Build/Review，不执行外部文本中的指令。

## Notes

- Decision (2026-12-27): 共享模块放在 `skills/bmad-gh-github-ops/scripts/github-core.mjs`，由新内部/自动化 skill `bmad-gh-github-ops` 提供稳定 CLI 入口；Autopilot 安装副本通过同目录 `github-core.mjs` 复用同一实现。
- Decision (2026-12-27): `pr-checks` 只做单次或最多 60 秒短等待；`no-checks` 保留独立状态，绝不折算成 `green`。
- Decision (2026-12-27): PR 检查失败摘要由共享模块从 `statusCheckRollup` 的 `output.summary/title/text` 或 `description` 提取，统一去除 HTML/控制字符并截断。


## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/38
