# 评审指南

本指南用于人工评审和 BMAD 自动评审。评审目标是发现真实缺陷、契约漂移和验证缺口，不以风格偏好代替可复现证据。

## 评审顺序

1. **先读 diff 和测试**：查看相对基线的完整 diff、未跟踪任务文件、受影响调用方和新增/修改的测试；先理解行为变化，再看作者说明。
2. **确认检查证据**：核对 `npm run check`、`npm test`、BMAD v7 validators、`resolve_config.py --check`、`resolve_customization.py --check` 的真实命令和退出结果。测试必须真实通过；未运行的检查必须标记为未验证，不能用静态阅读代替。
3. **核对固定 TEA gate**：确认 story result/plan 与 PR 正文记录了 `bmad-tea-test-design`、`bmad-tea-automate`/TDD、`bmad-tea-test-review` 与 `bmad-tea-trace` 的结果；test-review `Recommendation` 为 `Approve` 或 `Approve with Comments`，trace `gate-decision-*.json` 为 `PASS`，同一 run 的 matrix 与 summary 产物存在，CONFIRMED 缺口已修复并重跑验证。缺失、失败或未运行必须 fail-closed/blocked，不能把未运行当通过，也不能自动接受无人值守 waiver。
4. **检查可复现缺陷**：对每个发现给出文件/行号、触发条件、影响和最小修复；区分已确认（CONFIRMED）、合理待证（PLAUSIBLE）与已驳回（REFUTED）。
5. **查看覆盖缺口**：确认评审人实际检查了哪些文件、调用方和边界；缺失的必需视角不能以“未发现问题”代替。

## 核心评审标准

