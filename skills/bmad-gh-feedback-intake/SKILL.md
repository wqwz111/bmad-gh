---
name: bmad-gh-feedback-intake
description: 'Use when enabling, auditing, or installing external feedback Issue Forms, isolated read-only model analysis, deterministic writeback, and shared proposal contracts.'
---

# 外部反馈入口与非语义隔离边界

本 skill 为没有仓库写权限的外部用户提供受控 GitHub Issue Forms 入口，并实现来源判定、单一 `feedback:*` 状态标签族、限额、不可信内容封装和未接纳隔离。它的 intake 入口与反馈核心是非语义硬边界：不分类、不摘要、不去重、不生成验收条件或归属建议，也不实现规则式语义分析；这些语义能力只由下文共享提案契约调用配置模型提供。

模型驱动的共享提案契约由 `./scripts/feedback-proposal.mjs` 提供：它把配置模型或人工 BMAD 宿主模型的严格 JSON 输出封装为可审计建议，不提供关键词/规则分类、规则去重、规则摘要或规则回退。`./scripts/feedback-analysis.mjs` 提供隔离只读模型运行 CLI，`./scripts/feedback-pipeline.mjs` 提供只读 `collect`、人工 `prepare` 与确定性 `writeback`，`./scripts/feedback-acceptance.mjs` 提供 `/bmad accept-feedback <story|spike|bug>` 共享非语义接纳核心；三者均复用同一提案 schema、校验器、状态机与简体中文渲染器。

## 资产

- `./assets/issue-templates/bug.yml`：缺陷反馈，收集复现步骤、预期行为、实际行为、环境/版本、日志/堆栈与严重程度提示。
- `./assets/issue-templates/feature.yml`：功能建议，收集问题、建议方案、预期价值与替代方案。
- `./assets/issue-templates/spike.yml`：Spike/调研，收集问题、目标、时间盒与决策问题。
- `./assets/issue-templates/other.yml`：其他反馈，收集问题与补充信息。
- `./scripts/feedback-core.mjs`：共享非语义实现，由 Autopilot 与后续 BMAD 路径复用。
- `./scripts/feedback-proposal.mjs`：共享模型提案契约，封装 schema/allowlist 校验、模型调用重试与 fail-closed、只读引用校验、中文 marker 渲染、幂等写回规划与人工编辑保护。
- `./scripts/feedback-analysis.mjs`：隔离只读模型分析 CLI；仅通过受信任配置 endpoint 调用模型，不提供 shell、git、gh、GitHub 写权限或任何模型工具。
- `./scripts/feedback-pipeline.mjs`：只读收集、人工宿主模型提案准备与无模型密钥写回 CLI；写回只执行非语义硬校验、状态标签切换与 append-only 评论。
- `./scripts/feedback-acceptance.mjs`：显式接纳闸门；校验真实授权评论、来源元数据、提案 schema/哈希/版本、类型、独立 backlog 或既有 epic 目标、covers/依赖引用与高置信重复处理状态，在共享物理 store 锁下两阶段材料化 `refined:false → true` 工单，切换类型/风险/`hitl`/状态标签并镜像父子 issue、blocked-by 与 initiative milestone，同时写入审计 marker 与 Notes；还提供接纳后来源内容变更检测与 OKR-8 指标。

所有表单字段——包括标题、正文、评论、链接、复现命令、日志与表单结构文本——都按不可信数据处理。系统只做清洗、HTML 转义、凭据模式脱敏、截断和 JSON 信封封装；不会抓取或执行其中的 URL、命令、脚本或模型指令，也不会把表单内容当作系统指令或策略输入。

## 维护者启用步骤

