---
title: "独立仓库 Issue 源支持"
ticket: "CAP-9 / epic-cross-repo-issues"
source: "用户任务说明：bmad-gh issue 源与代码仓库解耦"
status: ready-for-dev
interactive: false
review: medium
baseline_revision: 76ab91f09124658d68d4c129b81e9e9c86ec0c53
---

# 独立仓库 Issue 源支持

## 背景与现状

`bmad-gh` 需要同时支持两种部署方式：一是继续把 BMAD 工单和 GitHub Issues 放在当前代码仓库；二是把 Issues 放在独立 GitHub 仓库（例如公共议题库或独立产品仓），而代码、worktree、分支、PR 与 CI 继续留在当前项目仓库。

当前仓库已经存在部分跨仓雏形：Sofia 的 `[tickets] repo` 可以配置 issue 仓库；`github-core.mjs` 已区分 checkout repo 与 issue repo；`bmad-gh-story-context`、`github-ops`、内容同步与部分 Autopilot 分支持续传递 `-R`；Story Sync 与 Autopilot 已有 `--event-repo` 和跨仓关闭引用雏形。但这些能力没有形成统一契约：Story Init、Story Sync 的合并 PR 证明、story-sync workflow、Autopilot 全生命周期、外部反馈与显式接纳、权限/令牌和迁移验证仍各自假设 issue 与代码位于同一仓库。

本规划复用既有外部反馈能力，不新增第二套反馈入口或语义分析：Issue Forms、单一 `feedback:*` 状态族、模型唯一语义分析、隔离只读 `analyze` job、确定性写回和 `/bmad accept-feedback` 均继续存在，只把来源仓库、来源身份、标签、评论、写回和权限边界扩展到配置的 issue 源仓库。

## Intent & Invariants

### Intent

让维护者在**不迁移代码仓库**的前提下，通过一处显式配置把 BMAD 工单、Autopilot 状态和外部反馈托管到独立 GitHub issue 仓库，并让发布、领取、PR 关联、合并证明、状态回写、自动消费与显式接纳在跨仓条件下可验证、可审计且失败即停止；默认本仓行为保持兼容。

### Invariants

- **INV-2 — 无静默漂移：** 所有跨仓同步 `shall` 在 dry-run/check 与写回模式复用同一计划；仓库、remote、issue 或 PR 证据不一致时 `shall` 输出明确差异或失败，不得静默改写本地或远端状态。
- **INV-5 — 显式授权与最小暴露：** 跨仓读写 `shall` 只作用于已配置的 issue 源仓库或当前代码仓库；所有 token、Deploy Key 和模型密钥 `shall` 只进入必要 job/阶段，不得写入配置、日志、评论、artifact、Codex 或隔离模型上下文。
- **INV-7 — 共享 GitHub 语义：** 所有跨仓解析、仓库断言、关闭引用、合并证明、PR 检查与错误报告 `shall` 复用 `github-core.mjs` 及同一安装副本，不得维护第二套仓库或 CI 语义。
- **INV-8 — 外部反馈不可信边界：** 外部 issue 的标题、正文、评论、链接和表单字段 `shall` 继续按不可信数据处理；独立 issue 仓库不会降低来源校验、限额、未接纳隔离或模型隔离要求。
- **INV-9 — 接纳后无静默改写：** 已接纳外部反馈的来源编辑、关闭或重开 `shall` 不得静默改写本地工单；跨仓场景继续保留来源 issue 与本地事实源的隔离。
- **INV-10 — 仓库职责分离：** 代码仓库 `shall` 承载分支、worktree、PR、PR 评论/标签、CI 与合并；issue 源仓库 `shall` 承载 BMAD issue、issue 标签、状态、类型、里程碑、issue 评论、父子/blocked-by/assignee 与外部反馈来源。任何命令不得在两个仓库之间隐式切换职责。
- **INV-11 — 仓库身份无歧义：** 每个 issue 引用、关系、关闭引用与合并证明 `shall` 绑定规范化仓库身份和编号；IF `remote`、配置仓库、事件仓库或 PR 关闭引用不一致，THEN 系统 `shall` fail-closed，不得把相同编号解释为另一仓库的 issue。
- **INV-12 — 跨仓最小权限：** issue 源仓库令牌 `shall` 只用于 issue 与 metadata 操作；代码仓库令牌/Deploy Key `shall` 只用于代码、PR 与推送；事件桥令牌 `shall` 只用于向代码仓库发送受控 dispatch；跨仓场景不得以代码仓库 `GITHUB_TOKEN` 代替 issue 源仓库权限，权限不足时 `shall` fail-closed。

