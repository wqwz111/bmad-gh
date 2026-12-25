# bmad-gh

bmad-gh 把 BMAD v7 的工单规划、GitHub Issues、独立 worktree、Pull Request 和状态回写串成一个可重复执行的交付流程，并提供可选的 **BMAD Autopilot** 扩展来按仓库策略自动消费就绪 issue。同一套 `skills/` 同时服务 Codex CLI、OpenCode v2 和 BMAD v7 模块三种入口。

> **支持边界：仅支持 BMAD v7。** 需要 BMAD v7.2.1+、Method 模块和 v7 工单树；不支持 BMAD v6。

## 项目定位

BMAD v7 的 Sofia（`bmad-agent-po`）负责拆分和发布工单，`bmad-build` 负责制定计划、实现、评审和本地提交。GitHub 侧的工单领取、标签维护、分支与 worktree 生命周期、PR 创建以及合并后的状态回写由 bmad-gh 补齐。

这个仓库包含三类产物：

- 面向 Codex CLI 的根插件和 marketplace 清单。
- 面向 OpenCode v2 的 npm/git 插件，通过 `setup(ctx)` 的 `ctx.skill.transform` 注册全部 skill。
- 可安装到 BMAD v7 项目中的模块记录（`bmod-bmad-gh`）和 9 个成员 skill，其中 Autopilot 是可选扩展。

每个 skill 目录都自带 `SKILL.md` 与 `bmod.toml`，不依赖跨 skill 的文件引用。

## 前置条件

