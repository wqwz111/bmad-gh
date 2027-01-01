---
name: bmad-gh-story-setup-autopilot
description: 'Use when installing the unified issue-first BMAD Intake workflow and conservative gh-intake.toml policy, including overwrite confirmation, permissions, token and model-secret guidance.'
---

# Story Setup Autopilot：安装统一 Issue-first Intake

本 skill 把统一 Intake 控制器安装到当前仓库。它只做安装入口与检查：规范脚本、workflow 和 v2 策略模板来自 `bmad-gh-autopilot`，共享 GitHub 语义来自 `bmad-gh-github-ops`，外部反馈非语义边界来自 `bmad-gh-feedback-intake`，不在本 skill 复制实现。

## 前置条件

从主检出执行。仓库需要已提交的 `_bmad/`、BMAD v7.2.1+、Method 模块、Sofia 的 GitHub Issues store、Node.js 22+、`uv` 与 `gh` 2.94+。consume 固定执行 TEA 4.10.3 门禁：仓库必须在 `_bmad/config.toml` 配置 `[modules.tea].test_artifacts`，安装后的 workflow 会在 runner `CODEX_HOME` 固定安装 `bmad-tea@bmad` 4.10.3；缺失、版本不符、目录越界或 gate 失败均 fail-closed。

## 安装步骤

1. 调用 `bmad-gh-autopilot`，要求执行“安装 Intake”。
2. 检查以下目标；workflow 与脚本按字节比较，已有策略默认保留并报告 `kept`：
   - `.github/workflows/bmad-gh-autopilot.yml`
   - `.github/scripts/bmad-gh-autopilot.mjs`
   - `.github/scripts/intake-core.mjs`
   - `.github/scripts/intake-reducer.mjs`
   - `.github/scripts/intake-migrate.mjs`
   - `.github/scripts/triage-pipeline.mjs`
   - `.github/scripts/github-core.mjs`
   - `.github/scripts/feedback-core.mjs`
   - `.github/scripts/feedback-proposal.mjs`
   - `.github/scripts/feedback-analysis.mjs`
   - `.github/scripts/feedback-pipeline.mjs`
   - `.github/scripts/feedback-acceptance.mjs`
   - `_bmad/custom/gh-intake.toml`
