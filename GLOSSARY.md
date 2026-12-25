# 术语表

本表解释 `bmad-gh` 与 BMAD v7 工单流程中反复出现的术语，术语本身保持英文标识，说明使用简体中文。

| 术语 | 含义 |
|---|---|
| BMAD | 本仓库支持的需求、规划、拆分、开发、评审和回顾方法框架；本仓库仅支持 BMAD v7。 |
| Sofia | BMAD Method 的产品负责人 agent（`bmad-agent-po`），负责把输入拆成 program、initiative、epic、story、spike 或 bug，并维护工单树与 store 发布。 |
| Initiative | 一组相关 epic 和工单的顶层交付范围，通常位于 `_bmad-output/initiative-*/`；在 GitHub Issues store 中映射为 milestone。 |
| Epic | 一组相关 story 的容器，在 GitHub 上表示为带 `epic` 标签的父 issue；可以是 initiative 的子项或独立容器。 |
| Story | 可独立交付的工单单元，对应 story 类型标签；通常由 `bmad-gh-story-build` 在独立 worktree 中实现。 |
| Spike | 用于降低技术不确定性的调研工单，对应 `spike` 标签。 |
| Bug | 已记录缺陷的工单，对应 `bug` 标签；修复前应尽量复现。 |
| ticket tree | BMAD v7 用目录、Markdown 工单、容器文档与 `tickets.toml` 组成的树状工单存储。 |
| tickets.toml | 容器内的 BMAD v7 索引，保存 initiative、epic 或 entry 的结构、顺序、依赖与工单元数据。 |
| tracker_id | 工单在外部 tracker 中的标识；GitHub Issues store 使用 issue 编号。 |
| remote | 工单在外部 tracker 中的远程地址；GitHub Issues store 下通常是 issue 的网页 URL。 |
| worktree_root | `modules.bmad-gh.worktree_root`，Story Build 创建独立 git worktree 的根目录；本仓库默认 `{project-root}/../bmad-gh-worktrees`。 |
| GitHub Issues store | Sofia 的外置 tracker 模式，以 GitHub Issues、标签、sub-issues、blocked-by 与 milestone 表示工单树；配置位于 `_bmad/custom/ticketing-store-config.toml`。 |
| `backlog` | 状态标签，表示工单已发布但尚未领取。 |
| `in-progress` | 状态标签，表示工单已被 agent 领取并开始构建；同时使用 GitHub assignee 协调占用。 |
| `review` | 状态标签，表示 PR 已打开并等待评审或合并。 |
| `epic` | 类型标签，表示父 issue 是 epic。 |
| `story` | 类型标签，表示 story 类型工单。 |
| `spike` | 类型标签，表示调研工单。 |
| `bug` | 类型标签，表示缺陷工单。 |
| Story Sync | `bmad-gh-story-sync` 及其脚本/CI，把 GitHub issue 状态、标签与 assignee 镜像回工单树；在本地运行时还会清理已合并 PR 的 worktree，CI 只回写工单并推送提交。 |
| Story Build | `bmad-gh-story-build`，选择就绪工单、领取 issue、创建 worktree、调用 `bmad-build`，并在最后自动调用 Story Open PR 创建关闭 issue 的 PR。 |
| Story Open PR | `bmad-gh-story-open-pr`，推送工单分支、创建或更新 PR、写入 `Closes #N` 并应用共享标签；通常由 Story Build 自动调用，也可手工执行。 |
| Story Review | `bmad-gh-story-review`，在现有 PR 上追加 `bmad-code-review`、修复确认问题并推送。 |
| Story Setup CI | `bmad-gh-story-setup-ci`，安装或刷新 `.github/workflows/bmad-story-sync.yml` 与 `.github/scripts/bmad-story-sync.mjs`。 |
| Story Context | `bmad-gh-story-context`，内部解析项目根、worktree、工单树、store 配置和分支所属工单的共享 skill。 |
| OpenCode v2 | 本仓库支持的 OpenCode 宿主版本；通过 `.opencode/plugins/bmad-gh.js` 的 `setup(ctx)` 与 `ctx.skill.transform` 注册 skills。 |
| Codex plugin | 由 `.codex-plugin/plugin.json` 与 `.agents/plugins/marketplace.json` 声明的 Codex 插件入口，直接从 `skills/` 发现 skill。 |
| bmod | BMAD v7 模块记录格式；本仓库使用 `skills/bmod-bmad-gh/bmod.toml` 声明 `bmad-gh` 模块、成员 skill、依赖和配置问题。 |
