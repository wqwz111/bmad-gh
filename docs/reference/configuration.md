# 配置参考

> 文档入口：[文档索引](../README.md) · [BMAD Autopilot 参考](autopilot.md) · [本地工单树与 GitHub Issues](../guides/ticket-tree.md)

## 工作树目录

模块配置项为 `modules.bmad-gh.worktree_root`。`bmad setup bmad-gh` 会把问题答案写入 `_bmad/config.toml` 的 `[modules.bmad-gh]` 表；不要手工修改 setup 管理的 `_bmad/config.toml`，需要覆盖时使用 BMAD 的自定义配置层：

```toml
# _bmad/custom/config.toml（团队共享，纳入版本控制）
# _bmad/custom/config.user.toml（个人覆盖，通常忽略提交）
[modules.bmad-gh]
worktree_root = "../my-project-worktrees"
```

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `worktree_root` | `{project-root}/../{directory_name}-worktrees` | Story Build 存放工单 worktree 的目录。相对路径以主检出的绝对路径为基准。 |

只安装 Codex 或 OpenCode 插件时没有模块问题，直接使用默认值。

## TEA 测试产物

固定 TEA 门禁读取 `[modules.tea].test_artifacts`（默认 `{project-root}/_bmad-output/test-artifacts`）。`bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review` 与 `bmad-tea-trace` 的产物必须写入该目录下的 `test-design/`、`atdd/`、`automate/`、`test-review/`、`trace/` 等官方子目录，不得混入源码目录。需要调整目录位置时，在 `_bmad/custom/config.toml` 的 `[modules.tea]` 中设置团队共享值；路径必须按规范化真实路径严格位于当前 worktree 内的独立产物根下（顶层段为 `_bmad-output` 或 `artifacts`/`test-artifacts`/`qa-artifacts` 等），不能通过 symlink 逃逸或指向工单树、源码、测试、Git/BMAD 控制目录，否则 Autopilot consume 与手工校验都会以 `tea_unavailable` fail-closed。TEA 未安装、版本不是 4.10.3 或未配置时同样不得静默跳过；人工流程统一运行 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs`，只有维护者显式 waiver 并以结构化字段记录在 story result 与 PR 正文后才可带 `--allow-manual-waiver` 继续，Autopilot 始终拒绝 `WAIVED`。

## Sofia GitHub Issues store

bmad-gh 复用 Sofia 的 GitHub Issues store，不另外维护 issue 映射表。store 配置来自 `_bmad/custom/ticketing-store-config.toml`。如果存在共享 workspace，会先读取 workspace 配置，再用当前项目文件逐键覆盖；项目层的空字符串或新仓库也会覆盖继承值。所有入口共用 `github-core.mjs` / `bmad-gh-story-context/scripts/resolve-repo.mjs` 的规范化结果，非法或无法解析的配置在写入前 fail-closed。

| 键 | 用途 |
|---|---|
| `[tickets] store` | 必须是 `github`；否则同步脚本会要求先运行 Story Init。 |
| `[tickets] repo` | 留空时解析为当前代码仓库；没有可用 origin 时由 `gh` 解析当前/默认仓库。设置 `owner/repo` 或 `host/owner/repo` 时，规范化后作为项目的唯一 issue 源仓库，并支持 `gh` 的主机限定形式。所有 issue 读取/写入和内容冲突检测都针对 `issueRepo`，并拒绝与本地 `remote` 不匹配的工单；分支、worktree、PR 与 CI 始终留在 `codeRepo`。 |
| `[tickets.status]` 的 `backlog`、`in-progress`、`review` | 可自定义状态标签名称；同步脚本和 CI 会读取同一配置。 |
| `[tickets.types]` 的 `story` | 接管旧 issue map 时用于识别或补齐 story 类型标签。 |

同仓时 PR 正文继续使用 `Closes #N`；跨仓 issue 时使用 `Closes <owner>/<repo>#N`。这是 GitHub 与 GitHub Enterprise 的官方 closing keyword 语法，关闭关键字中不写主机名；主机身份由规范化 `issueRepo` 与工单 `remote` 校验。若 issue 源与代码仓库位于不同主机，GitHub 无法由代码仓库 PR 自动关闭 issue，Story Open PR 与 Story Sync 会 fail-closed，并要求合并后显式手工关闭。关闭引用指向其他仓库或只写 `#N` 时不得作为跨仓合并证明。Story Sync 从 `issueRepo` 读取 issue 关闭事件、状态与标签，再从 `codeRepo` 查询对应的已合并 PR，并核对默认分支、同仓 head、PR URL 与关闭引用；手工关闭、错误仓库、fork/跨仓 PR、非默认分支、head 不一致或错误关闭引用只进入 `needs_decision`，不写 `done`。

