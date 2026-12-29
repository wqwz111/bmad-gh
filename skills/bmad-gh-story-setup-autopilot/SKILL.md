---
name: bmad-gh-story-setup-autopilot
description: 'Use when installing the optional BMAD Autopilot workflow into the current repository, including policy detection, overwrite confirmation, permissions and model secret guidance.'
---

# Story Setup Autopilot：安装可选自动消费流程

本 skill 用于把 BMAD Autopilot 安装到当前仓库。它沿用 Story Setup CI 的同类模式：只做安装入口与检查，真正的策略模板、脚本和工作流由 `bmad-gh-autopilot` skill 提供，共享 GitHub/CI 逻辑来自 `bmad-gh-github-ops`，外部反馈非语义边界核心来自 `bmad-gh-feedback-intake`，不在本 skill 复制实现。

## 前置条件

从主检出执行。仓库需要已提交的 `_bmad/`、BMAD v7.2.1+、Method 模块、Sofia 的 GitHub Issues store、Node.js 22+、`uv` 与 `gh` 2.94+。
Autopilot consume 固定执行 TEA 门禁：仓库还必须在 `_bmad/config.toml` 配置 `[modules.tea].test_artifacts`，并由安装后的 workflow 在 runner `CODEX_HOME` 固定安装 `bmad-tea@bmad` 4.10.3；缺失配置时引擎会 fail-closed。

## 安装步骤

1. 调用 `bmad-gh-autopilot`，要求执行“安装 Autopilot”。
2. 检查以下目标是否已存在；workflow 与脚本按字节比较，已有策略默认保留并报告 `kept`：
   - `.github/workflows/bmad-gh-autopilot.yml`
   - `.github/scripts/bmad-gh-autopilot.mjs`
   - `.github/scripts/github-core.mjs`
   - `.github/scripts/feedback-core.mjs`
   - `.github/scripts/feedback-proposal.mjs`
   - `.github/scripts/feedback-analysis.mjs`
   - `.github/scripts/feedback-pipeline.mjs`
   - `_bmad/custom/gh-autopilot.toml`