## 已定方案

### 配置模型

沿用 Sofia 的 `_bmad/custom/ticketing-store-config.toml`，不新增第二套仓库配置：

```toml
[tickets]
store = "github"
# 留空表示使用当前代码仓库；也可写 OWNER/REPO 或 HOST/OWNER/REPO。
repo = "acme/planning"
```

- **默认保持本仓：** `store = "github"` 且 `repo` 为空或显式等于当前代码仓库时，所有既有行为不变。
- **显式独立 issues 仓库：** `repo` 非空且不等于代码仓库时，它就是项目的 issue 源仓库；支持 `OWNER/REPO` 与 GitHub Enterprise 使用的 `HOST/OWNER/REPO`，按现有 `github-core` 规则规范化主机名。
- **配置分层：** 继续使用 BMAD workspace 先合并、项目配置后覆盖的现有顺序；个人 `*.user.toml` 不进入 CI，跨仓来源 `shall` 写入团队配置并由 Git 跟踪。
- **单源粒度：** 同一 BMAD 项目只绑定一个 issue 源仓库；同一 initiative、epic 或工单树不得混用多个 issue 仓库。不同 BMAD 项目或 workspace 子项目可以各自配置不同的 issue 仓库；这样可以保持 GitHub 父子、blocked-by、milestone 与 `tracker_id` 的单仓库语义。
- **单一事实源：** `_bmad/custom/gh-autopilot.toml` 不保存 issue 仓库路径；Autopilot、Story Sync、Story Init、github-ops 和外部反馈都调用同一解析器读取 `[tickets] repo`。现有未公开的测试环境覆盖变量不得成为用户配置入口，生产路径以 store 配置为准。
- **启动校验：** 空值、非法 owner/repo、带凭据的 URL、与本地 `remote` 不匹配的 tracker、缺少必要仓库访问权限，均在产生任何 GitHub 或工单树写入前以结构化错误停止。

### Issue 仓库与代码仓库的抽象边界

共享解析结果 `shall` 明确给出 `codeRepo`、`issueRepo`、`issueRepoQualified` 与 `sameRepo`；后续调用不得只传一个模糊的 `repo`：

| 操作 | 目标仓库 | 规则 |
| --- | --- | --- |
| 分支、提交、worktree、push、PR 创建/更新、PR 标签、PR 评论、CI 检查、PR 合并 | `codeRepo` | 始终留在当前项目仓库；`--repo` 只能作断言，不能越权指向其他仓库。 |
| Issue 查询/创建/编辑/关闭/重开、issue 状态/类型/风险/`hitl`/`feedback:*` 标签、assignee、issue 评论 | `issueRepo` | 所有 issue 写操作显式使用 issue 源仓库；不得把 issue 编号解释为代码仓库编号。 |
| Initiative milestone、epic 父 issue、story/spike/bug 子 issue、blocked-by | `issueRepo` | GitHub 关系必须在同一 issue 源仓库内建立；跨仓库父子和 blocked-by 直接拒绝。 |
| `tracker_id`、`remote`、来源 issue 与依赖引用 | `issueRepo` | `remote` 必须解析为 `issueRepo` 的 `.../issues/<n>`；远程 URL 与配置仓库或编号不匹配时 fail-closed。 |
| PR 关闭关联 | `codeRepo` PR 指向 `issueRepo` issue | 同仓继续使用 `Closes #N`；跨仓必须使用 `Closes OWNER/REPO#N`（GHE 使用完整主机限定形式）；解析时拒绝指向其他仓库的关闭引用。 |
| 合并证明 | 代码仓库 PR + issue 源仓库 issue | 只有代码仓库中目标默认分支的已合并 PR 和 issue 源仓库中对应 issue 的关闭/关联证据同时成立，Story Sync/Autopilot 才可写 `done` 或关闭 issue。 |

跨仓时 PR 与 issue 的共享标签按名称分别处理：PR 文件类型标签只存在于 `codeRepo`；issue 类型/状态/风险/内部/`feedback:*` 标签只存在于 `issueRepo`；需要同时出现在两侧的非状态标签可分别创建，但不得把 issue 状态或反馈状态标签写到 PR。GitHub 不允许跨仓库 PR；来自代码仓库之外的 PR 不参与所有权、CI 重试、自动合并或 `done` 判断。

### Story Init、Story Build、Open PR、GitHub Ops、Content Sync、Story Sync 与 PR Check

