---
tracker_id: "39"
id: 2
type: story
title: "本地工单标题正文安全同步与冲突检测"
parent: epic-github-sync-control
covers: ["E06-REQ-01", "E06-REQ-02"]
okrs: ["OKR-6"]
invariants: ["INV-2", "INV-5", "INV-7"]
context: ["_bmad/method/scripts/tickets.py", "skills/bmad-gh-story-sync-content/SKILL.md", "skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-story-sync/scripts/sync-github-status.mjs", "docs/guides/ticket-tree.md", "docs/reference/configuration.md", "tests/bmad-gh/sync-issue-content.test.mjs", "tests/bmad-gh/sync-github-status.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: ["38"]
assignee: ""
refined: true
hitl: true
risk: high
remote: "https://github.com/wqwz111/bmad-gh/issues/39"
tracker_status: backlog
---

# 本地工单标题正文安全同步与冲突检测

## Description

本 story 让本地工单 refine 后的 title/body 可以安全单向同步到 GitHub Issue，同时保护团队成员在 Issue 上的手工编辑。同步完全复用 `tickets.py body` 与 Sofia GitHub Issues store 的仓库配置；常规状态同步仍只镜像状态与 assignee，不改标题或正文。

## Requirements

- **E06-REQ-01 — 安全正文单向同步：** WHEN 本地工单 title/body 与上次同步基线不同且远端仍等于基线，内容同步 shall 通过 `tickets.py body` 生成目标内容并更新对应 Issue 的 title/body，支持 `--dry-run` 与 `--check`，且不得另造第二套正文格式器；本地与远端一致时 shall 保持 no-op。
- **E06-REQ-02 — 冲突与状态隔离：** IF 远端内容相对基线被人工编辑、本地与远端同时变化，或基线缺失且本地与远端不同，THEN 内容同步 shall 停止写回并报告 `remote_edited`、`both_changed` 或 `baseline_missing` 冲突；WHEN `[tickets] repo` 指向另一 GitHub 仓库，所有 issue 读取/写入 shall 使用该仓库并拒绝与本地 `remote` 或 store repo 不匹配的远程；状态同步 shall 永不修改 title/body。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）, INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）
- Must not change: 不改 `tickets.py body` 的发布格式；不把状态同步扩展为正文同步；不覆盖远端人工编辑。
- Safety boundary: 同步基线只保存 SHA-256 与元数据；写回前重新读取远端并校验内容未漂移，dry-run 不执行 `gh issue edit`。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-01 | 本地 title/body 变化，远端等于基线 | 计算 update 计划；dry-run 不写；写回使用 `gh issue edit -R <store-repo> --title ... --body-file -`，内容与 `tickets.py body` 完全一致 | fake `uv`/`gh` 与真实 `tickets.py body` 输出断言 |
| E06-REQ-02 | 远端手工编辑 / 双改 / 无基线分歧 / 外部 repo 不匹配 | 分别返回明确冲突或 repo mismatch；无写操作；写回前若远端再次变化则中止 | 计划纯函数与 CLI 故障注入测试 |
| E06-REQ-02 | 常规 Story Sync 状态回写 | 状态同步调用中不含 title/body 写参数，正文不变 | `sync-github-status` 与 `github-ops` 回归测试 |

Verify: 运行 `node skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs --dry-run`（临时 fixture）、`npm run check`、`npm test`、`tickets.py status/trace`、`resolve_config.py --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/epic-github-sync-control.md, Requirements
- ticket-tree — docs/guides/ticket-tree.md, GitHub Issues 布局
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- testing — docs/development/testing.md, Story Sync 与 CLI 回归

## Notes

- Decision (2026-12-27): 每次成功写回后记录该 issue 的 title/body SHA-256 基线；若内容一致但缺少基线则记录 baseline，若内容不同且缺少基线则保守报告 `baseline_missing`。
- Decision (2026-12-27): 默认基线文件位于 `_bmad-output/.bmad-gh/issue-content-state.json`（由仓库忽略规则保持本地），可通过 `--state-file` 显式指定；状态文件只用于冲突检测，不切换执行模式。
- Decision (2026-12-27): `--check` 为只读检查，发现待同步或冲突时以非零退出；`--dry-run` 只输出计划并以 0 退出。
