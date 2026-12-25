---
tracker_id: "6"
id: 2
type: story
title: "0.2.0 发布检查清单与自动化"
parent: epic-sync-release
covers: ["E02-REQ-04", "E02-REQ-05", "E02-REQ-06", "E02-REQ-08", "E02-REQ-09"]
okrs: ["OKR-2"]
invariants: ["INV-4"]
context: ["CONTRIBUTING.md", "docs/development/testing.md", "package.json", "package-lock.json", ".codex-plugin/plugin.json", ".agents/plugins/marketplace.json", "skills/bmod-bmad-gh/bmod.toml", ".github/workflows/ci.yml"]
after: ["5"]
assignee: ""
refined: true
hitl: true
risk: high
remote: "https://github.com/wqwz111/bmad-gh/issues/6"
tracker_status: backlog
---

# 0.2.0 发布检查清单与自动化

## Description

本 story 为 0.2.0 提供统一的发布前检查清单和自动化入口，自动核对版本声明、工作树、tag、测试与 BMAD 校验。自动化只输出可审阅报告；最终 push、tag 与 GitHub Release 由维护者在检查通过后显式执行。

## Requirements

- **E02-REQ-04 — 发布版本核对：** WHEN 维护者运行 0.2.0 发布前检查，检查器 shall 核对 package.json、package-lock.json、.codex-plugin/plugin.json、.agents/plugins/marketplace.json 与 skills/bmod-bmad-gh/bmod.toml 中的版本值。
- **E02-REQ-05 — 版本不一致阻断：** IF 任一版本声明不一致，THEN 发布前检查器 shall 以非零状态退出并列出不一致文件。
- **E02-REQ-06 — 发布门禁阻断：** IF 工作树不干净、目标 tag 已存在或必跑测试与 BMAD 校验失败，THEN 发布前检查器 shall 返回非零状态并列出全部阻断项。
- **E02-REQ-08 — 发布授权边界：** WHEN 发布前检查通过，自动化 shall 只输出可审阅发布清单，并将 push、tag 与 GitHub Release 保留为维护者显式操作。
- **E02-REQ-09 (OKR-2) — 发布检查报告：** WHEN 发布前检查完成，检查器 shall 输出机器可读的通过状态与阻断项列表，使本地和 CI 可以复用同一结果。

## Invariants & Boundaries

- Binding invariants: INV-4（发布授权）
- Must not change: 不在检查脚本中自动修改版本、创建提交、push、创建 tag 或 GitHub Release。
- Must not change: 当前插件版本保持 0.1.0；目标 0.2.0 只用于检查逻辑与测试夹具。
- Human step: 维护者在检查通过后审阅报告，并显式启用最终 push、tag 与 GitHub Release。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-04, E02-REQ-05 | 在临时仓库构造一致与单个文件不一致的版本清单 | 一致场景通过；不一致场景非零退出并列出全部不一致文件 | 临时仓库 CLI 测试 |
| E02-REQ-06 | 注入脏工作树、已存在目标 tag 与失败的必跑检查 | 命令非零退出，报告一次列出全部阻断项 | 临时仓库门禁测试 |
| E02-REQ-08 | 通过检查后核对 Git refs、tags、工作树与远端调用 | 只生成审阅清单，不触发 push、tag 或 Release | 副作用断言与 fake 命令测试 |
| E02-REQ-09 | 运行通过与阻断场景 | stdout 输出机器可读的 ok 状态与 blockers 列表 | JSON 报告契约断言 |

Verify: 在临时 Git 仓库中运行发布前检查命令，分别注入版本不一致、脏工作树与已存在 tag，确认返回非零并列出阻断项；通过场景确认没有创建 tag 或改变 Git 历史。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-sync-release/epic-sync-release.md, Requirements
- governance — CONTRIBUTING.md, 版本号一致性与 0.x 语义化
- governance — CONTRIBUTING.md, 发布 tag 与 release 流程
- testing — docs/development/testing.md, 基础检查
- architecture — docs/architecture.md, GitHub Actions 分工

## Notes

- Decision (2026-12-25): 0.2.0 发布检查只做只读验证和报告；修改版本、提交、push、tag 与 Release 仍由维护者显式执行。
- Decision (2026-12-25): 将维护者确认列为 hitl 步骤，自动化通过不等同于自动发布授权。
- Decision (2026-12-25): 本 story 在 Story 2.1 后启动，以复用稳定的 Story Sync 报告格式。
