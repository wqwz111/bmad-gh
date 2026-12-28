---
id: 1
type: story
title: "显式接纳闸门与事务性 backlog 落地"
parent: epic-external-idea-acceptance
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

# 显式接纳闸门与事务性 backlog 落地

## Description

本 story 为准备就绪的外部提案建立可验证的显式接纳闸门：新增 `/bmad accept-idea`，只有默认 `OWNER`/`MEMBER` 或显式配置的允许关联能够触发，且外部作者与未验证来源永远不能自我接纳。接纳在共享锁下记录审计并以事务方式在独立 `backlog` 创建对应的 refined `story`/`spike`/`bug`，在 tracker 映射和 GitHub 镜像写入成功前保持不可执行；重复或并发运行最多产生一个工单。

该 story 需要维护者审阅接纳允许列表与审计字段，执行一次真实 GitHub 边界演练，并确认既有 `/bmad accept` 只用于无 merged PR 的 completed 关闭。

## Requirements

- **E08-REQ-01 — 授权显式接纳：** WHEN 维护者通过受支持的显式动作接纳一个准备就绪的外部提案，接纳核心 shall 仅在执行者作者关联属于配置允许列表（默认 `OWNER`/`MEMBER`，外部关联永不允许）时记录并执行接纳。
- **E08-REQ-02 — 接纳 fail-closed：** IF 接纳动作未授权、身份无法验证、提案缺失/过期/歧义，或与人工编辑/目标位置冲突，THEN 接纳核心 shall 拒绝并记录审计原因，且不修改工单、标签或正文。
- **E08-REQ-03 — 审计、幂等与并发：** WHEN 接纳运行，接纳核心 shall 对人工与 Autopilot 并发执行串行化，每个来源 issue 最多创建一个工单，并在可信审计 marker 与本地工单 Notes 中记录执行者、作者关联、来源动作、时间、提案哈希/版本、目标与工单 ref。
- **E08-REQ-04 — 事务性可执行工单落地：** WHEN 准备就绪的提案被接纳，接纳核心 shall 在共享锁下于独立 `backlog` 创建对应类型的 refined 工单（含 EARS 验收条件、范围/非目标、risk、hitl、依赖与 context/references），并在 tracker 映射与 GitHub 镜像写入成功前保持不可执行。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部想法不可信与显式接纳）
- Must not change: 既有 `/bmad accept` 只接受无 merged PR 的 completed 关闭；未授权命令仍被忽略并审计。
- Must not change: `tickets.py` 既有 `add`/`pull`/`mirror`/`status` 契约与现有 `intake`/`triage` 行为；不引入第二套状态或映射。
- Must not change: 接纳失败或中断时不得留下可执行工单；`observe`/dry-run 不修改工单树、issue 标签或评论。
- Security boundary: 仅可信 bot 或授权维护者的 `bmad-gh-idea:accept` marker 可被读取；外部作者伪造 marker 或评论必须忽略；外部内容不进入 shell 拼接或模型路径。
- Security boundary: 默认 `OWNER`/`MEMBER`，`COLLABORATOR` 必须显式配置，`NONE`/`CONTRIBUTOR`/`FIRST_TIME_CONTRIBUTOR`/`FIRST_TIMER` 等外部关联在策略校验阶段拒绝。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-01 | `OWNER`/`MEMBER` 评论 `/bmad accept-idea`；外部作者与 `COLLABORATOR` 默认配置；仅添加 `idea:accepted` 标签 | 仅默认允许关联触发接纳；外部/未授权不执行；`COLLABORATOR` 仅显式配置后生效；单独标签不接纳 | 权限矩阵单测 + fake `gh` CLI 测试 |
| E08-REQ-02 | 未授权、缺失/过期 proposal、多目标歧义、人工编辑冲突 | 返回结构化拒绝原因；工单树、issue 标签与评论均无变化 | 失败注入测试 + 临时工单树快照比较 |
| E08-REQ-03 | 相同接纳评论重复触发；人工与 Autopilot 同时接纳 | 共享物理 store 锁串行；仅一个工单与一个映射；审计含 actor/association/source/time/proposal_hash/target/ref | 并发 CLI/纯函数测试 + fake GitHub 状态断言 |
| E08-REQ-04 | 有效 proposal 接纳为 story/spike/bug；模拟 mirror/标签写入失败后重试 | 成功时生成 refined backlog 工单与完整 EARS/risk/hitl/deps/context；失败时保持不可执行且可重试；`tickets.py status/trace` 清洁 | 真实临时 `_bmad` 工单树 + fake `uv`/`gh` 端到端测试 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并在隔离临时工单树中用 fake GitHub 执行授权、并发、失败回滚与审计断言。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-idea-acceptance/epic-external-idea-acceptance.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 人工命令与权限
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- guide — docs/guides/ticket-tree.md, 状态生命周期
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 新增 `/bmad accept-idea` 作为外部想法的显式接纳动作，保留 `/bmad accept` 既有“无 merged PR 的 completed 关闭”语义；`idea:accepted` 由系统在接纳成功后写入，是受保护状态标签而不是独立触发器。
- Decision (2026-12-28): 接纳允许列表使用 `[external_ideas.acceptance] author_associations = ["OWNER", "MEMBER"]`；`COLLABORATOR` 显式 opt-in，外部关联永不进入允许列表。
- Decision (2026-12-28): 接纳审计写入可信 `<!-- bmad-gh-idea:accept {...} -->` 评论 marker 与工单 `## Notes`，字段包括 actor、author_association、source、accepted_at、source_issue、proposal_hash、proposal_version、target、ticket_ref；只信任 bot 或授权维护者作者。
- Decision (2026-12-28): 采用两阶段事务：先创建 `refined: false` 且不可执行的暂存工单，写入 tracker 映射与 GitHub 镜像后再原子切到 `refined: true`；失败回滚或保留非可执行暂存并允许重试。
- Decision (2026-12-28): 复用现有 `tickets.py` 的 `add`/`pull`/`mirror`/`status` 契约与物理 store 锁语义，不修改 `tickets.py` 本身；任何并发或失败路径都不得产生两个 tracker 映射。