3. workflow、`bmad-gh-autopilot.mjs`、`github-core.mjs`、`feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs` 与 `feedback-pipeline.mjs` 已存在且字节一致时不重复写入；内容不同时必须展示差异并询问是否覆盖。其他仓库首次安装时只允许按实际 CI 工作流名称调整 `workflow_run.workflows`（不得加入 `BMAD Autopilot`）；本仓库 dogfood 副本必须与模板逐字节一致。已有策略文件 `_bmad/custom/gh-autopilot.toml` 默认保留，不因 `mode`、说明注释、窗口或模型自定义而进入字节覆盖确认；只有维护者明确要求从模板刷新时才展示差异并等待确认。用户拒绝时停止覆盖并保留原文件。
4. 确认 `_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml` 已由 Git 跟踪。缺少任一文件时明确指出，workflow 会在运行时失败。
5. 提醒维护者配置 GitHub Actions 权限、触发、TEA 与密钥：
   - 确认 `_bmad/config.toml` 的 `[modules.tea].test_artifacts` 指向工作树内目录（默认 `{project-root}/_bmad-output/test-artifacts`），不要把 TEA 产物写入源码目录；workflow 会固定安装 `bmad-tea@bmad` 4.10.3，但不会替消费仓库生成该配置，也不会自动接受 waiver。
   - workflow 在 `pull_request` 的 `opened`/`synchronize`/`reopened`/`ready_for_review`/`closed` 与显式 CI 工作流的 `workflow_run` completed（PR 或非默认分支 push，排除默认分支镜像推送）上触发 `plan`；将 `workflow_run.workflows` 调整为仓库实际产生 PR 检查的工作流名称（模板使用本仓的 `CI` 与 `OpenCode v2 Host Regression`），不得加入 `BMAD Autopilot` 自身。GitHub 不会为 Actions 创建的检查套件触发 `check_suite`，不要改回该事件。
   - per-repo concurrency 只位于短暂的 `plan` job；`consume` 使用按 `matrix.issue` 的独立 concurrency group，既不阻塞 PR/schedule 触发的 plan，也阻止同一 issue 的恢复任务与旧 consume job 并发。
   - workflow 权限：`contents: write`、`issues: write`、`pull-requests: write`。
   - 默认 DeepSeek profile 需要 secret `DEEPSEEK_API_KEY`；OpenAI profile 需要 `OPENAI_API_KEY`；其他 profile 按 `api_key_env` 名称添加 secret 并注入 consume 步骤环境。需要让 Autopilot PR/push 触发其他 workflow 时，配置可选 secret `AUTOPILOT_GITHUB_TOKEN`（PAT 或 GitHub App token）；不要把它命名为 `api_key_env`。
   - issue 位于独立仓库时，确认 `[tickets] repo` 指向目标 `issueRepo`，并在代码仓库配置仅授予该 issue 仓库 issue/metadata 权限的 secret `TICKET_ISSUE_TOKEN`；策略文件不重复配置仓库。需要即时外部 issue 事件时，将 `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 原样复制到 issue 仓库 `.github/workflows/`，在该仓库配置 `TICKET_BRIDGE_TOKEN` 与 `TICKET_BRIDGE_TARGET_REPO`；relay 使用 `permissions: {}`、不 checkout、不写 issue。未安装 relay 时可使用 `schedule` 或 `workflow_dispatch`；跨仓 Actions 缺少 `TICKET_ISSUE_TOKEN` 时 fail-closed。
   - 当 `main` 启用“必须 PR + 必需检查 + 对话解决”等完整分支保护时，配置可选 secret `TICKET_SYNC_DEPLOY_KEY`：在仓库 Deploy Key 中安装仅有该仓库写权限的公钥，把对应 SSH 私钥存入 Actions secret，并将该 Deploy Key 加入 `Protect main` 规则集 bypass。未配置时 workflow 保持现有 `GITHUB_TOKEN`/HTTPS 行为；该 secret 只在 plan checkout 的 `ssh-key` 认证中使用，不进入 consume、Codex 或 artifact。
   - consume 模型密钥只注入 consume job；plan 引擎环境不传模型密钥或 `AUTOPILOT_GITHUB_TOKEN`，`TICKET_SYNC_DEPLOY_KEY` 仅用于 checkout 的 `ssh-key` 认证。外部反馈启用后，`feedback-analyze` job 权限为 `{}` 且无 checkout，只注入 `EXTERNAL_FEEDBACK_API_KEY`（或重新接线到所选 profile 的专用 secret），不得注入 GitHub/Deploy/consume 密钥；`feedback-writeback` 只授予 `contents: read` 与 `issues: write`，不接收模型密钥。自动合并后 plan 显式关闭匹配默认分支 issue 并在同一运行回写 `done`（同仓使用 `GITHUB_TOKEN`，跨仓使用 `TICKET_ISSUE_TOKEN`），不依赖仓库自动关闭 issue 设置或第二次 workflow。
   - 外部反馈入口默认 `external_feedback.enabled = false`。如要启用，由维护者审阅作者关联、限额与模板结构，将 `bmad-gh-feedback-intake/assets/issue-templates/*.yml` 复制到 `.github/ISSUE_TEMPLATE/`，创建 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 状态标签，并在 `[external_feedback.analysis]` 配置有效 feedback profile（模板提供使用 `EXTERNAL_FEEDBACK_API_KEY` 的 `feedback` profile）与密钥，再显式启用策略；profile 的 `api_key_env` 必须与所有非 feedback 角色分离。`observe`/dry-run 始终零 GitHub/工单树写入；分析失败、越权或 schema 拒绝不回退规则。
   - 独立 `issueRepo` 启用外部反馈时，四类 Issue Forms、`feedback:*` 标签、可信 marker、评论、提案与写回都安装/路由到 `issueRepo`；代码仓库配置 `TICKET_ISSUE_TOKEN` 并仅注入 `feedback-collect`/`feedback-writeback` 的跨仓 issue 调用（GHE 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`），`feedback-analyze` 保持无 GitHub/Issue/Deploy/consume 凭据、无 checkout/tools。来源身份与审计 marker 含 `source_repo`/`source_ref`/`remote`；旧数字 `source_issue` marker 仅在 `remote` 匹配时兼容；接纳后的本地工单 `tracker_id`/`remote` 指向 `issueRepo`，Story Init 不重复发布。
6. 安装后的策略模板默认 `enabled = true`、`mode = "observe"`、`auto_merge = false`、`require_ci_green = true`、`consume.scope_labels = []`、`lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60`（旧策略可用 `execution_timeout_minutes` 作为每阶段回退），并包含北京时间 DeepSeek 峰谷窗口；`[external_feedback]` 默认 `enabled = false`，`[external_feedback.analysis]` 指向专用 `feedback` profile。`[intake.type_labels]` 显式映射 `story`/`spike`/`bug` 叶子类型与 `epic` 容器类型；`[intake.triage]` 默认 `mode = "opt_in"`，只对带显式 opt-in 标签、作者关联为 `OWNER`/`MEMBER` 且确定性规则唯一命中的无类型 issue 补标签，不调用模型；`epic` 永不自动建成叶子工单。模板不需要自定义 `bmad` 标签。保守默认（`observe`）不会改 issue、不会 consume，交付也停在 PR 等待人工合并。先配置 `DEEPSEEK_API_KEY`（启用外部反馈时另配 `EXTERNAL_FEEDBACK_API_KEY`）、审阅 guardrails 并运行：
   ```bash
   node .github/scripts/bmad-gh-autopilot.mjs --check
   node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
   ```
   确认计划与时间窗无误后，再由维护者显式切换到 `mode = "assist"`（仅消费授权 `/bmad run` 的 issue）或 `mode = "auto"`，并按需显式开启 `auto_merge = true` 且保持 `require_ci_green = true`，才进入受控无人值守交付。本仓库自身策略当前已是 `auto` 与 `auto_merge = true`，但仍需配置 `DEEPSEEK_API_KEY`。

## 报告

报告每个文件的 `installed` / `unchanged` / `overwritten` / `kept` 状态，列出未提交的 `_bmad/` 依赖、待配置权限与密钥，以及下一步检查命令。不得在本步骤创建 Issue、运行 workflow、推送或创建 tag/release。