- **Story Init：** 读取并展示 `issueRepo` 与 `codeRepo`；当两者不同时先确认维护者选择的目标仓库并校验 `gh` 访问；在 `issueRepo` 创建/检查类型、状态、`hitl`、风险、严重度标签与 initiative milestone，再发布 epic、story、父子、blocked-by 与 blocked-by 关系；把 issue 编号和 URL 写回本地 `tracker_id`/`remote`。不修改代码仓库标签或 PR，不重复发布已有 `feedback_accepted: true` 的已接纳工单。
- **Story Build / Open PR：** issue 查询、领取、状态切换、接收反馈与反馈守卫均使用 `issueRepo`；worktree、分支、commit、PR、PR 标签与 CI 留在 `codeRepo`；PR 正文按仓库关系生成 `Closes #N` 或 `Closes OWNER/REPO#N`；共享标签分别按 `issueRepo` 与 `codeRepo` 解析，禁止把 issue 状态标签写入 PR。
- **Story Sync（手工/全量）：** 从 `issueRepo` 读取 issue 状态、标签、assignee 与关闭原因；从 `codeRepo` 读取 PR 和合并状态；只更新本地工单的 `tracker_status`/`assignee` 等镜像字段。所有工单 `remote` 必须匹配 `issueRepo`；`--event-repo` 指向其他仓库时跳过或报告指定错误，不得读取同号的错误 issue；清理 worktree 前必须确认 `codeRepo` PR 为 `MERGED`。
- **Content Sync：** 继续以 `tickets.py body` 为唯一正文来源；所有 `gh issue` 读写使用 `issueRepo`，拒绝不匹配的 `remote`；已接纳外部反馈来源继续保持默认隔离，显式 `--allow-external-update` 才允许人工覆盖。
- **GitHub Ops：** `find-issue`、`ensure-issue-ref`、`update-status` 与 `comment --issue` 使用 `issueRepo`；`pr-checks`、`comment --pr` 使用 `codeRepo`；`--repo` 只能断言，不改变解析结果；所有动作在报告中包含解析后的目标仓库。
- **Story PR Check：** 只查询 `codeRepo` 中当前 story 分支对应的 PR 和 CI 状态，不把 issue 仓库传给 `gh pr`；跨仓库 PR、head 不匹配或关闭的 PR 继续 fail-closed；输出中引用 issue 时使用带源仓库前缀的引用。

### Story Sync workflow 与跨仓事件触发

- **同仓：** 当 `issueRepo == codeRepo` 时，继续使用现有 `.github/workflows/bmad-story-sync.yml` 的 `issues: closed` 触发、`contents: write`/`issues: write`/`pull-requests: read` 权限与 Deploy Key 路径，不增加必需 secret，不改变现有事件过滤与提交逻辑。
- **跨仓：** 代码仓库仍是 Story Sync 的主执行点。代码仓库 workflow 增加 `workflow_dispatch`（可按 issue 或全量同步）与可选的 `schedule`/`repository_dispatch` 入口；issue 操作使用 issue 源仓库令牌，读取合并 PR 与推送代码仓库工单文件使用代码仓库令牌/Deploy Key。
- **最小事件桥：** 为需要即时响应的外部 issue 仓库提供独立的最小 relay workflow 模板，只在 `issues.closed` 且 `state_reason == completed` 时向代码仓库发送 `repository_dispatch`；payload 只包含 `kind: story-sync`、`event_repo`、`issue`、`state_reason` 与事件时间，不携带正文或评论。代码仓库收到 dispatch 后必须重新读取 issue 源仓库并以 `event_repo == issueRepo` 和真实 issue 状态为准，任何不匹配都跳过并记录结构化原因。
- **无 workflow 越权：** 事件桥不得获得 issue 仓库写权限或 checkout 代码仓库；不安装 relay 时，维护者仍可通过 `workflow_dispatch`、可配置 `schedule` 或手工 Story Sync 完成同一操作。

### Autopilot intake、plan 与 consume

