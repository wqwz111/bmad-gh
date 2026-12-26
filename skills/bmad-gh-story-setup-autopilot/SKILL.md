---
name: bmad-gh-story-setup-autopilot
description: 'Use when installing the optional BMAD Autopilot workflow into the current repository, including policy detection, overwrite confirmation, permissions and model secret guidance.'
---

# Story Setup Autopilot：安装可选自动消费流程

本 skill 用于把 BMAD Autopilot 安装到当前仓库。它沿用 Story Setup CI 的同类模式：只做安装入口与检查，真正的策略模板、脚本和工作流由自包含的 `bmad-gh-autopilot` skill 提供，不在本 skill 复制文件。

## 前置条件

从主检出执行。仓库需要已提交的 `_bmad/`、BMAD v7.2.1+、Method 模块、Sofia 的 GitHub Issues store、Node.js 22+、`uv` 与 `gh` 2.94+。

## 安装步骤

1. 调用 `bmad-gh-autopilot`，要求执行“安装 Autopilot”。
2. 检查以下目标是否已存在；workflow 与脚本按字节比较，已有策略默认保留并报告 `kept`：
   - `.github/workflows/bmad-gh-autopilot.yml`
   - `.github/scripts/bmad-gh-autopilot.mjs`
   - `_bmad/custom/gh-autopilot.toml`
3. workflow 与脚本已存在且字节一致时不重复写入；内容不同时必须展示差异并询问是否覆盖。已有策略文件 `_bmad/custom/gh-autopilot.toml` 默认保留，不因 `mode`、说明注释、窗口或模型自定义而进入字节覆盖确认；只有维护者明确要求从模板刷新时才展示差异并等待确认。用户拒绝时停止覆盖并保留原文件。
4. 确认 `_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml` 已由 Git 跟踪。缺少任一文件时明确指出，workflow 会在运行时失败。
5. 提醒维护者配置 GitHub Actions 权限与密钥：
   - workflow 权限：`contents: write`、`issues: write`、`pull-requests: write`。
   - 默认 DeepSeek profile 需要 secret `DEEPSEEK_API_KEY`；OpenAI profile 需要 `OPENAI_API_KEY`；其他 profile 按 `api_key_env` 名称添加 secret 并注入 consume 步骤环境。需要让 Autopilot PR/push 触发其他 workflow 时，配置可选 secret `AUTOPILOT_GITHUB_TOKEN`（PAT 或 GitHub App token）；不要把它命名为 `api_key_env`。
   - 当 `main` 启用“必须 PR + 必需检查 + 对话解决”等完整分支保护时，配置可选 secret `TICKET_SYNC_DEPLOY_KEY`：在仓库 Deploy Key 中安装仅有该仓库写权限的公钥，把对应 SSH 私钥存入 Actions secret，并将该 Deploy Key 加入 `Protect main` 规则集 bypass。未配置时 workflow 保持现有 `GITHUB_TOKEN`/HTTPS 行为；该 secret 只在 plan checkout 的 `ssh-key` 认证中使用，不进入 consume、Codex 或 artifact。
   - 模型密钥只注入 consume job；plan job 不传模型密钥。
6. 安装后的策略模板默认 `enabled = true`、`mode = "observe"`、`auto_merge = false`、`require_ci_green = true`、`consume.scope_labels = []`、`lease_ttl_minutes = 180`、`execution_timeout_minutes = 120`，并包含北京时间 DeepSeek 峰谷窗口。`[intake.type_labels]` 显式映射 `story`/`spike`/`bug` 叶子类型与 `epic` 容器类型；`[intake.triage]` 默认 `mode = "opt_in"`，只对带显式 opt-in 标签、作者关联为 `OWNER`/`MEMBER` 且确定性规则唯一命中的无类型 issue 补标签，不调用模型；`epic` 永不自动建成叶子工单。模板不需要自定义 `bmad` 标签。保守默认（`observe`）不会改 issue、不会 consume，交付也停在 PR 等待人工合并。先配置 `DEEPSEEK_API_KEY`、审阅 guardrails 并运行：
   ```bash
   node .github/scripts/bmad-gh-autopilot.mjs --check
   node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
   ```
   确认计划与时间窗无误后，再由维护者显式切换到 `mode = "assist"`（仅消费授权 `/bmad run` 的 issue）或 `mode = "auto"`，并按需显式开启 `auto_merge = true` 且保持 `require_ci_green = true`，才进入受控无人值守交付。本仓库自身策略当前已是 `auto` 与 `auto_merge = true`，但仍需配置 `DEEPSEEK_API_KEY`。

## 报告

报告每个文件的 `installed` / `unchanged` / `overwritten` / `kept` 状态，列出未提交的 `_bmad/` 依赖、待配置权限与密钥，以及下一步检查命令。不得在本步骤创建 Issue、运行 workflow、推送或创建 tag/release。
