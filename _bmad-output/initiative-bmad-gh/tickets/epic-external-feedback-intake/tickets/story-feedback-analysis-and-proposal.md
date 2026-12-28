---
id: 2
type: story
title: "反馈分类分析、缺陷提案、去重与幂等中文输出"
parent: epic-external-feedback-intake
covers: ["E07-REQ-06", "E07-REQ-07", "E07-REQ-09"]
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

# 反馈分类分析、缺陷提案、去重与幂等中文输出

## Description

本 story 为外部反馈提供 Autopilot 与人工 BMAD 共用的确定性分析与提案基础：解析 Issue Form 的结构化字段，区分 bug、story、spike、需澄清、疑似重复与拒绝建议，抽取缺陷复现/预期/实际/环境版本/日志/严重程度与回归验收草案，列出重复候选，整理问题/目标/范围/非目标、风险、依赖与归属建议（独立 `backlog` 或现有 epic），并发布可读简体中文提案。相同输入重复运行必须幂等，任何运行都不得覆盖或删除人工编辑，也不得在确定性分析中调用模型或读取模型密钥。

该 story 需要维护者审阅分类规则、缺陷字段提取、重复边界与提案输出，确认提案只作为决策输入而不会自动关闭、拒绝、去重或接纳 issue。可选模型辅助路径由 story 7.3 单独实现，但必须复用本 story 的 schema、状态机与校验器。

## Requirements

- **E07-REQ-06 — 确定性分类与缺陷结构化：** WHEN 外部反馈通过限额与来源校验，确定性分析器 shall 基于受信任策略、表单结构与规则输出 `story`、`spike`、`bug`、`needs_clarification`、`duplicate_suspected` 或 `reject` 建议，并为 bug 提取复现步骤、预期/实际、环境/版本、日志摘要、影响/严重程度提示与可验证验收条件草案；字段缺失、信号冲突或分类歧义时输出 `needs_clarification`，不得默认归为 `story`。
- **E07-REQ-07 — 去重、风险与归属建议：** WHEN 分析外部反馈，分析器 shall 与现有 issue 及本地工单比较并列出带理由和置信度的重复候选，给出风险、`hitl`、依赖与目标位置建议（默认独立 `backlog` 或已存在且需求可验证的 epic），且不得自动关闭、合并、拒绝或接纳。
- **E07-REQ-09 — 幂等中文提案与人工编辑保护：** WHEN 发布提案，系统 shall 写入带版本号机器 marker 的可读简体中文提案（含分类、缺陷复现/环境/严重程度、重复候选、风险/`hitl`、依赖、目标与理由），在来源哈希、策略哈希、分析模式与 profile 相同时保持 no-op，且不编辑、删除或覆盖人工修改的 issue 正文、标签或既有评论。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 `intake`/`triage` 行为、非外部反馈 issue 的分类/提案路径与 `/bmad` 命令语义。
- Must not change: 分析结果不得自动接纳、拒绝、去重、关闭 issue 或写入工单树；人工编辑的 issue 正文、标签与评论必须保留。
- Security boundary: 本 story 的确定性分析器不调用模型，不读取 `models.profiles.*.api_key_env` 对应的密钥值，不执行外部复现命令/脚本/URL；外部内容只作为清洗、截断后的数据进入结构化提案。
- Security boundary: 提案 marker 只信任已知 Autopilot 登录、当前 token viewer 或授权维护者发布的评论；外部作者伪造的 marker 必须被忽略。
- Security boundary: 高置信重复只产生 `duplicate_suspected` 建议，不自动关闭或合并；`reject` 只产生建议，不自动关闭；任何冲突或字段缺失都进入 `needs_clarification` 而不是猜测类型。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-06 | bug 表单含复现/预期/实际/环境/日志/严重程度；缺复现或缺环境；功能建议与 spike 表单；类型提示冲突；明确重复/拒绝信号 | bug 输出缺陷提案与回归验收草案；缺失/冲突进入 `needs_clarification`；功能建议与 spike 分别映射 `story`/`spike`；不调用模型，不执行复现命令；`reject` 仅建议不关闭 | 纯函数分类矩阵 + fake GitHub CLI + 临时工单树测试 |
| E07-REQ-07 | 标题/复现/堆栈与现有 issue、本地工单相似；提供 epic/covers 目标或无效目标 | 列出重复候选、理由与置信度；高置信时输出 `duplicate_suspected` 而不关闭；输出风险/`hitl`/依赖/目标建议，无效 epic fail-closed | 去重与渲染单测 + 临时工单树 + fake GitHub 测试 |
| E07-REQ-09 | 相同输入与策略/profile 重复运行；人工先修改 issue 正文/标签/提案评论 | 首次写一个带版本 marker 的中文提案；重复运行无新评论；人工内容不被覆盖、删除或回滚；来源变化生成新提案而不覆盖旧评论 | fake `gh` 状态断言 + marker/哈希解析测试 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake GitHub 与临时工单树执行分类、bug 提案、去重、幂等与 `observe` 场景。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-intake/epic-external-feedback-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, BMAD Autopilot 本地验证

## Notes

- Decision (2026-12-28): 确定性分类器输出 `story|spike|bug|needs_clarification|duplicate_suspected|reject`；字段缺失、表单类型冲突或无法唯一判断时进入 `needs_clarification`，不默认归为 `story`；`reject` 与 `duplicate_suspected` 都只是建议，不自动关闭或去重。
- Decision (2026-12-28): bug 提案必须提取复现步骤、预期/实际、环境/版本、日志摘要与影响/严重程度提示，并将外部严重程度映射为待确认风险/`hitl` 建议；安全、数据丢失、严重回归或范围不清时默认高风险并建议 `hitl=true`。验收条件草案必须要求安全、可复现的回归测试，而非执行外部提供的命令。
- Decision (2026-12-28): 外部提供的 P0-P3/blocker/high 等严重程度仅作为不可信提示，不自动写入既有 `P0`-`P3` 或风险标签；提案记录建议严重程度、风险/`hitl` 与理由，接纳时由确定性策略和维护者确认。
- Decision (2026-12-28): 去重仅比较受控的标题/正文摘要、堆栈指纹、环境版本与已有 issue/本地工单，列出候选和理由；高置信重复进入 `duplicate_suspected`，维护者必须显式接纳为独立工单或另行关闭为重复。
- Decision (2026-12-28): 提案 marker 使用 `<!-- bmad-gh-feedback:proposal {...} -->`，包含 `issue`、`source_hash`、`policy_hash`、`proposal_version`、`analysis_mode`、`model_profile`、`classification`、`bug`、`duplicate_candidates`、`risk`、`hitl`、`target` 与 `status`；只信任已知 Autopilot 登录或授权维护者作者，重复运行按完整哈希去重。
- Decision (2026-12-28): 提案评论 append-only，不编辑或删除历史评论；人工编辑 issue 正文/标签或提案评论时保留人工内容并记录 no-op/冲突，不自动回滚。状态标签仅在 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 间互斥切换，不叠加。
- Decision (2026-12-28): 人工 Sofia 路径复用同一 schema、校验器与渲染器；人工编辑过的提案可以作为后续修订基础，但必须重新通过确定性校验并生成新的提案哈希，不能绕过接纳复核。
