---
name: bmad-gh-story-setup-autopilot
description: 'Use when initializing, refreshing, checking, repairing, or explicitly disabling the default unified issue-first BMAD Autopilot integration, including overwrite confirmation, privacy guardrails, permissions, token, and model-secret guidance.'
---

# Story Setup Autopilot：默认集成、刷新与显式关闭

BMAD Autopilot 是 bmad-gh 的默认组成部分。`bmad-gh-story-init` 会自动调用本 skill 的幂等安装器，为仓库写入统一 Intake workflow、运行脚本和启用状态的 v2 策略；无需额外安装步骤。本 skill 直接面向初始化后的检查、升级、修复、覆盖确认与显式 opt-out。

规范脚本、workflow 和策略模板以 `bmad-gh-autopilot` 为唯一事实源，共享 GitHub 语义来自 `bmad-gh-github-ops`，外部反馈非语义边界来自 `bmad-gh-feedback-intake`。本 skill 只负责安装与检查，不复制或分叉实现。

## 前置条件

从主检出执行。仓库需要已提交的 `_bmad/`、BMAD v7.2.1+、Method 模块、Sofia 的 GitHub Issues store、Node.js 22+、`uv` 与 `gh` 2.94+。consume 固定执行 TEA 4.10.3 门禁：仓库必须在 `_bmad/config.toml` 配置 `[modules.tea].test_artifacts`，安装后的 workflow 会在 runner `CODEX_HOME` 固定安装 `bmad-tea@bmad` 4.10.3；缺失、版本不符、目录越界或 gate 失败均 fail-closed。

## 默认安装器

Story Init 默认运行：

```bash
node "{skill-root}/scripts/install-autopilot.mjs" --project-root "{project-root}"
```

安装器逐字节检查并写入以下文件：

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
- `_bmad/custom/gh-intake.toml`（不存在且没有旧策略时按模板创建）

安装行为：

1. 新仓库补齐上述 workflow、脚本与策略文件；不会创建 Issue、运行 workflow、推送或创建 tag/release。
2. 已存在且字节一致的文件报告 `unchanged`；已有策略始终原样保留并报告 `kept`，不自动改写团队配置。
3. 已有 workflow 或脚本与规范源不同时，默认保留原文件并在 JSON 的 `conflicts` 中报告；只有维护者明确要求刷新后，才可运行带 `--force` 的安装器覆盖 workflow/脚本，策略文件仍保持 `kept`。
4. 旧 `_bmad/custom/gh-autopilot.toml` 继续由兼容加载器读取，不自动覆盖或静默迁移；此时安装器报告 `kept-legacy`，只补齐缺失的运行文件。
5. 可用 `--check` 做只读一致性检查：缺失、内容不一致或非法状态返回非零，便于本地和 CI 审计。
6. `--disabled` 是显式 opt-out：没有策略时创建顶层 `enabled = false` 的策略且不安装 workflow；已有规范或旧策略时仅把顶层 `enabled` 改为 `false`，其余配置保持不变。之后即使重跑 Story Init，安装器也尊重该状态。只有在维护者明确要求恢复时，才运行 `--enable` 重新启用并补齐缺失文件。
7. 写入前检查项目根目录内的目标路径；父目录或目标文件为 symlink、非普通文件或逃逸项目根时 fail-closed，不向项目外写入。

workflow 与脚本安装副本必须与 `skills/` 规范源逐字节一致。其他仓库首次安装只允许按实际 CI 工作流名称调整 `workflow_run.workflows`（不得加入 `BMAD Intake`）；本仓库 dogfood 副本保持逐字节一致。workflow 的所有 checkout 保持 `ref: main`，策略消费前优先选择 `_bmad/custom/gh-intake.toml`，该文件不存在时回退旧 `_bmad/custom/gh-autopilot.toml`，两者均缺失则失败。

## 默认策略与安全边界

安装器生成的规范模板默认：

- `version = 2`、`enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`。
- `consume.auto_merge = false`、`consume.require_ci_green = true`：默认自动接纳与消费就绪工单并完成 PR/CI，但合并仍由人工完成；只有显式开启自动合并后才进入无人合并路径。
- 受控无人值守仍需显式开启 `auto_merge = true` 并满足 CI 绿灯、可信所有权、目标默认分支、路径 guardrails 与 head commit 重验；安装模板不扩散该高权限。
- `intake.triage.mode = "proposal"`、`intake.external_feedback.enabled = false`：缺类型 Issue 只生成经校验的 proposal，外部反馈与反馈模型保持关闭。
- `intake.legacy_backfill = "closed"`；历史 local-only 回填只在维护者显式 dry-run 和确认后执行。
- `max_parallel = 3`、`max_daily_runs = 20`、`max_attempts = 3`；阶段预算为 `implement_timeout_minutes = 90`、`review_timeout_minutes = 60`、租约 `lease_ttl_minutes = 180`。
- 路径 guardrails 保护 `.git/**`、个人配置、渲染缓存、策略文件、Autopilot workflow/脚本、CI 与常见密钥文件；`allowed_paths` 默认为空，`max_changed_files = 40`。
- `[intake.type_labels]` 映射 `story`/`spike`/`bug`/`epic`；`[intake.control]` 使用 `needs-human` 作为 public gate、`OWNER`/`MEMBER` 作为命令维护者白名单；不创建任何 `autopilot:*` 内部标签。

显式关闭：将顶层 `enabled = false`，或分别把 `intake.mode`/`consume.mode` 设为 `off`。顶层 `enabled = false` 让 workflow 在任何写入前直接返回 disabled 报告；关闭单个模式可只停用 intake 或 consume。不要通过删除安全 guardrails 来“简化”默认配置。

