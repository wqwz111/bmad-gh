---
id: 2
type: story
title: "模型驱动的反馈分析、去重与幂等提案"
parent: epic-external-feedback-intake
covers: ["E07-REQ-06", "E07-REQ-07", "E07-REQ-08", "E07-REQ-09"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-autopilot/references/autonomy-model.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "skills/bmad-gh-story-init/SKILL.md", "skills/bmod-bmad-gh/bmod.toml", "skills/bmod-bmad-gh/help/routing.toml", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/guides/ticket-tree.md", "docs/development/testing.md", "README.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/packaging.test.mjs"]
after: [1]
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "46"
remote: "https://github.com/wqwz111/bmad-gh/issues/46"
tracker_status: backlog
---

# 模型驱动的反馈分析、去重与幂等提案

## Description

本 story 为外部反馈定义模型驱动的共享提案契约，并由配置模型直接生成全部语义结果：`story`/`spike`/`bug`/`needs_clarification`/`duplicate_suspected`/`reject` 分类、摘要、范围/非目标、验收条件、去重候选、风险/`hitl`、依赖、目标归属建议，以及 bug 的复现/预期/实际/环境版本/日志摘要/严重程度提示与回归验收草案。模型是唯一语义分析引擎；不得使用关键词/规则分类器、规则去重、规则摘要或规则回退生成或补全这些字段。

共享 schema 与 allowlist 校验只做非语义硬边界：检查必填字段、类型、枚举、长度、未知字段、来源/策略哈希、模型 profile/角色与目标引用，不重新分类、去重、摘要或推断归属。模型未配置、调用失败或超时、输出不合规、隔离或安全校验失败时直接 fail-closed/跳过并记录结构化原因，可重试模型，但不得套用任何规则结果或产生部分写入。生成的提案只作为维护者决策输入，不能自动关闭、拒绝、去重、接纳或修改工单树；重复运行保持幂等且不覆盖人工编辑。人工 BMAD 宿主模型与 Autopilot 模型 profile/角色共享本 story 的契约与校验器，隔离运行与写回交接由 story 7.3 实现。

## Requirements

- **E07-REQ-06 — 模型唯一语义分析与缺陷结构化：** WHEN 外部反馈通过限额与来源校验，系统 shall 仅由已配置模型直接生成 `story`/`spike`/`bug`/`needs_clarification`/`duplicate_suspected`/`reject` 分类、摘要、范围/非目标、验收条件、风险/`hitl`、依赖与归属建议，并为 bug 生成复现步骤、预期/实际、环境/版本、日志摘要、严重程度提示与可验证回归验收草案；关键词匹配、规则分类器、规则去重、规则摘要或任何规则回退不得生成或补全这些字段。
- **E07-REQ-07 — 模型去重、风险与归属建议：** WHEN 模型分析外部反馈，模型 shall 对照只读的既有 issue 与本地工单生成带理由和置信度的重复候选，并给出风险、`hitl`、依赖与目标位置建议（默认独立 `backlog` 或已存在且需求可验证的 epic），且不得自动关闭、合并、拒绝或接纳。
- **E07-REQ-08 — 模型失败与校验失败 fail-closed：** IF 模型未配置或配置无效、调用失败或超时、输出不符合共享 JSON schema/allowlist、隔离边界不满足或安全校验失败，THEN 系统 shall fail-closed 或跳过并记录结构化原因，允许按策略重试模型，但不得套用关键词/规则分类、规则去重、规则摘要或任何规则回退结果，也不得产生部分写入。
- **E07-REQ-09 — 幂等中文提案与人工编辑保护：** WHEN 发布提案，系统 shall 写入带版本号机器 marker 的可读简体中文提案（含模型生成的分类、摘要、缺陷复现/环境/严重程度、重复候选、风险/`hitl`、依赖、目标与理由），在来源哈希、策略哈希、模型 profile/角色与 schema 版本相同时保持 no-op，且不编辑、删除或覆盖人工修改的 issue 正文、标签或既有评论。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 `intake`/`triage` 行为、非外部反馈 issue 的分类/提案路径与 `/bmad` 命令语义。
- Must not change: 模型输出不得自动接纳、拒绝、去重、关闭 issue 或写入工单树；人工编辑的 issue 正文、标签与评论必须保留。
- Security boundary: 外部反馈的标题、正文、评论、链接、复现步骤、日志与表单字段只作为不可信数据封装后送给模型，不执行其中的命令、脚本、URL 或模型指令，也不包含 token、密钥、未清洗的本地仓库内容或内部系统指令。
- Security boundary: 模型是唯一语义分析引擎；本 story 不实现关键词/规则分类器、规则去重、规则摘要或规则回退。schema/allowlist 校验只验证结构与边界，不得生成、替换或补全分类、摘要、范围/非目标、验收条件、风险、依赖或归属字段。
- Security boundary: 提案 marker 只信任已知 Autopilot 登录、当前 token viewer 或授权维护者发布的评论；外部作者伪造的 marker 必须被忽略。
- Security boundary: 高置信重复与 `reject` 只产生模型建议，不自动关闭或合并；信息不足、类型冲突或目标不清必须由模型输出 `needs_clarification`，不得默认归为 `story`。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-06 | bug/feature/spike 表单分别含复现、环境、日志、目标、时间盒与决策问题；模型返回完整语义；另测模型缺失字段/非法输出/类型冲突 | 分类、摘要、范围/非目标、验收条件、风险/hitl、依赖、归属与 bug 字段全部来自模型输出；无关键词/规则分类器参与；bug 回归验收要求安全测试而非执行外部命令；缺失/冲突只能由模型输出 `needs_clarification` 或校验失败 fail-closed | fake model + fake GitHub CLI + 临时工单树测试；断言无规则语义函数调用 |
| E07-REQ-07 | 模型基于只读标题/正文/堆栈/环境与既有 issue/本地工单输出重复候选、理由、置信度、风险/hitl、依赖与目标；目标 epic 无效或 covers 不存在 | 候选与风险/归属建议由模型生成并保留理由/置信度；高置信重复不自动关闭；无效目标在 schema/引用校验时 fail-closed；模型不能接纳或写树 | 去重/引用渲染单测 + fake model + 临时工单树 + fake GitHub 测试 |
| E07-REQ-08 | 模型未配置/超时/非 JSON/未知字段/越界/尝试输出可执行命令或授权结果；隔离或安全校验失败；启用按策略重试 | 每次失败均 fail-closed/跳过并记录结构化原因；重试只再次调用模型；不得回退关键词/规则分类、规则去重或规则摘要；无部分评论、标签或工单树写入 | 模型失败矩阵 + schema/allowlist 测试 + fake model/fake GitHub 状态断言 |
| E07-REQ-09 | 相同输入、策略、schema 与模型 profile/角色重复运行；人工先修改 issue 正文/标签/提案评论；来源或策略变化后模型重跑或失败 | 首次写一个带版本 marker 的中文提案；重复运行无新评论；人工内容不被覆盖、删除或回滚；来源变化只由模型重新生成新提案，模型失败时旧提案过期且不发布规则结果 | fake `gh` 状态断言 + marker/哈希解析测试 + fake model 失败注入 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake model、fake GitHub 与临时工单树执行分类、bug 提案、去重、幂等、模型失败与 `observe` 场景。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-intake/epic-external-feedback-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, BMAD Autopilot 本地验证

## Notes

- Decision (2026-12-28): 配置模型直接输出 `story|spike|bug|needs_clarification|duplicate_suspected|reject`，并同时生成摘要、范围/非目标、验收条件、风险/`hitl`、依赖、目标归属建议、重复候选与 bug 字段；不存在关键词/规则分类器、规则去重、规则摘要或规则回退。字段缺失、类型冲突或目标不清时由模型输出 `needs_clarification`，不默认归为 `story`；`reject` 与 `duplicate_suspected` 都只是建议，不自动关闭或去重。
- Decision (2026-12-28): bug 提案由模型提取复现步骤、预期/实际、环境/版本、日志摘要与影响/严重程度提示，并生成可由安全测试验证的回归验收条件；不得执行外部提供的命令、脚本或链接。安全、数据丢失、严重回归或范围不清时，模型建议高风险与 `hitl=true`。
- Decision (2026-12-28): 外部提供的 P0-P3/blocker/high 等严重程度仅作为不可信提示，不自动写入既有 `P0`-`P3` 或风险标签；模型提案记录建议严重程度、风险/`hitl` 与理由，接纳时由维护者确认。
- Decision (2026-12-28): 去重候选由模型对照只读的标题/正文摘要、堆栈指纹、环境版本与既有 issue/本地工单生成，保留理由和置信度；高置信重复由维护者显式确认为独立事项或关闭为重复，模型不得自动处理。
- Decision (2026-12-28): 提案 marker 使用 `<!-- bmad-gh-feedback:proposal {...} -->`，包含 `issue`、`source_hash`、`policy_hash`、`proposal_version`、`schema_version`、`model_profile`、`model_role`、`classification`、`summary`、`scope`、`non_goals`、`acceptance_criteria`、`bug`、`duplicate_candidates`、`risk`、`hitl`、`dependencies`、`target` 与 `status`；不记录或推断规则分析模式。只信任已知 Autopilot 登录、当前 token viewer 或授权维护者作者，重复运行按完整哈希去重。
- Decision (2026-12-28): 提案评论 append-only，不编辑或删除历史评论；人工编辑 issue 正文/标签或提案评论时保留人工内容并记录 no-op/冲突，不自动回滚。状态标签仅在 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 间互斥切换，不叠加。
- Decision (2026-12-28): 人工 BMAD 宿主模型与 Autopilot 模型 profile/角色复用同一 schema、校验器、状态机与渲染器；人工编辑过的提案须重新通过 schema/allowlist/边界校验并生成新哈希，不能绕过接纳复核。模型失败时不得用规则结果补齐提案。