3. 已存在且字节一致时报告 `unchanged`；内容不同时必须展示差异并等待明确覆盖确认，用户拒绝时保留原文件。workflow 与脚本安装副本必须与 `skills/` 规范源逐字节一致。其他仓库首次安装只允许按实际 CI 工作流名称调整 `workflow_run.workflows`（不得加入 `BMAD Intake`）；本仓库 dogfood 副本保持逐字节一致。workflow 的所有 checkout 保持 `ref: main`，策略消费前优先选择 `_bmad/custom/gh-intake.toml`，该文件不存在时回退旧 `_bmad/custom/gh-autopilot.toml`，两者均缺失则失败。旧 `_bmad/custom/gh-autopilot.toml` 仅兼容加载并显示迁移提示，不自动覆盖或静默迁移；策略文件默认保留并报告 `kept`，只有维护者明确要求刷新时才展示差异。
4. 确认 `_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml` 已由 Git 跟踪。缺少任一文件时明确指出，workflow 与审批路径会在运行时 fail-closed。
5. 提醒维护者配置权限、触发、TEA、token 与密钥：
   - 顶层 workflow 使用 `permissions: {}`，不授予广泛权限。`plan` 需要 `contents: write`、`issues: write`、`pull-requests: write`（自动合并）与 checks/statuses 只读权限；`consume` 使用 `contents: write`、`issues: write`、`pull-requests: write`；`triage-collect`/`feedback-collect` 只读；`triage-writeback`/`feedback-writeback` 仅 `issues: write`。
   - `triage-analyze` 与 `feedback-analyze` 均为 `permissions: {}`、无 checkout、无 GitHub/Deploy/consume 凭据，分别只注入 `TRIAGE_API_KEY` 与 `EXTERNAL_FEEDBACK_API_KEY`；`triage-analyze` 优先读取独立 `TRIAGE_API_KEY` secret，仅当所选 triage profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该 job 内回退已有 `DEEPSEEK_API_KEY`，`env -i` 仍只以 `TRIAGE_API_KEY` 环境名传给分析器。模型密钥只注入对应隔离 job，不进入 plan、写回、接纳、artifact 或 Codex 子进程环境。
   - workflow 在 `pull_request` 的 `opened/synchronize/reopened/ready_for_review/closed` 与显式 CI 的 `workflow_run completed`（PR 或非默认分支 push）触发，并用仓库级 plan concurrency 与按 issue 的 consume concurrency；`workflow_run.workflows` 只列仓库实际的 PR 检查工作流，不得加入 `BMAD Intake` 自身。
   - 默认 DeepSeek consume profile 需要 secret `DEEPSEEK_API_KEY`；OpenAI profile 需要 `OPENAI_API_KEY`；triage profile 的策略环境名为 `TRIAGE_API_KEY`，建议配置同名独立 secret，仅官方 DeepSeek triage profile 在未配置时才会于隔离 `triage-analyze` job 内回退已有 `DEEPSEEK_API_KEY`；外部反馈 profile 仍需要独立的 `EXTERNAL_FEEDBACK_API_KEY`。模型密钥不得命名为 GitHub/Actions/Deploy 凭据变量。需要让 consume 的 push/PR 触发其他 workflow 时，可配置可选 secret `AUTOPILOT_GITHUB_TOKEN`，不要把它命名为 `api_key_env`。
   - 独立 `issueRepo` 时，确认 `[tickets] repo` 指向目标仓库，并在代码仓库配置仅有 issue/metadata 权限的 `TICKET_ISSUE_TOKEN`；策略不重复配置仓库。即时跨仓事件把 `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 原样复制到 issue 仓库 `.github/workflows/`，配置 `TICKET_BRIDGE_TOKEN` 与 `TICKET_BRIDGE_TARGET_REPO`；relay 使用 `permissions: {}`、不 checkout、不写 Issue。跨仓缺少 `TICKET_ISSUE_TOKEN` 时 fail-closed。
   - 完整分支保护下，配置可选 `TICKET_SYNC_DEPLOY_KEY`（仅该仓库写权限的 Deploy Key 私钥，并加入规则集 bypass）用于 `plan` checkout 的 `ssh-key` 认证；未配置时保持 `GITHUB_TOKEN`/HTTPS 行为。Deploy Key 不进入 consume、Codex 或 artifact。
   - 外部反馈默认关闭（`intake.external_feedback.enabled = false`）；启用前由维护者审阅作者关联/限额、复制 Issue Forms 到 `.github/ISSUE_TEMPLATE/`、创建 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 公开状态标签，并配置独立模型 profile 与密钥。外部反馈默认人工接纳，只有显式配置时才允许低风险自动接纳；模型失败保持未接纳且不回退关键词规则。
   - 首次安装前先审阅 `_bmad/custom/gh-intake.toml` 的 `legacy_backfill = "closed"`；只有维护者在历史迁移时显式运行 `backfill-legacy-issues --dry-run` 并确认回填，普通 Story Init/Intake 不创建 local-first Issue。
6. 安装后的规范模板默认 `version = 2`、`enabled = true`、`intake.mode = "observe"`、`consume.mode = "observe"`、`auto_merge = false`、`require_ci_green = true`、`legacy_backfill = "closed"`、外部反馈关闭；模板保留 `intake.triage.mode = "proposal"`，但 `observe` 下不会运行 triage 收集、分析或写回。模板保持 `lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60` 与北京时间 DeepSeek 峰谷窗口。`[intake.type_labels]` 映射 `story/spike/bug/epic`，`[intake.control]` 默认使用 `needs-human` 作为 public gate、`OWNER`/`MEMBER` 作为命令维护者白名单；不创建任何 `autopilot:*` 内部标签。保守默认不会修改 Issue 或执行消费。先审阅并运行：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs audit --strict --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --policy _bmad/custom/gh-intake.toml
```

确认计划与时间窗无误后，再由维护者显式切换 `intake.mode`/`consume.mode` 到 `assist` 或 `auto`，并按需显式开启 `auto_merge = true`，才进入受控无人值守交付；本仓库自身策略当前为 `auto`/`auto_merge = true`，由维护者显式保留，不通过安装模板扩散。

## 迁移提示

- 旧 `gh-autopilot.toml` 中的关键词 triage 规则不会静默转成模型规则；`migrate --dry-run` 会移除规则、报告差异并要求维护者显式选择 `triage.model_profile` 或保持人工。
- 旧 `autopilot:*` 标签先通过 `convert-labels --dry-run` 转换并移除引用；只需移除标签而不新增迁移评论时可显式使用 `--no-comment`，其不会调用评论 API，也不会创建暂停/失败控制事件，需要保留这些状态时使用默认模式。重新读取并确认所有引用清零后才可删除标签定义；历史评论/审计记录保持不变。
- 历史 local-only 工单只允许维护者显式运行 `backfill-legacy-issues --dry-run` 后确认回填；迁移完成后把 `intake.legacy_backfill = "closed"`。

## 报告

报告每个文件的 `installed` / `unchanged` / `overwritten` / `kept` 状态，列出未提交的 `_bmad/` 依赖、待配置权限与密钥、迁移提示和下一步检查命令。安装步骤不创建 Issue、不运行 workflow、不推送、不创建 tag/release。
