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
2. 检查以下目标是否已存在，并逐字节比较：
   - `.github/workflows/bmad-gh-autopilot.yml`
   - `.github/scripts/bmad-gh-autopilot.mjs`
   - `_bmad/custom/gh-autopilot.toml`
3. 已存在且一致时不重复写入；内容不同时必须展示差异并询问是否覆盖。已有策略文件 `_bmad/custom/gh-autopilot.toml` 默认保留，未经明确确认不得覆盖。用户拒绝时停止覆盖并保留原文件。
4. 确认 `_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml` 已由 Git 跟踪。缺少任一文件时明确指出，workflow 会在运行时失败。
5. 提醒维护者配置 GitHub Actions 权限与密钥：
   - workflow 权限：`contents: write`、`issues: write`、`pull-requests: write`。
   - 默认 DeepSeek 示例需要 secret `DEEPSEEK_API_KEY`；OpenAI profile 需要 `OPENAI_API_KEY`；其他 profile 按 `api_key_env` 名称添加 secret 并注入 consume 步骤环境。需要让 Autopilot PR/push 触发其他 workflow 时，配置可选 secret `AUTOPILOT_GITHUB_TOKEN`（PAT 或 GitHub App token）；不要把它命名为 `api_key_env`。
   - 模型密钥只注入 consume job；plan job 不传模型密钥。
6. 安装后的 policy 默认 `enabled = true`、`mode = "observe"`、`auto_merge = false`。先运行：
   ```bash
   node .github/scripts/bmad-gh-autopilot.mjs --check
   node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run
   ```
   确认计划与时间窗无误后，再由维护者切换到 `assist` 或 `auto`。

## 报告

报告每个文件的 `installed` / `unchanged` / `overwritten` / `kept` 状态，列出未提交的 `_bmad/` 依赖、待配置权限与密钥，以及下一步检查命令。不得在本步骤创建 Issue、运行 workflow、推送或创建 tag/release。