改配置不会自动迁移旧 issue。已有工单的 `tracker_id`/`remote` 与新 `issueRepo` 不一致时，Story Sync、Content Sync 与 GitHub Ops 会 fail-closed。代码仓库的 Story Sync workflow 在跨仓模式下支持 `workflow_dispatch`（按 issue 或全量）、每小时 `schedule`（同仓配置会跳过）与经校验的 `repository_dispatch`；它从 `issueRepo` 读取 issue、从 `codeRepo` 获取 PR 合并证明并推送工单镜像。需要即时响应时，在 issue 仓库部署 `skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml` 提供的最小 relay；否则可在合并后手工运行 `bmad-gh-story-sync`、触发 `workflow_dispatch` 或等待定时同步。

Autopilot、Story Sync 与外部反馈复用同一 `[tickets] repo` 解析 `issueRepo` 与当前 `codeRepo`，策略文件不重复配置仓库；每份 plan/consume 报告记录 `issue_repo`、`code_repo`、`same_repo` 与 `repository_boundary`。跨仓 issue 操作只使用 `TICKET_ISSUE_TOKEN`，代码、PR 与合并只使用代码仓库 `GH_TOKEN`/`AUTOPILOT_GITHUB_TOKEN`；事件仓库、工单 `remote` 或 token 身份不匹配时零写入并记录结构化 `skip_reason`。需要即时响应外部 issue 事件时，在 issue 仓库部署 `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 的最小 relay；也可通过 `workflow_dispatch` 或 `schedule` 由代码仓库重新读取 live issue。

旧版本使用单个 `github-issue-map.json` 保存每条 story 的 issue。Story Init 可以接管这种数据：先用 `--adopt-v2 <path> --dry-run` 预览，人工确认后去掉 `--dry-run` 执行；真正执行时会写入工单的 `tracker_id` 和 `remote`，并把旧 `status:*` 标签迁移到 Sofia store 的标签。这个接管模式只处理旧数据格式，不代表支持 BMAD v6。

## 同步脚本参数

bmad-gh 通过 `uv run _bmad/scripts/resolve_config.py` 读取 `core.output_folder`，并通过 `uv run _bmad/method/scripts/tickets.py` 读写工单。同步只写工单的 `tracker_status` 和 `assignee`（接管旧数据时再写 `tracker_id`、`remote`），不会修改计划文件的 `status`。

`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` 支持以下参数：

| 参数 | 行为 |
|---|---|
| `--dry-run` | 输出将要写入的工单、将移除的标签和接管动作，不实际修改。 |
| `--issue <n>` | 只同步指定 issue；GitHub Actions 工作流使用此模式。 |
| `--event-repo [host/]owner/repo` | 与 `--issue` 同用时，若事件来源仓库与解析后的 issue 源仓库不一致则跳过；无主机形式按代码仓库 host 解释，GHE 的 `GITHUB_REPOSITORY` 可直接比较。 |
| `--workflow-plan` | 在工作流无密钥步骤中解析 `issueRepo`/`codeRepo` 与 GitHub 事件，输出 `mode`、`skip`、`skip_reason`、`issue`；不调用 `gh`、不写文件。 |
| `--dispatch` | 校验 `repository_dispatch` 的最小四字段 payload（`kind`、`event_repo`、`issue`、`state_reason`），重新读取 `issueRepo` 中真实 issue，仅在 `CLOSED` + `COMPLETED` 且属于本地工单时同步；畸形、篡改、非 completed 或仓库不匹配均零写入并输出结构化 `skip_reason`。 |
| `--event-path <path>` | 读取指定 GitHub 事件 JSON；默认使用 `GITHUB_EVENT_PATH`，用于 `--workflow-plan` 与 `--dispatch`。 |
| `--accept-closed <n,n>` | 在用户明确批准后，把没有已合并 PR 但已完成为关闭的 issue 记为 `done`。 |
| `--adopt-v2 <path>` | 指定旧 `github-issue-map.json` 执行接管；与 `--dry-run` 组合时只输出接管计划。 |

CI 工作流会运行脚本副本，因此需要把 `_bmad/` 和 `_bmad/custom/ticketing-store-config.toml` 提交到仓库。升级 bmad-gh 后重新运行 `bmad-gh-story-setup-ci` 以刷新副本。Story Sync 提交时只暂存脚本报告的 `changed_files`，不会把输出目录里的其他文件一并提交。

跨仓 workflow 凭据只在 GitHub Actions secrets/variables 中配置，不写入 TOML、日志、评论、artifact 或提交：

| 配置位置 | 名称 | 允许用途 | 禁止事项 |
| --- | --- | --- | --- |
| 代码仓库 Actions secret | `TICKET_ISSUE_TOKEN` | 仅外部 `issueRepo` 的 issue 读取/状态标签、外部反馈 collect/writeback 与 metadata；注入 Story Sync mirror、Autopilot plan/consume 与反馈 collect/writeback 的 issue 调用 | 不得授予 `codeRepo` 内容写权限；不得注入 checkout、提交、Codex、模型或隔离 `feedback-analyze`；不得在外部 issue 场景用 `GITHUB_TOKEN` 代替 |
| 代码仓库 Actions secret（可选） | `TICKET_SYNC_DEPLOY_KEY` | 仅 `codeRepo` checkout 的 `ssh-key` 与受保护 `main` 推送 | 不得进入 issue 操作、报告、artifact、Codex 或模型 |
| issue 仓库 Actions secret（可选桥接） | `TICKET_BRIDGE_TOKEN` | 仅向 `codeRepo` 发送 Story Sync 关闭事件或 Autopilot issue 事件的 `repository_dispatch` | 不得读取 issue 仓库，不得 checkout 代码仓库或注入其他 job |
| issue 仓库 Actions variable（可选桥接） | `TICKET_BRIDGE_TARGET_REPO` | 指定 `codeRepo` 的 `[host/]owner/repo` | 不是凭据；必须通过格式校验 |

外部 issue 场景下，脚本为 issue 调用与 code PR/推送调用分别构造最小 `gh` 环境，并剔除其他 token。GitHub Enterprise Server（主机名不是 `github.com` 且不以 `.ghe.com` 结尾）上，脚本会把所选的对应令牌映射为 `gh` 的 `GH_ENTERPRISE_TOKEN` 与 `GH_HOST`；GitHub.com 与 `*.ghe.com` 使用 `GH_TOKEN`。事件桥在非 `github.com` 主机上会把 `event_repo` 规范化为带主机形式，避免跨主机同名仓库混淆。GitHub Actions 中缺少 `TICKET_ISSUE_TOKEN` 时在首次 GitHub 调用前 fail-closed；本地手工运行可使用仓库范围 `gh` 登录，但代码仓库 `GITHUB_TOKEN`/`GH_TOKEN` 不会转发给外部 issue 仓库。

## 内容同步、原子 CLI 与编排交接

`skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs` 把本地工单 title/body 单向同步到 GitHub Issue。它调用 `tickets.py body` 生成目标内容，不改状态标签或 assignee：

| 参数 | 行为 |
|---|---|
| `--dry-run` | 输出与真实写回相同的更新/冲突计划，不调用 `gh issue edit`，不更新基线。 |
| `--check` | 只读检查；存在待同步项或冲突时退出码为 `1`。 |
| `--container <dir>` | 把范围限定到指定 initiative、epic 或 backlog 容器。 |
| `--ticket <ref>` | 只处理一个已发布工单；`tracker_id` 缺失时失败。 |
| `--state-file <path>` | 覆盖默认基线文件 `_bmad-output/.bmad-gh/issue-content-state.json`。基线仅保存 title/body/content 的 SHA-256 与时间戳，不保存正文。 |
| `--allow-external-update` | 对已接纳外部反馈来源工单显式解除 `external_feedback_source_isolated` 冲突，允许人工把本地工单正文写回原始 issue；默认保持隔离。 |

冲突原因包括 `remote_edited`（远端相对基线变化）、`both_changed`（本地与远端都变化）与 `baseline_missing`（无基线且内容不同）；写回前还会重新读取远端，出现 `remote_changed` 时整批中止。

`skills/bmad-gh-github-ops/scripts/github-ops.mjs` 开放 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment` 五个动作，统一输出 JSON；写动作的 `--dry-run` 与真实执行使用同一 `plan`。`--repo` 只作断言：issue 动作必须等于规范化 `issueRepo`，PR 动作必须等于当前 `codeRepo`；报告同时记录 `issue_repo`、`code_repo`、`same_repo`，Story 分支的 `pr-checks` 输出带源仓库前缀的 `issue_ref`。`pr-checks` 与 PR `comment` 严格校验完整 head SHA、PR URL/head 仓库与同仓库状态。

