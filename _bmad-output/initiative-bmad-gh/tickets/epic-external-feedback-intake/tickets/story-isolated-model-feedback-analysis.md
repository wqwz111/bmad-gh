---
id: 3
type: story
title: "隔离只读模型运行、写回交接与双路径契约"
parent: epic-external-feedback-intake
covers: ["E07-REQ-10", "E07-REQ-11", "E07-REQ-12"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-autopilot/references/autonomy-model.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "skills/bmod-bmad-gh/bmod.toml", "skills/bmod-bmad-gh/help/routing.toml", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/development/testing.md", "README.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/packaging.test.mjs"]
after: [2]
assignee: "wqwz111"
refined: true
hitl: true
risk: high
tracker_id: "51"
remote: "https://github.com/wqwz111/bmad-gh/issues/51"
tracker_status: in-progress
---

# 隔离只读模型运行、写回交接与双路径契约

## Description

本 story 落地外部反馈模型唯一语义分析的运行边界与双路径契约。人工 BMAD 路径使用宿主模型生成提案，Autopilot 使用显式配置的 `model profile/角色` 调用模型；两条路径复用 story 7.2 的同一提案 schema、schema/allowlist 校验器、状态机与渲染器。模型只在隔离只读上下文中运行，不能直接接纳、拒绝、关闭、授权、写回 GitHub 或修改工单树。

现有 Autopilot `plan` job 不接收模型密钥，因此外部反馈不把模型塞进 plan 或 consume。规划新增独立外部反馈分析步骤/job 与 CLI，按最小权限拆成三段：只读收集阶段获取反馈与只读候选上下文，封装、清洗并截断为不可信数据信封；隔离分析阶段只接收该信封与外部反馈专用模型密钥，无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具，不接收 GitHub/Deploy/consume 密钥，调用配置模型输出严格 JSON proposal artifact；无模型密钥的写回阶段按 schema/allowlist/来源哈希/策略哈希/目标引用校验后渲染中文提案并写入状态标签或评论；写回 job 仅授予更新提案状态/评论所需的最小 `issues: write`，不授予 `contents: write` 或模型密钥，既有 Autopilot `plan`/`consume` 的权限与密钥注入保持不变。模型失败、输出不合规、隔离边界不满足或安全校验失败时直接 fail-closed/跳过并记录原因（可重试模型），不套用规则结果，也不产生部分写入。

策略使用 `[external_feedback.analysis]` 显式选择 `model_profile` 或 `models.roles.feedback_analysis` 角色映射；启用外部反馈时必须解析到有效 profile，且其 `api_key_env` 与既有非 feedback 角色（尤其 consume 的 implement/review）使用的密钥分离，否则 fail-closed。不提供规则分析模式、规则回退或其他静默降级配置；安装模板保持 `[external_feedback].enabled = false` 与全局 `observe`。既有 Autopilot consume 为实现/评审注入自身模型密钥的隔离规则保持不变。

## Requirements

- **E07-REQ-10 — 隔离只读模型执行与写回交接：** WHEN Autopilot 调用外部反馈分析模型，系统 shall 在独立只读分析步骤/job/CLI 中执行，该上下文无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具且不接收 GitHub/Deploy/consume 密钥，模型密钥只注入该分析上下文，全部输入封装为不可信数据，模型输出仅作为提案数据交给无模型密钥的确定性写回阶段校验后写入状态或评论，模型不得直接接纳、拒绝、关闭、授权或修改工单树。
- **E07-REQ-11 — 双路径共享模型提案契约：** WHEN 人工 BMAD 或 Autopilot 路径处理外部反馈，两条路径 shall 复用同一模型驱动的提案 schema、schema/allowlist 校验器、状态机与渲染器；人工路径使用宿主模型，Autopilot 路径使用显式配置的 model profile/role，写回阶段仅按非语义硬边界校验并落盘模型提案。
- **E07-REQ-12 (OKR-7) — 保守启用、零写入与测量：** WHEN 外部反馈能力未配置、被禁用或处于 `observe`/dry-run，系统 shall 保持旧 `intake`/`triage` 行为并执行零 GitHub/工单树写入；启用时未配置有效 model profile/role 则 fail-closed，并输出可供 OKR-7 衡量的提案、分类、跳过、模型重试与 schema 拒绝统计。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 Autopilot consume 的模型密钥隔离原则；consume 的 implement/review 模型密钥仍只按现有白名单注入 consume，不进入外部反馈分析、写回、接纳或授权路径；外部反馈分析模型密钥同样不得进入 consume。
- Must not change: 既有 `models.roles`/`models.profiles` 的兼容语义、`intake`/`triage`、`tickets.py` 与 `/bmad` 命令；外部反馈默认关闭，`observe`/dry-run 零写入。
- Must not change: 模型不得拥有 GitHub 写工具、shell、git/gh、仓库写挂载、Deploy Key 或任意 URL 抓取工具；不得直接发布评论、标签、工单或接纳命令。
- Security boundary: 分析上下文不接收 `GITHUB_TOKEN`、`GH_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、Deploy Key、仓库写 token、既有 consume 模型密钥或其他环境密钥；只接收清洗、截断、封装后的不可信输入信封与外部反馈专用模型密钥。若检测到多余权限、工具或密钥，直接 fail-closed，不调用模型或写回。
- Security boundary: 模型输入由只读收集阶段生成，包含外部反馈字段及只读候选 issue/本地工单摘要，不包含内部系统指令或凭据；输出必须通过严格 JSON schema（拒绝未知字段）、allowlist、长度/字符限制、来源哈希、策略哈希与目标引用校验；无效、超时、越权或隔离失败均 fail-closed/跳过，不能部分发布或回退规则。
- Security boundary: 写回阶段不接收模型密钥，只按 schema/allowlist/边界校验并落盘已有模型提案；不得在写回时重新分类、去重、摘要、补全归属或调用规则分析。模型结果只作为提案候选，最终接纳只能由授权维护者的 `/bmad accept-feedback` 触发。
- Security boundary: 人工 BMAD 宿主模型同样只能产出同一提案 JSON；写入由共享 CLI/工具按非语义边界执行，不把 GitHub 写权限或接纳动作交给模型。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-10 | 运行收集-分析-写回流程；在环境注入 GitHub、Deploy、consume 模型、外部分析模型密钥哨兵；分析输入含 prompt injection、复现命令与恶意 URL；模型返回合法、超时、非 JSON、未知字段、越界或试图授权/写回的输出；模拟分析上下文多出写 token 或 shell 工具 | 分析上下文仅见外部分析模型密钥，无 GitHub/Deploy/consume 密钥、无 GitHub 写权限/仓库写 token、无 shell/git/gh/仓库写工具；输入按不可信数据封装；合法输出只能作为 proposal artifact 交给无模型密钥写回阶段；非法/越界/隔离失败 fail-closed/跳过且无部分写入；模型不能接纳/拒绝/关闭/授权/改树 | 隔离沙箱、子进程环境/文件/网络哨兵、schema/allowlist 矩阵、fake model/fake GitHub 测试 |
| E07-REQ-11 | 同一外部反馈分别经人工宿主模型与 Autopilot 配置的 model profile/role 生成提案，再经人工修订；分别测试缺失/无效/与 consume 重叠的 profile/角色 | 两条路径使用同一提案 schema、校验器、状态机与渲染器；写回只做非语义校验；缺失/无效 profile/角色或密钥重叠 fail-closed；人工编辑保留且重复运行幂等 | 双路径对照测试 + 真实临时工单树 + proposal marker/哈希断言 + 策略校验测试 |
| E07-REQ-12 | 缺失 `[external_feedback]`/`enabled = false`/`observe`/dry-run；启用但未配置有效 model profile/role；查看报告 | 未配置与禁用保持旧行为；observe/dry-run 零 GitHub/工单树写入；缺少有效模型配置 fail-closed；报告包含分类、跳过、模型重试、schema 拒绝、model_profile/model_role 等 OKR-7 指标；无规则回退字段 | 策略/CLI 模式测试 + `autopilot --check` + 报告 schema 断言 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`git diff --check`，并检查隔离副本与工作流权限/密钥哨兵、独立分析 job/CLI、模型失败无规则回退与人工编辑保护。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-intake/epic-external-feedback-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 模型调用、密钥隔离与安全边界
- reference — docs/reference/configuration.md, 模型 profile 与 Autopilot 策略
- testing — docs/development/testing.md, BMAD Autopilot 本地验证
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责

## Notes

- Decision (2026-12-28): 外部反馈语义分析唯一由配置模型承担，不提供规则分析模式或规则回退。策略在 `[external_feedback.analysis]` 显式选择 `model_profile`（优先）或 `models.roles.feedback_analysis` 角色映射，并配置 `max_attempts`、`timeout_seconds` 与 `max_output_chars`；启用时无法解析到有效 profile，或该 profile 的 `api_key_env` 与既有非 feedback 角色重叠，均在策略校验/运行前 fail-closed。安装模板保持 `enabled = false` 与全局 `observe`。
- Decision (2026-12-28): 现有 Autopilot `plan` job 继续保持无模型密钥；规划由独立外部反馈 workflow/job 或最小权限编排器依次调用 `collect`、`analyze`、`writeback` CLI。只读收集阶段使用只读 GitHub 访问生成清洗、截断的不可信输入 artifact；隔离分析阶段只持有选定 feedback profile 的密钥，不持有 GitHub/Deploy/consume 密钥与仓库写工具，输出严格 JSON proposal artifact；写回阶段不持有模型密钥，只保存通过 schema/allowlist/边界校验的提案。
- Decision (2026-12-28): 分析上下文无 GitHub 写权限、无仓库写 token、无 shell/git/gh/仓库写工具且无任意 URL/文件写工具；模型只接收不可信数据信封与固定系统约束，不得执行反馈内容中的命令、脚本、链接或指令。输入/输出不包含令牌、密钥或内部系统信息，报告、评论与 artifact 仅保留白名单字段。
- Decision (2026-12-28): 模型失败、provider 错误、超时、非 JSON、未知字段、越界、越权、隔离边界不满足或安全校验失败时直接 fail-closed/跳过并记录结构化原因；按 `max_attempts` 重试只再次调用模型，不得回退为关键词/规则分类、规则去重、规则摘要或任何规则结果，也不得部分写入。若重试耗尽，保持未接纳状态并等待下一轮。
- Decision (2026-12-28): 人工 BMAD 路径使用宿主模型生成同一 schema 的提案；共享校验器/渲染器只做非语义硬边界检查并由工具写入，宿主模型不能直接接纳、拒绝、关闭、授权或修改工单树。人工编辑过的提案须重新通过 schema/allowlist/边界校验并生成新哈希。
- Decision (2026-12-28): 提案去重哈希包含 `source_hash`、`policy_hash`、`schema_version`、`model_profile`、`model_role` 与提案版本；相同输入重复运行不新增评论/标签，人工修改的 issue 内容或提案评论不被覆盖。模型密钥不进入报告、评论、artifact 元数据、接纳/写回/plan/consume 或下游消费的 accepted 工单。
- Decision (2026-12-28): 实现后不得扩大现有 Autopilot workflow 写权限；既有 consume 的模型密钥白名单与 Codex 子进程隔离保持不变，外部反馈分析 pass 使用独立 profile/密钥与独立只读 job，两类模型密钥互不进入对方路径。