- 一个带有 `origin` 远程仓库的 Git 项目；也可以把 Issues 放在单独仓库中并在 Sofia 的 store 配置里指定。
- [`gh` CLI](https://cli.github.com/) **2.94+**，并已运行 `gh auth login`。发布子 issue、设置 blocked-by 关系和查询 PR 依赖这个版本提供的 GitHub CLI 能力。
- [Node.js](https://nodejs.org/) v22+，用于运行 OpenCode v2 插件和状态同步脚本。
- [`uv`](https://docs.astral.sh/uv/)：BMAD 通过 `uv run` 调用 `resolve_config.py` 和 `tickets.py`。
- **BMAD v7.2.1+**，包含 Method 模块与 v7 工单树。bmad-gh **仅支持 BMAD v7，不支持 BMAD v6**。
- Codex CLI 或 OpenCode v2，按实际使用的宿主二选一。
- 使用可选 BMAD Autopilot 时，还需要 Codex CLI 与对应模型 profile 的 API 密钥（例如 `DEEPSEEK_API_KEY` 或 `OPENAI_API_KEY`）；未执行 consume 时不注入密钥。

## 安装方式

同一宿主只需要选择一种安装方式。Codex/OpenCode 插件和 BMAD 模块都会注册相同的 skill，同时安装会得到重复条目。

### Codex CLI

先添加仓库 marketplace，再安装根插件：

```bash
codex plugin marketplace add wqwz111/bmad-gh
codex plugin add bmad-gh@bmad-gh
```

运行 `codex plugin list` 应能看到已启用的 `bmad-gh@bmad-gh`。Codex 从 `.codex-plugin/plugin.json` 读取清单，并发现 `skills/` 下的 skill。

### OpenCode v2

使用 npm/git 包安装：

```bash
opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"
```

安装后重启 OpenCode。按目录配置插件时使用根目录的 `index.js`，通过 npm/git 包安装时使用 `package.json` 的 `main`/`exports`；两个入口都导出 `.opencode/plugins/bmad-gh.js` 中同一个 OpenCode v2 插件对象。插件在 `setup(ctx)` 中遍历 `skills/`，解析每个 `SKILL.md` 的 frontmatter，并通过 `ctx.skill.transform` 一次注册全部 skill。包的 `engines.opencode` 要求 `>=2.0.0`。

### 作为 BMAD v7 模块安装

在已经具备 BMAD v7 的项目根目录执行：

```bash
npx skills add wqwz111/bmad-gh/skills --skill '*'
```

随后让 `bmad` agent 执行 `bmad setup bmad-gh`。设置过程会检查 Method 模块并询问 Story Build 使用的工作树根目录。`--skill '*'` 不能省略，因为模块记录 `bmod-bmad-gh` 必须与 9 个成员 skill 一起安装，BMAD 才能识别模块、帮助路由和配置项。

### 可选：安装 BMAD Autopilot

确认当前仓库已提交 `_bmad/`、`_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml`，再通过 `bmad-gh-story-setup-autopilot` 安装。安装 skill 会检查目标文件、比较内容、在覆盖已有文件前请求确认，并说明 workflow 权限和密钥配置：

```text
请用 bmad-gh-story-setup-autopilot 安装 BMAD Autopilot。
```

安装结果包括：

- `.github/workflows/bmad-gh-autopilot.yml`
- `.github/scripts/bmad-gh-autopilot.mjs`
- `_bmad/custom/gh-autopilot.toml`

安装模板默认策略为 `enabled = true`、`mode = "observe"`、`auto_merge = false`，不会自动修改 GitHub issue，也不会执行 consume；本仓库自己的 `_bmad/custom/gh-autopilot.toml` 当前使用 `mode = "auto"`。维护者在仓库 Actions secrets 中配置 `DEEPSEEK_API_KEY`、`OPENAI_API_KEY`、策略 `api_key_env` 指定的其他密钥，以及可选的 `AUTOPILOT_GITHUB_TOKEN`（用于让 Autopilot 的 push/PR 能触发其他 workflow 并避免 `GITHUB_TOKEN` 触发的审批限制），并确认 workflow 具备 `contents: write`、`issues: write`、`pull-requests: write` 权限后，再按需切换为 `assist` 或 `auto`。

## 调用方式

Codex CLI 和 OpenCode v2 都会把已安装的 skill 暴露为可按名称调用的能力。在对话里直接写出 skill 名称和目标即可，例如：

```text
请用 bmad-gh-story-build 构建工单 1.2。
```

```text
请用 bmad-gh-story-sync 把已合并的 GitHub 工单状态同步回工单树。
```

也可以在宿主提供的 skill 选择器或 mention 界面中选择同名条目。通过 `bmad` agent 调用时，可以用自然语言描述目标，例如“构建下一个可开始的 GitHub 工单”，它会路由到对应的 `bmad-gh-story-*` skill。`bmad-gh-story-context` 是内部解析 skill，由其他 skill 调用，不需要单独点名。

## 9 个 skill 一览

| Skill | 运行位置 | 作用 |
|---|---|---|
| `bmad-gh-story-init` | 主检出、`main` | 把 v7 工单树连接到 GitHub：配置 Sofia 的 GitHub Issues store、按需接管旧 issue map，并由 Sofia 发布尚未发布的工单；可重复执行。 |
| `bmad-gh-story-build` | 主检出或 `story/<ticket_key>` worktree | 先同步，再选择指定工单或下一个就绪工单；领取 issue、准备 worktree、调用 `bmad-build`，最后推送并打开关闭该 issue 的 PR。 |
| `bmad-gh-story-open-pr` | `story/<ticket_key>` worktree | 推送分支，创建或更新 PR，写入 `Closes #N`、共享标签和 `review` 标签。Story Build 会自动调用，也可手工执行。 |
| `bmad-gh-story-review` | `story/<ticket_key>` worktree | 在 PR 已打开且工作区干净时，额外调用 `bmad-code-review`，提交修复并推送。 |
| `bmad-gh-story-sync` | 主检出、`main` | 把 GitHub 状态镜像回工单树；处理合并后的 `done`、标签与 assignee、完成态 epic，并清理已合并 PR 对应的 worktree 和分支。 |
| `bmad-gh-story-setup-ci` | 主检出、`main` | 安装 `.github/workflows/bmad-story-sync.yml` 和同步脚本副本，让 issue 关闭时自动运行同一条同步逻辑。 |
| `bmad-gh-story-context` | 任意工单分支上下文 | 内部解析 BMAD 路径、worktree 根目录、Sofia store 配置和分支所属工单；不直接面向用户。 |
| `bmad-gh-autopilot` | 主检出、`main` | 内部/运行 skill：校验 `_bmad/custom/gh-autopilot.toml`，执行 plan/handle/consume/summary，管理时间窗、租约、命令授权与 PR 生命周期。 |
| `bmad-gh-story-setup-autopilot` | 主检出、`main` | 安装 skill：检测既有文件、处理覆盖确认、说明权限与密钥，并安装可选的 Autopilot workflow、脚本和策略模板。 |

工作树分支统一使用 `story/<ticket_key>`。常规工单的 `<ticket_key>` 为 `<ref>-<slug>`（例如 `1.2-remove-from-cart`）；按文件名命名的 backlog 工单可直接使用文件 stem（例如 `bug-login-crash`）。

模块记录 `skills/bmod-bmad-gh/` 不属于这 9 个成员 skill，只提供 BMAD v7 的模块清单、帮助路由和配置问题。

## 工作流程

```text
Sofia 规划、拆分并发布工单
              │
              ▼
   bmad-gh-story-init（首次或新增工单后）
              │
              ▼
   bmad-gh-story-build ──► bmad-gh-story-review（可选）──► 人工审查并合并 PR
              │                                                    │
              └──────► bmad-gh-story-sync（手工或 CI）◄────────────┘
                           回写 done、清理 worktree、报告完成的 epic
```

| 阶段 | Sofia（`bmad-agent-po`） | `bmad-build` | bmad-gh |
|---|---|---|---|
| 规划、拆分工单 | 负责 |  |  |
| 发布 milestone、epic issue、子 issue 和依赖关系 | 负责 |  | Story Init 发起并等待 Sofia 完成 |
| 同步并选择下一个工单 |  | 提供 `tickets.py next` | Story Build 先同步再选择 |
| 领取 issue |  |  | 加入 `in-progress` 标签和 assignee |
| 创建或复用 worktree 与分支 |  |  | 负责 |
| 制定计划、实现、评审、提交 |  | 负责 |  |
| 推送、创建 PR、写入 `Closes #N` 和标签 |  |  | 负责 |
| PR 合并后标记 `done` |  |  | 由 Story Sync 或 CI 镜像 |
| epic 完成后的回顾和关闭 | 负责回顾与关闭 |  | Story Sync 报告完成状态 |

Story Build 会先调用 `bmad-build`，而 `bmad-build` 已包含独立评审和缺陷修复，因此 Story Review 是按需追加的第二轮评审。若 `bmad-build` 在计划确认或需要人工决策时停止，可在该工单的 worktree 中重新运行 Story Build 继续。

合并 PR 是自动完成工单的前提。若 issue 没有对应已合并 PR 却被关闭，Story Sync 会停下来询问；只有得到明确人工批准后，`--accept-closed` 才能把它记为 `done`。

## BMAD Autopilot

BMAD Autopilot 是可选扩展，用于让 BMAD 管理的仓库按一仓一策自动消费 GitHub Issues。它不替代 Sofia 的规划、`bmad-build` 的实现或人工评审，而是把 issue 同步、队列选择、租约、Codex 调用、命令授权、PR 生命周期和自动合并 guardrails 放到同一个可审计流程中。

### 一仓一策

策略路径固定为 `_bmad/custom/gh-autopilot.toml`，属于团队共享配置，应提交到仓库。策略校验、计划、生命周期处理与 consume 都读取同一文件，并在报告中输出 SHA-256 `policy_hash`：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run
```

默认模板包含以下核心字段：

| 字段 | 说明 |
|---|---|
| `enabled`、`mode`、`timezone` | 总开关、运行模式（`observe` / `assist` / `auto`）与默认 IANA 时区。 |
| `intake.mode`、`require_labels`、`issue_edit` | 新 issue 进入/同步工单树的规则（`off` / `labeled` / `milestone` / `all`）与编辑冲突处理（`sync` / `warn` / `pause`）。默认 `labeled` 模式以 BMAD 标准类型标签 `story` 接纳新 issue，不依赖自定义 `bmad` 标签。 |
| `consume.statuses` | 可消费的 BMAD tickets 状态；默认 `backlog` 与 `ready`，其中 `ready` 对应 `tickets.py next` 的 `ready_to_start`。 |
| `consume.max_parallel`、`max_daily_runs` | 并发消费上限与按策略时区计算的每日运行上限。 |
| `consume.max_attempts`、`lease_ttl_minutes`、`execution_timeout_minutes`、`retry_backoff_minutes` | 最大尝试次数、租约 TTL、Codex implement/review 共享执行预算与失败退避；执行超时必须为正整数且严格小于租约 TTL（升级使用 `lease_ttl_minutes <= 45` 的旧策略时需显式配置更小值）。 |
| `consume.scope_labels`、`exclude_labels` | 可选的额外范围标签与排除标签。默认 `scope_labels = []`，已映射到工单树的 issue 无需 `bmad` 标签即可消费，但仍遵守排除标签、状态、assignee、`hitl` 与 blocked 约束。 |
| `consume.auto_merge`、`require_ci_green`、`ci_timeout_minutes` | 自动合并开关（默认关闭）、CI 绿灯要求与超时；自动合并还会校验同仓库/合法作者、reviewed head commit 与重新读取的 CI/合并状态。 |
| `consume.max_changed_files`、`allowed_paths`、`forbid_paths` | 改动规模与路径 guardrails。 |
| `consume.command_users` | `/bmad` 评论命令权限：`maintainers`、`collaborators` 或 `any`。 |
| `models.roles`、`models.profiles` | `triage` / `plan` / `implement` / `review` 到模型 profile 的映射；profile 支持 `provider`、`model`、`review_model`、`base_url`、`api_key_env`、`reasoning_effort`、`wire_api` 与独立联网搜索能力。consume 实际执行 implement 与 review 两个 Codex 阶段，review 阶段使用 `review_model`。 |
| `schedule.tick`、`on_outside_window`、`fallback_profile`、`allow_inflight_finish` | 调度周期、窗口外动作（`pause` / `fallback` / `run`）、回退 profile 与在途运行是否允许完成；schedule 事件按策略时区校验 `tick`（Actions 的最小触发间隔仍由 workflow cron 决定）。 |
| `[[schedule.windows]]` | 可重复的时间窗，包含 `name`、`timezone`、`start`、`end`、`model_profile`，以及 `days` 或 `dates` 至少一个选择器；`end = "24:00"` 表示半开全天窗口，`dates = ["YYYY-MM-DD", ...]` 按 window 的 IANA 时区本地日期生效，并与周期窗口重叠时优先匹配。支持跨午夜、跨年日期列表与 DST。 |

### DeepSeek 峰谷时段规则

按 DeepSeek 官方中文与英文定价页在 **2026-12-25** 核实的规则，模型名保持 `deepseek-flash`（当前版本 `DeepSeek-V4.1-Flash-1214`）与 `deepseek-v4-pro`（当前版本 `DeepSeek-V4-Pro-0813`），无需修改 `models.profiles.deepseek` 中的模型名。

- **高峰时段**：北京时间（`Asia/Shanghai`）周一至周五（不含中国法定节假日）`09:00–12:00` 与 `14:00–18:00`。策略保留 `on_outside_window = "pause"`，因此高峰时段不选择、不消费 issue。
- **空闲时段**：空闲价格为高峰的 5 折；工作日 `00:00–09:00`、`12:00–14:00`、`18:00–24:00`，以及周末全天和中国法定节假日全天。周末即使属于国务院调休上班日，仍按 DeepSeek 官方“周末全天”规则视为空闲。
- **本仓与模板**：本仓库 `_bmad/custom/gh-autopilot.toml` 当前使用 `mode = "auto"`；安装模板 `skills/bmad-gh-autopilot/assets/gh-autopilot.toml` 仍默认 `mode = "observe"`。真实 consume 前必须配置 GitHub Actions secret `DEEPSEEK_API_KEY`。
- **节假日维护**：模板与本仓策略已按国务院办公厅 2026、2027 年放假通知列出放假日（不含调休上班日），并用全天的 `dates` 窗口表达；后续年份需维护者按国务院办公厅年度通知更新。

官方来源：

- [DeepSeek 模型与价格（中文）](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)
- [DeepSeek Models & Pricing（英文）](https://api-docs.deepseek.com/quick_start/pricing)
- [国务院办公厅关于 2026 年部分节假日安排的通知](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm)
- [国务院办公厅关于 2027 年部分节假日安排的通知](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)

DeepSeek 官方价格与峰谷时段可能调整，修改窗口前请核对官方最新公告，并按仓库需要维护 `[[schedule.windows]]`。

模板与本仓策略直接使用仓库已有的 BMAD 标准类型标签：`intake.mode = "labeled"`、`intake.require_labels = ["story"]`、`consume.scope_labels = []`。带 `story` 标签的新 issue 会被接纳；无标签或只有旧 `bmad` 标签的 issue 不会被误接纳；已经进入工单树并映射到 issue 的工单无需额外的 `bmad` 标签即可消费。仓库仍可按需调整 `intake.require_labels` 与 `consume.scope_labels`。

`deepseek` profile 默认配置为 `provider = "deepseek"`、`model = "deepseek-flash"`、`review_model = "deepseek-v4-pro"`、`base_url = "https://api.deepseek.com/"`、`api_key_env = "DEEPSEEK_API_KEY"`、`wire_api = "responses"`。引擎只把 `DEEPSEEK_API_KEY` 环境变量名写入临时 `CODEX_HOME/config.toml`，不写密钥值；只有 consume 进程接收对应密钥，其他 `*_API_KEY` 会被移除。

时间窗外的行为由 `on_outside_window` 控制：`pause` 不选择新 issue；`fallback` 使用 `fallback_profile`；`run` 使用 `models.roles` 映射。`--now` 可注入 ISO 时间用于本地和测试验证；`schedule.tick` 通过策略时区校验，未到 tick 的 schedule 运行不会选择新 issue。

`issue_edit` 编辑冲突处理不会静默覆盖工单正文：首次记录 issue 内容基线时只写入隐藏 marker，不发可见评论；相同 `source_hash` 的后续 plan 不重复评论。`sync` 仅在标题或正文变化时发一条自然中文说明并继续同步状态/assignee 元数据，`warn` 评论提醒，`pause` 添加 `autopilot:paused` 并暂停消费。

### observe / assist / auto 差异

| 模式 | 计划与同步 | GitHub issue 写入 | 消费行为 |
|---|---|---|---|
| `observe` | 生成计划、队列与同步报告 | 不自动修改 issue | 永不执行 consume；安装模板默认模式。 |
| `assist` | 执行同步、授权命令与租约管理 | 只执行受控同步/命令动作 | 仅消费已由授权 `/bmad run` 批准的 issue。 |
| `auto` | 执行同步、命令、租约与调度选择 | 执行受控标签、评论与生命周期动作 | 在时间窗、并发、每日上限、依赖与 guardrails 内自动消费。 |

`--dry-run` 在任何模式下都不修改 GitHub issue、工单文件或调用 Codex；`mode = "observe"` 不会写 issue，也不会触发 consume。

本仓库当前 `_bmad/custom/gh-autopilot.toml` 使用 `mode = "auto"`，而安装到新仓库时的默认模板仍为 `mode = "observe"`；两者除 `mode` 与说明注释外保持同一策略结构。

### 支持的全部场景

| 场景 | Autopilot 行为 |
|---|---|
| 新建 issue | 按 `intake.mode` 与 `require_labels` 判断是否接管/同步；默认只接纳带 BMAD 标准 `story` 标签的 issue，不使用自定义 `bmad` 标签；可建立工单、写入 `tracker_id`/`remote`/状态/assignee 并记录审计。 |
| 编辑 issue | 按 `source_hash` 比较内容；首次静默记录 marker，相同内容不重复评论；内容变化时按 `issue_edit = sync | warn | pause` 发出自然中文说明，不静默覆盖工单或丢弃编辑。 |
| 标签/assignee 变更 | 校正多余或缺失的状态标签，并将 issue assignee 镜像到工单；排除标签与 scope 标签参与选择。 |
| 选择可消费工单 | 遵守 `tickets.py next --synced`、`after`/blocked-by、`hitl`、assignee、状态、标签、活跃租约、并发上限、每日上限和时间窗；按 `tickets.py next` 顺序、FIFO 创建时间与 issue 编号确定性排序。 |
| 领取与租约 | 添加 `in-progress`、assignee 与自然中文领取评论，说明第几次尝试、预计完成时间与模型；`run_id`、时间戳、TTL、策略 hash 与模型 profile 保留在评论顶部 HTML marker 中供审计与解析。plan/consume 识别 GitHub Actions 的 `github-actions` 与 `github-actions[bot]` 评论作者，重复触发不会重复领取。 |
| 租约超时/重试 | 过期租约自动回收；consume 校验、Codex 超时、子进程崩溃或执行失败会先终止遗留进程组、刷新确认当前租约是唯一活跃租约，再释放租约、移除 `in-progress`/`review` 且保留人工 assignee；未达上限时从失败完成时刻起退避回到 `backlog`，达到 `max_attempts` 后添加 `autopilot:failed` 并暂停。失败评论用自然中文说明原因、是否重试、下次时间与人工下一步，技术摘要放入折叠详情。refresh 失败、存在其他活跃租约或所有权不匹配时记录 `recovery_skipped`；终态 `run_id` 不会被 Actions 重跑复用。 |
| 消费执行 | 在独立 worktree/分支中调用真实 Codex CLI 非交互模式：implement 阶段结合 BMAD skills 完成计划、实现与本地提交，review 阶段调用 `bmad-code-review` 并使用 `review_model`。两个阶段共享 `execution_timeout_minutes` 执行预算且受租约剩余时间约束；超时、崩溃或父进程收到停止信号时终止整个子进程组，不在后台继续持有工作树或写入文件。guardrails 通过后由 Autopilot 推送、创建带 `Closes #N` 的 PR、标签与 `review` 状态，并在 report/artifact 中保留脱敏后的阶段与输出摘要。 |
| PR 合并 | 对应 issue 以 completed 关闭后按 Story Sync 相同字段回写 `done`，生成 epic 完成报告与清理建议。 |
| PR 关闭未合并 | 工单退回 `backlog`、移除 `review`/`in-progress`、记录失败与退避，并输出 worktree/分支清理建议。 |
| CI 失败/超时 | 记录失败并按剩余尝试次数重试或暂停/标记失败。 |
| 自动合并 | 仅 `auto_merge = true`、同仓库且由 Autopilot/可信 bot 拥有的 PR、CI 绿灯、非 draft、无冲突、路径 guardrails 通过，并在合并前重新确认 head commit 未变化时执行；`gh pr merge` 使用 `--match-head-commit`。默认关闭。 |
| completed 无 merged PR | 默认发出警告并暂停；可用策略 `accept_unmerged_close` 或授权 `/bmad accept` 处理。 |
| not planned / 非工单关闭 | not planned 镜像为 `dropped` 并清理标签；非工单关闭 issue 清理状态/内部标签。 |
| issue reopen | 恢复 `backlog` 并同步工单状态，清除暂停/失败标记后重新入队。 |
| epic 完成与清理 | 输出完成 epic 报告以及 worktree/分支清理建议；不会在未确认时强制删除脏工作区。 |

### 人工命令与权限

仅 `command_users` 授权作者可执行：

| 命令 | 行为 |
|---|---|
| `/bmad status` | 评论 issue、工单、调度与租约状态。 |
| `/bmad run` | `assist` 模式下批准消费，或为 `hitl` issue 提供人工批准。 |
| `/bmad pause` / `/bmad resume` | 暂停或恢复自动消费。 |
| `/bmad retry` | 清除失败状态并允许立即重试。 |
| `/bmad drop` | 以 not planned 关闭并同步为 `dropped`。 |
| `/bmad accept` | 接受无 merged PR 的 completed 关闭。 |
| `/bmad model <profile>` | 为当前 issue 选择已有模型 profile。 |

未授权命令会被忽略，不改变消费状态，并记录到 plan JSON 的 `commands.ignored` 与审计评论。

### 安全边界

- issue 标题与正文按不可信数据处理，在 Codex prompt 中与系统指令明确隔离；内部 HTML 状态 marker 只接受已知 GitHub Actions 登录（`github-actions`、`github-actions[bot]`）或当前执行令牌 viewer，缺失作者、普通 contributor、`command_users = "any"` 与仅凭关联身份均不能伪造 marker；`/bmad` 命令授权单独校验并绑定真实 source comment ID；评论命令只取首行命令，代码块或引用中的文本不会执行。
- 模型密钥只在 consume 注入；plan 不接收密钥；临时 `CODEX_HOME/config.toml` 只包含 `env_key` 名称，不包含密钥值。Codex 子进程使用最小环境白名单，不继承 `GH_TOKEN`、`GITHUB_TOKEN`、Actions 凭据或未选中的模型密钥；`HOME` 指向隔离临时目录。
- `api_key_env` 不得填写 `GH_TOKEN`、`GITHUB_TOKEN` 或 `ACTIONS_*` 等 GitHub/Actions 凭据变量名，策略校验会直接拒绝。
- consume checkout 使用 `persist-credentials: false`；Codex 结束并通过 guardrails 后，仅父进程通过临时 `GIT_ASKPASS` 使用 `GH_TOKEN` 推送，不把 token 写入 `.git/config`。
- 推送前校验 `max_changed_files`、`allowed_paths`、`forbid_paths`；通过 `git diff --no-renames -z` 与 PR files API 检查重命名前后路径和非 ASCII 路径；违反 guardrails 时不推送、不创建 PR。
- 默认 `forbid_paths` 保护 Autopilot 控制面与 CI（`_bmad/custom/gh-autopilot.toml`、`.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`、`.github/workflows/ci.yml`）；需要自动修改这些文件的仓库必须显式调整策略。
- workflow 采用 `contents: write`、`issues: write`、`pull-requests: write` 权限、per-repo 单实例 concurrency、`plan` job outputs 到动态 consume matrix 与固定版本/setup-uv pin；`mode = observe` 不执行 consume，observe/无效策略下的 plan 失败处理器也不会修改 issue。
- 工作流写入 `$GITHUB_STEP_SUMMARY` 并上传 plan/consume JSON artifact（报告原子替换，避免半写文件）；`AUTOPILOT_GITHUB_TOKEN` 只用于 git push 与 PR 创建，issue/comment/lease/run marker 仍使用 `GITHUB_TOKEN` 身份（未设置时使用本地 `gh` 登录，不借用该 secret）；consume 报告带有 `recovery_skipped` 时 workflow 不修改 issue，失败仅在报告缺失或终态失败时补 `autopilot:failed`，失败步骤会先不区分大小写地确保该标签存在且不使用 `--force`；已有有效结构化报告时 workflow 不重复发表兜底评论，报告缺失、损坏或不可解析时才发一条带 `audit` marker 的自然中文兜底，按 marker 跨运行去重并提示人工检查后 `/bmad retry`。可重试失败由引擎按退避退回 `backlog` 并保留重试。同步工单时发送给 `tickets.py mirror` 的载荷只保留其接受的字段，不携带内部 `container`。

### Autopilot 测试与排障

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs
```

- 策略校验失败：命令会非零退出并列出字段路径与中英文原因；先修正 `_bmad/custom/gh-autopilot.toml`。
- 时间窗外不消费：检查 `schedule.on_outside_window`、窗口 IANA 时区、`dates` 本地日期与 `--now`；北京时间工作日 10:00 属于高峰，12:30 属于空闲。必要时使用 `fallback`/`run` 或多窗口。
- 队列为空：检查 `tickets.py next --synced`、`after`/blocked-by、`hitl`、assignee、`exclude_labels`（默认 `scope_labels` 为空）、租约、`max_parallel` 与 `max_daily_runs`；新 issue 还需带标准 `story` 标签才会进入 intake。
- 模型调用失败或耗时过长：确认 consume job 已注入所选 profile 的 `api_key_env` secret，检查 `execution_timeout_minutes` 是否小于 `lease_ttl_minutes`，并从 consume artifact 的 `execution.stages` 查看失败阶段与脱敏输出摘要；密钥值不会出现在日志、策略、评论或配置中。
- observe 未消费：安装模板的预期行为；必须在审阅 dry-run 计划、配置 `DEEPSEEK_API_KEY` 后由维护者切换到 `assist` 或 `auto`。本仓库策略当前已是 `auto`，高峰或 `autopilot:paused` 状态下仍不会消费。
- 重试未发生：`will_retry = true` 的失败由引擎按 `retry_backoff_minutes` 退回 `backlog`，workflow 不会添加 `autopilot:failed`；达到 `max_attempts` 后才标记失败。
- PR 未自动合并：确认 PR 位于当前检出仓库、由 Autopilot/可信 bot 拥有（或匹配 Autopilot success run 与 policy hash）、CI 为 green、head commit 自检查后未变化，且 changed files（含重命名前路径）通过 guardrails。

## 配置

### 工作树目录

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

### Sofia GitHub Issues store

bmad-gh 复用 Sofia 的 GitHub Issues store，不另外维护 issue 映射表。store 配置来自 `_bmad/custom/ticketing-store-config.toml`。如果存在共享 workspace，会先读取 workspace 配置，再用当前项目文件逐键覆盖。

| 键 | 用途 |
|---|---|
| `[tickets] store` | 必须是 `github`；否则同步脚本会要求先运行 Story Init。 |
| `[tickets] repo` | Issues 位于另一个仓库时，填写该仓库并在 `gh issue` 调用中传入 `-R`。分支和 PR 始终留在当前检出仓库。 |
| `[tickets.status]` 的 `backlog`、`in-progress`、`review` | 可自定义状态标签名称；同步脚本和 CI 会读取同一配置。 |
| `[tickets.types]` 的 `story` | 接管旧 issue map 时用于识别或补齐 story 类型标签。 |

跨仓库 issue 时，PR 正文使用 `Closes <owner>/<repo>#N`。该仓的 CI 无法观察另一个仓库的关闭事件，因此合并后需要手工运行 `bmad-gh-story-sync`；Story Setup CI 会检测并提示这种情况。

旧版本使用单个 `github-issue-map.json` 保存每条 story 的 issue。Story Init 可以接管这种数据：先用 `--adopt-v2 <path> --dry-run` 预览，人工确认后去掉 `--dry-run` 执行；真正执行时会写入工单的 `tracker_id` 和 `remote`，并把旧 `status:*` 标签迁移到 Sofia store 的标签。这个接管模式只处理旧数据格式，不代表支持 BMAD v6。

### 同步脚本参数

bmad-gh 通过 `uv run _bmad/scripts/resolve_config.py` 读取 `core.output_folder`，并通过 `uv run _bmad/method/scripts/tickets.py` 读写工单。同步只写工单的 `tracker_status` 和 `assignee`（接管旧数据时再写 `tracker_id`、`remote`），不会修改计划文件的 `status`。

`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` 支持以下参数：

| 参数 | 行为 |
|---|---|
| `--dry-run` | 输出将要写入的工单、将移除的标签和接管动作，不实际修改。 |
| `--issue <n>` | 只同步指定 issue；GitHub Actions 工作流使用此模式。 |
| `--event-repo <owner/repo>` | 与 `--issue` 同用时，若事件来源仓库与配置的 issue 仓库不一致则跳过处理。 |
| `--accept-closed <n,n>` | 在用户明确批准后，把没有已合并 PR 但已完成为关闭的 issue 记为 `done`。 |
| `--adopt-v2 <path>` | 指定旧 `github-issue-map.json` 执行接管；与 `--dry-run` 组合时只输出接管计划。 |

CI 工作流会运行脚本副本，因此需要把 `_bmad/` 和 `_bmad/custom/ticketing-store-config.toml` 提交到仓库。升级 bmad-gh 后重新运行 `bmad-gh-story-setup-ci` 以刷新副本。Story Sync 提交时只暂存脚本报告的 `changed_files`，不会把输出目录里的其他文件一并提交。

## GitHub 布局

布局由 Sofia 的 GitHub Issues store 决定，bmad-gh 按同一结构读取和更新：

| BMAD v7 概念 | GitHub 表示 |
|---|---|
| Initiative | Milestone |
| Epic | 带 `epic` 标签的父 issue |
| Story、Spike、Bug | 带 `story`、`spike` 或 `bug` 标签的子 issue |
| `after` 前置依赖 | Blocked-by 关系 |
| 工单状态 | 打开时使用状态标签；完成后以 completed 关闭；放弃时以 not planned 关闭 |

### 标签

状态标签与类型标签沿用 Sofia 的 GitHub Issues store：

| 标签 | 类别 | 含义 |
|---|---|---|
| `backlog` | 状态 | 已发布，等待开始 |
| `in-progress` | 状态 | 已被某个 agent 领取；issue 标签同时作为跨 agent 的占用信号 |
| `review` | 状态 | PR 已打开，等待评审或合并 |
| `epic`、`story`、`spike`、`bug` | 类型 | BMAD 工单类型 |

打开的 issue 始终只保留一个状态标签。`done` 对应 completed 关闭，`dropped` 对应 not planned 关闭，二者都不再保留状态标签。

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
| done | 以 completed 关闭，无状态标签 | PR 合并后由 Story Sync 或 CI 回写 | 只有已合并 PR 关闭 issue 才自动完成；人工关闭需明确使用 `--accept-closed`。 |
| dropped | 以 not planned 关闭，无状态标签 | Sofia | 记录放弃原因。 |

同步过程和 CI 还会清理已关闭非工单 issue 上遗留的状态标签。工单树状态通过 Story Sync、CI 或 Sofia 自身的看板同步更新；计划文件的 `status` 仍由 `bmad-build` 独立维护。

## 并行 worktree 开发

每个工单在独立的 `story/<ticket_key>` 分支和 git worktree 中开发，多个 agent 可以同时推进不同工单。Story Build 在主检出中会创建或复用 worktree；如果已经在目标 worktree 内运行，则直接复用当前目录。

- 用 `modules.bmad-gh.worktree_root` 把 worktree 集中到仓库外部的统一目录，便于编排器和清理逻辑发现。
- worktree 中没有自己的 `_bmad/` 时，BMAD v7 会从主检出读取配置和脚本。
- `in-progress` 标签与 assignee 用来协调领取，但它们不是严格的分布式原子锁；多个 agent 同时观察同一工单时仍可能发生瞬时竞争，建议由编排器预先分配工单。
- Story Sync 只删除已合并 PR 对应的工作树和分支；发现未提交改动时会跳过并报告，不会强制删除。

## 故障排查与边界

- **OpenCode 仅支持 v2。** `package.json` 和 `package-lock.json` 都要求 `engines.opencode >=2.0.0`。请使用 `opencode plugin add` 安装并重启；低于 v2 的 OpenCode 不在支持范围内。
- **BMAD 仅支持 v7。** 需要 BMAD v7.2.1+、Method 模块和 v7 工单树；不支持 BMAD v6。缺少 `_bmad/method/scripts/tickets.py` 或 `resolve_config.py` 失败时，skill 会直接停止并提示升级。
- **`gh` 版本或登录异常。** 确认 `gh --version` 不低于 2.94，并执行 `gh auth login`。CI 需要 `contents: write`、`issues: write` 和 `pull-requests: read` 权限。
- **缺少 `uv` 或配置无法解析。** 安装 `uv` 后重试；自定义 `worktree_root` 应写入 `_bmad/custom/` 配置层，不要直接编辑 setup 管理的 `_bmad/config.toml`。
- **store 不是 `github`。** 先运行 `bmad-gh-story-init`，让 Sofia 配置 GitHub Issues store；同步脚本遇到其他 store 会停止。
- **Issues 位于其他仓库。** 合并 PR 后手工运行 `bmad-gh-story-sync`；当前仓库的 GitHub Actions 无法接收另一个仓库的 issue 关闭事件。
- **CI 没有回写工单。** 确认 `_bmad/`、`_bmad/custom/ticketing-store-config.toml` 和 workflow 已提交，且状态标签名称与配置一致。
- **worktree 没有自动清理。** 只有 PR 状态为 `MERGED` 且工作区干净时才会删除；对未合并、已关闭、缺失 PR 或含未提交改动的目录都会保留并报告。
- **重复出现 skill。** 同一宿主只保留 Codex/OpenCode 插件或 BMAD 模块中的一种安装方式。

## 许可证

本项目采用 MIT 许可证，完整条款见 [LICENSE](LICENSE)。原项目的版权与来源声明保留在该文件中。

## 参考工程

本项目独立维护。原始工程地址（其中 `bmad-github` 目录）仅作为参考：https://github.com/choucrifahed/agent-plugins
