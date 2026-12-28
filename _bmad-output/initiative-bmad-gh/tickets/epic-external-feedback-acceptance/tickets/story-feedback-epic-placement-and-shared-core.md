---
id: 2
type: story
title: "现有 Epic 归属、标签切换与双路径共享核心"
parent: epic-external-feedback-acceptance
covers: ["E08-REQ-05", "E08-REQ-06", "E08-REQ-07"]
okrs: ["OKR-8"]
invariants: ["INV-2", "INV-5", "INV-7", "INV-8"]
context: ["_bmad/method/scripts/tickets.py", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-story-sync/scripts/sync-github-status.mjs", "skills/bmad-gh-story-sync-content/SKILL.md", "skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs", "skills/bmad-gh-story-build/SKILL.md", "skills/bmad-gh-github-ops/scripts/github-core.mjs", "skills/bmad-gh-github-ops/scripts/github-ops.mjs", "docs/architecture.md", "docs/guides/ticket-tree.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/sync-github-status.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/packaging.test.mjs"]
after: [1]
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "48"
remote: "https://github.com/wqwz111/bmad-gh/issues/48"
tracker_status: backlog
---

# 现有 Epic 归属、标签切换与双路径共享核心

## Description

本 story 让接纳结果按已校验的模型提案进入现有 epic 或独立 `backlog`，只校验目标 epic 是否存在以及 `covers`/需求引用是否合法，不重新推断归属；随后写入正确的本地父子/依赖与 GitHub 子 issue、blocked-by、milestone、type/risk/hitl/status 标签及 `tracker_id`/`remote` 映射，并在映射成功后移除接纳前的 `feedback:*` 状态标签。模型生成的归属建议只是提案输入，目标无效或需求引用不存在时 fail-closed，不猜测、不新造 epic 或 requirement ID。

`bmad-gh-story-init` 不得为已有 issue 再建一条；人工 BMAD（宿主模型提案 + Sofia/Story Init/`bmad-gh-feedback-intake`）与 Autopilot（配置 model profile/角色提案）必须调用同一非语义接纳与映射核心。验收/写回阶段不重新分类、去重、摘要或推断归属，也不回退规则结果；模型不能写回，未接纳/未完成/暂停工单始终不进入消费队列。该 story 需要维护者确认既有 epic 归属与 `covers` 映射，并复核 GitHub 协作镜像与标签切换。

## Requirements

- **E08-REQ-05 — 现有 Epic 归属、标签切换与协作镜像：** WHEN 模型提案给出可解析的现有 epic 目标且接纳核心校验后确认 `covers` 需求 ID 合法，接纳核心 shall 创建该 epic 子项并写入正确的 `parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee`，在映射成功后移除接纳前 `feedback:*` 状态标签并同步 type/risk/`hitl`/status 标签、父子 issue、blocked-by 与 initiative milestone，且 `bmad-gh-story-init` 不得重复创建 issue。
- **E08-REQ-06 — 消费隔离：** WHEN 外部反馈未接纳，或已接纳工单仍未 refined、为 `hitl`、被暂停、阻塞或不完整，`tickets.py next` 与 Autopilot 选择 shall 将其排除在可执行/可消费队列之外。
- **E08-REQ-07 — 双路径共享接纳核心与后向兼容：** WHEN 人工 BMAD（`bmad-gh-feedback-intake`/Sofia/Story Init）或 Autopilot 接纳同一外部反馈，两条路径 shall 复用同一非语义接纳、分类型材料化、标签切换与映射核心，并保持既有 `intake`、`triage`、`tickets.py`、`story-init`、`sync-content`、`github-ops` 与非外部交付契约兼容；模型输出仅作为提案输入，接纳核心不得重新生成语义结果或回退规则分析。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）, INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 `tickets.py` 的 `status`/`trace`/`next` 语义，以及非外部 issue 的 `intake`/`triage` 与 `/bmad` 命令行为。
- Must not change: 不得为外部反馈虚构 requirement ID，不得自动新建 epic，不得在独立 backlog 与 epic 之间静默猜测归属。
- Must not change: 接纳前不得写 `story`/`spike`/`bug`/`epic`/`triage` 类型标签；接纳后不得残留 `feedback:*` 状态标签。
- Security boundary: `bmad-gh-story-init` 只发布没有 `tracker_id` 的工单；已有映射的工单不得重复创建 issue，且映射必须与本地 `remote`、Sofia store repo 一致。
- Security boundary: 人工与 Autopilot 只能通过共享非语义接纳核心写工单树，不另造第二套 issue map 或状态文件；接纳/写回步骤不调用模型、不接收模型密钥，也不执行关键词/规则归属判断。
- Security boundary: 模型生成的目标归属与 `covers` 建议必须限于已存在的 epic/requirements；目标缺失、无效或歧义直接 fail-closed，不应用规则推断。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-05 | 已校验模型提案指向有效现有 epic 与 covers；无效/缺失 epic 或 covers；重复 story-init；映射成功/失败 | 有效时父子/依赖/milestone/标签/status/tracker 映射正确，`feedback:*` 移除并切换正常类型/风险/状态标签；无效 fail-closed；失败不提前移除标签；story-init 不重复建 issue；不重新推断归属 | 真实临时工单树 + fake `gh`/`uv`/model 端到端测试 |
| E08-REQ-06 | 未接纳 issue、暂存未 refined 工单、`hitl`/`autopilot:paused`/blocked 工单、满足全部条件的工单 | 前者不出现在 `next`/Autopilot 选择；后者按既有队列规则可开始 | `tickets.py next --synced` + fake GitHub selection 测试 |
| E08-REQ-07 | 同一模型提案分别经人工宿主模型路径与 Autopilot 配置模型路径接纳；模型缺失/失败/无效目标；运行既有兼容测试 | 两条路径产出相同本地字段、标签切换与 GitHub 关系/标签；安装副本一致；模型失败时 fail-closed 且不回退规则；旧 `intake`/`triage`/`story-init`/`sync-content`/`github-ops` 回归通过 | 路径对照测试 + fake model + `npm test` + 安装副本 `cmp` |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake GitHub、fake model 与真实临时工单树核对 epic 归属、标签切换、镜像关系、消费隔离和双路径一致性。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-acceptance/epic-external-feedback-acceptance.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- guide — docs/guides/ticket-tree.md, GitHub 布局
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 现有 epic 归属只接受模型提案中可解析且已存在的 epic 目标，且 `covers` 均来自该 epic 已声明需求；否则 fail-closed，不猜测、不新造 requirement ID、不自动创建新 epic，也不使用规则推断归属。
- Decision (2026-12-28): 独立 `backlog` 是默认目标；纳入现有 epic 时写 `parent`/`covers`/`after`，GitHub 写子 issue 父项、blocked-by、milestone、type/risk/hitl/status 标签，并写 `tracker_id`/`remote`/`tracker_status`/`assignee`。
- Decision (2026-12-28): 接纳前状态标签仅为 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 之一；tracker 映射与 GitHub 镜像成功后原子移除 `feedback:*` 并写入正常类型/风险/状态标签，不保留第二套外部类型标签，也不在接纳前制造与 `intake.type_labels` 冲突的标签。
- Decision (2026-12-28): `bmad-gh-story-init` 对已有 `tracker_id`/`remote` 的工单不再创建 issue；同一来源 issue 的映射由本地工单树唯一持有，不新增第二套 map。
- Decision (2026-12-28): 共享实现放在 `skills/bmad-gh-feedback-intake`，Autopilot 安装逐字节一致的副本；人工宿主模型路径、Sofia、Story Init 与 Autopilot 配置模型路径必须复用同一非语义接纳与映射代码/语义，接纳/授权/写回不涉及模型密钥，也不执行规则式语义回退。