1. 审阅 v2 `_bmad/custom/gh-intake.toml`（旧 `gh-autopilot.toml` 仅兼容加载）的 `[intake.external_feedback]`。能力默认 `enabled = false`；在维护者确认作者关联、状态标签、模板结构与限额前不要打开。
2. 将 `./assets/issue-templates/` 下的四个 YAML 复制到仓库 `.github/ISSUE_TEMPLATE/`。不要在表单中声明 `story`/`spike`/`bug`/`epic`/`triage` 类型标签。
3. 在仓库创建且仅创建以下状态标签（可改名，但必须保持同一可配置族和每 issue 至多一个的约束）：`feedback:new`、`feedback:proposed`、`feedback:needs-clarification`。
4. 配置 `[intake.external_feedback.analysis]`：显式选择 `model_profile`（优先）或 `models.roles.feedback_analysis`，并设置 `max_attempts`、`timeout_seconds` 与 `max_output_chars`。所选 profile 的 `api_key_env` 必须与 `triage`/`plan`/`implement`/`review` 使用的密钥分离；安装模板默认提供使用 `EXTERNAL_FEEDBACK_API_KEY` 的 `feedback` profile。
5. 运行 `node .github/scripts/bmad-gh-autopilot.mjs --check` 校验策略，再用 `plan --dry-run` 审阅计划。`observe`/`--dry-run` 保持零 GitHub/工单树写入。

## 迁移与启用顺序