Story Build 外部交接参数为 `ownership=bmad-gh|caller` 与 `stop_after=claim|worktree|build`；不传参数时默认流程不变。`ownership=caller` 未指定 `stop_after` 时默认在 `build` 后交接，`scripts/story-handoff.mjs` 输出真实 Git branch/head、已执行/未执行副作用与 `caller_actions`，不读写任何持久 marker。

手动 Story PR 检查入口 `bmad-gh-story-pr-check` 复用同一 PR 检查评估，默认查询一次或通过 `--wait-seconds 0..60` 做短暂等待；输出 `green|pending|failed|timeout|no-checks`，其中 `no-checks` 不等于 `green`。失败检查最多列出 20 项，名称、摘要与链接会先截断和转义。

## Intake v2 策略配置

统一 Intake 的规范配置文件是 `_bmad/custom/gh-intake.toml`（version 2）；旧 `_bmad/custom/gh-autopilot.toml` 只兼容加载并输出迁移提示。一个项目仍只绑定一个 `issueRepo`，由 `[tickets] repo` 解析，策略不重复声明仓库。

- **Issue-first 与模式：** `intake.admission = "issue_first"` 是唯一合法值；所有正式 epic/story/spike/bug/backlog 必须有 live Issue。`intake.mode` 与 `consume.mode` 独立取 `off|observe|assist|auto`；Story Init 默认安装并启用模板（`enabled = true`、两者均 `auto`、`auto_merge = false`、外部反馈关闭），本仓 dogfood 策略由维护者显式保留 `auto_merge = true`。显式 opt-out 使用 `enabled = false` 或模式 `off`。
- **类型与模型分诊：** `[intake.type_labels]` 映射 `story`/`spike`/`bug` 与 `epic` 容器；显式类型标签是快速路径。缺类型或外部反馈统一走 `[intake.triage]` 配置的模型 isolation、schema/allowlist、来源/策略/提案哈希校验；`mode` 为 `off|proposal|auto`。旧 `title_contains`/`body_contains`/`opt_in_labels` 关键词规则已删除，模型失败保持未接纳/待人工，不回退规则。triage profile 的 `api_key_env` 必须与 consume 角色分离（模板与本仓为 `TRIAGE_API_KEY`）；workflow 的 `triage-analyze` 优先读取独立 secret，仅当所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时才在自身 job 内回退已有 `DEEPSEEK_API_KEY`，把值继续映射到 `TRIAGE_API_KEY`，不改变策略校验。
- **内容漂移与租约：** `intake.content_drift` 为 `record|hold|explicit_sync`，旧 v1 `intake.issue_edit` 仅兼容映射；`intake.legacy_backfill` 默认 `closed`。租约通过评论 marker + 写入后重读 + 唯一活跃 lease 复核 + fail-closed 实现，不使用外部数据库或 Git ref CAS。
- **公开控制面：** 仅可信评论命令/marker、公开类型/状态/gate 标签、assignee 与 Issue 关闭状态参与控制。`needs-human` 由策略或维护者显式设置；引擎不创建或写入任何 `autopilot:*` 标签，暂停/失败/重试由事件 reducer 派生。`feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 保留为用户可见反馈状态族。
- **外部反馈：** 规范配置位于 `[intake.external_feedback]`（旧 `[external_feedback]` 仅兼容加载），默认 `enabled = false` 与 `require_human_acceptance = true`，并定义 `status_labels`、`author_associations`、`max_body_chars`、`max_comments`、`max_per_run`、`max_per_author_open`、`[intake.external_feedback.acceptance]` 与 `[[intake.external_feedback.templates]]`；启用前将四类 Issue Forms 安装到 `.github/ISSUE_TEMPLATE/` 并创建 `feedback:*` 状态标签。只有显式策略才允许低风险自动接纳；每轮 `max_per_run`、正文/评论/作者限额与查询失败均 fail-closed。收集 job 只读，分析 job 权限 `{}`、无 checkout、无 GitHub token，仅注入专用密钥；写回 job 不接收模型密钥并重新读取 Issue、校验提案与来源哈希。共享实现为 `feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs`、`feedback-pipeline.mjs` 与 `feedback-acceptance.mjs`。
- **批准、关闭与自动合并：** 外部反馈默认由维护者 `/bmad accept-feedback <story|spike|bug>` 接纳，默认仅 owner/member，协作者必须显式配置；接纳复用统一 admit/materialize 与物理 store 锁。自动合并仅在同仓可信 PR、CI 绿灯、非 draft、无冲突、目标默认分支、路径 guardrails、分支匹配、活动时间与 head commit 重验全部通过时执行，并使用 `--match-head-commit`；成功后同一 plan 用 `issueRepo` 身份显式关闭关联 Issue 并回写 `done`。无合并 PR 的关闭默认 hold，需 `accept_unmerged_close` 或授权 `/bmad accept`。
- **跨仓与密钥隔离：** issue 列表、标签、评论、租约、反馈与关闭只写 `issueRepo`；worktree、分支、PR、CI 与合并只写 `codeRepo`。跨仓 Issue 操作只使用 `TICKET_ISSUE_TOKEN`（GHE 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`），代码操作使用代码仓库 token；缺失或身份不匹配时零写入。`AUTOPILOT_GITHUB_TOKEN` 只用于 push/PR，不进入 plan；`TICKET_SYNC_DEPLOY_KEY` 只用于 checkout 的 `ssh-key`，不进入 consume、分析、报告或 artifact。
- **配置与迁移工具：** `migrate --dry-run` 对照旧 v1 与旧标签；`convert-labels --dry-run` / `--confirm` / `--delete-labels` 转换引用并只在重新读取确认引用清零后删除标签定义，默认追加迁移评论，显式传入 `--no-comment` 时只移除旧标签并记录 `comments_skipped: true`（不创建暂停/失败控制事件）；`backfill-legacy-issues --dry-run` 是唯一历史 local-only 回填入口，完成后必须关闭；`audit --strict` 校验 all ticket live Issue、来源、类型与旧标签清零。完整解释与 Deploy Key 轮换见 [BMAD Intake 与 Autopilot 参考](autopilot.md)。