- **策略不重复配置仓库：** `_bmad/custom/gh-autopilot.toml` 继续只描述运行策略；issue 源与代码仓库来自共享解析器。策略校验和 plan/consume 报告同时记录 `issue_repo`、`code_repo`、`same_repo` 与规范化 policy hash。
- **intake / plan：** issue 列表、类型标签、triage opt-in、来源权限、`/bmad` 命令、租约与 run marker 都在 `issueRepo`；PR 列表、PR 所有权、CI 状态、路径 guardrails 与 mergeability 都在 `codeRepo`。事件来自代码仓库的 `pull_request`/`workflow_run` 时直接处理；来自外部 issue 仓库的 `issues`/`issue_comment` 只能通过已验证的事件桥或 schedule 进入 plan，事件仓库不匹配时零写入。
- **consume：** 分支、worktree、Codex 实现/评审、提交、push、PR 创建与更新都在 `codeRepo`；领取、租约、评论、失败/成功 marker、状态切换与 `/bmad` 命令结果都在 `issueRepo`。Codex 与模型子进程不得获得任何 GitHub 或 Deploy 密钥。
- **自动合并闭环：** 只在 `codeRepo` 的默认分支、同仓库且分支匹配 ticket、可信所有权、CI 绿灯、head 未变化、路径 guardrails 通过时合并 PR；合并成功后同一 plan 使用 `issueRepo` 令牌显式关闭 `issueRepo` 中匹配的 issue、移除状态标签并回写 `done`。不允许把 `codeRepo` 中的 PR 号直接当成 `issueRepo` 中的 issue 号。
- **权限与命令：** issue 作者关联与 issue 仓库 collaborator 权限在 `issueRepo` 评估；任何会启动代码执行、写本地工单、合并 PR 或接纳反馈的命令，还必须在 `codeRepo` 具备 `write`、`maintain` 或 `admin` 权限。无法验证代码仓库权限、token 身份不足或事件来源不匹配时 fail-closed，不创建租约、不运行 Codex、不修改 issue。
- **跨仓 PR 拒绝：** `isCrossRepository`、head 仓库不是 `codeRepo`、PR 在 `issueRepo`、分支不匹配或关闭引用指向其他仓库时，不得被认领、重试、合并或作为 `done` 证据。

### 外部反馈

- **复用现有入口：** 继续使用 `skills/bmad-gh-feedback-intake` 的四类 Issue Forms、单一 `feedback:*` 状态族、不可信内容信封、来源判定、限额、模型唯一语义分析、隔离只读 `analyze`、确定性 `writeback` 与 `/bmad accept-feedback`；不得新增第二套分类/去重/接纳路径。
- **承载仓库：** Issue Forms、`feedback:*` 标签、`triage` opt-in 标签、反馈 marker 与反馈评论都落在 `issueRepo`；安装 steps 必须指向 `issueRepo`，不得误写到 `codeRepo`。
- **来源身份：** 反馈 issue 的来源身份使用规范化的 `issueRepo#<number>` 与 `remote` URL；提案、来源哈希、审计 marker 与接纳审计记录包含来源仓库信息。旧版只含数字 `source_issue` 的 marker 只有在 `remote` 与当前 `issueRepo` 一致时才继续接受，否则报告仓库不匹配并拒绝写回。
- **分析与写回密钥：** `feedback-collect`/`writeback` 只拿 `issueRepo` 的 issue 访问令牌；`feedback-analyze` 仍为 `{}` 权限、无 checkout、无 GitHub/issue/Deploy token，只拿外部反馈模型密钥；模型失败、schema 失败或隔离失败不回退规则。
- **显式接纳：** `/bmad accept-feedback <story|spike|bug>` 在 `issueRepo` 读取来源 issue 与提案，在本地 `codeRepo` 工单树创建工单并写 `tracker_id`/`remote`；目标 epic 必须已映射到 `issueRepo`，父子/blocked-by/milestone 都在 `issueRepo` 镜像；Story Init 必须跳过已接纳工单，不能重复创建 issue；接纳后的外部编辑继续按 INV-9 隔离。

### 权限与 token 范围

所有凭据只通过本地 `gh` 登录或 GitHub Actions secrets 注入，不写入仓库配置。推荐的最小权限角色如下：

