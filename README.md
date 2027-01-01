# bmad-gh

bmad-gh 把 BMAD v7 的工单规划、GitHub Issues、独立 worktree、Pull Request 和状态回写串成一个可重复执行的交付流程，并提供可选的 **BMAD Autopilot** 扩展来按仓库策略自动消费就绪 issue。同一套 `skills/` 同时服务 Codex CLI、OpenCode v2 和 BMAD v7 模块三种入口。

> **支持边界：仅支持 BMAD v7。** 需要 BMAD v7.2.1+、Method 模块、TEA 4.10.3 固定测试门禁和 v7 工单树；不支持 BMAD v6。

## 快速开始

前置条件：一个带 `origin` 远程的 Git 项目、[`gh` CLI](https://cli.github.com/) **2.94+**（已执行 `gh auth login`）、[Node.js](https://nodejs.org/) v22+、[`uv`](https://docs.astral.sh/uv/)、**BMAD v7.2.1+**（含 Method 模块与 v7 工单树）、**TEA 4.10.3**（配置 `[modules.tea].test_artifacts`），以及 Codex CLI 或 OpenCode v2。使用可选 BMAD Autopilot 时还需要 Codex CLI 与对应模型 profile 的 API 密钥。

### 安装

同一宿主只需选择一种安装方式：

Codex CLI：

```bash
codex plugin marketplace add wqwz111/bmad-gh
codex plugin add bmad-gh@bmad-gh
```

OpenCode v2：

```bash
opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"
```

BMAD v7 模块：

```bash
npx skills add wqwz111/bmad-gh/skills --skill '*'
```

BMAD 模块安装后让 `bmad` agent 执行 `bmad setup bmad-gh`。安装 Codex 插件后运行 `codex plugin list` 应能看到 `bmad-gh@bmad-gh`。完整安装参数、可选 Autopilot 安装与排障见 [快速开始与安装](docs/guides/getting-started.md)。

### 首个验证命令

在本仓库完成 `npm ci` 后，首个验证命令为 `npm test`。更多检查与隔离宿主门禁见 [测试与验证指南](docs/development/testing.md)。

## 项目定位

BMAD v7 的 Sofia（`bmad-agent-po`）负责拆分和发布工单，`bmad-build` 负责制定计划、实现、评审和本地提交。GitHub 侧的工单领取、标签维护、分支与 worktree 生命周期、PR 创建以及合并后的状态回写由 bmad-gh 补齐。

这个仓库包含三类产物：

- 面向 Codex CLI 的根插件和 marketplace 清单。
- 面向 OpenCode v2 的 npm/git 插件，通过 `setup(ctx)` 的 `ctx.skill.transform` 注册全部 skill。
- 可安装到 BMAD v7 项目中的模块记录（`bmod-bmad-gh`）和 13 个成员 skill，其中 Autopilot 与外部反馈入口是可选扩展。

每个 skill 目录都自带 `SKILL.md` 与 `bmod.toml`；除共享 `bmad-gh-github-ops/scripts/` 模块（`github-core.mjs` 与 `github-ops.mjs`）、共享 Intake 领域模块 `bmad-gh-autopilot/scripts/intake-core.mjs` 及 `bmad-gh-feedback-intake/scripts/` 模块（`feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs`、`feedback-pipeline.mjs` 与 `feedback-acceptance.mjs`）外，不依赖跨 skill 的文件引用。Story Build 的只读反馈守卫在默认策略文件不存在时直接放行，仅在存在策略时动态加载共享反馈与策略解析模块。

## 调用方式

Codex CLI 和 OpenCode v2 都会把已安装的 skill 暴露为可按名称调用的能力。在对话里直接写出 skill 名称和目标即可，例如：

```text
请用 bmad-gh-story-build 构建工单 1.2。
```

```text
请用 bmad-gh-story-sync 把已合并的 GitHub 工单状态同步回工单树。
```

也可以在宿主提供的 skill 选择器或 mention 界面中选择同名条目。通过 `bmad` agent 调用时，可以用自然语言描述目标，例如“构建下一个可开始的 GitHub 工单”，它会路由到对应的 `bmad-gh-story-*` skill。`bmad-gh-story-context` 是内部解析 skill，由其他 skill 调用，不需要单独点名。

## 13 个 skill 一览

| Skill | 运行位置 | 作用 |
|---|---|---|
| `bmad-gh-story-init` | 主检出、`main` | 把 v7 工单树连接到 GitHub：配置 Sofia 的 GitHub Issues store、按需接管旧 issue map，并由 Sofia 发布尚未发布的工单；可重复执行。 |
| `bmad-gh-story-build` | 主检出或 `story/<ticket_key>` worktree | 先同步，再选择指定工单或下一个就绪工单；领取 issue、准备 worktree、执行固定 TEA 测试设计/自动化/评审/追踪门禁并调用 `bmad-build`，最后推送并打开关闭该 issue 的 PR。 |
| `bmad-gh-story-open-pr` | `story/<ticket_key>` worktree | 推送分支，创建或更新 PR，写入 `Closes #N`（跨仓为 `Closes owner/repo#N`）、共享标签和 `review` 标签。Story Build 会自动调用，也可手工执行。 |
| `bmad-gh-story-review` | `story/<ticket_key>` worktree | 在 PR 已打开且工作区干净时，额外调用 `bmad-code-review`，提交修复并推送。 |
| `bmad-gh-story-pr-check` | `story/<ticket_key>` worktree | 只读查询当前 PR 的 CI 状态，输出 `green\|pending\|failed\|timeout\|no-checks` 与安全失败摘要；默认不阻塞。 |
| `bmad-gh-story-sync-content` | 主检出 | 用 `tickets.py body` 把本地工单 title/body 安全同步到 GitHub Issue，支持 dry-run/check 与远端编辑冲突检测；不改状态。 |
| `bmad-gh-story-sync` | 主检出、`main` | 把 GitHub 状态镜像回工单树；处理人工/外部合并后的 `done`、标签与 assignee、完成态 epic，并清理已合并 PR 对应的 worktree 和分支；Autopilot 自动合并时由同一 plan 先行回写 `done`。 |
| `bmad-gh-github-ops` | 任意 GitHub 上下文 | 共享 GitHub/CI 模块与 5 个原子 JSON 动作：`find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment`；严格校验 repo 与 PR head。 |
| `bmad-gh-story-setup-ci` | 主检出、`main` | 安装 `.github/workflows/bmad-story-sync.yml` 和同步脚本副本，让 issue 关闭时自动运行同一条同步逻辑。 |
| `bmad-gh-story-context` | 任意工单分支上下文 | 内部解析 BMAD 路径、worktree 根目录、Sofia store 配置和分支所属工单；不直接面向用户。 |
| `bmad-gh-feedback-intake` | 主检出、`main` | 提供四类外部 Issue Forms、可信来源判定、单一 `feedback:*` 状态标签、不可信内容封装、未接纳隔离、隔离只读模型分析与三段写回交接、人工/Autopilot 共享提案契约，以及 `/bmad accept-feedback` 非语义接纳核心（授权复核、审计、锁、独立 backlog/现有 epic 两阶段落地、协作镜像与接纳后变更隔离）；不实现规则式语义分析。 |
| `bmad-gh-autopilot` | 主检出、`main` | 内部/运行 skill：校验 `_bmad/custom/gh-autopilot.toml`，执行 plan/handle/consume/summary，管理独立阶段预算、失败恢复分支、时间窗、租约、命令授权与 PR 生命周期。 |
| `bmad-gh-story-setup-autopilot` | 主检出、`main` | 安装 skill：检测既有文件、处理覆盖确认、说明权限与密钥，并安装可选的 Autopilot workflow、脚本和策略模板。 |

工作树分支统一使用 `story/<ticket_key>`。常规工单的 `<ticket_key>` 为 `<ref>-<slug>`（例如 `1.2-remove-from-cart`）；按文件名命名的 backlog 工单可直接使用文件 stem（例如 `bug-login-crash`）。

模块记录 `skills/bmod-bmad-gh/` 不属于这 13 个成员 skill，只提供 BMAD v7 的模块清单、帮助路由和配置问题。

## 工作流程

```text
Sofia 规划、拆分并发布工单
              │
              ▼
   bmad-gh-story-init（首次或新增工单后）
              │
              ▼
   bmad-gh-story-build ──► bmad-gh-story-review（可选）──► 人工审查并合并 PR（或 Autopilot auto_merge）
              │                                                    │
              └──────► bmad-gh-story-sync（手工或 CI）◄────────────┘
               回写 done、清理 worktree、报告完成的 epic（Autopilot 自动合并同运行回写）
```

各阶段职责、GitHub 布局、标签、状态生命周期、并行 worktree 与归档流程见 [本地工单树与 GitHub Issues](docs/guides/ticket-tree.md)。

## 文档导航

- [完整文档索引](docs/README.md)
- [快速开始与安装](docs/guides/getting-started.md)
- [仓库架构](docs/architecture.md) · [术语表](docs/glossary.md)
- [本地工单树与 GitHub Issues](docs/guides/ticket-tree.md) · [BMAD 场景使用指南](docs/guides/bmad-scenarios.md)
- [BMAD Autopilot 参考](docs/reference/autopilot.md) · [配置参考](docs/reference/configuration.md)
- [开发指南](docs/development/development.md) · [测试与验证指南](docs/development/testing.md) · [评审指南](docs/development/review.md)
- [贡献指南](CONTRIBUTING.md)

## 许可证

本项目采用 MIT 许可证，完整条款见 [LICENSE](LICENSE)。原项目的版权与来源声明保留在该文件中。

## 参考工程

本项目独立维护。原始工程地址（其中 `bmad-github` 目录）仅作为参考：https://github.com/choucrifahed/agent-plugins