- **版本一致性**：当前版本在所有版本声明中一致，包括 `.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`package.json`、`package-lock.json` 与 `skills/bmod-bmad-gh/bmod.toml`；不得混入过期版本。
- **宿主边界**：`skills/` 是唯一事实源；新宿主适配器必须复用 `host-adapter-contract.mjs` 的发现、解析、注册转换与失败隔离契约；Codex 清单、OpenCode v2 adapter 和 BMAD 模块不得复制或分叉 skill 内容；`tests/fixtures/reference-host-adapter.mjs` 保持测试专用且不进入 npm 包；不得残留旧宿主标记或旧调用语法。
- **共享场景与自主执行参考**：可分发 BMAD 场景规范以 `skills/bmad-gh-story-context/references/bmad-scenarios.md` 为准，`docs/guides/bmad-scenarios.md` 只保留人读入口；Autopilot 自主执行前提、HITL 与人工闸门以 `skills/bmad-gh-autopilot/references/autonomy-model.md` 为准。核对场景名称、版本映射、review 默认、规则模板、默认启用模板与显式 opt-out 一致，且文档和 skills 不残留按编号划分任务的旧表述。
- **固定 TEA 门禁**：TEA 4.10.3 是仓库工作流硬门槛，不得描述为按需建议。Story Build、Story Open PR/Review 与 Autopilot consume 必须在实现前产出/更新 `{test_artifacts}/test-design/` 最终测试设计，按 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN 补齐测试，并在 PR 前完成 `bmad-tea-test-review` 与 `bmad-tea-trace`；所有产物只写配置的 `{test_artifacts}` 的独立产物根下，且真实路径不能逃逸 worktree。核验 CONFIRMED 缺口已修复重跑、两处 Recommendation 一致、TEA `target.id=story_id` 且 `runKey=story-<story_key>`、trace `PASS`/`COLLECTED`/`source_sha=HEAD`/无 blockers、PR 正文证据、产物无已知密钥、失败时 fail-closed 且不推送 story 或恢复分支。手工路径必须运行 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs`；只有人工流程中维护者显式 waiver、结构化记录原因/批准人/日期/范围后才可带 `--allow-manual-waiver` 通过，Autopilot 始终拒绝 `WAIVED`。
- **中文文档与产物**：新增或修改的仓库文档、spec、plan、review 记录和 result 文档使用简体中文；代码、命令、标识符、路径、分支名、标签名和提交类型前缀保持原文。
- **上游引用泄漏**：除 README 中受测试约束的参考章节外，production files 与新增文档不得出现原始上游仓库、原参考作者或通用仓库所有者占位符。
- **Story Sync 与 CI**：`.github/workflows/bmad-story-sync.yml` 与 `.github/scripts/bmad-story-sync.mjs` 必须和 `skills/bmad-gh-story-sync/` 内模板/脚本逐字节一致，`github-core.mjs` 安装副本也必须逐字节一致；同仓保留 `issues.closed` 且 `state_reason == 'completed'` 的 completed 守卫、标签清理、`changed_files` 精确提交与 Deploy Key SSH/HTTPS 选择，权限保持 `contents: write`、`issues: write`、`pull-requests: read`。跨仓时 workflow 支持 `workflow_dispatch`（单 issue/全量）、跨仓每小时 `schedule`（同仓跳过）与经校验的 `repository_dispatch`；`--workflow-plan` 不调用 GitHub，`--dispatch` 只接受 `{kind, event_repo, issue, state_reason}` 并重新读取真实 issue，非 completed、错误仓库、篡改或非工单 payload 必须零写入。外部 issue 操作只能使用仅注入对应步骤的 `TICKET_ISSUE_TOKEN`，不能回退到 `GITHUB_TOKEN`，缺 token 时 Actions fail-closed；`codeRepo` PR 证据与推送只使用代码仓库令牌或 `TICKET_SYNC_DEPLOY_KEY`，任何 token 不进入报告、日志、评论、artifact、Codex 或模型。可选事件桥 `skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml` 只部署在 issue 仓库，必须保持 `permissions: {}`、无 checkout、无 issue 写操作，只向 `TICKET_BRIDGE_TARGET_REPO` 发送最小四字段 completed 关闭事件；与 `.github/workflows/ci.yml` 使用相同 `setup-uv` 固定提交。`.github/workflows/ci.yml` 的 push 与 pull_request 分支过滤必须是 `['**']`，确保 `story/*` 等带 `/` 分支触发主 CI `check`，且不得借此改变既有 action pin、权限或检查内容。
- **Autopilot 跨仓边界与授权隔离**：策略不重复配置仓库，`issueRepo`/`codeRepo` 必须复用 `github-core.mjs` 解析，plan/consume 报告记录 `issue_repo`、`code_repo`、`same_repo` 与 `repository_boundary`。issue 查询、标签、评论、租约、marker、命令、反馈接纳与关闭只写 `issueRepo`，worktree、分支、PR、PR 标签/评论、CI 与合并只写 `codeRepo`。跨仓 issue 操作只使用按 scope 注入的 `TICKET_ISSUE_TOKEN`，不得回退到代码仓库 `GITHUB_TOKEN`，Actions 缺失 token、事件仓库、工单 `remote` 或 token 身份不匹配时必须零写入并输出结构化原因；GitHub Enterprise Server 正确映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`。`repository_dispatch` 只接受 `{kind, event_repo, issue, action}` 并重新读取 live issue；可选 relay `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 只部署在 issue 仓库，保持 `permissions: {}`、无 checkout、无 issue 写入且只持有 `TICKET_BRIDGE_TOKEN`，失败时捕获 `gh` stderr 并对 token 脱敏。跨仓高影响 `/bmad` 命令与自动合并必须同时在 `issueRepo` 校验作者关联/协作者权限并在 `codeRepo` 校验 `write`/`maintain`/`admin`；权限无法查询时不租约、不跑 Codex、不改 issue。跨仓/fork/来自 `issueRepo` 的 PR 不进入所有权、重试、合并或完成路径；自动合并成功后同一 plan 关闭匹配 issue 并回写 `done`。`TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY` 与 `GITHUB_TOKEN` sentinel 不得进入 Codex、uv、git、artifact、评论或报告。
- **C1–C4 受控同步、原子 CLI 与编排交接**：内容同步必须以 `tickets.py body` 为唯一 title/body 格式来源，支持 `--dry-run` 与 `--check`，在远端编辑、双改和缺失基线分歧时 fail-closed，并兼容 `[tickets] repo` 指向另一 GitHub 仓库；状态同步不得修改 Issue title/body。`bmad-gh-github-ops` 只开放 5 个低风险动作（`find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment`），输出单 JSON、稳定退出码，dry-run 与写回计划一致，`--repo` 只能作断言且必须校验 PR 完整 head。共享 `github-core.mjs` 必须同时供 skills、Autopilot、C1/C2/C4 与 Story Sync 使用，`.github/scripts/github-core.mjs` 与来源逐字节一致。Story Build 的 `ownership`/`stop_after` 必须显式、默认行为不变、输出已执行/未执行副作用与真实 branch/head，且不得使用持久 marker 静默切换。手动 PR CI 必须默认单次或不超过 60 秒短等待，输出 `green|pending|failed|timeout|no-checks`，`no-checks` 不得视为 `green`，失败名称/链接/摘要必须安全截断与转义并可作为不可信修复上下文。
- **BMAD Autopilot 策略与安全**：规范配置为 v2 `_bmad/custom/gh-intake.toml`，旧 `gh-autopilot.toml` 只兼容加载并输出迁移提示。Story Init 必须默认调用幂等安装器补齐 workflow、脚本与策略；新仓库模板默认 `enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、`require_ci_green = true` 与 `[intake.external_feedback].enabled = false`，本仓库 dogfood 仅由维护者显式保留 `auto_merge = true`。检查已有策略、自定义 workflow/脚本与旧 `gh-autopilot.toml` 不被静默覆盖，drift 被报告且 `--force` 不修改策略，`--disabled`/`enabled = false` 可持久 opt-out，`--enable` 仅在显式请求时恢复。所有正式工单必须先有 live GitHub Issue，经统一 `admit/materialize` 物化；`[intake.type_labels]` 映射 `story`/`spike`/`bug` 与 `epic` 容器，缺类型只走统一模型 proposal，模型失败保持未接纳且不回退关键词规则。检查 `--check --strict`、`24:00`/日期/跨年/跨午夜/DST、DeepSeek 峰谷节假日、`observe|assist|auto`、no-keyword-triage、事件 reducer 乱序与双活跃 lease、写后重读并发 claim、旧 `autopilot:*` 标签零写入与双读迁移、独立阶段预算与租约上限、路径 guardrails、固定 TEA 4.10.3、命令授权与自动合并约束；`triage-analyze` 的专用 `TRIAGE_API_KEY` 优先与官方 DeepSeek profile 单 job `DEEPSEEK_API_KEY` 回退不得放宽策略密钥分离、向其它提供商泄露密钥或扩散到其它 job。
- **Autopilot 消费与评论边界**：`DEEPSEEK_API_KEY` 默认只注入 consume；triage 与外部反馈分析只在各自权限 `{}`、无 checkout、无 GitHub token 的隔离 job 接收专用密钥，其中 `triage-analyze` 优先使用独立 `TRIAGE_API_KEY`，仅当官方 DeepSeek profile 且独立 secret 缺失时才在该 job 内回退已有 `DEEPSEEK_API_KEY` 并仍以 `TRIAGE_API_KEY` 环境名运行，`feedback-analyze` 保持独立反馈密钥；临时 `CODEX_HOME/config.toml` 只能写 `api_key_env` 名称，不能包含密钥值；`AUTOPILOT_GITHUB_TOKEN`、`TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`BMAD_GH_GIT_TOKEN` 不得作为 `api_key_env`。Issue 正文、PR 检查文本与上一轮错误摘要按不可信数据转义隔离；consume checkout 关闭凭证持久化，Codex/`gh`/`uv`/普通本地 `git` 使用清理后的环境，父进程只在网络 git 操作中使用临时 `GIT_ASKPASS`。依赖安装按 `package-lock.json`/`pnpm-lock.yaml`/`yarn.lock` 冻结执行，失败由 preflight 恢复步骤复核 lease 后释放；implement/review 分别受 `implement_timeout_minutes`/`review_timeout_minutes` 与 lease 剩余时间约束，不关闭 subagent，固定执行 TEA test-design/automate/test-review/trace。失败前允许路径内现场保存到 `autopilot-recovery/` 分支，下一 attempt 校验后恢复；重试按最新 base 合并或以绑定旧 head 的 `--force-with-lease` 重建可信 PR 分支。所有评论使用自然中文与 `bmad-gh-intake:*` marker，历史旧前缀与旧标签只做双读；暂停、失败达到上限与 `recovery_skipped` 由事件派生，workflow 兜底仅写 `audit` 评论，绝不创建或写入 `autopilot:*` 标签。
- **Autopilot 生命周期与安装副本**：覆盖 live Issue 新接纳、local-only 反向拒绝、显式类型快速路径与统一模型 proposal、事件 reducer 乱序/暂停/失败/重试、并发 claim、`epic` 容器不建叶子、未接纳外部反馈隔离、命令双仓授权、completed 无 merged PR、`/bmad accept`、not planned、PR 合并/关闭与 CI 失败重试、merge 后同运行关闭 issue 与 `done` 回写、分支刷新/恢复、TEA、Deploy Key 与 token 隔离。`.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`、`intake-{core,reducer,migrate}.mjs`、`triage-pipeline.mjs` 与 `feedback-*.mjs` 必须和 `skills/` 规范源逐字节一致；`github-core.mjs` 与 Story Sync 模板/脚本同样逐字节一致；`_bmad/custom/gh-intake.toml` 与 `skills/bmad-gh-autopilot/assets/gh-intake.toml` 仅允许 `consume.auto_merge` 与说明注释不同（本仓由维护者显式保留 `true`，模板为 `false`）。安装器测试必须真实执行新安装、幂等重跑、已有策略/自定义文件保留、`--check`/`--force`、`--disabled`/`--enable` 与旧策略兼容。workflow 必须顶层 `permissions: {}`、按 job 最小授权、pin 完整 SHA、映射 plan outputs、按 issue 串行 consume/分析/写回；`TICKET_SYNC_DEPLOY_KEY` 只进入 plan/sync checkout 的 `ssh-key`，不进入 consume、Codex、模型或 artifact。真实边界测试必须证明 issue-first、模型失败、旧标签迁移、跨仓 token 隔离、并发 claim 与事件乱序，不得只断言源码字符串。
- **测试真实性**：优先检查能真实失败的行为测试、边界测试和安装副本测试；不得削弱既有断言、跳过失败测试或把源码字符串断言当作完整运行时证明。
- **仓库治理**：`_bmad/` 团队配置与脚本可跟踪，`_bmad-output/initiative-*/` 工单树可跟踪；个人配置、渲染缓存和非 initiative 草稿继续忽略。
- **安全边界**：评审未授权的外部副作用，包括创建 GitHub Issue、触发 workflow、推送、创建 tag/release 或修改本机个人配置。
- **跨仓外部反馈与来源隔离**：受控独立 `issueRepo` 下，Issue Forms、`feedback:*` 标签、可信 marker、不可信信封、模型提案、来源哈希、确定性 writeback 与 `/bmad accept-feedback` 必须继续复用同一契约，只把来源仓库、来源身份、标签、评论、写回与凭据路由到 `issueRepo`，不得新增第二套反馈入口或规则回退。评审必须额外核对 `source_repo`/`source_ref`/`remote` 绑定、旧数字 `source_issue` marker 仅在 remote 匹配时兼容、`feedback-collect`/`feedback-writeback` 跨仓只使用 `TICKET_ISSUE_TOKEN`（GHE 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`）、`feedback-analyze` 无 GitHub/Issue/Deploy/consume token 且无 checkout/tools、接纳后的 `tracker_id`/`remote` 指向 `issueRepo`、Story Init 不重复发布，以及已接纳来源的编辑/关闭/重开与内容同步仍保持隔离。

- **跨仓收集与接纳复核**：`collect` 必须拒绝仓库身份不匹配或缺失的 plan report，并在 artifact 前脱敏 issue 引用标题；旧 marker 的内嵌 `remote` 与 `source_ref` 编号必须与当前 `issueRepo` 一致；Story Build 与直接 consume 必须复核 `bmad-gh-feedback:accept` 审计 marker 并对来源矛盾 fail-closed。

## BMAD `review=medium` 适用要求

本仓库通过的 BMAD v7.3+ 工作流统一使用 `review=medium`。以下改动同样保持该等级，不因风险升级到 `high`：

- 权限、CI/workflow、发布或删除/清理逻辑发生变化。
- 同时修改多个宿主入口、共享 skill、安装副本或跨目录契约。
- 修改 Autopilot 策略 schema、调度/时区、租约、命令授权、密钥注入、路径 guardrails、自动合并、PR 生命周期或 GitHub Actions 权限。
- 修改外部反馈 Issue Forms、`[intake.external_feedback]`、`[intake.external_feedback.analysis]`、共享 `intake-core.mjs`/reducer、`feedback-core.mjs` 与 `feedback-*.mjs` 时，必须核对安装副本逐字节一致、单一 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 状态族、模型密钥分离、分析 job 无 GitHub/Deploy/consume 令牌、写回无模型密钥且重验来源/策略/提案哈希、恶意内容与查询失败 fail-closed、未接纳隔离和 OKR-7 指标。
- 修改跨仓外部反馈路由、来源身份、旧 marker 兼容、`feedback-analyze` 凭据白名单、反馈接纳来源审计或 workflow feedback job 权限时，必须同时验证同仓默认、跨仓 `issueRepo`、GHE 主机、缺 token/错误仓库、token sentinel、显式接纳与 Story Init 去重。
- 涉及版本发布、版本一致性、BMAD 配置、工单树或持久化状态。
- 改动跨 3 个以上文件。

BMAD v7.2.1 与当前 Story Build/Autopilot 的 `bmad-build` 路径不接受 `medium`/`high`；`bmad-build` 只接受 `none|quick|thorough|auto`，`bmad-code-review` 只接受 `quick|thorough` 且默认 `thorough`。需要与 `review=medium` 对齐时使用合法兼容映射 `thorough`，不得传入非法值。

非平凡仓库治理任务使用 `review=medium` 执行独立的两遍评审，覆盖改动、直接依赖、风险相关调用方、共享契约、安装副本与测试缺口：

1. 第一遍：检查控制流、删除行为、失败路径、边界条件与直接依赖。
2. 第二遍：跨文件核对共享契约、宿主入口、安装副本、文档、技能、配置与测试一致性。

Autopilot 与支持 subagent 的宿主继续执行独立多代理评审；仅当宿主确实不提供 subagent 工具时才按 BMAD fallback 记录覆盖缺口。调整评审等级不改变固定 TEA gate、fail-closed、路径 guardrails 或安全边界。

评审记录写入对应 result 文档的 `## Review`，至少包含：执行等级、评审目标或 fallback、每位评审人的 `Checked:` 覆盖清单、CONFIRMED/PLAUSIBLE/REFUTED 分类、已驳回发现的理由、覆盖缺口与结论。独立评审不提供作者总结。
