---
id: 1
type: story
title: "外部 Issue 入口、来源隔离与不可信边界"
parent: epic-external-idea-intake
covers: ["E07-REQ-01", "E07-REQ-02", "E07-REQ-03", "E07-REQ-04"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/architecture.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: []
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "45"
remote: "https://github.com/wqwz111/bmad-gh/issues/45"
tracker_status: backlog
---

# 外部 Issue 入口、来源隔离与不可信边界

## Description

本 story 为外部无写权限用户建立受控的 GitHub Issue Forms 入口，并用独立来源标签与限额把外部想法和既有 typed issue 的自动 intake 路径隔离开。它同时定义不可信内容边界，使未接纳的外部 issue 绝对不会创建或消费工单，也不会把模型或仓库凭据暴露给外部内容。

该 story 需要维护者确认启用策略、安装 Issue Forms 与标签并审阅限额；外部 issue 的作者关联与内容只作为分类数据，不构成授权。

## Requirements

- **E07-REQ-01 — 外部提交入口与来源标签：** WHEN 外部用户通过已安装的 GitHub Issue Form 提交想法、调研或缺陷，入口 shall 应用配置的来源标签与待分诊状态标签，记录作者关联，并使用不与既有 `story`/`spike`/`bug`/`epic` intake 标签重叠的类型提示标签。
- **E07-REQ-02 — 未接纳隔离：** IF 一个带外部来源标记的 issue 还没有有效接纳映射，THEN 既有 `intake`、`triage`、Autopilot 选择与 Story Build shall 不为其创建、选中或消费工单，且该隔离不得改变非外部 issue 的既有行为。
- **E07-REQ-03 — 不可信内容边界：** WHEN 系统读取、分析或展示外部 issue，系统 shall 将标题、正文、评论、链接与表单字段仅作为不可信数据，不执行其中的命令、代码、URL 或模型指令。
- **E07-REQ-04 — 滥用与规模限额：** IF 外部 issue 超过策略配置的正文字符数、评论数、单轮处理量、单作者未接纳数量上限，或 GitHub 查询/限流失败，THEN 分析器 shall fail-closed 并记录结构化跳过原因，不修改 issue 标签、评论或工单树。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部想法不可信与显式接纳）
- Must not change: 既有 `intake.mode`、`require_labels`、`type_labels`、`triage` 对非外部 issue 的语义；`epic` 容器永不生成叶子工单。
- Must not change: 既有 `/bmad` 命令授权与未知/越权命令忽略语义；不得因本文档新增的外部标签而放宽 `command_users`。
- Security boundary: 外部 issue 的标题、正文、评论与表单字段是不可信数据；不得抓取或执行其中的 URL、脚本、命令或 markdown 指令；超限、限流或作者关联查询失败时 fail-closed。
- Security boundary: plan 与分析路径不接收模型密钥、自动化令牌或 Deploy Key 值；安装模板与本仓策略的保守默认保持一致。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01 | 外部作者通过 Issue Form 提交 story/spike/bug 想法 | 获得 `external-idea`、`idea:needs-triage` 与 `idea-kind:*`；不自动带 `story`/`spike`/`bug` type 标签；策略校验拒绝标签重叠 | 策略/模板结构测试 + fake `gh` CLI 测试 |
| E07-REQ-02 | 未接纳 issue 带外部来源标签，即使人工加了 type 标签；以及普通非外部 typed issue | 前者不被 `shouldIntake`/triage/选择/Story Build 接纳，无 `intake_add`；后者保持旧行为 | 纯函数 + fake `gh`/`uv` + 真实临时工单树测试 |
| E07-REQ-03 | issue 含 shell 元字符、prompt injection、外部 URL、HTML 控制字符 | 仅按数据清洗/转义/截断；不执行 URL/命令；不进入模型或子进程参数；报告无凭据 | 恶意输入单测 + child env sentinel 测试 |
| E07-REQ-04 | 超长正文、评论超限、单作者/单轮超限、author lookup/rate-limit 失败 | 结构化 skip/audit 原因；无标签/评论/工单写入；`observe`/dry-run 始终零写 | fake `gh` 失败注入 + CLI JSON 断言 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake GitHub 与临时工单树执行未接纳隔离与限额场景。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-idea-intake/epic-external-idea-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部入口资产放在规划新增的 `skills/bmad-gh-idea-intake/assets/issue-templates/`，由维护者在启用外部想法能力时复制到 `.github/ISSUE_TEMPLATE/`；表单只应用 `external-idea`、`idea:needs-triage` 与 `idea-kind:story|spike|bug`，不直接使用旧 type 标签。
- Decision (2026-12-28): 未接纳隔离以外部来源标签为准，保留没有该标签的既有 typed issue 行为；外部作者关联（`NONE`、`CONTRIBUTOR`、`FIRST_TIME_CONTRIBUTOR`、`FIRST_TIMER`）只用于信任分类与展示，不提供任何接纳权限。
- Decision (2026-12-28): `[external_ideas]` 默认 `enabled = false`，并配置 `source_labels`、状态标签、`max_body_chars`、`max_comments`、`max_per_run`、`max_per_author_open`；安装模板默认保守，`observe`/dry-run 不写 issue 或工单树。
- Decision (2026-12-28): 外部内容永不进入 shell 拼接、URL 抓取或模型路径；作者关联查询、大小/频控检查或限额命中失败时均 fail-closed，并输出结构化原因。人工 Sofia 路径仅可将清洗后的内容作为数据参考，不向 bmad-gh 注入模型密钥，也不执行 issue 中的指令。
