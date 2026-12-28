---
id: 1
type: story
title: "显式接纳闸门与分类型事务性落地"
parent: epic-external-feedback-acceptance
covers: ["E08-REQ-01", "E08-REQ-02", "E08-REQ-03", "E08-REQ-04"]
okrs: ["OKR-8"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["_bmad/method/scripts/tickets.py", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/guides/ticket-tree.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/sync-github-status.test.mjs", "tests/bmad-gh/sync-issue-content.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: []
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "47"
remote: "https://github.com/wqwz111/bmad-gh/issues/47"
tracker_status: backlog
---

# 显式接纳闸门与分类型事务性落地

## Description

本 story 为准备就绪的外部反馈提案建立可验证的显式接纳闸门：新增 `/bmad accept-feedback <story|spike|bug>`，只有默认 `OWNER`/`MEMBER` 或显式配置的允许关联能够触发，外部作者、模型建议与未验证来源永远不能自我接纳。接纳前以确定性策略复核来源元数据、提案哈希/版本、请求类型、目标与重复候选，并在共享锁下记录审计，以事务方式在独立 `backlog` 创建对应的 refined `story`/`spike`/`bug` 工单；在 tracker 映射和 GitHub 镜像写入成功前保持不可执行。重复或并发运行最多产生一个工单。

该 story 需要维护者审阅接纳允许列表、类型确认规则与审计字段，执行一次真实 GitHub 边界演练，并确认既有 `/bmad accept` 只用于无 merged PR 的 completed 关闭。

## Requirements

- **E08-REQ-01 — 授权显式接纳：** WHEN 维护者通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳准备就绪的外部反馈提案，接纳核心 shall 仅在执行者 `author_association`/仓库权限属于配置允许列表（默认 `OWNER`/`MEMBER`，外部关联永不允许）且动作来源评论真实存在时执行接纳。
- **E08-REQ-02 — 接纳前复核与 fail-closed：** IF 接纳未授权、来源/作者元数据无法验证、提案缺失/过期/与当前来源哈希不一致、类型/目标歧义、存在未处理的高置信重复候选或人工编辑冲突，THEN 接纳核心 shall 拒绝并记录结构化原因，且不修改工单、标签、评论或 issue 状态。
- **E08-REQ-03 — 审计、幂等与并发：** WHEN 接纳运行，接纳核心 shall 通过共享锁串行化人工与 Autopilot 动作，每个来源 issue 最多创建一个工单，并在可信审计 marker 与本地工单 Notes 记录执行者、`author_association`、时间、提案哈希/版本、分析模式/profile、请求类型、目标与工单 ref。
- **E08-REQ-04 — 事务性分类型工单落地：** WHEN 接纳通过复核，接纳核心 shall 在共享锁下于独立 `backlog` 创建对应类型工单并在 tracker 映射与 GitHub 镜像成功前保持 `refined: false` 与不可执行，成功后原子切换为 refined，bug 工单包含清洗后的复现/预期/实际/环境版本/日志摘要、严重程度与回归验收条件，spike 工单包含问题/时间盒/决策产出，story 工单包含范围/非目标与 EARS 验收条件。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 `/bmad accept` 只接受无 merged PR 的 completed 关闭；未授权命令仍被忽略并审计。
- Must not change: `tickets.py` 既有 `add`/`pull`/`mirror`/`status` 契约与现有 `intake`/`triage` 行为；不引入第二套状态或映射。
- Must not change: 接纳失败或中断时不得留下可执行工单；`observe`/dry-run 不修改工单树、issue 标签或评论；模型不能触发接纳。
- Security boundary: 仅可信 bot 或授权维护者的 `bmad-gh-feedback:accept` marker 可被读取；外部作者伪造 marker 或评论必须忽略；外部内容不进入 shell 拼接或模型路径。
- Security boundary: 默认 `OWNER`/`MEMBER`，`COLLABORATOR` 必须显式配置，`NONE`/`CONTRIBUTOR`/`FIRST_TIME_CONTRIBUTOR`/`FIRST_TIMER` 等外部关联在策略校验阶段拒绝；被接纳类型必须由维护者显式确认。
- Security boundary: bug 的复现步骤、环境/版本、日志与严重程度仅为待确认数据；不得执行外部复现命令或脚本，回归测试必须由实现阶段在安全测试环境中独立编写。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-01 | `OWNER`/`MEMBER` 评论 `/bmad accept-feedback bug`；外部作者与 `COLLABORATOR` 默认配置；仅添加 `feedback:proposed` 或模型建议 | 仅默认允许关联与真实评论触发接纳；外部/未授权不执行；`COLLABORATOR` 仅显式配置后生效；标签、模型或外部评论不接纳；`/bmad accept` 旧语义不变 | 权限矩阵单测 + fake `gh` CLI 测试 |
| E08-REQ-02 | 未授权、缺失/过期 proposal、来源哈希变化、bug 缺复现/环境、类型/目标歧义、未处理高置信重复、人工编辑冲突 | 返回结构化拒绝原因；工单树、issue 标签、评论与状态均无变化；不默认 `story` | 失败注入测试 + 临时工单树快照比较 + 哈希矩阵 |
| E08-REQ-03 | 相同接纳评论重复触发；人工与 Autopilot 同时接纳 | 共享物理 store 锁串行；仅一个工单与一个映射；审计含 actor/association/source/time/proposal_hash/analysis_mode/model_profile/requested_type/target/ref | 并发 CLI/纯函数测试 + fake GitHub 状态断言 |
| E08-REQ-04 | 有效 bug/spike/story proposal 分别接纳；模拟 mirror/标签写入失败后重试 | bug 生成含复现/环境/严重程度/回归 AC 的 refined backlog 工单；spike/story 生成各自字段；失败时保持不可执行且可重试；`tickets.py status/trace` 清洁 | 真实临时 `_bmad` 工单树 + fake `uv`/`gh` 端到端测试 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并在隔离临时工单树中用 fake GitHub 执行授权、并发、失败回滚、分类型材料化与审计断言。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-acceptance/epic-external-feedback-acceptance.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 人工命令与权限
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- guide — docs/guides/ticket-tree.md, 状态生命周期
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 新增 `/bmad accept-feedback <story|spike|bug>` 作为外部反馈的显式接纳动作，保留 `/bmad accept` 既有“无 merged PR 的 completed 关闭”语义；请求类型必须由维护者确认，不能由模型、标签或外部作者决定。
- Decision (2026-12-28): 接纳允许列表使用 `[external_feedback.acceptance] author_associations = ["OWNER", "MEMBER"]`；`COLLABORATOR` 显式 opt-in，外部关联永不进入允许列表。
- Decision (2026-12-28): 接纳审计写入可信 `<!-- bmad-gh-feedback:accept {...} -->` 评论 marker 与工单 `## Notes`，字段包括 actor、author_association、source、accepted_at、source_issue、proposal_hash、proposal_version、analysis_mode、model_profile、requested_type、target、ticket_ref；只信任 bot 或授权维护者作者。
- Decision (2026-12-28): 采用两阶段事务：先创建 `refined: false` 且不可执行的暂存工单，写入 tracker 映射与 GitHub 镜像后再原子切到 `refined: true`；失败回滚或保留非可执行暂存并允许重试。
- Decision (2026-12-28): bug 工单的材料化必须保留清洗后的复现步骤、预期/实际、环境/版本、日志摘要与严重程度/风险说明，并生成“修复后回归测试证明预期且原失败不再复现、无相邻回归”的验收条件；不得直接执行外部复现命令。安全/数据丢失/严重回归/范围不清默认 `risk=high`、`hitl=true`。
- Decision (2026-12-28): 高置信重复候选必须先由授权维护者显式确认为独立事项（记录 resolution）或关闭为重复；未处理时不得接纳为新工单，处理决定写入审计。
- Decision (2026-12-28): 复用现有 `tickets.py` 的 `add`/`pull`/`mirror`/`status` 契约与物理 store 锁语义，不修改 `tickets.py` 本身；任何并发或失败路径都不得产生两个 tracker 映射。
