---
id: 3
type: story
title: "可选隔离模型辅助分析与确定性降级"
parent: epic-external-feedback-intake
covers: ["E07-REQ-08", "E07-REQ-10", "E07-REQ-11"]
okrs: ["OKR-7"]
invariants: ["INV-5", "INV-7", "INV-8"]
context: ["skills/bmad-gh-autopilot/scripts/autopilot.mjs", ".github/scripts/bmad-gh-autopilot.mjs", "skills/bmad-gh-autopilot/assets/gh-autopilot.toml", "_bmad/custom/gh-autopilot.toml", "skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml", ".github/workflows/bmad-gh-autopilot.yml", "skills/bmad-gh-autopilot/SKILL.md", "skills/bmad-gh-autopilot/references/autonomy-model.md", "skills/bmad-gh-story-setup-autopilot/SKILL.md", "skills/bmod-bmad-gh/bmod.toml", "skills/bmod-bmad-gh/help/routing.toml", "docs/reference/autopilot.md", "docs/reference/configuration.md", "docs/development/testing.md", "README.md", "tests/bmad-gh/autopilot-engine.test.mjs", "tests/bmad-gh/autopilot-policy.test.mjs", "tests/bmad-gh/skills.test.mjs", "tests/packaging.test.mjs"]
after: [2]
assignee: ""
refined: true
hitl: true
risk: high
tracker_id: "51"
remote: "https://github.com/wqwz111/bmad-gh/issues/51"
tracker_status: backlog
---

# 可选隔离模型辅助分析与确定性降级

## Description

本 story 为外部反馈提供默认关闭、可按 profile 配置的模型辅助分析路径，用于改善自由文本分类、缺陷复现整理、重复候选与摘要提案质量。确定性规则仍是授权、限额、状态机、校验与写回的硬边界；模型只存在于只读、无 GitHub 写权限、无仓库写 token、无 shell/仓库写工具的隔离分析步骤中，模型密钥只注入该步骤。模型输出必须经过严格 schema、allowlist 与确定性策略校验，失败时回退确定性结果或跳过，且模型不能接纳、拒绝、关闭、授权或修改工单树。人工 BMAD 路径可使用宿主模型起草或细化提案，但须遵守同样的不可信内容封装、校验与人工接纳闸门。

该 story 需要维护者确认模型 profile、失败降级策略、隔离边界与审计字段，并验证模型步骤不持有 GitHub 写权限或写密钥，且既有 Autopilot consume 的模型密钥隔离不被破坏。

## Requirements

- **E07-REQ-08 — 可选隔离模型辅助分析：** WHEN 维护者启用并配置模型辅助分析，模型 shall 仅在只读、无 GitHub 写权限/仓库写 token、无 shell/仓库写工具的最小隔离上下文中分析封装后的不可信数据，模型密钥只注入该步骤，输出须经严格 JSON schema、allowlist 与确定性策略校验，失败时回退确定性结果或跳过，且模型不得接纳、拒绝、关闭、授权或修改工单树。
- **E07-REQ-10 — 双路径共享契约与人工 BMAD：** WHEN Autopilot 或人工 BMAD 路径处理外部反馈，两条路径 shall 复用同一提案 schema、确定性校验器、状态机和渲染器；人工路径可使用宿主模型起草或细化提案，但不得绕过不可信内容边界、严格校验与维护者显式接纳。
- **E07-REQ-11 (OKR-7) — 保守启用、零写入与测量：** WHEN 外部反馈能力未配置、被禁用或处于 `observe`/dry-run，系统 shall 保持旧 `intake`/`triage` 行为并执行零 GitHub/工单树写入；模型辅助关闭但功能已显式启用时仍执行确定性提案路径，并输出可供 OKR-7 衡量的提案、分类、跳过、回退与模型校验统计。

## Invariants & Boundaries

