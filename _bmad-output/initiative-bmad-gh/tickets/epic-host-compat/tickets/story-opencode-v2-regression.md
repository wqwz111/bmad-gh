---
tracker_id: "3"
id: 1
type: story
title: "OpenCode v2 技能注册回归测试"
parent: epic-host-compat
covers: ["E01-REQ-01", "E01-REQ-02", "E01-REQ-03", "E01-REQ-06"]
okrs: ["OKR-1"]
invariants: ["INV-1", "INV-3"]
context: [".opencode/plugins/bmad-gh.js", "tests/packaging.test.mjs", "docs/development/testing.md", ".github/workflows/ci.yml", "package.json"]
after: []
assignee: ""
refined: true
hitl: false
risk: medium
remote: "https://github.com/wqwz111/bmad-gh/issues/3"
tracker_status: backlog
---

# OpenCode v2 技能注册回归测试

## Description

本 story 让维护者能在隔离环境中用真实 OpenCode v2 宿主和 npm pack 产物重复验证 bmad-gh 的技能注册。现有 fake-host 单元测试继续覆盖解析细节，本 story 补齐真实宿主加载、失败隔离与 CI 可见性，使发布前能够判断宿主兼容是否成立。

## Requirements

- **E01-REQ-01 — OpenCode v2 技能发现：** WHEN OpenCode v2 从隔离安装的打包产物加载 bmad-gh 插件，插件 shall 注册 skills 目录下的全部 SKILL.md 条目。
- **E01-REQ-02 — 注册载荷完整性：** WHEN 插件完成一个 skill 条目的注册，注册条目 shall 包含稳定 id、非空 description、SKILL.md 绝对路径与去除 frontmatter 的正文 content。
- **E01-REQ-03 — 单点失败隔离：** IF 测试宿主拒绝或插件无法解析一个 skill 条目，THEN 插件 shall 记录包含该 skill id 的错误并继续注册其余条目。
- **E01-REQ-06 (OKR-1) — 兼容门禁：** WHEN CI 完成一次变更验证，CI shall 记录 OpenCode v2 宿主回归结果，并在结果失败时阻断合并。

## Invariants & Boundaries

- Binding invariants: INV-1（单一事实源）, INV-3（宿主隔离）
- Must not change: skills 目录中的 SKILL.md 正文、Codex 清单、BMAD 模块清单与现有 fake-host 解析用例。
- Must not change: 不用 fake-host 结果替代真实 OpenCode v2 加载证据；真实宿主不可用时 CI 必须明确失败或标记环境阻断。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-01 | 在隔离目录解包 npm pack 产物并启动 OpenCode v2 | 全部 `skills/*/SKILL.md` 条目（当前 10 个）完成注册，插件启动日志无 error | 真实 OpenCode v2 宿主 smoke |
| E01-REQ-02 | 读取真实宿主注册清单 | 每个条目包含稳定 id、非空 description、绝对路径且 content 不含 frontmatter | 宿主 smoke 断言 |
| E01-REQ-03 | 注入一个无法解析的临时 skill 条目 | 其余 skill 继续注册，诊断包含坏条目 id 和错误原因 | 负向宿主契约测试 |
| E01-REQ-06 | 运行通过场景与故意失败场景的 CI 门禁 | 报告记录 OpenCode v2 状态，失败场景返回非零并阻断合并 | CI workflow 验证 |

Verify: 在隔离环境执行 OpenCode v2 真实宿主 smoke，确认打包产物注册全部 `skills/*/SKILL.md` 载荷完整（当前 10 个）；注入单个坏 skill 后其余 skill 仍注册并输出对应 id。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-host-compat/epic-host-compat.md, Requirements
- architecture — docs/architecture.md, OpenCode v2
- testing — docs/development/testing.md, 真实 OpenCode v2 插件加载验证
- package — package.json
- workflow — .github/workflows/ci.yml

## Notes

- Decision (2026-12-25): 使用真实 OpenCode v2 隔离宿主 smoke 补充现有 fake-host 测试，不重复已有 YAML frontmatter 解析和跨工作目录导入用例。
