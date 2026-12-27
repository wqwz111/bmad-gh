---
tracker_id: "1"
remote: "https://github.com/wqwz111/bmad-gh/issues/1"
type: epic
title: "宿主兼容与质量保障"
parent: initiative-bmad-gh
covers: ["CAP-1"]
okrs: ["OKR-1"]
invariants: ["INV-1", "INV-3"]
sources: []
companions: []
after: []
status: done
refined: true
risk: medium
---

# 宿主兼容与质量保障

## Description

本 epic 让 bmad-gh 能持续证明 OpenCode v2 技能注册可用，并以一个宿主无关的适配契约和参考骨架降低后续宿主接入成本。现有 Codex、OpenCode v2 与 BMAD 模块入口保持同一 skills 单一事实源。

## Outcome

维护者可以在 CI 中稳定验证宿主技能注册，并在不复制 skill 内容的前提下扩展新的宿主适配层。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | 宿主兼容验证的可重复性 | OpenCode v2 真实宿主加载仅能手工验证 | CI 对 OpenCode v2 执行真实宿主回归并阻断失败 | 全部已支持宿主都有自动回归入口 | 新宿主骨架必须通过统一 conformance suite 才可声明支持 | CI 报告与发布前门禁记录 | S1, S2 |

## Invariants

- **INV-1 — 单一事实源：** 仓库 shall 始终把 skills 目录下的 SKILL.md 文件作为宿主发现、注册与打包的唯一 skill 内容来源。
- **INV-3 — 宿主隔离：** 宿主适配层 shall 保持 Codex 与 OpenCode v2 的现有清单、入口与启动契约不变。

## Requirements

- **E01-REQ-01 — OpenCode v2 技能发现：** WHEN OpenCode v2 加载 bmad-gh 插件，bmad-gh 插件 shall 从 skills 目录发现全部 SKILL.md 并注册对应 skill 条目。
- **E01-REQ-02 — 注册载荷完整性：** WHEN bmad-gh 插件注册一个 skill 条目，该条目 shall 包含稳定 id、非空 description、SKILL.md 绝对路径与去除 frontmatter 的正文 content。
- **E01-REQ-03 — 单点失败隔离：** IF OpenCode v2 宿主拒绝或 bmad-gh 插件无法解析一个 skill 条目，THEN 插件 shall 记录包含 skill id 的错误并继续注册其余条目。
- **E01-REQ-04 — 宿主适配契约：** WHEN 新宿主适配层接入 skills 目录，该适配层 shall 通过统一发现、frontmatter 解析、注册转换与失败隔离契约完成接入，且不得复制 skill 内容。
- **E01-REQ-05 — 参考骨架边界：** WHEN 参考适配器骨架在隔离打包产物中运行，该骨架 shall 只提供可测试的宿主无关接入示例，且不修改生产宿主清单。
- **E01-REQ-06 (OKR-1) — 兼容门禁：** WHEN CI 完成一次变更验证，CI shall 记录每个已启用宿主适配层的回归结果，并在任一结果失败时阻断合并。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-opencode-v2-regression | 用隔离打包产物和真实 OpenCode v2 宿主验证技能发现、载荷、失败隔离与 CI 门禁 | E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-06 | INV-1, INV-3 | OKR-1 |
| **S2** story-next-host-adapter | 用宿主无关契约、参考适配器骨架和隔离契约测试证明新宿主接入基线 | E01-REQ-04, E01-REQ-05, E01-REQ-06 | INV-1, INV-3 | OKR-1 |

## Done when

- 在隔离环境中，打包后的 bmad-gh 插件通过真实 OpenCode v2 宿主注册全部 skill 条目；注入单个坏 skill 时其余条目仍注册且诊断包含该 skill id。
- 参考适配器骨架在隔离包契约测试中注册全部 skill，同时 Codex 与 OpenCode v2 的既有清单和行为测试保持通过，满足 INV-1 与 INV-3。
- CI 输出 OpenCode v2 与适配器契约的通过/失败状态，并在任一失败时阻断合并，达到 OKR-1 的 Passable 边界。

## Boundaries

- Non-goal: 不新增第三生产宿主或对外兼容声明；参考骨架仅作为测试用接入基线。
- Non-goal: 不修改 skills 目录中的 skill 正文、插件版本或 README 中的支持范围。
- Touch point: package.json 与打包清单 — 隔离产物与宿主加载测试读取；owner: epic-host-compat。
- Touch point: .github/workflows/ci.yml — 运行宿主回归与适配器契约门禁；owner: epic-host-compat。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, 宿主适配层
- architecture — docs/architecture.md, 扩展新宿主
- testing — docs/development/testing.md, 真实 OpenCode v2 插件加载验证
- workflow — .github/workflows/ci.yml

## Notes

- Decision (2026-12-25): Story S1 先于 S2，以便先建立 OpenCode v2 真实宿主回归基线，再验证参考适配器骨架。
- Decision (2026-12-25): 参考骨架保持测试专用和宿主无关，不在本 epic 中选定或发布新的生产宿主。
- Decision (2026-12-25): 本 epic 的 risk 取子项最高值 medium，因为宿主注册错误会影响插件可用性但可从隔离测试恢复。
