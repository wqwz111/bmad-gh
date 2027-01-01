# 本地工单树与 GitHub Issues

`bmad-gh` 同时使用本地 BMAD v7 工单树与 GitHub Issues。理解两者关系的关键是：**`_bmad-output/initiative-*` 是本地工作副本与事实源，GitHub Issues 是对外协作与状态展示的镜像。**

本地工单树保存在仓库可跟踪目录中，可离线编辑、可做 diff/review，也方便 agent 通过 `tickets.py` 读取需求、依赖和计划。GitHub Issues 把同一结构发布为 milestone、父 issue、子 issue、标签、assignee 与 blocked-by 关系，供多人协作、PR 关联和自动化消费使用。

## 关系模型

```text
_bmad-output/initiative-*（本地工作副本 / 事实源）
        │
        │ bmad-gh-story-init：发布工单与依赖
        ▼
GitHub Issues（协作镜像）
        │
        │ bmad-gh-story-build / open-pr / review：领取、PR 与标签
        ▼
bmad-gh-story-sync（手工或 CI）：把远端状态镜像回本地工单树
bmad-gh-story-sync-content：本地 refine 后的 title/body 安全单向同步到 Issue
```

从本地工单树到 GitHub Issues 的映射由 Sofia 的 GitHub Issues store 决定。完整结构见 [GitHub 布局](#github-布局)，标签与状态映射分别见 [标签](#标签) 与 [状态生命周期](#状态生命周期)，术语见 [术语表](../glossary.md)。

## Issue-first 领域模型与不变量

正式工单采用 **issue-first** 身份：本地工单必须绑定 live GitHub Issue 才能进入 ready、consume 或 PR 路径。共享领域模块 `skills/bmad-gh-autopilot/scripts/intake-core.mjs`（安装副本 `.github/scripts/intake-core.mjs` 与其逐字节一致）统一维护以下模型：

- **仓库限定 Issue 身份**：`tracker_id` 是正整数 issue 编号，`remote` 是 `http(s)://<host>/<owner>/<repo>/issues/<n>` 网页地址；两者共同规范化出 `host/owner/repo#n`（`github.com` 可省略主机），并拒绝凭据、PR 地址、零编号与非法仓库。
- **来源与接纳证据**：正式工单记录 `origin`（`planned_issue`、`external_feedback` 或 `legacy_backfill`）、`admitted_at` 与 `admitted_from_hash`（`sha256:<64 位十六进制>`）。Story 10.1 落地 admission metadata 生成与 strict 模式内容哈希审计，`--adopt-v2` 写入 `legacy_backfill` provenance；统一 admit/materialize 事务、全量历史 backfill 与防静默漂移的完整机制不在本 story 范围。
- **生命周期与证据表**：`TICKET_LIFECYCLE_STATES` 定义 `draft`、`planned`、`admitted`、`ready`、`in_progress`、`review`、`blocked`、`done`、`dropped`；`ADMISSION_EVIDENCE_TABLE` 为每种来源声明必需字段。
- **纯本地草稿边界**：没有 `tracker_id` 与 `remote`，且带 `scratch`/`draft`/`planning` 标记、`formal: false`、`origin` 为 `local_scratch`/`scratch`/`planning`/`draft`，或状态为 `draft`/`planning`/`scratch` 的条目属于 scratch/planning 草稿，不视为正式工单，也不会被报为身份缺口；一旦带有 `tracker_id` 或 `remote` 就按正式工单处理。
- **入口盘点**：`ENTRY_POINT_INVENTORY` 记录创建、ready、consume 与 PR 入口及其不变量；共享模块保持唯一的 id，文档与测试据此核对覆盖范围。

### 失败关闭路径

| 入口 | 行为 |
|---|---|
| `tickets.py add`（GitHub store） | 暂存入口：可在本地新增正式工单，但未绑定 live Issue 身份前不会进入 ready/consume/PR 路径，并在 `tickets.py next --synced` 的 `missing_issues` 中报告 `issue_first_required`。 |
| `tickets.py next --synced`（ready/consume） | 在 `ready_to_refine`、`ready_to_start`、`in_progress` 与 `blocked` 全部 `next` 分组中隐藏缺少 live Issue 身份、`remote` 非法、仓库不匹配或编号不一致的正式工单，并在 `missing_issues` 报告 `issue_first_required`、`invalid_remote`、`remote_repo_mismatch` 或 `tracker_remote_mismatch`；scratch 草稿静默隐藏且不计入正式缺口。`[tickets] repo` 为空时从 checkout `origin` 推导，hostless 配置使用 checkout 主机，非法或无法解析时 fail-closed。 |
| `sync-github-status.mjs`（consume） | 正式工单缺少 `tracker_id` 时以 `issue_first_required` fail-closed；缺少 `remote` 同样 fail-closed，`remote` 非法、仓库不匹配或编号不一致分别报告 `invalid_remote`、`remote_repo_mismatch` 与 `tracker_remote_mismatch`。定向 `--issue`/`--dispatch` 只校验目标相关工单，全量同步校验全部；scratch 草稿跳过且不写回；`--adopt-v2` 写入 `legacy_backfill`、`admitted_at`、`admitted_from_hash` 与规范 `remote`。 |
| `github-ops.mjs pr-checks`（PR） | 分支命中的正式工单缺少 `tracker_id` 或 `remote` 时分别以 `ticket_not_published`/`remote_missing` 失败，`remote` 非法、仓库不匹配与编号不一致分别以 `invalid_remote`、`remote_repo_mismatch`、`tracker_remote_mismatch` 失败；`tickets.py find` 仅对结构化 `no_match` 继续，真实执行失败向上传播；scratch 草稿允许通过且不生成 `issue_ref`。 |

`ready_to_refine` 与 `blocked` 同样属于 `next` 视图，正式工单缺少 live Issue 身份时会被隐藏并报告缺口，而不是保留为可继续规划的行；正式工单在进入 `ready_to_start`、`in_progress`、Story Sync 或 PR 检查前必须补齐身份与来源证据。共享不变量同时要求同一 `tracker_id` 不映射到多张正式工单。

## GitHub 布局

布局由 Sofia 的 GitHub Issues store 决定，bmad-gh 按同一结构读取和更新：

| BMAD v7 概念 | GitHub 表示 |
|---|---|
| Initiative | Milestone |
| Epic | 带 `epic` 标签的父 issue |
| Story、Spike、Bug | 带 `story`、`spike` 或 `bug` 标签的子 issue |
| `after` 前置依赖 | Blocked-by 关系 |
| 工单状态 | 打开时使用状态标签；完成后以 completed 关闭；放弃时以 not planned 关闭 |
| `tracker_id`、`remote` | issue 编号与网页地址 |
| `tracker_status`、`assignee` | issue 状态标签、打开/关闭状态与 assignee |

### 跨仓 Issue 源

`_bmad/custom/ticketing-store-config.toml` 的 `[tickets] repo` 是唯一 issue 源配置；留空时解析为当前代码仓库，也可配置 `owner/repo` 或 GHE 的 `host/owner/repo`。workspace 配置先继承、项目层后覆盖，非法或无法解析的值在写入前失败。

同一项目只绑定一个 issue 源仓库。issue、标签、里程碑、assignee、评论以及父子/blocked-by 关系只写入 `issueRepo`；分支、worktree、PR、PR 标签/评论、CI 与合并只作用于 `codeRepo`。工单已有的 `tracker_id` 与 `remote` 必须匹配规范化 `issueRepo`，不匹配时 Story Init、Story Sync、Content Sync、GitHub Ops 与 PR Check 都 fail-closed，不会按同号猜测另一个仓库的 issue。

PR 的关闭引用按仓库关系生成：同仓使用 `Closes #N`；跨仓同主机使用 GitHub 官方语法 `Closes <owner>/<repo>#N`（GHE 也不在关闭关键字中写主机名，主机身份由 `issueRepo` 与 `remote` 校验）。跨主机的 issue/code 仓库配置不支持自动关闭，Story Open PR 与 Story Sync 会 fail-closed。Story Sync 只有在 `codeRepo` 默认分支上的同仓已合并 PR 同时匹配 issue 关闭事件、head 分支/提交和 `issueRepo` 限定关闭引用时才写 `done`；手工关闭、fork/跨仓 PR、错误 base/head 或指向其他仓库的引用都会进入 `needs_decision`。

跨仓 Story Sync 由代码仓库 workflow 通过 `workflow_dispatch`、跨仓 `schedule` 或经校验的 `repository_dispatch` 执行，issue 读取和状态标签使用仅访问 `issueRepo` 的 `TICKET_ISSUE_TOKEN`，PR 合并证明与工单提交留在 `codeRepo`。需要即时事件时，issue 仓库只部署最小 relay，发送 `{kind, event_repo, issue, state_reason}`；代码仓库收到后仍会重新读取 issue 并校验仓库、状态与合并证明。

### 标签

状态标签与类型标签沿用 Sofia 的 GitHub Issues store：

| 标签 | 类别 | 含义 |
|---|---|---|
| `backlog` | 状态 | 已发布，等待开始 |
| `in-progress` | 状态 | 已被某个 agent 领取；issue 标签同时作为跨 agent 的占用信号 |
| `review` | 状态 | PR 已打开，等待评审或合并 |
| `epic`、`story`、`spike`、`bug` | 类型 | BMAD 工单类型 |

打开的 issue 始终只保留一个状态标签。`done` 对应 completed 关闭，`dropped` 对应 not planned 关闭，二者都不再保留状态标签。

外部反馈在显式接纳前不属于本地工单：它只使用单一可配置状态族 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification`（每 issue 至多一个），不会自动带上 `story`/`spike`/`bug`/`epic`/`triage` 类型标签。未接纳外部反馈不写入工单树，因此 `tickets.py next` 与 Story Build 不会把它选为候选；即使存在历史遗留的本地工单，Story Build 也会在 claim 前运行 `feedback-guard.mjs`，发现未接纳 marker、`feedback:*` 标签或表单+外部作者时 HALT，而 Autopilot 同时阻止 triage、intake、选择、命令与工单镜像。维护者可通过 `/bmad accept-feedback <story|spike|bug>` 显式接纳；接纳先在独立 `backlog` 或已映射现有 epic 写入 `refined:false` 暂存工单，完成 `parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee` 与 GitHub 父子/blocked-by/milestone/标签镜像后再切换为 `refined:true` 并移除 `feedback:*` 状态标签。独立 `issueRepo` 配置下，Issue Forms、`feedback:*` 标签、可信 marker、评论、提案与写回只落 `issueRepo`；反馈来源身份和接纳审计记录包含规范 `source_repo`/`source_ref`/`remote`，旧版只含数字 `source_issue` 的 marker 仅在 `remote` 匹配当前 `issueRepo` 时兼容。接纳后的本地工单 `tracker_id`/`remote` 指向 `issueRepo`，Story Init 不会重复建 issue；原始 issue 保留为来源，外部编辑/关闭/重开不会静默改写本地工单，内容同步默认保持来源隔离。

创建或更新 PR 时，Story Build/Open PR 会按分支 diff 生成文件类型标签，并在仓库缺失时自动创建；同一组非状态标签会同时应用到 PR 和 issue：

| 文件模式 | 标签 |
|---|---|
| `*.ts`、`*.tsx` | `typescript` |
| `*.js`、`*.mjs`、`*.cjs` | `javascript` |
| `*.css`、`*.scss` | `css` |
| `*.html` | `html` |
| `.github/**` | `github_actions` |
| BMAD 输出目录之外的 `*.md` | `documentation` |
| `package.json`、`pnpm-lock.yaml` | `dependencies` |
| `*.test.ts`、`*.test.js`、`__tests__/**` | `qa` |

## 状态生命周期

| 工单状态 | GitHub 表示 | 触发者 | 说明 |
|---|---|---|---|
| backlog | 打开，`backlog` 标签 | Sofia 发布工单时 | 可以继续细化或开始开发。 |
| in-progress | 打开，`in-progress` 标签和 assignee | `bmad-gh-story-build` | 已领取 issue，并创建或复用对应 worktree。 |
| review | 打开，`review` 标签 | Story Build 调用 Story Open PR 后 | PR 处于打开状态；Story Review 完成后仍保持 `review`。 |
| done | 以 completed 关闭，无状态标签 | Autopilot 自动合并后同运行回写，或由 Story Sync/CI 回写 | 只有已合并 PR 关闭 issue 才自动完成（受信任 Autopilot PR 自动合并后由同运行回写）；人工关闭需明确使用 `--accept-closed`。 |
| dropped | 以 not planned 关闭，无状态标签 | Sofia | 记录放弃原因。 |

同步过程和 CI 还会清理已关闭非工单 issue 上遗留的状态标签。工单树状态通过 Story Sync、CI 或 Sofia 自身的看板同步更新；计划文件的 `status` 仍由 `bmad-build` 独立维护。

## 事实源与镜像的职责

本地工单树是事实源，因为以下内容只在这里作为可评审的源文件维护：

- initiative、epic、story、spike、bug 的层级、文件名与容器文档。
- `tickets.toml` 中的顺序、依赖、覆盖关系和工单元数据。
- 需求、验收条件、边界、计划、invariants、OKR 与上下文文件列表。
- `context:` 引用的仓库路径、文档路径与本地实现位置。

GitHub Issues 是镜像，因为它服务于协作和自动化：

- milestone、父/子 issue、blocked-by、标签和 assignee 是可共享的协作视图。
- PR 的 `Closes #N`（跨仓为仓库限定关闭引用）与合并事件驱动 `done` 状态。
- 可选 BMAD Autopilot 通过 issue 标签、评论与租约执行受控消费。
- Story Sync 将远端状态与 assignee 回写到本地工单的镜像字段，并按 Sofia 约定同步/清理 GitHub 状态标签，但不会把 GitHub issue 正文当作规划内容的事实源。

修改规划内容时应先更新本地工单树，再通过 Sofia 与 `bmad-gh-story-*` 流程让 GitHub 镜像保持一致。不要只修改 GitHub issue 正文而让本地树继续漂移。`tracker_id`、`remote`、`tracker_status` 与 `assignee` 属于镜像元数据，由 Story Init、Story Sync 或 Autopilot 写回；手写工单时应避免覆盖这些字段。

## 阶段职责

| 阶段 | Sofia（`bmad-agent-po`） | `bmad-build` | bmad-gh |
|---|---|---|---|
| 规划、拆分工单 | 负责 |  |  |
| 发布 milestone、epic issue、子 issue 和依赖关系 | 负责 |  | Story Init 发起并等待 Sofia 完成 |
| 同步并选择下一个工单 |  | 提供 `tickets.py next` | Story Build 先同步再选择 |
| 本地 title/body 内容回写 | 负责本地 refine |  | `bmad-gh-story-sync-content` 按 dry-run/check 与冲突检测同步 |
| 领取 issue |  |  | 加入 `in-progress` 标签和 assignee |
| 创建或复用 worktree 与分支 |  |  | 负责 |
| 固定 TEA 测试门禁 |  | 按测试设计实现，使用 `bmad-tea-automate` red/expand 或等价 TDD | Story Build/Review/Open PR 与 Autopilot consume 固定执行 `bmad-tea-test-design`、`bmad-tea-test-review`、`bmad-tea-trace`，写入 `{test_artifacts}` 并 fail-closed |
| 制定计划、实现、评审、提交 |  | 负责 |  |
| 推送、创建 PR、写入 `Closes #N`（跨仓为 `Closes <owner>/<repo>#N`）和标签 |  |  | 负责 |
| 手动 PR CI 检查与失败反馈 |  | 可按失败摘要修复 | `bmad-gh-story-pr-check` 只读输出五态 CI 报告 |
| PR 合并后标记 `done` |  |  | 由 Autopilot 自动合并同运行回写，或由 Story Sync 或 CI 镜像 |
| epic 完成后的回顾和关闭 | 负责回顾与关闭 |  | Story Sync 报告完成状态 |

Story Build 会在实现前固定执行 TEA 测试设计，再通过 `bmad-build` 与 TEA 自动化/TDD 完成实现和独立评审，PR 前运行 `bmad-tea-test-review` 与 `bmad-tea-trace` 并把 `## TEA Gate` 结论记录到 story result/plan 与 PR 正文；`bmad-build` 已包含独立评审和缺陷修复，因此 Story Review 是按需追加的第二轮评审，但其修复后也必须重跑并刷新 TEA gate。若 `bmad-build` 在计划确认或需要人工决策时停止，可在该工单的 worktree 中重新运行 Story Build 继续。

合并 PR 是自动完成工单的前提。若 issue 没有对应已合并 PR 却被关闭，Story Sync 会停下来询问；只有得到明确人工批准后，`--accept-closed` 才能把它记为 `done`。

## 日常流程

1. **在本地规划**：Sofia 在 `_bmad-output/initiative-<slug>/` 创建或更新 initiative、epic、story 与 `tickets.toml`，并把文件纳入 Git 评审。
2. **发布到 GitHub**：`bmad-gh-story-init` 连接 Sofia 的 GitHub Issues store，发布尚未发布的工单并写回 `tracker_id`/`remote`。
3. **开始开发前校验**：运行 `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `uv run _bmad/method/scripts/tickets.py --project-root . trace`，确认工单状态、依赖、覆盖关系以及所有 `context:` 路径均有效。
4. **领取与交付**：Story Build 领取 GitHub issue、准备 worktree 并完成 PR；GitHub 上的状态标签和 assignee 随 PR 生命周期变化。
5. **同步正文与查看 CI**：本地工单 refine 后用 `bmad-gh-story-sync-content --dry-run` 预览，再按需写回；远端人工编辑或双改会报告冲突而不是覆盖。PR 打开后可用 `bmad-gh-story-pr-check` 查看当前 PR 的 `green|pending|failed|timeout|no-checks` 与安全失败摘要。
6. **镜像回本地**：PR 合并后由 `bmad-gh-story-sync` 或 Story Sync CI 把 `done` 状态与 assignee 写回本地树，并在 GitHub 侧同步/清理状态标签；Autopilot 自动合并的受信任 PR 会在同一 plan 显式关闭关联 issue 并回写 `done`，随后由 Story Sync 或下一次同步幂等清理。没有已合并 PR 的人工完成关闭会停下等待明确批准，不自动记为完成。

Story Sync 只会写回 `tracker_status` 与 `assignee` 等镜像字段，不会替换本地规划正文，状态同步也永不修改 Issue title/body；标签同步/清理发生在 GitHub 侧。本地工单修改后需要更新镜像时，必须通过 `bmad-gh-story-sync-content` 的基线比较处理：本地变化而远端未变才写回，远端手工编辑或本地/远端同时变化时停下报告冲突。启用 Autopilot 时另按其 `intake.issue_edit` 策略处理冲突。

## 并行 worktree 开发

每个工单在独立的 `story/<ticket_key>` 分支和 git worktree 中开发，多个 agent 可以同时推进不同工单。Story Build 在主检出中会创建或复用 worktree；如果已经在目标 worktree 内运行，则直接复用当前目录。

- 用 `modules.bmad-gh.worktree_root` 把 worktree 集中到仓库外部的统一目录，便于编排器和清理逻辑发现。
- worktree 中没有自己的 `_bmad/` 时，BMAD v7 会从主检出读取配置和脚本。
- `in-progress` 标签与 assignee 用来协调领取，但它们不是严格的分布式原子锁；多个 agent 同时观察同一工单时仍可能发生瞬时竞争，建议由编排器预先分配工单。
- 外部编排器在调用 Story Build 时可显式传 `ownership=caller` 与 `stop_after=claim|worktree|build`，仅接管停止点之后的副作用；结构化输出包含真实 branch/head 与已执行/未执行清单，不依赖 `.bmad-ci-handled` 等持久化 marker。
- Story Sync 只删除已合并 PR 对应的工作树和分支；发现未提交改动时会跳过并报告，不会强制删除。

## 完成后归档

当一个 initiative 的全部工作完成后，建议把本地工单树移出活动目录并归档，保留 Git 历史，避免 `tickets.py status`、`next` 和新的 initiative 混入已完成条目。

### 归档前检查

- 所有叶子工单（story、spike、bug）均为 `done` 或 `dropped`，且每个 epic 的全部子工单均已完成（以 Story Sync 报告的 epic 完成状态为准）；没有遗留的 `backlog`、`in-progress` 或 `review`。
- 对应的 GitHub Issues 已按 completed 或 not planned 关闭，状态标签、assignee 与本地树一致。
- 所有已合并 PR 对应的 worktree 和分支已按 Story Sync 的建议清理；未改动或未合并的分支已人工确认。
- 运行以下只读检查，确认没有待写差异，且工单状态与 trace 均通过：

  ```bash
  node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run
  uv run _bmad/method/scripts/tickets.py --project-root . status
  uv run _bmad/method/scripts/tickets.py --project-root . trace
  ```

- 回顾、结果文档和 epic 完成记录已保存到对应交付位置。

### 归档步骤

移动前先检查配置中的 `core.active_initiative`。如果它指向即将归档的 initiative，先在个人 `_bmad/custom/config.user.toml` 中清空该值或切换到下一个活动 initiative；`tickets.py` 在活动目录不存在时会直接报错。

随后在仓库根目录执行：

```bash
mkdir -p _bmad-output/.archive
mv _bmad-output/initiative-<slug> _bmad-output/.archive/initiative-<slug>
git add -A _bmad-output/initiative-<slug>
git commit -m "chore: archive initiative-<slug>"
```

`.gitignore` 默认只跟踪 `_bmad-output/initiative-*/`，因此 `_bmad-output/.archive/` 中的归档副本留在本机，而 Git 提交会记录活动工单树的删除。需要追溯已完成内容时，从 Git 历史恢复或查看归档副本。

### 归档约束

- 不要删除 GitHub Issues、milestone 或已合并 PR；关闭记录是协作审计链的一部分。
- 不要在仍有未镜像状态、未完成工单或脏 worktree 时移动目录。
- 需要继续修复归档 initiative 时，先把目录移回 `_bmad-output/initiative-<slug>/`，更新活动 initiative 配置，再运行 `tickets.py status`、`trace` 与 Story Sync。
- 新 initiative 应使用新的 `<slug>`，不要把新工单追加到已归档目录。
