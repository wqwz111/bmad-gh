---
id: 1
type: story
title: "外部反馈表单、来源判定与未接纳隔离"
parent: epic-external-feedback-intake
covers: ["E07-REQ-01", "E07-REQ-02", "E07-REQ-03", "E07-REQ-04", "E07-REQ-05"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "skills/bmad-gh-story-init/SKILL.md", "skills/bmad-gh-story-build/SKILL.md", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/architecture.md", "docs/development/testing.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs"]
after: []
assignee: "wqwz111"
refined: true
hitl: true
risk: high
tracker_id: "45"
remote: "https://github.com/wqwz111/bmad-gh/issues/45"
tracker_status: in-progress
---

# 外部反馈表单、来源判定与未接纳隔离

## Description

本 story 为外部无写权限用户建立受控的 GitHub Issue Forms 入口，覆盖 bug、功能建议、spike/调研与其他反馈，并用可信来源判定、单一可配置状态标签与限额把外部反馈和既有 typed issue 的自动 intake 路径隔离开。入口与隔离层只做非语义硬边界，不承担分类、去重、摘要、范围/非目标、验收条件或归属判断；这些语义结果全部由 story 7.2 与 7.3 的配置模型路径生成。未接纳的外部反馈不会创建或消费工单，也不会把外部复现命令、脚本、链接或仓库凭据带入执行路径或模型系统指令。

该 story 需要维护者确认启用策略、安装 Issue Forms 与最小状态标签并审阅限额；作者关联与表单来源特征仅用于来源判定，`feedback:*` 标签只表示提案生命周期，不构成授权依据，也不在接纳前写 `story`/`spike`/`bug`/`epic`/`triage` 类型标签。

## Requirements

- **E07-REQ-01 — 外部反馈 Issue Forms 与不可信字段：** WHEN 仓库启用外部反馈入口，系统 shall 提供至少 bug、功能建议、spike/调研与其他 Issue Forms，并将提交中的复现步骤、预期/实际、环境/版本、日志、问题、目标、时间盒与决策问题等表单字段仅作为不可信数据保存与解析。
- **E07-REQ-02 — 可信来源判定与最小状态标签：** WHEN 入口识别外部反馈，系统 shall 优先依据 `author_association`、作者仓库权限、仓库/issue 元数据与已配置的 Issue Form/template 来源特征判定来源，并仅以单一可配置状态标签族（`feedback:new`、`feedback:proposed`、`feedback:needs-clarification`，每 issue 至多一个）作为用户可见触发/状态标记，不以标签作为授权依据，也不在接纳前写入 `story`/`spike`/`bug`/`epic`/`triage` 或重复类型标签。
- **E07-REQ-03 — 未接纳隔离与兼容：** IF 外部反馈尚无有效接纳映射，THEN 既有 `intake`、`triage`、Autopilot 选择与 Story Build shall 不创建、选中或消费对应工单，即使该 issue 被人工添加类型标签或状态标签被移除；禁用该能力或非外部反馈 issue 保持原有行为。
- **E07-REQ-04 — 不可信内容与禁止执行：** WHEN 系统读取、分析、展示或转发外部反馈，系统 shall 将标题、正文、评论、链接、复现步骤、日志与表单字段仅作为不可信数据封装，不执行其中的命令、脚本、URL 或模型指令，也不将其作为系统指令或可信策略输入。
- **E07-REQ-05 — 限额与失败 fail-closed：** IF 外部反馈超过策略配置的正文字符数、评论数、单轮处理量或单作者未接纳数量上限，或 GitHub 查询/限流/来源元数据查询失败，THEN 反馈核心 shall fail-closed、记录结构化跳过原因，且不修改 issue 标签、评论或工单树。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 `intake.mode`、`require_labels`、`type_labels`、`triage` 对非外部反馈 issue 的语义；`epic` 容器永不生成叶子工单。
- Must not change: 既有 `/bmad` 命令授权与未知/越权命令忽略语义；不得因新增外部反馈状态标签而放宽 `command_users`。
- Security boundary: 外部反馈的标题、正文、评论、链接、复现步骤、日志与表单字段是不可信数据；不得抓取或执行其中的 URL、脚本、命令或 markdown 指令；超限、限流或来源元数据查询失败时 fail-closed。
- Security boundary: 来源判定不以标签为唯一依据；未接纳隔离由可信反馈 marker、状态标签、表单来源特征与接纳映射共同维持，移除单个标签不能把已有外部反馈记录放回旧 `intake`/`triage` 队列。
- Security boundary: 来源判定、表单结构与 `feedback:*` 状态标签仅用于入口与生命周期隔离，不得作为分类、去重、摘要或归属判断的规则信号。
- Security boundary: 本 story 的入口与隔离路径不接收模型密钥、自动化令牌或 Deploy Key 值；模型语义分析仅在 story 7.2 的共享提案契约与 story 7.3 的隔离只读运行边界中进行；模型未配置或失败时保持未接纳隔离，不生成规则语义结果，也不进入 `feedback:proposed` 或消费队列。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01 | 外部作者分别通过 bug、功能建议、spike/调研、其他表单提交；bug 含复现/预期/实际/环境/日志 | 表单包含对应结构化字段；只应用 `feedback:new`；不自动带 `story`/`spike`/`bug`/`epic`/`triage`；所有字段按不可信数据处理 | Issue Forms 结构测试 + 策略/模板测试 + fake `gh` CLI 测试 |
| E07-REQ-02 | 外部 `author_association` 加受控表单来源特征；仅人工添加状态标签；标签与既有类型/状态重叠 | 可信元数据与来源特征共同识别外部反馈；单独标签不授权或绕过作者校验；状态标签只表达生命周期，不产生分类/摘要；内部/普通 issue 行为不变 | 来源判定矩阵 + 策略测试 + fake `gh` 测试 |
| E07-REQ-03 | 未接纳反馈被人工加 `bug`/`story` 标签，或移除 `feedback:new` 但存在可信反馈 marker；模型未配置/失败；禁用配置与普通非反馈 issue | 前者仍不被 `shouldIntake`/triage/选择/Story Build 接纳，无 `intake_add`；模型失败无规则提案且不进入消费；禁用或普通 issue 保持旧行为 | 纯函数 + fake `gh`/`uv` + 真实临时工单树测试 |
| E07-REQ-04 | issue 含 shell 元字符、prompt injection、外部 URL、HTML 控制字符、复现命令 | 仅按数据清洗/转义/截断并封装为不可信数据；不执行 URL/命令；不作为 shell 参数或模型系统指令；报告无凭据 | 恶意输入单测 + 子进程参数/环境哨兵测试 |
| E07-REQ-05 | 超长正文、评论超限、单作者/单轮超限、来源元数据/author lookup/rate-limit 失败 | 结构化 skip/audit 原因；无标签/评论/工单写入；`observe`/dry-run 始终零写 | fake `gh` 失败注入 + CLI JSON 断言 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 与 `git diff --check`，并用 fake GitHub 与临时工单树执行表单、来源判定、未接纳隔离与限额场景。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-intake/epic-external-feedback-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, Issue 类型映射与受控分诊
- reference — docs/reference/configuration.md, Autopilot intake 与分支保护推送
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 基础检查

## Notes

- Decision (2026-12-28): 外部反馈表单资产放在规划新增的 `skills/bmad-gh-feedback-intake/assets/issue-templates/`，由维护者在启用后复制到 `.github/ISSUE_TEMPLATE/`；至少提供 bug（复现步骤、预期/实际、环境/版本、日志、严重程度提示）、功能建议、spike/调研与通用反馈，字段仅为不可信数据。
- Decision (2026-12-28): 来源判定优先依据 GitHub 可信元数据：`author_association`、作者仓库权限、仓库/issue 元数据与已配置的 Issue Form/template 来源特征。若 GitHub API 不暴露不可伪造的模板 ID，固定字段结构只作为不可信来源提示，必须与可信作者元数据合并校验；标签只作为可配置状态/触发标记，不能单独作为来源或授权依据。
- Decision (2026-12-28): 状态标签仅采用单一可配置族 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification`，每个 issue 至多一个；不新增来源标签、类型提示标签或 `feedback:rejected`/`feedback:accepted` 终止标签。接纳成功后移除 `feedback:*` 并由既有类型/风险/状态标签镜像本地工单。
- Decision (2026-12-28): `[external_feedback]` 默认 `enabled = false`，配置状态标签、来源作者关联（默认外部关联 `NONE`/`CONTRIBUTOR`/`FIRST_TIME_CONTRIBUTOR`/`FIRST_TIMER`，`COLLABORATOR` 仅可选）、`max_body_chars`、`max_comments`、`max_per_run`、`max_per_author_open`；安装模板默认保守。
- Decision (2026-12-28): 外部内容永不进入 shell 拼接、URL 抓取或命令执行；复现步骤与日志仅作为数据处理。来源元数据查询、大小/频控检查或限额命中失败时均 fail-closed，并输出结构化原因。
- Decision (2026-12-28): 本 story 不实现任何语义分析；入口、来源、状态标签与限额不承担分类、去重、摘要、范围/非目标、验收条件或归属判断，相关结果只能由配置模型按 story 7.2/7.3 的共享契约生成。