## 权限与密钥复核

向维护者说明以下权限与密钥要求：

- 顶层 workflow 使用 `permissions: {}`，不授予广泛权限。`plan` 需要 `contents: write`、`issues: write`、`pull-requests: write`（自动合并）与 checks/statuses 只读权限；`consume` 使用 `contents: write`、`issues: write`、`pull-requests: write`；`triage-collect`/`feedback-collect` 只读；`triage-writeback`/`feedback-writeback` 仅 `issues: write`。
- `triage-analyze` 与 `feedback-analyze` 均为 `permissions: {}`、无 checkout、无 GitHub/Deploy/consume 凭据，分别只注入 `TRIAGE_API_KEY` 与 `EXTERNAL_FEEDBACK_API_KEY`；`triage-analyze` 优先读取独立 `TRIAGE_API_KEY` secret，仅当所选 triage profile 为官方 DeepSeek 端点且独立 secret 缺失时才在该 job 内回退已有 `DEEPSEEK_API_KEY`，`env -i` 仍只以 `TRIAGE_API_KEY` 环境名传给分析器。模型密钥只注入对应隔离 job，不进入 plan、写回、接纳、artifact 或 Codex 子进程环境。
- workflow 在 `pull_request` 的 `opened/synchronize/reopened/ready_for_review/closed` 与显式 CI 的 `workflow_run completed`（PR 或非默认分支 push）触发，并用仓库级 plan concurrency 与按 issue 的 consume concurrency；`workflow_run.workflows` 只列仓库实际的 PR 检查工作流，不得加入 `BMAD Intake` 自身。
- 默认 DeepSeek consume profile 需要 secret `DEEPSEEK_API_KEY`；OpenAI profile 需要 `OPENAI_API_KEY`；triage profile 的策略环境名为 `TRIAGE_API_KEY`，建议配置同名独立 secret，仅官方 DeepSeek triage profile 在未配置时才会于隔离 `triage-analyze` job 内回退已有 `DEEPSEEK_API_KEY`；外部反馈 profile 仍需要独立的 `EXTERNAL_FEEDBACK_API_KEY`。模型密钥不得命名为 GitHub/Actions/Deploy 凭据变量。需要让 consume 的 push/PR 触发其他 workflow 时，可配置可选 secret `AUTOPILOT_GITHUB_TOKEN`，不要把它命名为 `api_key_env`。
- 独立 `issueRepo` 时，确认 `[tickets] repo` 指向目标仓库，并在代码仓库配置仅有 issue/metadata 权限的 `TICKET_ISSUE_TOKEN`；策略不重复配置仓库。即时跨仓事件把 `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 原样复制到 issue 仓库 `.github/workflows/`，配置 `TICKET_BRIDGE_TOKEN` 与 `TICKET_BRIDGE_TARGET_REPO`；relay 使用 `permissions: {}`、不 checkout、不写 Issue。跨仓缺少 `TICKET_ISSUE_TOKEN` 时 fail-closed。
- 完整分支保护下，配置可选 `TICKET_SYNC_DEPLOY_KEY`（仅该仓库写权限的 Deploy Key 私钥，并加入规则集 bypass）用于 `plan` checkout 的 `ssh-key` 认证；未配置时保持 `GITHUB_TOKEN`/HTTPS 行为。Deploy Key 不进入 consume、Codex 或 artifact。
- 外部反馈默认关闭（`intake.external_feedback.enabled = false`）；启用前由维护者审阅作者关联/限额、复制 Issue Forms 到 `.github/ISSUE_TEMPLATE/`、创建 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 公开状态标签，并配置独立模型 profile 与密钥。外部反馈默认人工接纳，只有显式配置时才允许低风险自动接纳；模型失败保持未接纳且不回退关键词规则。
- 首次安装后先审阅 `_bmad/custom/gh-intake.toml` 的 `legacy_backfill = "closed"`；只有维护者在历史迁移时显式运行 `backfill-legacy-issues --dry-run` 并确认回填，普通 Story Init/Intake 不创建 local-first Issue。

本仓库 dogfood 策略由维护者显式保留 `intake.mode = "auto"`、`consume.mode = "auto"` 与 `auto_merge = true`；安装模板继续保持 `auto_merge = false`，不扩散自动合并权限。

安装或刷新后运行：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs audit --strict --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --policy _bmad/custom/gh-intake.toml
```

## 迁移提示

- 旧 `gh-autopilot.toml` 中的关键词 triage 规则不会静默转成模型规则；`migrate --dry-run` 会移除规则、报告差异并要求维护者显式选择 `triage.model_profile` 或保持人工。
- 旧 `autopilot:*` 标签先通过 `convert-labels --dry-run` 转换并移除引用；只需移除标签而不新增迁移评论时可显式使用 `--no-comment`，其不会调用评论 API，也不会创建暂停/失败控制事件，需要保留这些状态时使用默认模式。重新读取并确认所有引用清零后才可删除标签定义；历史评论/审计记录保持不变。
- 历史 local-only 工单只允许维护者显式运行 `backfill-legacy-issues --dry-run` 后确认回填；迁移完成后把 `intake.legacy_backfill = "closed"`。

## 报告

报告安装器 JSON 中的 policy 与每个文件的 `installed` / `unchanged` / `overwritten` / `kept` / `skipped_disabled` 状态，列出 `conflicts`、未提交的 `_bmad/` 依赖、待配置权限与密钥、迁移提示和下一步检查命令。安装步骤不创建 Issue、不运行 workflow、不推送、不创建 tag/release。
