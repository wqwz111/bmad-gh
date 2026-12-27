---
tracker_id: "2"
remote: "https://github.com/wqwz111/bmad-gh/issues/2"
type: epic
title: "同步可靠性与发布运营"
parent: initiative-bmad-gh
covers: ["CAP-2"]
okrs: ["OKR-2"]
invariants: ["INV-2", "INV-4", "INV-5"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# 同步可靠性与发布运营

## Description

本 epic 让 Story Sync 在失败、重复运行和只读预演边界上具备可证明的一致性，并为 0.2.0 建立统一的发布前检查清单与自动化入口。自动化只输出可审阅报告，最终发布操作保留为维护者显式步骤。

## Outcome

维护者可以依赖 Story Sync 安全收敛 GitHub 与工单树状态，并在发布 0.2.0 前一次识别全部版本、工作树、tag 与验证阻断项。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-2 | 同步与发布流程的防错覆盖 | Story Sync 有单测与 dry-run，但缺少故障恢复和统一发布门禁 | Story Sync 失败恢复与重复运行边界有自动化证明，Autopilot/Story Sync 推送支持可选 Deploy Key，0.2.0 发布前检查输出全部阻断项 | 本地与 CI 复用同一发布检查实现 | 任何未记录验证项都会阻止发布 | Story Sync dry-run 报告与发布检查报告 | S1, S2, S3 |

## Invariants

- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-4 — 发布授权：** 发布自动化 shall 不自动执行 push、tag 或 GitHub Release，并将这些操作保留为维护者显式步骤。
- **INV-5 — 显式授权与最小暴露：** Deploy Key 与模型密钥 shall 只进入各自最小必要路径；推送密钥只允许进入 plan/sync checkout 认证，不得进入 plan/consume 引擎进程环境、Codex 子进程或 artifact。

## Requirements

- **E02-REQ-01 — Sync 失败恢复：** IF Story Sync 在读取工单、调用 GitHub 或写入工单文件任一阶段失败，THEN Story Sync shall 以非零状态退出、恢复被改动文件并输出可重试错误报告。
- **E02-REQ-02 — Sync 幂等重跑：** WHEN 维护者对同一 GitHub 状态连续运行两次 Story Sync，第二次运行 shall 报告零待写变更并且不修改任何工单文件。
- **E02-REQ-03 — Dry-run 等价性：** WHEN 维护者以 --dry-run 运行 Story Sync，脚本 shall 复用写回模式的解析与计划逻辑，并保持工单文件和 GitHub labels 不变。
- **E02-REQ-04 — 发布版本核对：** WHEN 维护者运行 0.2.0 发布前检查，检查器 shall 核对 package.json、package-lock.json、Codex 清单、marketplace 与 bmod.toml 中的版本值。
- **E02-REQ-05 — 版本不一致阻断：** IF 任一版本声明不一致，THEN 发布前检查器 shall 以非零状态退出并列出不一致文件。
- **E02-REQ-06 — 发布门禁阻断：** IF 工作树不干净、目标 tag 已存在或必跑测试与 BMAD 校验失败，THEN 发布前检查器 shall 返回非零状态并列出全部阻断项。
- **E02-REQ-07 (OKR-2) — 同步计划报告：** WHEN Story Sync 完成 dry-run 或写回，脚本 shall 输出包含 synced、needs_decision、missing_issues 与 changed_files 的 JSON 报告，供本地与 CI 比较。
- **E02-REQ-08 — 发布授权边界：** WHEN 发布前检查通过，自动化 shall 只输出可审阅发布清单，并将 push、tag 与 GitHub Release 保留为维护者显式操作。
- **E02-REQ-09 (OKR-2) — 发布检查报告：** WHEN 发布前检查完成，检查器 shall 输出机器可读的通过状态与阻断项列表，供本地和 CI 复用同一结果。
- **E02-REQ-10 (OKR-2) — 可选 Deploy Key 推送认证：** WHEN 仓库 secret `TICKET_SYNC_DEPLOY_KEY` 已配置，Autopilot plan 的工单镜像推送与 Story Sync 的提交推送 shall 通过只写该仓库的 SSH Deploy Key 认证并推送到 `main`；未配置时 shall 保持现有 `GITHUB_TOKEN`/HTTPS 行为不变。
- **E02-REQ-11 — 工作流安装副本一致性：** Story Sync 与 Autopilot workflow 模板 shall 与 `.github/workflows/` 安装副本逐字节一致。
- **E02-REQ-12 — 推送密钥最小暴露：** `TICKET_SYNC_DEPLOY_KEY` shall 只进入需要推送的 checkout 认证路径，不得注入 consume、Codex 子进程、模型环境或 artifact；`AUTOPILOT_GITHUB_TOKEN` 不得进入 plan。
- **E02-REQ-13 — 配置、授权与轮换说明：** skills 与 docs shall 说明 secret 名称、创建并安装仅该仓库写权限 Deploy Key 的步骤、在规则集中加入 bypass 的方法、未配置兼容行为、私钥不泄露及轮换边界。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-sync-boundary-tests | 用真实 CLI 入口和故障注入覆盖 Story Sync 回滚、幂等、dry-run 与报告 | E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-07 | INV-2 | OKR-2 |
| **S2** story-release-automation | 为 0.2.0 建立只读发布前检查、阻断项报告与人工发布授权边界 | E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-08, E02-REQ-09 | INV-4 | OKR-2 |
| **S3** story-deploy-key-push | 为 Autopilot plan 与 Story Sync 推送增加可选 SSH Deploy Key 认证、最小暴露测试与配置文档 | E02-REQ-10, E02-REQ-11, E02-REQ-12, E02-REQ-13 | INV-2, INV-5 | OKR-2 |

## Done when

- Story Sync 真实 CLI 回归证明失败时恢复文件、重复同步零变更、dry-run 无副作用，并输出包含 OKR-2 度量字段的 JSON 报告，满足 INV-2。
- 0.2.0 发布前检查在临时仓库中能阻断版本不一致、脏工作树、已存在 tag 与失败的必跑校验，并且不会 push、创建 tag 或 GitHub Release，满足 INV-4。
- Autopilot plan 与 Story Sync 在 `TICKET_SYNC_DEPLOY_KEY` 存在时使用 SSH Deploy Key，缺失时保持 `GITHUB_TOKEN`/HTTPS；模板与安装副本逐字节一致，密钥不进入 consume、Codex 或 artifact，满足 INV-2 与 INV-5。
- 本地与 CI 使用同一发布检查报告格式，达到 OKR-2 的 Passable 边界。

## Boundaries

- Non-goal: 不在本 epic 内实际创建或发布 v0.2.0，也不修改当前插件版本号。
- Non-goal: 不放宽 Story Sync 的 merged PR 关闭校验，不把人工关闭自动视为 done。
- Non-goal: 不实际创建 Deploy Key、不修改 GitHub 规则集；维护者在代码完成后按文档配置并验证 bypass。
- Touch point: .github/scripts/bmad-story-sync.mjs — Story Sync 执行入口；owner: epic-sync-release。
- Touch point: .github/workflows/bmad-story-sync.yml — completed 关闭事件入口；owner: epic-sync-release。
- Touch point: .github/workflows/bmad-gh-autopilot.yml 与 .github/workflows/bmad-story-sync.yml — 可选 Deploy Key 推送认证；owner: epic-sync-release。
- Touch point: 版本清单与 .github/workflows/ci.yml — 发布前一致性核对与门禁；owner: epic-sync-release。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, GitHub Actions 分工
- testing — docs/development/testing.md, Story Sync 本地 dry-run
- governance — CONTRIBUTING.md, 版本号一致性与 0.x 语义化
- governance — CONTRIBUTING.md, 发布 tag 与 release 流程

## Notes

- Decision (2026-12-25): Story S1 先于 S2，先建立 Story Sync 边界测试，再让发布检查复用同一报告与验证基础。
- Decision (2026-12-25): 0.2.0 发布自动化只读验证并输出清单，实际 push、tag 与 GitHub Release 仍由维护者显式执行。
- Decision (2026-12-25): 本 epic 的 risk 取子项最高值 high，因为同步写回失败或发布校验遗漏可能导致状态漂移和错误发布。
- Decision (2026-12-26): 将 Deploy Key 支持作为独立 Story S3，复用单仓库写权限 Deploy Key 作为受保护 `main` 的受控 bypass，不改变未配置 secret 时的 GITHUB_TOKEN/HTTPS 路径。
