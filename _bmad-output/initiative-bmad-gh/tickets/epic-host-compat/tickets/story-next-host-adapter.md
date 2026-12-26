---
tracker_id: "4"
id: 2
type: story
title: "下一个宿主适配层方案与骨架"
parent: epic-host-compat
covers: ["E01-REQ-04", "E01-REQ-05", "E01-REQ-06"]
okrs: ["OKR-1"]
invariants: ["INV-1", "INV-3"]
context: ["docs/architecture.md", ".opencode/plugins/bmad-gh.js", "tests/packaging.test.mjs", "tests/bmad-gh/skills.test.mjs", "package.json"]
after: ["3"]
assignee: ""
refined: true
hitl: false
risk: medium
remote: "https://github.com/wqwz111/bmad-gh/issues/4"
tracker_status: in-progress
---

# 下一个宿主适配层方案与骨架

## Description

本 story 为后续宿主建立宿主无关的适配契约、参考适配器骨架和隔离契约测试。骨架只验证发现、转换、注册与失败隔离边界，不新增生产宿主清单，也不改变 Codex 或 OpenCode v2 的现有行为。

## Requirements

- **E01-REQ-04 — 宿主适配契约：** WHEN 新宿主适配层接入 skills 目录，适配层 shall 通过统一的技能发现、frontmatter 解析、注册转换与失败隔离契约完成接入，且不得复制 skill 内容。
- **E01-REQ-05 — 参考骨架边界：** WHEN 参考适配器骨架在隔离临时包中运行，骨架 shall 仅通过公开契约注册全部 skill 条目，且不修改生产宿主清单。
- **E01-REQ-06 (OKR-1) — 兼容门禁：** WHEN CI 完成一次变更验证，CI shall 将参考适配器契约结果与现有宿主回归结果写入同一份可失败的门禁输出。

## Invariants & Boundaries

- Binding invariants: INV-1（单一事实源）, INV-3（宿主隔离）
- Must not change: 不新增生产宿主支持声明，不修改 Codex 或 OpenCode v2 的 manifest、入口导出与启动行为。
- Must not change: 参考适配器骨架保持测试专用，不出现在 npm 包发布文件中。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-04 | 在临时目录用参考适配器加载真实 skills 目录 | 所有 skill 由统一发现路径注册，未复制 SKILL.md 内容 | 隔离包契约测试 |
| E01-REQ-05 | 检查参考骨架的文件位置与 package.json files | 骨架不被 npm 包发布，生产宿主清单未变化 | 打包断言与 git diff 检查 |
| E01-REQ-06 | 运行现有宿主测试与参考适配器契约测试 | 两组结果出现在同一门禁摘要，任一失败时命令非零退出 | CI 与本地门禁测试 |

Verify: 在隔离临时包运行适配器契约测试，确认参考骨架发现并注册全部 skill，同时 npm test 证明 Codex 与 OpenCode v2 的清单和行为保持不变。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-host-compat/epic-host-compat.md, Requirements
- architecture — docs/architecture.md, 宿主适配层
- architecture — docs/architecture.md, 扩展新宿主
- testing — docs/development/testing.md, 基础检查
- package — package.json

## Notes

- Decision (2026-12-25): 参考骨架只交付宿主无关契约与测试示例，生产宿主选择另建 story，避免本 story 引入未验证的宿主承诺。
- Decision (2026-12-25): 本 story 在 Story 1.1 后启动，以复用已建立的 OpenCode v2 宿主回归基线。