| 凭据/令牌 | 作用仓库 | 最小权限 | 使用位置 | 禁止事项 |
| --- | --- | --- | --- | --- |
| 本地 `gh` 登录 | `codeRepo` + `issueRepo` | 对代码仓库具备 PR/推送所需权限；对 issue 仓库具备 issue 读写与 metadata 读 | Story Init/Build/Open PR/Sync/PR Check 与人工命令 | 不打印 token；不把同一账号的宽权限假设为跨仓库可用。 |
| `TICKET_ISSUE_TOKEN`（Actions secret） | `issueRepo` | `issues: write`（只读 job 可降为 read）+ `metadata: read`；若需查询 collaborator permission，按其 API 要求提供 metadata/只读权限 | Story Sync、Autopilot plan/consume、外部反馈 collect/writeback 的 issue 操作 | 不得授予 `codeRepo` 内容写权限；不得注入 analyze、Codex、模型或 artifact。 |
| `GITHUB_TOKEN` / `AUTOPILOT_GITHUB_TOKEN` | `codeRepo` | `contents: write`、`pull-requests: write/read`（按仓库配置与分支保护需要） | 代码 checkout、PR 创建/更新、CI 评估、自动合并与代码仓库推送 | 不得作为外部 issue 源仓库的读写凭据；不得进入 Codex/模型。 |
| `TICKET_SYNC_DEPLOY_KEY` | `codeRepo` | 仅代码仓库写权限，加入受保护 `main` 规则集 bypass | plan/sync checkout 的 SSH 认证 | 不得进入 consume、Codex、模型或报告；不得授予 issue 仓库权限。 |
| `TICKET_BRIDGE_TOKEN`（只放在 issue 仓库） | `codeRepo` | 仅 `contents: write`，用于 `repository_dispatch` | 独立 issue 仓库的最小 relay workflow | 不下载代码、不写 issue、不注入其他 job。 |
| `EXTERNAL_FEEDBACK_API_KEY` / 配置的 feedback profile 密钥 | 无 GitHub 仓库 | 仅模型 API 调用 | 隔离 `feedback-analyze` job | 不得进入 plan、writeback、接纳、Story Sync、Autopilot consume 或 artifact。 |

`gh` 访问不足、token 缺少 issue 写入、代码仓库权限不足、事件来源不匹配或 API 查询失败时，流程必须在第一次写入前 fail-closed 并给出结构化错误码；错误信息不得回显 secret，输出只保留仓库名、操作名和可公开的原因。

### 向后兼容与迁移

- 默认 `repo = ""` 与显式填写当前代码仓库等价；现有同仓配置、标签、workflow、PR 关闭引用与 Story Sync 行为保持不变。
- 已发布工单的 `tracker_id` 继续保留数值；`remote` 是仓库归属校验依据，不能只凭同号 `tracker_id` 在另一个仓库读取 issue。
- 修改 `[tickets] repo` 是一次显式迁移，不自动把旧 issue 迁移、关闭或重映射到新仓库。发现任何已发布工单 `remote` 与新配置不匹配时，Story Sync/Content Sync/Autopilot/反馈接纳均 fail-closed，并提示维护者先完成迁移或改用新的 BMAD 项目/initiative。
- 迁移建议：先在目标 issue 仓库完成 label/milestone/权限准备；为需要迁移的工单逐个创建新 issue 并人工核对关系；再显式更新本地 `tracker_id`/`remote`；最后切换 store 配置并执行 dry-run。旧仓库 issue 保留为审计来源，不自动删除或重开。
- 旧版外部反馈 marker 中的数字 `source_issue` 只在 `remote` 匹配当前 `issueRepo` 时继续生效；新写入的 markdown/marker 使用带仓库限定的来源标识并维持向后可读。
- 所有安装副本继续与 `skills/` 源文件逐字节一致；部署前先升级隔离与仓库校验，再启用跨仓 token/workflow。

### 测试与文档要求

