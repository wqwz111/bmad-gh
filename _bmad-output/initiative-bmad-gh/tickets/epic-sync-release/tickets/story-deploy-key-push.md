---
tracker_id: "21"
id: 3
type: story
title: "Deploy Key 推送认证支持"
parent: epic-sync-release
covers: ["E02-REQ-10", "E02-REQ-11", "E02-REQ-12", "E02-REQ-13"]
okrs: ["OKR-2"]
invariants: ["INV-2", "INV-5"]
context: [".github/workflows/bmad-gh-autopilot.yml", ".github/workflows/bmad-story-sync.yml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", "skills/bmad-gh-story-sync/assets/bmad-story-sync.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-story-sync/SKILL.md", "skills/bmad-gh-story-setup-ci/SKILL.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "tests/bmad-gh/skills.test.mjs", "docs/reference/autopilot.md", "docs/development/testing.md"]
after: []
assignee: ""
refined: true
hitl: true
risk: high
tracker_status: backlog
remote: "https://github.com/wqwz111/bmad-gh/issues/21"
---

# Deploy Key 推送认证支持

## Description

本 story 为 Autopilot plan 的工单镜像推送与 Story Sync 的同步提交推送增加可选 SSH Deploy Key 认证。仓库配置 secret `TICKET_SYNC_DEPLOY_KEY` 时，两条工作流使用仅该仓库写权限的 Deploy Key 推送到 `main`；未配置时保持现有 `GITHUB_TOKEN`/HTTPS 行为不变。

## Requirements

- **E02-REQ-10 (OKR-2) — 可选 Deploy Key 推送认证：** WHEN 仓库 secret `TICKET_SYNC_DEPLOY_KEY` 已配置，Autopilot plan 的工单镜像推送与 Story Sync 的提交推送 shall 通过 SSH Deploy Key 认证并推送到 `main`；未配置时 shall 保持现有 `GITHUB_TOKEN`/HTTPS 行为不变。
- **E02-REQ-11 — 工作流安装副本一致性：** Story Sync 与 Autopilot workflow 模板 shall 与 `.github/workflows/` 安装副本逐字节一致。
- **E02-REQ-12 — 推送密钥最小暴露：** `TICKET_SYNC_DEPLOY_KEY` shall 只进入需要推送的 checkout 认证路径，不得注入 consume、Codex 子进程、模型环境或 artifact；`AUTOPILOT_GITHUB_TOKEN` 不得进入 plan。
- **E02-REQ-13 — 配置、授权与轮换说明：** skills 与 docs shall 说明 secret 名称、创建并安装仅该仓库写权限 Deploy Key 的步骤、在规则集中加入 bypass 的方法、未配置兼容行为、私钥不泄露及轮换边界。

## Invariants & Boundaries

- Binding invariants: INV-2（无静默漂移）, INV-5（显式授权与最小暴露）
- Must not change: 未配置 `TICKET_SYNC_DEPLOY_KEY` 时，checkout 与 push 继续使用现有 `GITHUB_TOKEN`/HTTPS 路径。
- Must not change: 不实际创建 Deploy Key，不修改 `Protect main` 规则集，不推送代码或创建 GitHub Issue/PR/tag/release。
- Security boundary: Deploy Key 只授予 bmad-gh 单仓库写权限；私钥仅存于 Actions secret，不写入仓库、日志、报告或 artifact，只进入 plan/sync checkout 认证，不向 plan/consume 引擎进程环境、Codex 或模型步骤暴露。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-10 | secret 存在/缺失 | checkout 使用 `ssh-key` 且 Git remote 选择 SSH；缺失时保留默认 GITHUB_TOKEN/HTTPS | 可执行 checkout/git 认证选择测试 |
| E02-REQ-11 | 比较 skill 模板与 `.github/workflows/` 副本 | 两个 workflow 均逐字节一致 | 字节比较测试 |
| E02-REQ-12 | 检查 plan/consume/install/Codex/artifact 边界 | Deploy Key 只出现在 plan checkout；`AUTOPILOT_GITHUB_TOKEN` 不进入 plan；模型密钥只注入 consume | workflow 安全边界测试与 fake CLI 行为测试 |
| E02-REQ-13 | 审阅 skills 与 docs | 包含 secret 名称、Deploy Key 创建/安装、规则集 bypass、未配置兼容、最小权限与轮换说明 | 文档契约断言 |

Verify: 运行 `npm test` 与 `npm run check`，覆盖 workflow 认证选择、模板一致性、安全隔离及文档契约。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-sync-release/epic-sync-release.md, Requirements
- architecture — docs/architecture.md, GitHub Actions 分工
- testing — docs/development/testing.md, 测试与验证
- reference — docs/reference/autopilot.md, 安全边界

## Notes

- Decision (2026-12-26): 使用 `actions/checkout` 的 `ssh-key` 输入实现 secret 存在时的 SSH 认证；空 secret 不启用 SSH，保持默认 `GITHUB_TOKEN`/HTTPS。
- Decision (2026-12-26): Deploy Key 只用于写工单的 plan/sync workflow；consume checkout 继续 `persist-credentials: false` 且不接触该 secret。
