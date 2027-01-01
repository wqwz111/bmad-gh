# bmad-gh

bmad-gh 把 BMAD v7 的工单规划、GitHub Issues、独立 worktree、Pull Request 与状态回写串成可重复执行的交付流程，并默认集成启用 **BMAD Autopilot**。BMAD 中由 Sofia 拆分与发布工单、`bmad-build` 负责实现与评审；bmad-gh 补齐 GitHub 侧的 issue-first 接纳、状态控制、PR 生命周期与同步。同一套 `skills/` 同时服务 Codex CLI、OpenCode v2 和 BMAD v7 模块三种入口。

> **支持边界：仅支持 BMAD v7。** 需要 BMAD v7.2.1+、Method 模块、TEA 4.10.3 固定测试门禁和 v7 工单树；不支持 BMAD v6。

## 快速开始

前置条件：一个带 `origin` 远程的 Git 项目、[`gh` CLI](https://cli.github.com/) **2.94+**（已执行 `gh auth login`）、[Node.js](https://nodejs.org/) v22+、[`uv`](https://docs.astral.sh/uv/)、**BMAD v7.2.1+**（含 Method 模块与 v7 工单树）、**TEA 4.10.3**（配置 `[modules.tea].test_artifacts`），以及 Codex CLI 或 OpenCode v2。默认启用的 Autopilot 还需要 Codex CLI 与对应模型 profile 的 API 密钥。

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

BMAD 模块安装后让 `bmad` agent 执行 `bmad setup bmad-gh`；Codex 插件可用 `codex plugin list` 确认 `bmad-gh@bmad-gh` 已启用。随后在项目主检出运行 `bmad-gh-story-init`：它连接 GitHub Issues store，并默认安装、启用 Autopilot workflow、脚本与策略（`enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、外部反馈关闭）。保留既有策略与自定义文件；显式 opt-out 使用 `enabled = false` 或安装器 `--disabled`。完整安装参数、权限/密钥与排障见 [快速开始与安装](docs/guides/getting-started.md)。

### 首个验证命令

在本仓库完成 `npm ci` 后，首个验证命令为 `npm test`。更多检查与隔离宿主门禁见 [测试与验证指南](docs/development/testing.md)。

## 工作流程

统一流程采用 issue-first：正式工单先在 `issueRepo` 拥有 live GitHub Issue，再经分诊、提案与 `admit/materialize` 建立本地规划工作副本。Story Build 与默认启用的 BMAD Autopilot 共享同一套 issue、依赖、TEA 与 PR guardrails；Autopilot 默认自动接纳显式类型 Issue 并消费就绪工单，但 `auto_merge = false` 会把最终合入留给人工。需要显式 opt-out 时，在 `_bmad/custom/gh-intake.toml` 设置 `enabled = false` 或将模式设为 `off`。

### 1. 创建 Issue

Sofia（`bmad-agent-po`）或维护者在 `issueRepo` 创建 milestone、epic 容器与 story/spike/bug Issue，并写入类型、状态、依赖、assignee 和协作关系。所有正式工单都必须先有 live Issue；纯本地草稿不进入正式交付队列。

### 2. 分诊、提案与接纳

带显式类型标签的 Issue 走快速路径；缺少类型时，隔离模型分析生成经 schema、allowlist、来源与哈希校验的 proposal，由维护者通过 `/bmad admit` 决策；模型失败保持未接纳，不回退关键词规则。接纳统一经过 `admit/materialize`：复验 live Issue 与来源哈希，在锁内写入本地工单及 `tracker_id`/`remote`/来源元数据，并镜像父子、blocked-by 与标签。

### 3. 本地工单与构建

接纳后的本地工单是规划内容的工作副本。Story Build 领取 Issue、创建独立的 `story/<ticket_key>` worktree，执行固定 TEA 4.10.3 测试设计、自动化/TDD、review 与 trace 门禁，再调用 `bmad-build` 实现和本地提交。默认启用的 Autopilot 在策略窗口、并发、租约与路径 guardrails 内执行同一消费流程；consume 模型密钥只进入 consume job，triage 与外部反馈密钥分别只进入各自隔离的分析 job，plan、writeback、接纳与 artifact 不接收模型密钥。

### 4. PR、CI 与审核

Story Build 或 Autopilot 推送分支并打开带 `Closes #N`（跨仓为仓库限定关闭引用）的 PR，把 Issue 状态推进到 `review`。Story PR Check 提供有界的 CI 状态摘要，Story Review 可按需追加一轮独立评审；Autopilot 在可信 PR 上观察 CI 与失败摘要，并由评论事件 reducer 派生暂停、失败与重试。控制面只使用公开类型/状态/gate 标签与可信评论命令，不再创建内部状态标签。

### 5. 合并与状态同步

默认 `auto_merge = false`，PR 经人工审查与 CI 绿灯后合并；Story Sync 或 Story Sync CI 随后把 `done` 与 assignee 镜像回本地工单，并清理对应 worktree/分支。显式开启 `auto_merge = true` 时，Autopilot 在满足可信所有权、目标默认分支、CI、冲突、路径 guardrails 与 head commit 重验后自动合并，并在同一 plan 关闭关联 Issue、回写 `done`。没有已合并 PR 的人工关闭会停下等待明确批准。

完整布局、标签与状态生命周期见 [本地工单树与 GitHub Issues](docs/guides/ticket-tree.md)；默认策略、迁移、人工 gate、opt-out 与安全边界见 [BMAD Autopilot 参考](docs/reference/autopilot.md)。

## 调用方式

Codex CLI 和 OpenCode v2 会把已安装的 skill 暴露为可按名称调用的能力。在对话里直接写出 skill 名称和目标即可，例如：

```text
请用 bmad-gh-story-init 连接 GitHub Issues 并启用默认 Autopilot。
```

```text
请用 bmad-gh-story-build 构建工单 1.2。
```

```text
请用 bmad-gh-story-sync 把已合并的 GitHub 工单状态同步回工单树。
```

也可以在宿主提供的 skill 选择器或 mention 界面中选择同名条目。通过 `bmad` agent 调用时，可以用自然语言描述目标，它会路由到对应 skill；`bmad-gh-story-context` 是内部解析 skill，由其他 skill 调用。

## 13 个 skill 一览

| Skill | 运行位置 | 作用 |
|---|---|---|
| `bmad-gh-story-init` | 主检出、`main` | 连接 Sofia 的 GitHub Issues store、接管旧 issue map、校验 issue-first 映射，并默认安装启用统一 Intake/Autopilot。 |
| `bmad-gh-story-build` | 主检出或 `story/<ticket_key>` worktree | 选择并领取 Issue，准备 worktree，执行固定 TEA 门禁与 `bmad-build`，最后打开关闭 Issue 的 PR。 |
| `bmad-gh-story-open-pr` | `story/<ticket_key>` worktree | 推送分支、创建或更新 PR、写入关闭引用与共享标签，并推进 Issue 状态。 |
| `bmad-gh-story-review` | `story/<ticket_key>` worktree | 在已有 PR 上追加 `bmad-code-review`，修复后提交并推送。 |
| `bmad-gh-story-pr-check` | `story/<ticket_key>` worktree | 只读查询当前 PR 的 CI 五态与安全失败摘要。 |
| `bmad-gh-story-sync-content` | 主检出 | 用 `tickets.py body` 单向同步本地 title/body，支持 dry-run、check 与远端冲突检测。 |
| `bmad-gh-story-sync` | 主检出、`main` | 把 GitHub 生命周期镜像回工单树，报告完成态 epic，并清理已合并 PR 的 worktree/分支。 |
| `bmad-gh-github-ops` | 任意 GitHub 上下文 | 共享 GitHub/CI 模块与 5 个原子 JSON 动作，严格校验 repo 与 PR head。 |
| `bmad-gh-story-setup-ci` | 主检出、`main` | 安装 issue completed 触发的 Story Sync CI workflow 与脚本副本。 |
| `bmad-gh-story-context` | 任意工单分支上下文 | 内部解析 BMAD 路径、worktree 根目录、Sofia store 与分支所属工单。 |
| `bmad-gh-feedback-intake` | 主检出、`main` | 外部反馈 Issue Forms、可信来源、`feedback:*` 状态、隔离模型 proposal 与显式接纳核心。 |
| `bmad-gh-autopilot` | 主检出、`main` | 统一 issue-first Intake 与运行引擎：策略校验、计划、租约、事件归约、隔离模型分析、受控消费与 PR 生命周期。 |
| `bmad-gh-story-setup-autopilot` | 主检出、`main` | 默认安装器的检查、刷新、修复与显式关闭入口，处理 drift、覆盖确认、权限与密钥说明。 |

工作树分支统一使用 `story/<ticket_key>`。模块记录 `skills/bmod-bmad-gh/` 不属于这 13 个成员 skill，只提供 BMAD v7 模块清单、帮助路由与配置问题。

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