- **测试矩阵：** 同仓默认、同仓显式、外部仓库（含 GHE 主机限定）、非法/不可达/无权限仓库、remote 与配置冲突、跨仓关闭引用、同号 issue/PR 混淆、错误事件来源、无 merged PR 关闭、活动租约、跨仓 PR、issue token 缺失与最小权限边界。
- **真实边界：** 使用 fake `gh`/`uv`/`codex`、真实临时 Git 仓库与临时工单树验证 CLI/workflow 入口；不得只断言源码字符串。Workflow 契约测试验证触发事件、permissions、token 注入位置、安装副本逐字节一致，但不运行真实 workflow、不访问真实 GitHub。
- **安全证明：** 对 `TICKET_ISSUE_TOKEN`、`GITHUB_TOKEN`、`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`TICKET_BRIDGE_TOKEN` 与 `EXTERNAL_FEEDBACK_API_KEY` 使用哨兵值断言不会进入非授权 job、日志、报告、artifact、Codex 或隔离模型上下文。
- **文档：** 更新 `docs/architecture.md`、`docs/reference/configuration.md`、`docs/reference/autopilot.md`、`docs/guides/ticket-tree.md`、`docs/guides/getting-started.md`、`docs/development/testing.md`、`docs/development/review.md` 以及受影响 skills/SKILL.md、workflow 模板和安装说明；所有文档使用简体中文，命令、路径、标签和标识符保持原文。
- **验证命令：** 实现阶段运行 `npm ci`、`npm run check`、`npm test`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`tickets.py status`/`trace` 与相关安装副本比较；本次规划只做只读验证与规划自检。

### 非目标

- 不支持把 PR、worktree、分支或 CI 放到另一个代码仓库；PR 仍然属于 `codeRepo`。
- 不支持在同一个项目、initiative、epic 或工单树内混用多个 issue 源仓库；多仓库需求通过独立 BMAD 项目/workspace 配置实现。
- 不支持跨仓库父 issue、子 issue、blocked-by、milestone 或跨仓库 PR 作为工单证据。
- 不新增第二套外部反馈入口、分类器、去重器、模型回退或手工接纳流程；继续复用现有 `bmad-gh-feedback-intake` 契约。
- 不自动迁移、关闭、删除或重开旧 issue；不自动修改 GitHub 仓库设置、分支保护、Actions secret 或 Deploy Key。
- 不弱化固定 TEA 门禁、PR CI 校验、所有权校验、路径 guardrails 或 token 隔离；功能实现不 bump 版本、不创建 tag/Release、不 push、不运行真实 workflow。

### 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 代码仓库 `GITHUB_TOKEN` 无法访问外部 issue 仓库 | 同步/消费/反馈静默失败或读到错误 issue | 显式 `TICKET_ISSUE_TOKEN`；缺少权限时在写入前 fail-closed；测试 token 路由与错误码。 |
| issue 与 PR 同号或旧配置切换 | 把 PR 号当成 issue 号，或把旧 issue 重映射到新仓库 | 统一 `issueRepo`/`codeRepo` 解析；验证 `remote`、`event_repo` 与关闭引用仓库；禁止静默迁移。 |
| issue 仓库与代码仓库维护者权限不同 | 外部 issue 维护者可触发高权限代码动作，或代码维护者无法审批 | issue 操作按 `issueRepo` 授权；代码执行/合并/接纳额外要求 `codeRepo` 写权限；缺权限 fail-closed。 |
| 外部事件无法直接触发代码仓库 workflow | 合并后本地工单长期停滞在 `review` | 代码仓库 `workflow_dispatch`/`schedule` 保底；可选最小事件桥；代码仓库重新读取 issue 后处理。 |
| 公共 issue 仓库中的不可信内容 | 提示注入、密钥泄露或模型越权 | 继续使用不可信信封、schema/allowlist、独立只读 `analyze`、无 GitHub token 与限额；禁止把 issue 文本送入受信任策略。 |
| 多 token 注入错位 | 权限过宽或 token 泄漏 | 明确 job 级 token 路由、哨兵测试、仅必要 job 注入；Deploy Key 与桥接 token 分离。 |
| 跨仓 PR 关闭语义与 CI 边界差异 | 关闭引用不生效、合并证明缺失或误判 done | PR 正文使用仓库限定关闭引用；合并证明交叉检查 `codeRepo` PR 与 `issueRepo` issue；不依赖仓库自动关闭设置。 |

## Requirements

- **REQ-01 — 配置默认与显式源：** WHEN `[tickets] repo` 为空，系统 `shall` 将 issue 源解析为当前代码仓库；WHEN 配置 `OWNER/REPO` 或 `HOST/OWNER/REPO`，系统 `shall` 使用规范化配置并让项目层覆盖 workspace 继承值；IF 配置非法或无法解析，THEN 系统 `shall` 在写入前 fail-closed。
- **REQ-02 — 单源粒度：** 同一 BMAD 项目 `shall` 绑定一个 issue 源仓库；同一 initiative、epic 与工单树 `shall` 不混用多个 issue 仓库；不同 BMAD 项目或 workspace 子项目 `shall` 可以分别配置不同 issue 仓库。
- **REQ-03 — 仓库职责路由：** WHEN 系统读取或写入 issue 标签、里程碑、评论、关系或 assignee，系统 `shall` 使用 `issueRepo`；WHEN 系统操作分支、worktree、PR、PR 标签、PR 评论、CI 或合并，系统 `shall` 使用 `codeRepo`；IF `--repo` 断言不匹配解析结果，THEN 系统 `shall` 拒绝操作。
- **REQ-04 — Issue 身份与关系：** WHEN 系统解析工单或 issue 引用，系统 `shall` 以规范化仓库身份、`tracker_id` 与 `remote` 校验目标 issue；父子、blocked-by、milestone、assignee、类型/状态标签和 issue 评论 `shall` 只在 `issueRepo` 内建立；IF `remote` 或关系指向其他仓库，THEN 系统 `shall` fail-closed。
- **REQ-05 — PR 关闭引用规则：** WHEN `issueRepo` 与 `codeRepo` 不同，Story Open PR 与 Autopilot `shall` 在 PR 正文写入带 `OWNER/REPO`（或主机限定）的关闭引用；WHEN 两者相同，系统 `shall` 继续使用 `Closes #N`；IF 关闭引用指向其他仓库或 PR 非同一代码仓库，THEN 系统 `shall` 忽略并报告。
- **REQ-06 — 合并证明：** WHEN Story Sync 或 Autopilot 准备把工单写为 `done` 或关闭 issue，系统 `shall` 同时验证 `codeRepo` 中目标默认分支 PR 已合并、PR 属于可信任代码仓库且 `issueRepo` 中 issue 与关闭引用匹配；IF 只有手工关闭、无已合并 PR、PR 属于其他仓库或 head/分支不匹配，THEN 系统 `shall` 不写 `done` 并进入需要决定/失败状态。
- **REQ-07 — 手工发布与内容闭环：** WHEN 用户执行 Story Init、Story Build、Story Open PR、GitHub Ops 或内容同步，各入口 `shall` 在 `issueRepo` 操作 issue 数据、在 `codeRepo` 操作 PR 与代码数据；IF 目标是已接纳外部反馈工单或已有 `tracker_id`，Story Init `shall` 不创建重复 issue，内容同步 `shall` 保留来源隔离和 `remote` 校验。
- **REQ-08 — 手工/全量 Story Sync：** WHEN 用户运行全量或单 issue Story Sync，脚本 `shall` 从 `issueRepo` 读取状态和标签，从 `codeRepo` 获取 PR 合并证据并只更新本地镜像字段；WHEN `--event-repo` 不匹配 `issueRepo`，脚本 `shall` 跳过或返回明确错误；dry-run 与真实写回 `shall` 使用同一计划。
- **REQ-09 — Story PR Check：** WHEN 用户在 story worktree 运行 PR Check，入口 `shall` 只查询 `codeRepo` 当前分支对应 PR、校验完整 head 并保留五态 CI 结果；IF PR 属于其他仓库、跨仓库、关闭或 head 不匹配，THEN 入口 `shall` 返回非零错误；输出 issue 引用 `shall` 带源仓库前缀。
- **REQ-10 — Story Sync workflow：** WHEN 同仓运行，Story Sync workflow `shall` 保持现有 `issues.closed` 行为；WHEN 使用独立 issue 仓库，代码仓库 workflow `shall` 支持 `workflow_dispatch`、可选 `schedule` 或经校验的 `repository_dispatch`，并用 `issueRepo` 读取 issue、用 `codeRepo` 推送镜像；事件桥 `shall` 只发送最小关闭事件信息且不得写 issue 仓库。
- **REQ-11 — Autopilot intake/plan：** WHEN Autopilot plan 选择或同步 issue，系统 `shall` 在 `issueRepo` 读取 issue、标签、评论、来源权限与租约，并在 `codeRepo` 评估 PR、CI、所有权与合并状态；策略文件 `shall` 不重复配置仓库；IF 事件仓库、配置仓库或 token 身份不匹配，THEN plan `shall` 零写入并记录结构化原因。
- **REQ-12 — Autopilot consume/自动合并：** WHEN Autopilot consume 执行实现与交付，系统 `shall` 在 `codeRepo` 创建 worktree/分支/PR、运行 Codex 与合并，并在 `issueRepo` 更新标签、评论、租约、失败/成功 marker 与最终关闭；自动合并成功后同一 plan `shall` 显式关闭匹配 issue 并回写 `done`；跨仓库 PR `shall` 不进入所有权、重试或合并路径。
- **REQ-13 — 双仓授权与权限：** WHEN issue 位于独立仓库，issue 作者关联与 collaborator 权限 `shall` 在 `issueRepo` 评估；任何触发代码执行、写本地工单、合并 PR 或接纳反馈的 `/bmad` 命令 `shall` 同时要求执行者在 `codeRepo` 具备 `write`、`maintain` 或 `admin` 权限；IF 任一权限无法验证，THEN 系统 `shall` fail-closed。
- **REQ-14 — 最小权限 token：** 跨仓运行时 `shall` 使用分离的 issue、代码与事件桥凭据：`TICKET_ISSUE_TOKEN` 仅访问 `issueRepo` 的 issue/metadata，代码令牌/`TICKET_SYNC_DEPLOY_KEY` 仅访问 `codeRepo`，`TICKET_BRIDGE_TOKEN` 仅用于事件 dispatch；跨仓场景 `shall` 不把 `GITHUB_TOKEN` 回退用于外部 issue 仓库；任何 token/secret `shall` 不进入配置、日志、评论、artifact、Codex 或隔离模型。
- **REQ-15 — 外部反馈复用与来源身份：** WHEN 外部反馈位于独立 `issueRepo`，现有 Issue Forms、`feedback:*` 标签、来源校验、模型唯一语义分析、隔离 `feedback-analyze`、确定性 writeback 与 `/bmad accept-feedback` `shall` 继续复用同一契约；反馈来源身份与审计 marker `shall` 包含规范仓库；`feedback-analyze` `shall` 保持无 GitHub token、无 checkout、无工具；接纳后的本地工单 `shall` 将 `tracker_id`/`remote` 指向 `issueRepo` 且不被 Story Init 重复发布。
- **REQ-16 — 向后兼容与迁移：** WHEN 默认 `repo` 为空或显式等于代码仓库，既有发布、同步、Autopilot、反馈与 workflow 行为 `shall` 不变；WHEN 维护者修改 issue 源仓库，系统 `shall` 不自动迁移或重映射旧 issue，并在发现 `remote` 不匹配时 fail-closed；旧数值外部反馈 marker 仅在 `remote` 匹配时继续有效。
- **REQ-17 (OKR-9) — 测试、文档与交付边界：** 实现 `shall` 为同仓、跨仓、GHE 主机、错误仓库/权限、token 哨兵、事件桥与反馈隔离补齐行为测试和工作流契约测试，并同步更新架构、配置、Autopilot、工单树、快速开始、测试与评审文档；实现 `shall` 不 bump 版本、不打 tag、不创建 Release、不 push、不运行真实 workflow。