- Binding invariants: INV-5（显式授权与最小暴露）, INV-7（共享 GitHub 语义）, INV-8（外部反馈不可信与显式接纳）
- Must not change: 既有 Autopilot consume 的模型密钥隔离原则；实现/评审模型密钥仍只在既有 consume 路径使用，外部反馈分析密钥不得进入 consume、接纳、授权、写回或反馈消费路径。
- Must not change: 模型不得拥有 GitHub 写工具、shell、仓库写挂载、Deploy Key 或任意 URL 抓取工具；不得直接发布评论、标签、工单或接纳命令。
- Must not change: 既有 `models.roles`/`models.profiles`、`intake`/`triage`、`tickets.py` 与 `/bmad` 命令兼容；模型辅助默认关闭，`observe`/dry-run 零写入。
- Security boundary: 模型输入仅由确定性控制面从只读 GitHub 快照清洗、截断、封装为明确标记的不可信数据信封；输入不包含 token、密钥、本地仓库内容或内部系统指令。
- Security boundary: 模型输出按严格 JSON schema（未知字段拒绝）、allowlist、长度/字符限制、来源哈希与策略复核；无效、超时、越权、含可执行指令或引用未知候选的输出必须回退确定性结果或跳过，不能部分发布。
- Security boundary: 模型结果只作为提案候选，最终接纳只能由授权维护者的 `/bmad accept-feedback` 触发；模型输出和模型密钥不得进入接纳、工单写回或消费路径。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-08 | 启用 `model_assisted` 并运行隔离分析；模型环境注入 GitHub/Deploy/模型密钥哨兵；输入含 prompt injection、复现命令与恶意 URL；模型返回合法、超时、非 JSON、未知字段、越界或试图授权/写回的输出 | 隔离步骤无 GitHub 写 token/写权限/shell 工具；仅所选模型密钥进入该步骤；输出经严格 schema/allowlist/确定性复核；失败回退确定性结果或跳过且无部分写入；模型不能接纳/拒绝/关闭/授权/改树 | 隔离沙箱与子进程环境哨兵测试 + schema/allowlist 矩阵 + fake model/fake GitHub 测试 |
| E07-REQ-10 | 同一外部反馈分别经 Autopilot 隔离模型与人工 BMAD 宿主模型起草，再经人工修订 | 两条路径使用同一提案 schema、校验器、状态机与渲染器；人工可细化但不可绕过校验或人工接纳；人工编辑保留且重复运行幂等 | 双路径对照测试 + 真实临时工单树 + proposal marker/哈希断言 |
| E07-REQ-11 | 未配置/`enabled = false`/`mode = "deterministic"`/`observe`/dry-run；确定性模式显式启用后查看报告 | 未配置与禁用保持旧行为；observe/dry-run 零 GitHub/工单树写入；模型关闭但功能启用时仍走确定性提案路径；报告包含分类、跳过、回退、schema 拒绝、analysis_mode、profile 等 OKR-7 指标 | 策略/CLI 模式测试 + `autopilot --check` + 报告 schema 断言 |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`... trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`git diff --check`，并检查隔离副本与工作流权限/密钥哨兵、模型降级与人工编辑保护。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-intake/epic-external-feedback-intake.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/autopilot.md, 模型调用、密钥隔离与安全边界
- reference — docs/reference/configuration.md, 模型 profile 与 Autopilot 策略
- testing — docs/development/testing.md, BMAD Autopilot 本地验证
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责

## Notes

- Decision (2026-12-28): 策略规划使用 `[external_feedback.analysis]`，包含 `mode = "deterministic" | "model_assisted"`（默认 `deterministic`）、`model_profile = ""`（非空时必须引用 `models.profiles.<name>`，空值关闭模型）、`on_model_failure = "fallback_deterministic" | "skip"`（默认回退）、超时与输出长度上限；安装模板保持 `[external_feedback].enabled = false` 与 `mode = "deterministic"`，模型辅助只由维护者显式启用；既有 `models.roles.triage` 的确定性分诊语义不变。
- Decision (2026-12-28): 模型分析采用独立只读步骤/job：确定性控制面读取 GitHub 元数据并生成清洗、截断的不可信输入 artifact；隔离步骤只持有选定模型 profile 的 API key，不持有 GitHub 写权限、仓库写 token、`AUTOPILOT_GITHUB_TOKEN`、Deploy Key、shell、git/gh 或仓库写挂载，也不向模型暴露任意 URL/文件/命令工具。
- Decision (2026-12-28): 隔离步骤输出严格 JSON artifact，由无模型密钥的确定性控制面校验：固定 schema 与 `additionalProperties: false`、枚举/allowlist 类型与目标、长度与字符限制、来源哈希、策略版本、已知重复候选 ID、引用字段路径；模型不得输出可执行命令或覆盖策略字段。校验失败、超时、provider 错误或输出越界时按 `on_model_failure` 回退确定性提案或跳过，不产生部分标签/评论/工单写入。
- Decision (2026-12-28): 模型只生成提案候选，不自动接纳、拒绝、关闭、授权或修改工单树；最终接纳仍由授权维护者通过 `/bmad accept-feedback` 显式决定，接纳核心不调用模型、不接收模型密钥。
- Decision (2026-12-28): 人工 BMAD 路径可使用宿主模型进行提案/细化，但输入同样封装为不可信数据，输出必须通过共享 schema、校验器与渲染器；写入由工具按确定性规则执行，不把 GitHub 写权限或接纳动作交给模型。
- Decision (2026-12-28): 提案去重哈希包含 `source_hash`、`policy_hash`、`schema_version`、`analysis_mode` 与 `model_profile`；相同输入重复运行不新增评论/标签，人工修改的 issue 内容或提案评论不被覆盖。模型密钥不进入报告、评论、artifact 元数据或下游消费的 accepted 工单。
- Decision (2026-12-28): 实现后不得扩大现有 workflow 写权限，不得破坏 Autopilot consume 的模型密钥白名单与 Codex 子进程隔离；外部反馈分析 pass 的密钥只出现在独立分析步骤，consume 仍只接收其既有实现/评审模型密钥。
