# bmad-gh

bmad-gh 把 BMAD v7 的工单规划、GitHub Issues、独立 worktree、Pull Request 和状态回写串成一个可重复执行的交付流程。同一套 `skills/` 同时服务 Codex CLI、OpenCode v2 和 BMAD v7 模块三种入口。

> **支持边界：仅支持 BMAD v7。** 需要 BMAD v7.2.1+、Method 模块和 v7 工单树；不支持 BMAD v6。

## 项目定位

BMAD v7 的 Sofia（`bmad-agent-po`）负责拆分和发布工单，`bmad-build` 负责制定计划、实现、评审和本地提交。GitHub 侧的工单领取、标签维护、分支与 worktree 生命周期、PR 创建以及合并后的状态回写由 bmad-gh 补齐。

这个仓库包含三类产物：

- 面向 Codex CLI 的根插件和 marketplace 清单。
- 面向 OpenCode v2 的 npm/git 插件，通过 `setup(ctx)` 的 `ctx.skill.transform` 注册全部 skill。
- 可安装到 BMAD v7 项目中的模块记录（`bmod-bmad-gh`）和 7 个成员 skill。

每个 skill 目录都自带 `SKILL.md` 与 `bmod.toml`，不依赖跨 skill 的文件引用。

## 前置条件

- 一个带有 `origin` 远程仓库的 Git 项目；也可以把 Issues 放在单独仓库中并在 Sofia 的 store 配置里指定。
- [`gh` CLI](https://cli.github.com/) **2.94+**，并已运行 `gh auth login`。发布子 issue、设置 blocked-by 关系和查询 PR 依赖这个版本提供的 GitHub CLI 能力。
- [Node.js](https://nodejs.org/) v22+，用于运行 OpenCode v2 插件和状态同步脚本。
- [`uv`](https://docs.astral.sh/uv/)：BMAD 通过 `uv run` 调用 `resolve_config.py` 和 `tickets.py`。
- **BMAD v7.2.1+**，包含 Method 模块与 v7 工单树。bmad-gh **仅支持 BMAD v7，不支持 BMAD v6**。
- Codex CLI 或 OpenCode v2，按实际使用的宿主二选一。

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

随后让 `bmad` agent 执行 `bmad setup bmad-gh`。设置过程会检查 Method 模块并询问 Story Build 使用的工作树根目录。`--skill '*'` 不能省略，因为模块记录 `bmod-bmad-gh` 必须与 7 个成员 skill 一起安装，BMAD 才能识别模块、帮助路由和配置项。

## 调用方式

Codex CLI 和 OpenCode v2 都会把已安装的 skill 暴露为可按名称调用的能力。在对话里直接写出 skill 名称和目标即可，例如：

```text
请用 bmad-gh-story-build 构建工单 1.2。
```

```text
请用 bmad-gh-story-sync 把已合并的 GitHub 工单状态同步回工单树。
```

也可以在宿主提供的 skill 选择器或 mention 界面中选择同名条目。通过 `bmad` agent 调用时，可以用自然语言描述目标，例如“构建下一个可开始的 GitHub 工单”，它会路由到对应的 `bmad-gh-story-*` skill。`bmad-gh-story-context` 是内部解析 skill，由其他 skill 调用，不需要单独点名。

## 7 个 skill 一览

| Skill | 运行位置 | 作用 |
|---|---|---|
| `bmad-gh-story-init` | 主检出、`main` | 把 v7 工单树连接到 GitHub：配置 Sofia 的 GitHub Issues store、按需接管旧 issue map，并由 Sofia 发布尚未发布的工单；可重复执行。 |
| `bmad-gh-story-build` | 主检出或 `story/<ticket_key>` worktree | 先同步，再选择指定工单或下一个就绪工单；领取 issue、准备 worktree、调用 `bmad-build`，最后推送并打开关闭该 issue 的 PR。 |
| `bmad-gh-story-open-pr` | `story/<ticket_key>` worktree | 推送分支，创建或更新 PR，写入 `Closes #N`、共享标签和 `review` 标签。Story Build 会自动调用，也可手工执行。 |
| `bmad-gh-story-review` | `story/<ticket_key>` worktree | 在 PR 已打开且工作区干净时，额外调用 `bmad-code-review`，提交修复并推送。 |
| `bmad-gh-story-sync` | 主检出、`main` | 把 GitHub 状态镜像回工单树；处理合并后的 `done`、标签与 assignee、完成态 epic，并清理已合并 PR 对应的 worktree 和分支。 |
| `bmad-gh-story-setup-ci` | 主检出、`main` | 安装 `.github/workflows/bmad-story-sync.yml` 和同步脚本副本，让 issue 关闭时自动运行同一条同步逻辑。 |
| `bmad-gh-story-context` | 任意工单分支上下文 | 内部解析 BMAD 路径、worktree 根目录、Sofia store 配置和分支所属工单；不直接面向用户。 |

工作树分支统一使用 `story/<ticket_key>`。常规工单的 `<ticket_key>` 为 `<ref>-<slug>`（例如 `1.2-remove-from-cart`）；按文件名命名的 backlog 工单可直接使用文件 stem（例如 `bug-login-crash`）。

模块记录 `skills/bmod-bmad-gh/` 不属于这 7 个成员 skill，只提供 BMAD v7 的模块清单、帮助路由和配置问题。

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
