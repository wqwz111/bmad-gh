---
id: 4
type: story
title: "跨仓外部反馈与显式接纳闭环"
parent: epic-cross-repo-issues
covers: ["E09-REQ-15", "E09-REQ-17"]
okrs: ["OKR-9"]
invariants: ["INV-2", "INV-5", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
context: ["skills/bmad-gh-feedback-intake/SKILL.md", "skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs", "skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs", "skills/bmad-gh-feedback-intake/scripts/feedback-analysis.mjs", "skills/bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs", "skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs", ".github/scripts/feedback-core.mjs", ".github/scripts/feedback-proposal.mjs", ".github/scripts/feedback-analysis.mjs", ".github/scripts/feedback-pipeline.mjs", ".github/scripts/feedback-acceptance.mjs", "skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-story-build/scripts/feedback-guard.mjs", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs", "skills/bmad-gh-story-context/SKILL.md", "docs/architecture.md", "docs/reference/configuration.md", "docs/reference/autopilot.md", "docs/guides/ticket-tree.md", "docs/guides/getting-started.md", "docs/development/testing.md", "docs/development/review.md", "tests/bmad-gh/feedback-intake.test.mjs", "tests/bmad-gh/feedback-proposal.test.mjs", "tests/bmad-gh/feedback-pipeline.test.mjs", "tests/bmad-gh/feedback-acceptance.test.mjs", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: [3]
refined: true
hitl: true
risk: high
tracker_id: "65"
remote: "https://github.com/wqwz111/bmad-gh/issues/65"
tracker_status: in-progress
assignee: "wqwz111"
---

# 跨仓外部反馈与显式接纳闭环

## Description

本 story 把既有外部反馈能力完整复用到独立 issue 仓库：Issue Forms、`feedback:*` 标签、不可信内容信封、模型唯一语义分析、隔离只读 `feedback-analyze`、确定性 writeback 与 `/bmad accept-feedback` 都保留原契约，只把来源仓库、来源身份、标签、评论、写回和权限路由到配置的 `issueRepo`。维护者负责在 issue 仓库安装表单与标签、在代码仓库配置最小权限 secret，并决定启用策略；本 story 不新增第二套反馈入口或规则式分析，也不改变已经接纳后的本地工单隔离。

## Requirements

- **E09-REQ-15 — 外部反馈复用与来源身份：** WHEN 外部反馈位于独立 `issueRepo`，现有 Issue Forms、`feedback:*` 标签、来源校验、模型唯一语义分析、隔离 `feedback-analyze`、确定性 writeback 与 `/bmad accept-feedback` shall 继续复用同一契约；反馈来源身份与审计 marker shall 包含规范仓库；`feedback-analyze` shall 保持无 GitHub token、无 checkout、无工具；接纳后的本地工单 shall 将 `tracker_id`/`remote` 指向 `issueRepo` 且不被 Story Init 重复发布。
- **E09-REQ-17 (OKR-9) — 测试、文档与交付边界：** 实现 shall 为同仓、跨仓、GHE 主机、错误仓库/权限、token 哨兵、事件桥与反馈隔离补齐行为测试和工作流契约测试，并同步更新架构、配置、Autopilot、工单树、快速开始、测试与评审文档；实现 shall 不 bump 版本、不打 tag、不创建 Release、不 push、不运行真实 workflow。

## Invariants & Boundaries

- Binding invariants: `INV-2`（无静默漂移）, `INV-5`（显式授权与最小暴露）, `INV-7`（共享 GitHub 语义）, `INV-8`（外部反馈不可信边界）, `INV-9`（接纳后无静默改写）, `INV-10`（仓库职责分离）, `INV-11`（仓库身份无歧义）, `INV-12`（跨仓最小权限）。
- Must not change: 四类 Issue Forms 字段、单一 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 状态族、默认 `enabled = false`、模型唯一语义分析、schema/allowlist、未接纳隔离、限额与 `/bmad accept-feedback` 非语义接纳闸门。
- Must not change: 未接纳反馈不得创建或消费工单；模型不得接纳、拒绝、关闭、授权或写回；已接纳外部反馈的原始 issue 仍是来源记录，外部编辑/关闭/重开不得静默改写本地工单。
- Security boundary: 外部分析模型密钥只注入 `feedback-analyze`；`feedback-collect`/`writeback` 只拿 issue 仓库所需最小权限，`feedback-analyze` 无 GitHub token、无 checkout、无工具；所有 issue 字段按不可信数据处理。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-15 | 外部 issue 仓库启用反馈、安装 forms/labels、提交 bug/feature/spike/other | 表单与 `feedback:*` 标签只写入 `issueRepo`；首次只写 `feedback:new` 与可信 marker；未接纳 issue 不建单、不消费 | fake `gh`/`uv`、临时工单树与 Issue Forms 解析测试 |
| E09-REQ-15 | `collect → analyze → writeback` 在外部 issue 仓库运行，设置全部 token 哨兵 | 输入信封与提案来源包含规范仓库；`feedback-analyze` 无 GitHub/Deploy/consume/issue token、无 checkout/tools；写回只使用最小 issue 权限；任何 artifact/日志不含哨兵 | 隔离运行与环境白名单测试、artifact 敏感值扫描、安装副本比较 |
| E09-REQ-15 | `/bmad accept-feedback` 从独立 issue 仓库接纳为本地 backlog/现有 epic 子项 | 本地在 `codeRepo` 工单树创建工单；`tracker_id`/`remote` 指向 `issueRepo`；父子/blocked-by/milestone/标签在 `issueRepo` 镜像；Story Init 不重复建 issue；内容同步默认隔离 | fake `gh`/`uv`、真实临时工单树 CLI 测试、`tickets.py add/mirror/status/trace` |
| E09-REQ-15 | 旧数值 `source_issue` marker、remote 不匹配、外部编辑/关闭/重开 | 旧 marker 仅在 `remote` 匹配时接受；不匹配 fail-closed；外部变更不静默改写本地工单 | marker 兼容 fixture、变更隔离与冲突测试 |
| E09-REQ-17 | 全量测试、文档与安装副本核对 | 同仓/跨仓/GHE/错误权限/token 哨兵/事件桥/反馈均有行为测试与文档；`npm run check`/`npm test`/trace/autopilot `--check`/安装副本比较通过；未 bump 版本或 push | 仓库验证命令与 `git diff`/`cmp` 检查 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`uv run _bmad/method/scripts/tickets.py --project-root . status`/`trace`、`node skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs --check`，并比较反馈脚本安装副本与 `skills/` 源文件逐字节一致。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/epic-cross-repo-issues.md, Requirements
- skill — skills/bmad-gh-feedback-intake/SKILL.md, 外部反馈入口与隔离
- reference — docs/reference/configuration.md, 外部反馈配置
- reference — docs/reference/autopilot.md, 外部反馈三段隔离与安全边界
- guide — docs/guides/ticket-tree.md, 外部反馈接纳与工单树
- testing — docs/development/testing.md, 外部反馈测试

## Notes

- Decision (2026-12-29): 复用现有外部反馈全部语义与状态机，不新增第二套入口或规则回退；跨仓仅改变仓库解析、来源身份与凭据路由。
- Decision (2026-12-29): 新来源身份与 marker 使用规范仓库限定引用；旧数字 `source_issue` 只在 `remote` 匹配当前 issue 仓库时继续接受。
- Hitl: 维护者在 `issueRepo` 安装 Issue Forms 与 `feedback:*` 标签、在代码仓库配置 issue/deploy 凭据，并审阅 `observe`/dry-run 后才启用反馈策略。
- Risk check (high): 评审必须额外验证 `feedback-analyze` 不接收任何 GitHub/Deploy/consume/issue token、未接纳隔离不被跨仓配置绕过、接纳后来源隔离仍生效。
