---
tracker_id: "5"
id: 1
type: story
title: "Story Sync 边界场景回归测试"
parent: epic-sync-release
covers: ["E02-REQ-01", "E02-REQ-02", "E02-REQ-03", "E02-REQ-07"]
okrs: ["OKR-2"]
invariants: ["INV-2"]
context: [".github/scripts/bmad-story-sync.mjs", "skills/bmad-gh-story-sync/scripts/sync-github-status.mjs", "tests/bmad-gh/sync-github-status.test.mjs", ".github/workflows/bmad-story-sync.yml", "docs/development/testing.md"]
after: []
assignee: ""
refined: true
hitl: false
risk: high
remote: "https://github.com/wqwz111/bmad-gh/issues/5"
tracker_status: in-progress
---

# Story Sync 边界场景回归测试

## Description

本 story 补齐 Story Sync 在故障、重试和只读预演上的边界回归测试。它通过真实 CLI 入口与隔离 fake uv/gh 证明写回失败不会留下部分状态、重复同步不会产生新提交，且 dry-run 与写回模式遵循同一计划。

## Requirements

- **E02-REQ-01 — Sync 失败恢复：** IF Story Sync 在读取工单、调用 GitHub 或写入工单文件任一阶段失败，THEN Story Sync shall 以非零状态退出、恢复被改动文件并输出可重试错误报告。
- **E02-REQ-02 — Sync 幂等重跑：** WHEN 对同一 GitHub 状态连续执行两次 Story Sync，第二次运行 shall 报告零待写变更并且不修改任何工单文件。
- **E02-REQ-03 — Dry-run 等价性：** WHEN 以 --dry-run 运行 Story Sync，脚本 shall 复用写回模式的解析与计划逻辑，并保持工单文件和 GitHub labels 不变。
- **E02-REQ-07 (OKR-2) — 同步计划报告：** WHEN Story Sync 完成 dry-run 或写回，脚本 shall 输出包含 synced、needs_decision、missing_issues 与 changed_files 的 JSON 报告，使本地与 CI 可以比较结果。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）
- Must not change: merged PR 关闭校验、人工关闭需要显式接受的行为与 GitHub completed 关闭守卫。
- Must not change: 不创建真实 GitHub Issue 来验证 Story Sync；边界测试使用隔离 PATH 上的 fake uv/gh。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-01 | fake gh 在第二个容器写回前失败 | CLI 非零退出、第一个容器文件内容恢复、报告含可重试错误 | 真实 CLI 故障注入测试 |
| E02-REQ-02 | 第一次同步写入后，用相同远端状态再次运行 | 第二次 synced 与 changed_files 为空，文件字节不变 | 真实 CLI 幂等测试 |
| E02-REQ-03 | 存在待同步差异时运行 dry-run | 预期计划与写回模式一致，git 工作树与 label 调用均无变化 | dry-run 与写回结果对照测试 |
| E02-REQ-07 | 分别运行 dry-run 与写回场景 | JSON 顶层包含 synced、needs_decision、missing_issues、changed_files | JSON 契约断言 |

Verify: 在隔离 PATH 使用 fake uv/gh 运行真实 .github/scripts/bmad-story-sync.mjs，注入写回失败和重复状态，核对退出码、回滚、零变更和 JSON 报告。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-sync-release/epic-sync-release.md, Requirements
- architecture — docs/architecture.md, GitHub Actions 分工
- testing — docs/development/testing.md, Story Sync 本地 dry-run
- workflow — .github/workflows/bmad-story-sync.yml

## Notes

- Decision (2026-12-25): 不重复既有标签映射、分支模式或单 issue 同步用例，只补充失败恢复、幂等、dry-run 等价与报告契约的边界覆盖。
- Decision (2026-12-25): 本 story 先于 Story 2.2，为发布检查提供稳定的同步报告与验证基础。
