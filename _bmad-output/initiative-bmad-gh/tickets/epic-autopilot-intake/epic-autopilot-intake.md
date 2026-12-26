---
tracker_id: "19"
remote: "https://github.com/wqwz111/bmad-gh/issues/19"
type: epic
title: "Autopilot 受控 Intake 与分诊"
parent: initiative-bmad-gh
covers: ["CAP-3"]
okrs: ["OKR-3"]
invariants: ["INV-5"]
sources: []
companions: []
after: []
status: done
refined: true
risk: high
---

# Autopilot 受控 Intake 与分诊

## Description

本 epic 让 Autopilot 不再只接受单一 `story` 标签，而是通过可配置的类型标签映射和显式授权确定性分诊，把值得处理的 `story`、`spike`、`bug` issue 送入工单树，并明确把 `epic` 作为容器类型排除在叶子工单自动创建之外。

## Outcome

维护者可以用显式 opt-in 和确定性规则安全的接纳缺少类型标签的手工 issue；无关或未授权 issue 不会被误收，`observe` 模式不写入 GitHub，`epic` 不会被伪装成叶子工单。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-3 | Autopilot 受控 intake 与类型分诊的可审计性 | 只接纳 `story` 标签，其他类型和缺标签 issue 被静默忽略 | 类型标签映射覆盖 `story`/`spike`/`bug`，显式 opt-in 分诊可补标签并进入工单树，`epic` 保持容器语义 | 类型冲突、未授权与无规则命中均 fail-closed，`observe` 无写操作 | 作者权限、显式 opt-in、幂等、最小权限与真实边界测试全部通过 | Autopilot plan 报告与回归测试 | S1 |

## Invariants

- **INV-5 — 显式授权与最小暴露：** Autopilot 分诊 shall 仅在显式 opt-in、作者权限与确定性规则同时满足时修改 issue 或建立工单；模型密钥不得进入 plan 或不可信 issue 执行路径，推送密钥只允许进入 plan/sync checkout 认证，不得进入 plan/consume 引擎进程环境、Codex 子进程或 artifact。

## Requirements

- **E03-REQ-01 — 类型标签映射：** WHEN Autopilot 解析 issue，配置的类型标签映射 shall 识别 `story`、`spike`、`bug` 叶子类型及 `epic` 容器类型；多个类型冲突时 shall 不猜测类型。
- **E03-REQ-02 — 显式授权确定性分诊：** WHEN 手工 issue 缺少类型标签且带显式 opt-in 标签、作者关联满足配置权限且仅一条规则匹配，Autopilot shall 在非 `observe` 模式补充对应类型标签并允许进入 intake；不得默认补 `story`。
- **E03-REQ-03 — 容器类型处理：** WHEN issue 映射或分诊为 `epic`，Autopilot shall 将其视为容器并跳过叶子工单创建，不将其伪装成 `story`。
- **E03-REQ-04 — 向后兼容与保守默认：** VERIFY `intake.mode` 与 `require_labels` 保持既有语义；未启用类型映射或分诊时保持旧行为。安装模板保持 `mode = "observe"`，多类型映射与 `opt_in` 分诊仍需逐 issue 显式 opt-in、作者白名单与唯一规则；本仓策略通过 `mode = "auto"` 显式启用同一结构，不自动接纳无类型或未授权 issue。
- **E03-REQ-05 — 幂等与人工标签保护：** WHEN 分诊已补充类型标签，或维护者人工修改标签与 issue 正文，Autopilot shall 不重复写入、不覆盖人工类型标签或 issue 正文。
- **E03-REQ-06 (OKR-3) — 模式与安全边界：** VERIFY `observe` 只报告计划且不修改 issue/工单，`assist` 与 `auto` 在授权范围内补标签并建立工单，模型密钥与推送密钥不进入 plan 或不可信 issue 内容执行路径。

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** story-issue-auto-triage | 用可配置类型映射、显式 opt-in 确定性分诊、容器跳过与安全回归覆盖手工 issue intake | E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-05, E03-REQ-06 | INV-5 | OKR-3 |

## Done when

- `story`/`spike`/`bug` 标签映射与 `epic` 容器识别均有真实行为测试；冲突映射不进入 intake。
- 授权作者创建、带显式 opt-in 且规则唯一命中的无类型 issue 在 `assist`/`auto` 中获得类型标签并建立正确类型的工单；未授权、无规则或 `observe` 不写入。
- `epic` 永不生成叶子工单；人工类型标签与 issue 正文不被覆盖，重复运行保持幂等。
- 模板、skills 与 docs 说明配置、迁移、安全边界与模式差异，并且模型密钥/推送密钥隔离测试通过。

## Boundaries

- Non-goal: 不在 plan 阶段调用模型或向不可信 issue 内容执行路径暴露模型密钥。
- Non-goal: 不自动将 `epic` 拆分为子工单，也不修改现有 GitHub issue 标题/正文。
- Non-goal: 不把 `CONTRIBUTOR` 或未知作者设为默认分诊授权；默认只允许 `OWNER` 与 `MEMBER`。
- Touch point: skills/bmad-gh-autopilot/scripts/autopilot.mjs — intake 类型映射与确定性分诊；owner: epic-autopilot-intake。
- Touch point: skills/bmad-gh-autopilot/assets/gh-autopilot.toml 与 _bmad/custom/gh-autopilot.toml — 分诊策略与保守默认；owner: epic-autopilot-intake。
- Touch point: skills/bmad-gh-autopilot/SKILL.md 与 docs/reference/autopilot.md — 配置、迁移与安全说明；owner: epic-autopilot-intake。

## References

- parent — _bmad-output/initiative-bmad-gh/initiative-bmad-gh.md, Capabilities
- architecture — docs/architecture.md, GitHub Actions 分工
- reference — docs/reference/autopilot.md, 策略字段与安全边界
- testing — docs/development/testing.md, Autopilot 回归

## Notes

- Decision (2026-12-26): 使用 `[intake.type_labels]` 映射规范类型到标签别名，并用 `[intake.triage]` 的 opt-in 标签、作者关联白名单与确定性规则处理缺标签 issue。
- Decision (2026-12-26): 分诊在 plan 阶段确定性执行，不调用 `models.roles.triage`；该角色保留策略兼容，模型密钥仍只注入 consume。
- Decision (2026-12-26): `epic` 仅作为容器识别与跳过，不生成叶子工单；需要拆分时由维护者通过 Sofia 手工规划。
