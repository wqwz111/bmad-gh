---
tracker_id: "20"
id: 1
type: story
title: "Issue 自动分诊与类型标签映射"
parent: epic-autopilot-intake
covers: ["E03-REQ-01", "E03-REQ-02", "E03-REQ-03", "E03-REQ-04", "E03-REQ-05", "E03-REQ-06"]
okrs: ["OKR-3"]
invariants: ["INV-5"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-autopilot/references/autonomy-model.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "docs/reference/autopilot.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: []
assignee: ""
refined: true
hitl: true
risk: high
tracker_status: backlog
remote: "https://github.com/wqwz111/bmad-gh/issues/20"
---

# Issue 自动分诊与类型标签映射

## Description

本 story 为 Autopilot 增加可配置的 BMAD 类型标签映射与确定性 issue 分诊。`story`、`spike`、`bug` 是叶子类型，`epic` 是容器类型；缺少类型标签的手工 issue 只有在显式 opt-in、作者权限与确定性规则同时满足时才会补标签并进入工单树，避免无关 issue 被误收。

## Requirements

- **E03-REQ-01 — 类型标签映射：** WHEN Autopilot 解析 issue，配置的类型标签映射 shall 识别 `story`、`spike`、`bug` 叶子类型及 `epic` 容器类型；多个类型冲突时 shall 不猜测类型。
- **E03-REQ-02 — 显式授权确定性分诊：** WHEN 手工 issue 缺少类型标签且带显式 opt-in 标签、作者关联满足配置权限且仅一条规则匹配，Autopilot shall 在非 `observe` 模式补充对应类型标签并允许进入 intake；不得默认补 `story`。
- **E03-REQ-03 — 容器类型处理：** WHEN issue 映射或分诊为 `epic`，Autopilot shall 将其视为容器并跳过叶子工单创建，不将其伪装成 `story`。
- **E03-REQ-04 — 向后兼容与保守默认：** VERIFY `intake.mode` 与 `require_labels` 保持既有语义；未启用类型映射或分诊时保持旧行为。安装模板保持 `mode = "observe"`，多类型映射与 `opt_in` 分诊仍需逐 issue 显式 opt-in、作者白名单与唯一规则；本仓策略通过 `mode = "auto"` 显式启用同一结构，不自动接纳无类型或未授权 issue。
- **E03-REQ-05 — 幂等与人工标签保护：** WHEN 分诊已补充类型标签，或维护者人工修改标签与 issue 正文，Autopilot shall 不重复写入、不覆盖人工类型标签或 issue 正文。
- **E03-REQ-06 (OKR-3) — 模式与安全边界：** VERIFY `observe` 只报告计划且不修改 issue/工单，`assist` 与 `auto` 在授权范围内补标签并建立工单，模型密钥与推送密钥不进入 plan 或不可信 issue 内容执行路径。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）
- Must not change: 既有 `intake.mode = "off" | "labeled" | "milestone" | "all"` 与 `require_labels` 的 AND 门禁语义。
- Must not change: 不覆盖人工设置的标题/正文/类型标签；分诊只补充缺失的类型标签并保持幂等。
- Security boundary: `observe` 和 dry-run 不修改 GitHub issue 或工单树；plan 不读取模型密钥，不调用模型；`epic` 永不创建叶子工单。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-01 | 带 story/spike/bug/epic 标签或标签别名 | 映射到规范类型；epic 不建叶子；冲突不猜测 | 策略与真实 CLI 边界测试 |
| E03-REQ-02 | 授权作者、带 opt-in 标签、规则唯一命中的无类型 issue | assist/auto 补上对应标签并创建正确类型工单入口；无规则/冲突不补 story | fake gh/uv 真实 CLI 测试 |
| E03-REQ-03 | 显式 epic 或规则分诊为 epic | 只识别容器并跳过叶子工单，不生成 story | 真实 CLI 边界测试 |
| E03-REQ-04 | 旧策略仅配置 `require_labels = ["story"]` 或 broad mode | 行为兼容；模板保持 observe 与保守策略 | 策略兼容与模板断言 |
| E03-REQ-05 | 连续运行 plan，或 issue 已有人工标签/正文 | 第二次无重复标签/评论；正文和人工标签不变 | 幂等与差异断言 |
| E03-REQ-06 | 同一 opt-in issue 在 observe/assist/auto 运行 | observe 无写操作；assist 只补标签/建工单不自动消费；auto 可选中；密钥不进 plan/Codex | 模式差异与密钥隔离测试 |

Verify: 运行 `npm test` 与 `npm run check`，并验证计划报告、fake gh/uv 调用序列、issue 标签、工单树与模板/安装副本一致性。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md, Requirements
- architecture — docs/architecture.md, GitHub Actions 分工
- reference — docs/reference/autopilot.md, 策略字段与安全边界
- testing — docs/development/testing.md, Autopilot 回归

## Notes

- Decision (2026-12-26): 采用 `[intake.type_labels]` 与 `[intake.triage]` 配置；类型映射支持别名，分诊规则为大小写不敏感的确定性包含匹配，不执行模型。
- Decision (2026-12-26): `require_labels` 继续作为 AND 门禁保留；要接纳全部叶子类型，维护者显式清空 `require_labels` 并依靠 `type_labels` 限制 intake。
- Decision (2026-12-26): 分诊默认要求显式 opt-in 标签与 `OWNER`/`MEMBER` 作者关联，`epic` 仅记录容器语义并跳过叶子工单。
