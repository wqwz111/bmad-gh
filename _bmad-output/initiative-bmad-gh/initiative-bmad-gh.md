---
tracker_id: ""
type: initiative
title: "bmad-gh 插件持续演进"
parent: ""
covers: []
okrs: ["OKR-1", "OKR-2"]
sources: []
companions: []
after: []
risk: high
---

# bmad-gh 插件持续演进

## Description

本 initiative 将 bmad-gh 从可用的 BMAD v7 插件推进为具备多宿主兼容验证、可靠 GitHub 同步和可重复发布运营能力的模块。范围覆盖当前 Codex、OpenCode v2 与 BMAD 模块入口，不引入 BMAD v7 之外的兼容承诺。

## Outcome

维护者能够在每次变更中自动证明现有宿主技能注册保持可用，并以统一门禁可靠地同步工单状态和准备 0.2.0 发布。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | 宿主兼容验证的可重复性 | OpenCode v2 真实宿主加载仅能手工验证 | CI 对 OpenCode v2 执行真实宿主回归并阻断失败 | 全部已支持宿主都有自动回归入口 | 新宿主骨架必须通过统一 conformance suite 才可声明支持 | CI 报告与发布前门禁记录 | epic-host-compat |
| OKR-2 | 同步与发布流程的防错覆盖 | Story Sync 有单测与 dry-run，但缺少故障恢复和统一发布门禁 | Story Sync 失败恢复与重复运行边界有自动化证明，0.2.0 发布前检查输出全部阻断项 | 本地与 CI 复用同一发布检查实现 | 任何未记录验证项都会阻止发布 | Story Sync dry-run 报告与发布检查报告 | epic-sync-release |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | 宿主兼容与质量保障：以真实宿主回归和可复用适配契约保持现有宿主稳定并降低新宿主接入风险 | epic-host-compat | OKR-1 |
| CAP-2 | 同步可靠性与发布运营：以失败可恢复的 Story Sync 和发布前门禁降低状态漂移与发布遗漏 | epic-sync-release | OKR-2 |

## Invariants

- **INV-1 — 单一事实源：** 仓库 shall 始终把 skills 目录下的 SKILL.md 文件作为宿主发现、注册与打包的唯一 skill 内容来源。
- **INV-2 — 无静默漂移：** Story Sync shall 在 dry-run 与写回模式复用同一计划逻辑；IF GitHub 与工单树状态不一致，THEN Story Sync shall 输出明确差异或返回失败。
- **INV-3 — 宿主隔离：** 宿主适配层 shall 保持 Codex 与 OpenCode v2 的现有清单、入口与启动契约不变。
- **INV-4 — 发布授权：** 发布自动化 shall 不自动执行 push、tag 或 GitHub Release，并将这些操作保留为维护者显式步骤。

## Done when

- OKR-1 达到 Passable：CI 运行 OpenCode v2 真实宿主回归与参考适配器契约测试，任一项失败都会阻断合并，并保持 INV-1 与 INV-3。
- OKR-2 达到 Passable：Story Sync 完成失败恢复、重复运行与 dry-run 等价性验证，0.2.0 发布前检查输出完整阻断项，并保持 INV-2 与 INV-4。
- tickets.py trace 显示零未覆盖需求、OKR 与上下文；GitHub 上 2 个 epic 与 4 个 story 的父子关系、blocked-by、标签、milestone 与工单树一致。

## Boundaries

- Non-goal: 不在本 initiative 内实际创建 v0.2.0 tag、GitHub Release 或执行推送。
- Non-goal: 不引入新的生产宿主声明；参考适配器骨架只提供后续宿主接入的可测试基线。
- Non-goal: 不改变对 BMAD v7.2.1+ 与 OpenCode v2 的支持边界，也不声明 BMAD v6 兼容。
- Touch point: .opencode/plugins/bmad-gh.js — OpenCode v2 技能注册入口；owner: epic-host-compat。
- Touch point: .github/scripts/bmad-story-sync.mjs — Story Sync 执行入口；owner: epic-sync-release。
- Touch point: 版本清单与 CI — 发布一致性检查与自动化门禁；owner: epic-sync-release。

## References

- architecture — docs/architecture.md, 宿主适配层
- architecture — docs/architecture.md, 扩展新宿主
- testing — docs/development/testing.md, Story Sync 本地 dry-run
- governance — CONTRIBUTING.md, 版本号一致性与 0.x 语义化
- governance — docs/development/review.md, BMAD review=high 适用场景

## Notes

- Decision (2026-12-25): 按能力拆成两个并行 epic，分别是宿主兼容与质量保障（CAP-1）和同步可靠性与发布运营（CAP-2），避免发布工作阻塞宿主工作。
- Decision (2026-12-25): Story 1.2 依赖 Story 1.1，Story 2.2 依赖 Story 2.1；两个 epic 之间不设置整段阻塞。
- Decision (2026-12-25): 下一个宿主适配层先交付宿主无关契约与参考骨架，生产宿主接入另建 story；本 initiative 不新增生产宿主清单。
- Decision (2026-12-25): initiative 初始 risk 取子项最高值 high，因为同步失败或发布检查缺口可能造成持久化状态漂移。