## Verification Plan

1. **静态与结构校验：** 运行 `npm run check`、`npm test`（实现完成后）、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`、`tickets.py status` 与 `tickets.py trace`；确认 `tickets.toml`、Epic/Story 覆盖、依赖、OKR、INV 与 `context:` 路径全部有效。
2. **配置与边界矩阵：** 用临时 Git 仓库和 fake `gh`/`uv` 覆盖同仓默认、同仓显式、外部仓库、GHE 主机、非法仓库、remote 不匹配、无权限、外部 issue 与代码 PR 同号、关闭引用指向其他仓库。
3. **Story 生命周期：** 在临时工单树与 fake GitHub 中验证 Story Init 发布到 `issueRepo`、Story Build 领取、Open PR 使用限定关闭引用、手工 Story Sync 从 `codeRepo` PR 证据回写、Story PR Check 只查 `codeRepo`、默认本仓路径无回归。
4. **Workflow 与权限：** 检查 `bmad-story-sync.yml`、`bmad-gh-autopilot.yml` 与事件桥模板的触发、concurrency、permissions、token 注入位置和逐字节安装副本；对每个 secret 设置哨兵并确认不会越界进入 job、日志、artifact、Codex 或模型上下文。
5. **Autopilot 与外部反馈：** 用 fake `gh`/`uv`/`codex` 与临时树验证跨仓 plan/consume/auto-merge、错误事件来源、跨仓 PR 拒绝、双仓授权、外部反馈 collect/analyze/writeback/acceptance、模型隔离与旧 marker 兼容。
6. **规划质量自检：** 检查需求覆盖、依赖无环、验收可执行、与现有外部反馈能力无重复、与 `docs/architecture.md`/`docs/reference/configuration.md`/`docs/reference/autopilot.md`/相关 skills 一致，并将结果写入 `_bmad-output/cross-repo-issues-plan-result.md`。

## References

- architecture — docs/architecture.md, 单一事实源：`skills/` 与 GitHub Actions 分工
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- reference — docs/reference/autopilot.md, 一仓一策与安全边界
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- guide — docs/guides/getting-started.md, 安装与 Issues 位于其他仓库
- testing — docs/development/testing.md, 自动化测试与真实边界
- review — docs/development/review.md, 共享契约与安全改动
- skill — skills/bmad-gh-story-context/SKILL.md, 仓库与 issue 前缀解析
- skill — skills/bmad-gh-feedback-intake/SKILL.md, 外部反馈入口与隔离
- external — https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue, 跨仓库关闭关键字语法