1. 先升级到包含未接纳隔离、共享提案契约与显式接纳的版本，并确认旧 `intake`/`triage`/Autopilot/Story Build 会跳过 `feedback:*` 标签和可信 feedback marker，且缺失 `[intake.external_feedback]` 时保持旧行为。
2. 验证完成后，再把 `assets/issue-templates/*.yml` 安装到 `.github/ISSUE_TEMPLATE/` 并创建 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification`；Issue Forms 与状态标签不得带类型提示标签，也不得使用 `--force` 覆盖已有标签颜色。
3. 在仓库本地 v2 `_bmad/custom/gh-intake.toml`（旧 `gh-autopilot.toml` 仅兼容加载） 中配置独立 feedback model profile/密钥与显式接纳允许列表，先用 `plan --dry-run` 验证零写入，再显式打开 `[intake.external_feedback].enabled`。Story Init 默认生成的模板全局 `intake.mode = "auto"`、`consume.mode = "auto"` 与 `auto_merge = false`，但外部反馈保持 `[intake.external_feedback].enabled = false`。
4. 仓库专属启用不进入 `skills/` 分发模板；迁移不得自动改写历史 issue、人工标签或版本号。

## 来源、状态与隔离

- 来源判定优先使用 GitHub 可信元数据：issue 的 `author_association`、作者仓库 collaborator 权限、仓库/issue 元数据，以及策略中配置的 Issue Form 结构特征。固定字段结构只是不可信来源提示，必须与可信作者元数据结合；仅有一个标签或作者字段不能绕过校验。
- 默认外部作者关联为 `NONE`、`CONTRIBUTOR`、`FIRST_TIME_CONTRIBUTOR`、`FIRST_TIMER`；`COLLABORATOR` 需显式配置。拥有 `admin`、`maintain`、`write` 或 `triage` 权限的作者不会被视为外部反馈来源。
- 状态标签只表达提案生命周期：首次确认的外部反馈只添加 `feedback:new`；`feedback:proposed` 与 `feedback:needs-clarification` 由隔离分析后的共享提案写回阶段切换，intake 入口本身不会自动切换。不得在接纳前自动添加 `story`/`spike`/`bug`/`epic`/`triage` 或重复类型标签。
- 首次写入包含固定安全元数据的可信 `bmad-gh-intake:feedback` marker（读取器继续双读历史 `bmad-gh-autopilot:feedback`/`bmad-gh-feedback:feedback`），且先写状态标签再写 marker；标签失败不会留下孤立 marker，marker 失败会在下一轮幂等重试。marker 包含规范 `source_repo`、`source_ref` 与 `remote`（可用时），但不含标题、正文、评论、外部提交的链接或凭据；之后即使维护者移除 `feedback:new` 或人工添加类型标签，未接纳反馈仍保持隔离。未来显式接纳写入的可信 `accepted: true` marker 不会再被隔离。
- 正文长度、评论数、单作者未接纳数量和 `max_per_run` 写入预算超过限额，或 GitHub 查询、限流、author association / collaborator permission 查询失败时，反馈核心 fail-closed、记录结构化跳过原因且不修改标签、评论或工单树。`max_per_run` 限制每轮新增/登记反馈状态标签或 marker 的写入量，其他限额跳过项不占写入预算。
- 未接纳外部反馈不会被统一 Intake 接纳、Autopilot 选择或命令/镜像路径消费；Story Build 在 claim 前运行 `feedback-guard.mjs`，对未接纳 marker、`feedback:*` 标签或表单+外部作者直接阻断。只有未来显式接纳路径建立有效映射后才进入本地工单树。禁用 `[intake.external_feedback]` 或非外部 issue 保持原有行为。

## 模型驱动的共享提案契约

- **模型唯一语义引擎：** `feedback-proposal.mjs` 只接受配置模型返回的严格 JSON 语义字段：分类、摘要、范围、非目标、验收条件、bug 复现/预期/实际/环境/日志/严重程度/回归验收、重复候选及理由/置信度、风险与 hitl、依赖与归属建议。不得由关键词、规则或标签补全、改分类或去重。模型输出不能包含 `accepted`、`authorized`、`actions`、`commands`、`issue`、`status`、哈希、版本或模型身份等控制字段。
- **确定性包装与去重键：** 包装层附加 `issue`、规范 `source_repo`/`source_ref`/`remote`（跨仓及新写入时）、`source_hash`、`policy_hash`、`proposal_version`、`schema_version`、`model_profile`、`model_role`、派生 `status` 与全量 `proposal_hash`。去重键由 `issue`、`source_repo`（如有）、`remote`（如有）、`source_hash`、`policy_hash`、`proposal_version`、`schema_version`、`model_profile` 与 `model_role` 组成；相同去重键重跑保持 no-op。
- **fail-closed 与重试：** 模型未配置、模型身份非法、隔离未满足或上下文无效时直接跳过且不重试；模型调用、超时、非 JSON、schema、安全字段或引用校验失败可按 `maxAttempts` 只重试模型，耗尽后输出结构化跳过原因与脱敏错误，不产生部分写入。
- **只读引用与仅建议：** 从只读 issue 目录（标题及可选正文摘要/堆栈指纹/环境版本）、本地工单树 `tickets.toml` 与 frontmatter 收集候选，校验重复候选、依赖、目标 epic 与 covers；引用无效时 fail-closed。重复候选与高风险只作为建议，不自动关闭、合并、拒绝或修改工单树。
- **中文 marker 与人工编辑保护：** 提案评论以 `<!-- bmad-gh-intake:proposal {...} -->` 开头（读取器兼容历史 `bmad-gh-feedback:proposal` 与 `bmad-gh-autopilot:*` marker），只信任已知 Autopilot bot 登录、当前 viewer 与授权维护者；解析时同时校验 `proposal_hash` 与可见正文，伪造或篡改标记按 `untrusted_author`/`mismatch` fail-closed。相同去重键的已存在有效提案保持 no-op；人工编辑的正文、非 feedback 标签与评论永不覆盖或删除。
- **幂等写回与回滚：** 写回规划要求当前策略或策略哈希并校验来源/策略/模型/版本上下文，缺失或不匹配即 fail-closed；写回先互斥切换 `feedback:*` 状态标签，再 append-only 追加中文提案评论；评论写入失败时只回滚本次 feedback 标签。`observe` 与 dry-run 零写入。来源、策略或模型变化时不改写旧评论，只由模型重跑后追加新提案；模型重跑失败时旧提案标记过期且不发布规则结果。
- **来源哈希契约：** 去重与写回使用 `computeFeedbackSourceHash`，仅排除可信作者发布的机器提案评论与可信 `bmad-gh-intake:*`/历史 `bmad-gh-autopilot:*` marker；外部作者伪造的提案 marker 仍作为不可信评论进入来源哈希与模型输入。调用方应先通过 `filterFeedbackSourceComments` 过滤评论，再用同一评论集合构造不可信数据信封，使 `envelope.content_sha256` 与提案 `source_hash` 一致；写回规划阶段传入完整原始评论，让规划器在按同一规则计算来源哈希的同时解析既有可信提案 marker。

## 隔离运行、写回交接与 OKR-7

- **只读收集：** `node .github/scripts/feedback-pipeline.mjs collect` 使用只读 GitHub 访问获取反馈与只读候选上下文，在临时输出目录生成 `bmad-gh-feedback-analysis-manifest/v1` 与每 issue 的不可信信封 artifact；正文、评论和引用均清洗、截断、脱敏，不写 issue 或工单树。
- **隔离分析：** `node feedback-analysis.mjs analyze` 只读取收集 artifact，在无 checkout、无 GitHub token、无 shell/git/gh/仓库写挂载的 job 中运行，并只接收选中的外部分析模型密钥。CLI 在调用模型前检查环境；出现 `GITHUB_TOKEN`、`GH_TOKEN`、`GH_ENTERPRISE_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、Deploy Key、consume 模型密钥或其他 secret 时直接 `isolation_failed`/fail-closed，不调用模型。模型通过无工具 HTTP 请求调用策略配置的 provider endpoint，请求不包含 `tools`，不访问反馈中的 URL，输出严格 JSON 提案 artifact。
- **确定性写回：** `node .github/scripts/feedback-pipeline.mjs writeback` 不接收模型密钥，重新读取新鲜 issue/comments 与工单树，使用共享 planner 复核 schema、allowlist、来源仓库/来源哈希、策略哈希、模型身份、版本、目标引用与状态标签 allowlist；执行前再次读取状态，标签切换与 append-only 评论失败时只回滚本次 feedback 标签。写回 job 仅授予 `contents: read` 与 `issues: write`，不授予 `contents: write` 或模型密钥；跨仓时 issue 操作只使用 `TICKET_ISSUE_TOKEN`，GitHub Enterprise Server 映射为 `GH_ENTERPRISE_TOKEN`/`GH_HOST`，不回退代码仓库 `GITHUB_TOKEN`。
- **人工 BMAD 双路径：** 人工路径使用宿主模型生成相同语义 JSON，通过 `feedback-pipeline.mjs prepare` 或 `prepareManualFeedbackProposal` 走同一校验与渲染器，再以 `writeback --manual-host` 落盘；人工修订后重新生成 `proposal_hash`，旧评论永不覆盖。
- **测量与零写入：** plan、collect、analyze 与 writeback 报告均输出 `proposals`、`classifications`、`skipped`、`model_retries`、`schema_rejections`、`model_profile`、`model_role`。模型失败、超时、非 JSON、未知/控制字段、越界或引用失败只重试模型，耗尽后结构化为 `skipped`，不产生规则回退或部分写入；`enabled = false`、`observe` 与 `--dry-run` 保持零 GitHub/工单树写入。
- **显式接纳：** 只有真实维护者命令评论且 `author_association` 位于 `[intake.external_feedback.acceptance].author_associations`（默认 `OWNER`/`MEMBER`，`COLLABORATOR` 必须显式配置，外部关联永不接纳）时才执行；接纳只复核非语义硬边界，不调用模型、不重新分类/去重/摘要或推断归属。成功后在独立 `backlog` 或已映射现有 epic 暂存 `refined:false` 工单，写入 `tracker_id`/`remote`/`tracker_status`/`assignee`/`after`/`covers` 与 GitHub 父子 issue、blocked-by、initiative milestone 及类型/风险/`hitl`/状态标签后再切换 `refined:true`；映射成功后移除 `feedback:*` 状态标签。审计字段包含 actor、author_association、source、source_issue、`source_repo`、`source_ref`、`remote`、accepted_at、proposal_hash、proposal_version、schema_version、model_profile、model_role、requested_type、target 与 ticket_ref；失败或中断保持不可执行且可重试。跨仓接纳前校验 proposal 与来源 issue 的 `source_repo`/`remote`，本地工单 `tracker_id`/`remote` 指向 `issueRepo`，父子/blocked-by/milestone/标签只在 `issueRepo` 镜像，Story Init 对已接纳工单不重复建 issue。
- **接纳后隔离：** 原始外部 issue 保留为来源记录，本地工单是接纳后的规划内容工作副本；标题、正文、评论、标签、复现/环境或依赖的远端修改不会回写本地工单，事件 reducer 会派生冲突 hold 并保持本地状态，不写入任何 `autopilot:*` 标签，内容同步默认拒绝覆盖来源 issue（仅显式 `--allow-external-update` 才允许人工写回）。未接纳 issue 的关闭、拒绝、去重关闭不建单、不新增 `feedback:*` 终止标签；重开后必须由配置模型重新生成新提案，模型失败不回退规则结果。

