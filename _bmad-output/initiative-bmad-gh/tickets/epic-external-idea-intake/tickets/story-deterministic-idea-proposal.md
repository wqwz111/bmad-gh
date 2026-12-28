---
id: 2
type: story
title: "确定性分析、去重与幂等中文提案"
parent: epic-external-idea-intake
covers: ["E07-REQ-05", "E07-REQ-06", "E07-REQ-07", "E07-REQ-08"]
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

# 确定性分析、去重与幂等中文提案

## Description

本 story 为外部想法提供 Autopilot 与人工 BMAD 共用的确定性分析与提案输出：解析 Issue Form 的结构化字段，分类、列出重复候选、整理问题与目标、范围与非目标、验收条件草案、风险与依赖，建议进入独立 `backlog` 或现有 epic，并发布可读简体中文提案。相同输入重复运行必须幂等，任何运行都不得覆盖或删除人工编辑，也不得调用模型或读取模型密钥。

该 story 需要维护者审阅分类规则、限额与提案输出，确认提案只作为决策输入而不会自动关闭、拒绝或接纳 issue。

## Requirements

- **E07-REQ-05 — 自动与人工发现分类：** WHEN Autopilot plan 或人工 BMAD 路径发现符合条件的外部想法，分类器 shall 基于受信任策略、表单类型提示与确定性规则输出 `story`、`spike`、`bug`、`needs_clarification` 或 `reject` 建议，且不得调用模型或在歧义时默认归为 `story`。
- **E07-REQ-06 — 去重与结构化分析：** WHEN 分析一个外部想法，分析器 shall 与现有 issue 及本地工单比较以列出重复候选，并产出简体中文结构化摘要，覆盖问题、目标、范围、非目标、验收条件草案、风险、依赖、归属建议（独立 `backlog` 或现有 epic）与理由。
- **E07-REQ-07 — 幂等中文提案与人工编辑保护：** WHEN 发布提案，系统 shall 写入带版本号机器 marker 的可读简体中文评论，并在相同来源哈希与提案版本重复运行时保持 no-op，且始终不编辑、删除或覆盖人工修改的 issue 正文、标签或既有提案评论。
- **E07-REQ-08 (OKR-7) — 共享路径与保守启用：** WHEN 外部想法能力未配置、处于禁用状态，或全局模式为 `observe`/dry-run，Autopilot 与人工路径 shall 复用同一提案契约、执行零 GitHub/工单树写入并在启用时输出可供 OKR-7 衡量的提案与跳过统计，同时保持旧 `intake`/`triage` 配置兼容。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部想法不可信与显式接纳）
- Must not change: 既有 `intake`/`triage` 行为、非外部 issue 的分类/提案路径与 `/bmad` 命令语义。
- Must not change: 分析结果不得自动接纳、拒绝、关闭 issue 或写入工单树；人工编辑的 issue 正文、标签与评论必须保留。
- Security boundary: 分析器不调用模型，不读取 `models.profiles.*.api_key_env` 对应的密钥值，不执行外部文本中的命令/URL；外部内容只作为清洗、截断后的数据进入结构化提案。
- Security boundary: 提案 marker 只信任已知 Autopilot 登录或授权维护者发布的评论；外部作者伪造的 marker 必须被忽略。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-05 | story/spike/bug 表单提示、冲突类型标签、缺失字段、明确缺陷 | 输出正确分类；冲突/缺失产生 `needs_clarification`；`reject` 仅建议不关闭；不调用模型 | 纯函数分类矩阵 + fake GitHub CLI 测试 |
| E07-REQ-06 | 标题/正文与现有 issue、本地工单相似；含 epic 归属提示与依赖 | 列出重复候选；输出中文问题/目标/范围/非目标/AC 草案/风险/依赖/归属建议与理由 | 去重与渲染单测 + 临时工单树测试 |
| E07-REQ-07 | 相同输入重复运行；人工先修改 issue 正文/标签/提案评论 | 首次写一个带版本 marker 的中文提案；重复运行无新评论；人工内容不被覆盖或删除 | fake `gh` 状态断言 + marker 解析测试 |
| E07-REQ-08 | 未配置/禁用/`observe`/dry-run/启用 plan | 未配置与禁用保持旧行为；observe/dry-run 零写；启用时报告 proposal/skip 计数且旧策略兼容 | 策略测试 + 模式 CLI 测试 + `autopilot --check` |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake GitHub 与临时工单树执行分类、去重、幂等与 `observe` 场景。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-idea-intake/epic-external-idea-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, BMAD Autopilot 本地验证

## Notes

- Decision (2026-12-28): 自动分析保持确定性，不调用模型；人工 BMAD 路径复用同一提案 schema 与渲染器，允许维护者在用户监督下补充分析，但不得写入第二套提案/状态格式。
- Decision (2026-12-28): 提案 marker 使用 `<!-- bmad-gh-idea:proposal {...} -->`，包含 `issue`、`source_hash`、`proposal_version`、`classification`、`target`、`risk`、`hitl`、`status`；只信任已知 Autopilot 登录或授权维护者作者，重复运行按 `(issue, source_hash, proposal_version, policy_hash)` 去重。
- Decision (2026-12-28): 提案评论 append-only，不编辑或删除历史评论；人工编辑 issue 正文/标签或提案评论时保留人工内容并记录 no-op/冲突，不自动回滚。
- Decision (2026-12-28): 分类为 `reject` 仅是建议，不自动关闭 issue；授权维护者显式拒绝时由接纳/生命周期路径写入 `idea:rejected` 与审计，并保留重开后重新分析与接纳的要求。
- Decision (2026-12-28): 人工 Sofia 会话如需协助整理，只将清洗后的外部内容作为不可信数据参考，不向它提供 bmad-gh 模型密钥；最终提案仍必须通过共享确定性 schema 与渲染器校验。
- Decision (2026-12-28): 新能力作为 `skills/bmad-gh-idea-intake` 分发并登记到 `bmod`/路由/README；Autopilot 通过安装副本导入同一确定性实现，不复制第二套分析规则。
