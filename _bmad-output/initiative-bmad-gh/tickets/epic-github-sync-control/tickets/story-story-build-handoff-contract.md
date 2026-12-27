---
tracker_id: "40"
id: 3
type: story
title: "Story Build 显式交接所有权与交付集成"
parent: epic-github-sync-control
covers: ["E06-REQ-03", "E06-REQ-08"]
okrs: ["OKR-6"]
invariants: ["INV-2", "INV-5", "INV-7"]
context: ["skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-story-build/scripts/story-handoff.mjs", "skills/bmad-gh-story-open-pr/SKILL.md", "skills/bmad-gh-story-review/SKILL.md", "skills/bmad-gh-story-pr-check/SKILL.md", "skills/bmad-gh-story-sync-content/SKILL.md", "skills/bmad-gh-github-ops/SKILL.md", "README.md", "docs/architecture.md", "docs/guides/ticket-tree.md", "docs/development/testing.md", "tests/bmad-gh/story-handoff.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/packaging.test.mjs"]
after: ["39"]
assignee: ""
refined: true
hitl: true
risk: high
remote: "https://github.com/wqwz111/bmad-gh/issues/40"
tracker_status: backlog
---

# Story Build 显式交接所有权与交付集成

## Description

本 story 为 Story Build 增加面向外部编排器的显式交接契约：调用方在每次调用中声明 `ownership` 与 `stop_after`，Story Build 只执行约定阶段，并输出结构化的已执行/未执行副作用、分支和 head。默认不传参数时保持现有完整流程，且不使用持久化文件 marker 或环境变量静默开关。

## Requirements

- **E06-REQ-03 — 显式编排交接：** Story Build shall 接受 `ownership=bmad-gh|caller` 与 `stop_after=claim|worktree|build`；未传参数时 shall 保持既有完整 Story Build 流程；设置停止点后 shall 在对应阶段停止，输出包含 `ownership`、`stop_after`、分支、head、已执行副作用、未执行副作用与调用方待办的结构化 JSON；脚本 shall 不读取或写入任何持久化 marker 文件。
- **E06-REQ-08 (OKR-6) — 集成与验证：** C1–C4 涉及的 skills、docs、安装副本与真实行为测试 shall 同步更新并运行全量检查；不得实现 C5/C6/C7/C8，不得 bump 版本、创建 tag/release、push 或打开 PR。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）, INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）
- Must not change: 不改变 `ownership=bmad-gh` 默认流程；不把未执行副作用伪装为已执行；不使用 `.bmad-ci-handled`、环境变量或文件 marker 作为隐式停止开关。
- Security boundary: 交接 JSON 中的分支、head 和 ticket 标识均由显式参数与真实 Git 状态校验；不得输出 token 或模型密钥。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-03 | 无参数、`ownership=caller`、各 `stop_after` | 默认保留完整流程；交接输出准确区分已执行/未执行副作用与 owner；branch/head 来自真实 Git | 真实临时 Git 仓库 + CLI JSON 测试 |
| E06-REQ-03 | 非法枚举、非法 completed 前缀、head 被篡改 | 非零退出并返回结构化错误；不创建 marker 文件 | CLI 负向测试与目录快照断言 |
| E06-REQ-08 | 全量技能、文档、测试与安装副本 | `npm run check`、`npm test`、BMAD 检查、Autopilot 检查全部通过；未修改版本与发布边界 | 全量命令输出 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`git diff --check`。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/epic-github-sync-control.md, Requirements
- architecture — docs/architecture.md, 单一事实源：skills/
- ticket-tree — docs/guides/ticket-tree.md, 阶段职责
- testing — docs/development/testing.md, 自动化测试

## Notes

- Decision (2026-12-27): 当 `ownership=caller` 且未给 `stop_after` 时，默认在 `build` 后交接；显式 `stop_after` 支持 `claim`、`worktree` 与 `build`。
- Decision (2026-12-27): 默认 `ownership=bmad-gh` 保留现有完整流程，已执行到 `mark-issue-review`；`ci-check`、`merge-pr`、`sync-status` 作为后续生命周期副作用保持未执行。
- Decision (2026-12-27): Story Build 的技能文本要求每次调用按参数执行，禁止以文件 marker 代替显式参数；结构化输出由 `scripts/story-handoff.mjs` 生成并校验真实 Git branch/head。