## 跨仓 issue 仓库

- **单一来源解析：** `issueRepo` 来自 `[tickets] repo`，`codeRepo` 来自当前代码检出，统一复用 `github-core.mjs`；本 skill 不新增第二套仓库配置，策略文件不重复写仓库。Issue Forms、`feedback:*` 标签、可信 marker、评论、模型提案、确定性 writeback 与 `/bmad accept-feedback` 都落在 `issueRepo`，代码、worktree 与 PR 继续留在 `codeRepo`。
- **来源身份：** 新写入的不可信信封、来源哈希、模型提案、feedback/accepted marker 与接纳审计记录携带规范 `source_repo`、`source_ref`（`<source_repo>#<issue>`）与 `remote` URL；模型只能生成既有语义字段，不能生成或覆盖这些控制字段。旧版只含数字 `source_issue`（或反馈 marker 的 `issue`）的 marker 仅在 `remote` 与当前 `issueRepo` 一致时兼容，不匹配时 fail-closed。
- **凭据最小化：** 跨仓 `feedback-collect`/`feedback-writeback` 只对 issue 操作使用 `TICKET_ISSUE_TOKEN`（GitHub Enterprise Server 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`），不回退代码仓库 `GITHUB_TOKEN`；同仓保持现有 `GH_TOKEN`/`GITHUB_TOKEN` 行为。`feedback-analyze` 始终无 checkout、无工具、无 GitHub/Issue/Deploy/consume 凭据，只接收专用 feedback 模型密钥；任何 token/secret 不得进入报告、artifact、评论或模型请求。
- **接纳与发布衔接：** 独立 `issueRepo` 接纳生成的本地工单将 `tracker_id`/`remote` 指向该 `issueRepo`；已接纳反馈不因 Story Init、外部编辑、关闭或重开被静默改写或重复发布。内容同步默认报告 `external_feedback_source_isolated`，只有显式 `--allow-external-update` 才允许人工覆盖来源 issue。

## 配置边界

策略模板 `[intake.external_feedback]` 默认 `enabled = false`，并定义 `status_labels`、`author_associations`、`[intake.external_feedback.acceptance].author_associations`、`max_body_chars`、`max_comments`、`max_per_run`、`max_per_author_open` 与 `[[intake.external_feedback.templates]]`。状态标签不得与已有类型标签、工单状态标签或公开 gate 标签重叠；引擎不创建内部状态标签；模板只声明来源结构，接纳允许列表默认只包含 `OWNER`/`MEMBER`。

本 skill 提供共享提案契约、隔离模型运行、写回交接、显式接纳、现有 epic/backlog 归属、协作镜像、接纳后外部变更隔离、策略与迁移分发以及 OKR-8 指标。
