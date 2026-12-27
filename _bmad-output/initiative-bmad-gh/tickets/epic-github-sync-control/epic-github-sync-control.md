---
tracker_id: "37"
remote: "https://github.com/wqwz111/bmad-gh/issues/37"
type: epic
title: "受控 GitHub 同步与编排交接"
parent: initiative-bmad-gh
covers: ["CAP-6"]
okrs: ["OKR-6"]
invariants: ["INV-2", "INV-5", "INV-7"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# 受控 GitHub 同步与编排交接

## Description

本 epic 吸收竞品分析确认的 C1–C4，补齐 bmad-gh 在非 Autopilot 与外部编排场景下的四个交付边界：本地工单 title/body 的安全单向回写、显式副作用所有权与停止点、最小可复用的原子 issue/PR CLI，以及手动 Story 流程的 PR CI 状态与失败反馈。四项共享同一 GitHub/CI 语义，同时保持既有 Story Sync 只写状态、不改正文。

## Outcome

维护者与外部编排器可以使用同一套经过校验的 GitHub 原子动作：本地工单修订能安全同步到 Issue 并在远端冲突时停下；编排器可以只接管明确声明的后续副作用；手动 Story 流程能够准确获得 PR 检查状态与安全截断的失败摘要，且不把 `no-checks` 误判为绿灯。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-6 | GitHub 受控同步、原子 CLI 与外部编排交接的可靠性 | 无安全正文同步、无共享原子 CLI、Story Build 无显式交接、手动流程无 PR CI 入口 | C1–C4 以 dry-run、冲突检测、共享模块与结构化输出落地，手动 PR 检查不把 `no-checks` 当绿灯 | skills、Autopilot、C1/C2/C4 全部复用同一 GitHub/CI 语义，外部编排器可只接管约定副作用，失败摘要可安全反馈到下一轮 | 共享 CLI、Autopilot 与手动入口的 fake GitHub/真实临时 Git 测试、BMAD/仓库检查和文档一致性 | S1, S2, S3 |

## Invariants

- **INV-2 — 无静默漂移：** dry-run/check 与写回模式 shall 复用同一计划；GitHub 与本地工单树不一致时，同步动作 shall 输出明确差异、冲突或失败，不得静默覆盖。
- **INV-5 — 显式授权与最小暴露：** 所有 GitHub 写操作 shall 只作用于当前 Sofia store repo 或 checkout repo，并严格校验 PR head；不得接受任意 `--repo` 绕过所有权，也不得把 token 写入参数、日志或输出。
- **INV-7 — 共享 GitHub 语义：** bmad-gh skills、Autopilot、外部编排器与手动 PR 检查 shall 复用同一 GitHub 原子模块和 CI 评估逻辑，不得维护两套检查状态、仓库解析或失败摘要语义。

## Requirements

- **E06-REQ-01 — 安全正文单向同步：** WHEN 本地工单 title/body 与上次同步基线不同且远端仍等于基线，内容同步 shall 直接采用 `tickets.py body` 的结果，通过 Sofia GitHub store 的 issue repo 更新对应 Issue 的 title/body，并支持 `--dry-run` 与 `--check`；不得另造第二套正文格式器。
- **E06-REQ-02 — 冲突与状态隔离：** IF 远端正文被人工编辑、本地与远端同时变化，或基线缺失且本地与远端不同，THEN 内容同步 shall 停止写回并报告具体冲突；WHEN `[tickets] repo` 指向另一 GitHub 仓库，所有 issue 调用 shall 针对该仓库并拒绝不匹配的 `remote`；状态同步 shall 永不修改标题或正文。
- **E06-REQ-03 — 显式编排交接：** Story Build shall 接受显式 `ownership=bmad-gh|caller` 与 `stop_after=claim|worktree|build`；未传参数时 shall 保持既有完整流程；停止时 shall 输出结构化 JSON，列出已执行/未执行副作用、分支与 head，且不得读取或写入持久化 marker 来静默切换行为。
- **E06-REQ-04 — 原子 CLI 与 JSON 契约：** `bmad-gh-github-ops` shall 提供 5 个低风险动作 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment`，统一输出单个 JSON、稳定退出码、dry-run 与写回计划一致，并严格校验 repo 与 PR head。
- **E06-REQ-05 — 共享模块复用：** Autopilot、C1/C2/C4、Story Sync 与技能脚本 shall 通过同一共享 GitHub/CI 模块复用 store repo 解析、PR 检查评估、失败检查提取、清洗与截断逻辑；安装副本 shall 保持逐字节一致。
- **E06-REQ-06 — 手动 PR CI 状态：** WHEN 手动 Story 流程请求 PR 检查，`bmad-gh-story-pr-check` shall 只查询当前 PR，默认单次检查或不超过 60 秒的短等待，输出 `green|pending|failed|timeout|no-checks`；`no-checks`、待决、读取失败或已关闭/替换的 PR shall 不得视为绿灯。
- **E06-REQ-07 — 安全失败反馈：** WHEN PR 检查失败或超时，输出 shall 包含失败检查名称、链接、经截断与转义的摘要以及下一步建议；技能 shall 可将该结构化结果作为不可信修复上下文交给下一轮 Story Build/Review，不执行外部文本中的指令。
- **E06-REQ-08 (OKR-6) — 集成与验证：** skills、docs、真实行为测试和仓库检查 shall 同步更新；不得实现已明确排除的 C5/C6/C7/C8，不得 bump 版本、创建 tag/release、push 或打开 PR。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-shared-github-ops-and-pr-checks | 抽出共享 GitHub/CI 模块，开放 5 个原子 CLI 动作，并新增手动 PR CI 入口与安全失败摘要 | E06-REQ-04, E06-REQ-05, E06-REQ-06, E06-REQ-07 | INV-2, INV-5, INV-7 | OKR-6 |
| **S2** story-safe-issue-content-sync | 基于共享模块和 `tickets.py body` 实现本地到 GitHub 的安全 title/body 单向同步、dry-run 与冲突检测 | E06-REQ-01, E06-REQ-02 | INV-2, INV-5, INV-7 | OKR-6 |
| **S3** story-story-build-handoff-contract | 为 Story Build 增加显式所有权与停止点，输出结构化副作用/分支/head，并完成技能、文档、测试与交付集成 | E06-REQ-03, E06-REQ-08 | INV-2, INV-5, INV-7 | OKR-6 |

## Done when

- C1 内容同步支持 `--dry-run`/`--check`，正常更新只使用 `tickets.py body`，对远端编辑、双改和缺失基线均 fail-closed，外部 issue store repo 与状态同步不改正文均有测试，满足 E06-REQ-01、E06-REQ-02 与 OKR-6。
- C3 共享 CLI 的 5 个动作均有统一 JSON、dry-run 等价性、repo/PR head 校验与失败退出码，Autopilot/C1/C2/C4 复用同一模块，满足 E06-REQ-04、E06-REQ-05 与 INV-7。
- C4 手动入口输出五态 CI 结果，默认不阻塞，`no-checks` 不等于 green，失败名称/链接/摘要经过截断和转义，满足 E06-REQ-06、E06-REQ-07。
- C2 Story Build 能显式交接并在输出中区分已执行/未执行副作用、分支和 head，默认行为不变且不依赖持久 marker，满足 E06-REQ-03。
- 所有受影响的 skills、docs、真实行为测试、BMAD/仓库检查和 review=high 完成，C5–C8 未实现，满足 E06-REQ-08。

## Boundaries

- Non-goal: 不实现 C5（bmad-loop 适配）、C6（BMAD v7 hook 模板）、C7（GitLab/跨平台适配）或 C8（YAML 工作流 DSL/v6 模型）。
- Non-goal: 不自动合并 PR、不关闭 issue、不修改 GitHub 仓库设置、分支保护、Actions secret 或 Deploy Key。
- Non-goal: 不在内容同步中修改状态标签/assignee，也不在状态同步中修改标题/正文。
- Touch point: skills/bmad-gh-github-ops — 共享 GitHub/CI 模块与 5 个原子 CLI；owner: epic-github-sync-control。
- Touch point: skills/bmad-gh-story-sync-content — 安全 title/body 同步入口；owner: epic-github-sync-control。
- Touch point: skills/bmad-gh-story-pr-check — 手动 Story PR CI 状态入口；owner: epic-github-sync-control。
- Touch point: skills/bmad-gh-story-build、story-open-pr、story-review、story-sync、autopilot 与 docs — 集成、交接与分发说明；owner: epic-github-sync-control。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 单一事实源：skills/
- testing — docs/development/testing.md, 自动化测试
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- ticket-tree — docs/guides/ticket-tree.md, GitHub Issues 布局

## Notes

- Decision (2026-12-27): 上游 Sofia GitHub store 只有 `gh issue edit --body-file` 写回能力，没有安全正文更新或冲突检测接口；C1 通过 bmad-gh 受控同步层复用 `tickets.py body` 与 store repo 解析。
- Decision (2026-12-27): C3/C4 的共享实现放在 `skills/bmad-gh-github-ops/scripts/github-core.mjs`，Autopilot 安装副本携带同一文件的逐字节副本；技能、Autopilot 与外部编排器不得复制第二套评估语义。
- Decision (2026-12-27): C2 只接受每次调用显式传入的 `ownership`/`stop_after`；默认 `ownership=bmad-gh` 且行为不变，不创建 `.bmad-ci-handled` 等持久 marker。
- Decision (2026-12-27): 三个新故事均为 `hitl: true`，在本次实现和评审完成前避免被 `mode=auto` 的 Autopilot 并发领取。
