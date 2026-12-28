---
id: 4
type: story
title: "外部反馈策略分发、最小权限与迁移验证"
parent: epic-external-feedback-acceptance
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

# 外部反馈策略分发、最小权限与迁移验证

## Description

本 story 将外部反馈能力通过 `skills/` 完整分发：加入 `[external_feedback]` 策略字段、保守安装默认（`enabled = false`/`observe`）、bug/feature/spike/other Issue Forms、文档与迁移说明，并保证缺失/禁用配置时既有行为不变。它同时锁定最小权限 workflow 与密钥隔离边界：模型分析只能出现在独立只读分析步骤，外部反馈分析模型密钥不进入接纳、授权、写回、消费或反馈处理控制面，也不破坏现有 Autopilot consume 的模型密钥隔离。

该 story 需要维护者批准外部反馈能力的启用开关、Issue Forms/状态标签安装、模型 profile 与降级策略、权限与密钥边界以及迁移说明，并确认默认不自动启用到其他仓库。

## Requirements

- **E08-REQ-11 — 策略、模板、Issue Forms、文档与迁移：** WHEN 外部反馈能力通过 `skills/` 分发，共享策略 schema、保守安装默认（`enabled = false` 或 `observe`）、bug/feature/spike/other Issue Forms、文档与迁移说明 shall 保持缺失/禁用配置下的旧行为，并要求 Issue Forms/状态标签只在支持未接纳隔离的版本部署后安装，将仓库专属启用留在本地策略。
- **E08-REQ-12 — 最小权限与模型/密钥隔离：** WHEN 接纳、授权、标签切换、工单写回或消费路径执行，系统 shall 不接收也不调用外部反馈分析模型密钥，不新增 workflow 写权限，不向这些路径的不可信内容、shell、评论、报告或 artifact 暴露外部反馈分析模型密钥、自动化令牌或 Deploy Key，并保持现有 Autopilot consume 的模型密钥隔离不变。
- **E08-REQ-13 (OKR-8) — 集成验证与测量：** WHEN 实现完成，自动化与真实边界验证 shall 证明人工/Autopilot 一致性、授权 fail-closed、story/spike/bug 分类型材料化、事务映射、接纳后隔离与迁移兼容，确保未接纳或重复消费为零、`tickets.py status`/`trace` 清洁并记录 OKR-8 指标。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 不新增 workflow 写权限、不向接纳/授权/写回/消费路径注入外部反馈分析模型密钥、`AUTOPILOT_GITHUB_TOKEN` 或 Deploy Key secret 值；既有 consume 模型密钥仍按现有白名单只注入实现/评审步骤。
- Must not change: 不破坏既有 `intake`、`triage`、`tickets.py`、`story-init`、`sync-content`、`github-ops` 契约，不自动 bump 版本或发布。
- Security boundary: 外部反馈文本不得进入 shell 拼接、Codex 实现/评审 prompt、comment/日志/artifact 的未清洗字段；隔离模型输入必须封装为不可信数据，输出只保留 schema/allowlist 允许字段。
- Security boundary: Issue Forms 与状态标签只在显式启用后安装/创建，比较忽略大小写且不使用 `--force` 改写已有颜色；默认关闭或 observe；不创建类型提示标签，也不使用与 `intake.type_labels` 或状态标签冲突的名称。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E08-REQ-11 | 缺失 `[external_feedback]`、`enabled = false`、`observe`、安装模板与本仓策略；升级前/后安装 Issue Forms/状态标签 | 旧策略行为不变；模板默认关闭/observe；升级前阻止安装 `feedback:new`/Forms；升级后 bug/feature/spike/other Issue Forms 只带安全状态标签；标签创建幂等且不 `--force`；文档/迁移链接有效 | 策略/模板结构测试 + skills/打包测试 + 临时安装/迁移顺序测试 |
| E08-REQ-12 | 模型/GitHub/自动化/部署密钥哨兵在环境；执行 plan、隔离分析、接纳、写回、consume | 外部分析密钥只进入隔离只读步骤且无 GitHub 写 token/shell；接纳/写回/消费无外部反馈模型密钥；无新增 workflow 写权限；外部内容不进入 shell/Codex；既有 consume 密钥隔离保持 | 哨兵隔离测试 + 工作流/脚本静态断言 + 子进程环境断言 |
| E08-REQ-13 | 人工与 Autopilot 同一 proposal；story/spike/bug；旧策略/observe；完整仓库验证 | 两路径本地与 GitHub 结果一致；分类型字段完整；未接纳/重复消费为零；`tickets.py status/trace` clean；全量检查通过并输出 OKR-8 指标 | 端到端 fake GitHub + 真实临时工单树 + `npm test`/`npm run check`/`resolve_config --check`/`autopilot --check` |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`git diff --check`，并检查安装副本字节一致、模型/密钥哨兵、旧策略兼容与 OKR-8 报告指标。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-acceptance/epic-external-feedback-acceptance.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 安全边界
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, GitHub 布局
- testing — docs/development/testing.md, BMAD Autopilot 本地验证

## Notes

- Decision (2026-12-28): `[external_feedback]` 字段包含 `enabled`（默认 `false`）、标签 `[external_feedback.labels]`（单一状态族 `new`/`proposed`/`needs_clarification`）、来源作者关联、大小/评论/单轮/单作者限额、`[external_feedback.acceptance] author_associations`（默认 `OWNER`/`MEMBER`）与 `[external_feedback.analysis]`（默认 `mode = "deterministic"`、`model_profile = ""` 关闭模型、失败默认回退确定性结果）；安装模板保持 `enabled = false` 与全局 `mode = "observe"`，仓库显式启用才生效。
- Decision (2026-12-28): 新增 `skills/bmad-gh-feedback-intake` 承载共享确定性核心、Issue Forms 资产与隔离模型适配器；更新 `bmod`、路由、README、docs、打包与 skills 测试，使通用规则随插件分发，本仓策略仍只留在 `_bmad/custom/gh-autopilot.toml`。
- Decision (2026-12-28): Issue Forms 的触发标签与 `[external_feedback.labels].new` 必须来自同一配置并在安装/检查时校验一致；标签重命名由维护者显式迁移，不自动重写历史 issue 或覆盖人工标签。
- Decision (2026-12-28): 迁移顺序必须先升级并验证未接纳隔离（旧 `intake`/`triage` 跳过 `feedback:*`），再安装 Issue Forms/状态标签并启用外部反馈；在未部署隔离版本的仓库不得先创建 `feedback:new`，避免旧 `intake` 将未知非内部标签当作可 intake 信号。
- Decision (2026-12-28): 不新增 workflow 写权限或 secret；外部反馈的隔离模型分析步骤只接收选定模型 profile 的密钥并移除 GitHub/Deploy/自动化令牌与仓库写挂载，接纳/写回/plan 控制面、Codex 实现/评审和消费路径不接收该密钥；既有模型 profile 与 consume 隔离保持兼容。
- Decision (2026-12-28): 外部反馈实现不自动修改版本或执行发布；版本 bump/tag/release 由维护者按既有发布流程显式决定。
