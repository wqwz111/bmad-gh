---
id: 4
type: story
title: "策略分发、最小权限 workflow 与迁移验证"
parent: epic-external-idea-acceptance
covers: ["E08-REQ-11", "E08-REQ-12", "E08-REQ-13"]
okrs: ["OKR-8"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-sync/scripts/sync-github-status.mjs", "skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs", "skills/bmad-gh-github-ops/scripts/github-ops.mjs", "skills/bmod-bmad-gh/bmod.toml", "skills/bmod-bmad-gh/help/routing.toml", "README.md", "docs/architecture.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/guides/ticket-tree.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/packaging.test.mjs"]
after: [3]
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "50"
remote: "https://github.com/wqwz111/bmad-gh/issues/50"
tracker_status: backlog
---

# 策略分发、最小权限 workflow 与迁移验证

## Description

本 story 将外部想法能力通过 `skills/` 完整分发：加入 `[external_ideas]` 策略字段、保守安装默认（`enabled = false`/`observe`）、Issue Forms 资产、文档与迁移说明，并保证缺失/禁用配置时既有行为不变。它同时锁定最小权限 workflow 与密钥隔离边界，完成人工/Autopilot 一致性、旧策略兼容、安全哨兵、全量检查与 OKR-8 指标验证。

该 story 需要维护者批准外部想法能力的启用开关、Issue Forms/标签安装、权限与密钥边界以及迁移说明，并确认默认不自动启用到其他仓库。

## Requirements

- **E08-REQ-11 — 策略、模板、Issue Forms、文档与迁移：** 外部想法的通用策略 schema、保守安装默认（`enabled = false`/observe）、GitHub Issue Forms 资产、文档与迁移说明 shall 通过 `skills/` 分发，仓库专属启用留在本地策略，缺失或禁用配置保持旧行为。
- **E08-REQ-12 — 最小权限与密钥隔离：** Autopilot 中的外部想法分析、提案与接纳 shall 在现有不接收模型的 plan 控制面运行，不新增 workflow 权限，也不向不可信内容、shell 拼接、Codex、评论、报告或 artifact 暴露模型、自动化或部署密钥。
- **E08-REQ-13 (OKR-8) — 集成验证与测量：** WHEN 实现完成，自动化与真实边界验证 shall 证明人工/Autopilot 一致性、授权 fail-closed、事务映射、接纳后隔离与迁移兼容，确保未接纳或重复消费为零、`tickets.py status`/`trace` 清洁并记录 OKR-8 指标。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部想法不可信与显式接纳）
- Must not change: 不新增 workflow 权限、不向 plan/分析/接纳路径注入模型密钥、`AUTOPILOT_GITHUB_TOKEN` 或 Deploy Key secret 值；模型密钥仍只注入 consume。
- Must not change: 不破坏既有 `intake`、`triage`、`tickets.py`、`story-init`、`sync-content`、`github-ops` 契约，不自动 bump 版本或发布。
- Security boundary: 外部 issue 文本不得进入 shell 拼接、Codex prompt、comment/日志/artifact 的未清洗字段；所有报告字段按白名单输出并截断/脱敏。
- Security boundary: Issue Forms 与标签只在显式启用后安装/创建，比较忽略大小写且不使用 `--force` 改写已有颜色；默认关闭或 observe。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-11 | 缺失 `[external_ideas]`、`enabled = false`、安装模板与本仓策略；安装 Issue Forms/标签 | 旧策略行为不变；模板默认关闭/observe；Issue Forms 只带安全来源/提示标签；标签创建幂等且不 `--force`；文档/迁移链接有效 | 策略/模板结构测试 + skills/打包测试 + 临时安装测试 |
| E08-REQ-12 | 哨兵模型/GitHub/自动化/部署密钥在环境；执行 plan、分析、接纳 | plan/分析/接纳与子进程、报告、评论、artifact 均不出现哨兵；无新增 workflow 权限；外部内容不进入 shell/Codex | 哨兵隔离测试 + 工作流/脚本静态断言 + 子进程环境断言 |
| E08-REQ-13 | 人工与 Autopilot 同一 proposal；旧策略/observe；完整仓库验证 | 两路径本地与 GitHub 结果一致；未接纳/重复消费为零；`tickets.py status`/`trace` clean；全量检查通过并输出 OKR-8 指标 | 端到端 fake GitHub + 真实临时工单树 + `npm test`/`npm run check`/`resolve_config --check`/`autopilot --check` |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`git diff --check`，并检查安装副本字节一致、密钥哨兵、旧策略兼容与 OKR-8 报告指标。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-idea-acceptance/epic-external-idea-acceptance.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 安全边界
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, GitHub 布局
- testing — docs/development/testing.md, BMAD Autopilot 本地验证

## Notes

- Decision (2026-12-28): `[external_ideas]` 字段包含 `enabled`（默认 `false`）、来源/状态标签、大小/评论/单轮/单作者限额与 `[external_ideas.acceptance] author_associations`（默认 `OWNER`/`MEMBER`）；安装模板保持 `enabled = false` 与全局 `mode = "observe"`，仓库显式启用才生效。
- Decision (2026-12-28): 新增 `skills/bmad-gh-idea-intake`（第 13 个成员 skill）承载共享确定性核心与 Issue Forms 资产；更新 `bmod`、路由、README、docs、打包与 skills 测试，使通用规则随插件分发，本仓策略仍只留在 `_bmad/custom/gh-autopilot.toml`。
- Decision (2026-12-28): 不新增 workflow 权限或 secret，不将外部内容交给 Codex 或模型；分析/提案/接纳复用现有 plan 控制面，模型密钥只在 consume 使用。
- Decision (2026-12-28): 外部想法实现不自动修改版本或执行发布；版本 bump/tag/release 由维护者按既有发布流程显式决定。
