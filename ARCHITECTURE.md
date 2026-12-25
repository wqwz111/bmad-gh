# 仓库架构

本仓库用一个规范 skill 目录同时服务 Codex、OpenCode v2 和 BMAD v7，并把 GitHub 工单生命周期接到 BMAD v7 工单树上。

## 单一事实源：`skills/`

- `skills/bmod-bmad-gh/` 是 BMAD v7 模块记录目录，包含 `bmod.toml`、占位 `SKILL.md` 与 `help/routing.toml`；它声明模块版本、来源、成员 skill、依赖和 `modules.bmad-gh.worktree_root` 配置问题。
- 7 个成员 skill 分别是 `bmad-gh-story-init`、`bmad-gh-story-build`、`bmad-gh-story-open-pr`、`bmad-gh-story-review`、`bmad-gh-story-sync`、`bmad-gh-story-setup-ci` 与 `bmad-gh-story-context`。
- 每个成员 skill 目录自包含 `SKILL.md` 和 `bmod.toml`；跨 skill 共用逻辑通过调用 `bmad-gh-story-context` 实现，不复制文件。
- `skills/bmad-gh-story-sync/assets/bmad-story-sync.yml` 与 `scripts/sync-github-status.mjs` 是 Story Sync CI 与脚本的规范来源；`.github/` 下的安装文件是它们的逐字节副本。

## 宿主适配层

### Codex

- `.codex-plugin/plugin.json` 声明插件名、版本、描述、接口元数据和 `skills: "./skills/"`。
- `.agents/plugins/marketplace.json` 提供本地 marketplace 目录，使 `codex plugin marketplace add` 与 `codex plugin add bmad-gh@bmad-gh` 能发现同一插件。
- Codex 从清单直接发现 `skills/`，不复制 skill 内容。

### OpenCode v2

- `.opencode/plugins/bmad-gh.js` 导出 `{ id, setup(ctx) }`；`setup` 遍历 `skills/`，解析每个 `SKILL.md` 的 YAML frontmatter，并通过 `ctx.skill.transform` 注册 `{ id, name, description, path, content }`。
- `index.js` 直接导出同一个 OpenCode 插件对象，供目录式入口使用；`package.json` 的 `main` 与 `exports` 指向 `.opencode/plugins/bmad-gh.js`，`engines.opencode` 要求 `>=2.0.0`。
- frontmatter 解析器支持单引号转义、双引号转义、块标量和 BOM；单个 skill 注册失败时记录错误并继续注册其他 skill。

### BMAD v7 模块

- `skills/bmod-bmad-gh/bmod.toml` 声明 `bmad-gh` 模块、版本、更新源、依赖的 Method skill、成员 skill 和 `worktree_root` 配置问题。
- `bmad` 的官方 `setup.py` 根据安装根发现三个模块：`core-tools`、`method` 和 `bmad-gh`，并把答案写入 setup 管理的 `_bmad/config.toml`。
- 运行时脚本由 setup 安装到 `_bmad/scripts/`；BMAD Method 的工单脚本位于 `_bmad/method/scripts/`。

## BMAD 配置与工单输出

### `_bmad/`

- `_bmad/config.toml`：setup 管理的团队配置，当前包含 `core.output_folder`、`modules.method.repo_topology` 和 `modules.bmad-gh.worktree_root`。
- `_bmad/scripts/`、`_bmad/method/scripts/`：BMAD v7 解析、配置、渲染和工单 CLI 脚本。
- `_bmad/custom/ticketing-store-config.toml`：团队共享的 Sofia store 配置，当前为 GitHub Issues store，`repo = ""` 使用当前仓库。
- `_bmad/custom/rules.toml`：跨 skill 的团队规则，只给支持 `persistent_facts` 的 agent/workflow surface 注入简体中文产物规则。
- `_bmad/custom/config.user.toml`、`_bmad/custom/*.user.toml`、`_bmad/custom/bmad-state.user.toml`：个人配置和状态，不提交。
- `_bmad/render/`：按宿主和 skill 渲染出的临时 workflow，不提交。

### `_bmad-output/`

- `_bmad-output/initiative-*/`：可提交的 BMAD v7 工单树，包含 initiative 文档、epic/story 子目录和 `tickets.toml`。
- `_bmad-output/` 下的 spec、plan、result、评审记录和其他临时草稿默认本地忽略；除非仓库规则另行指定，不应提交。
- `core.active_initiative` 记录当前 initiative 名称；`worktree_root` 决定 Story Build 的 worktree 放置位置，本仓库默认在仓库同级的 `bmad-gh-worktrees`。

## 测试架构

- `tests/packaging.test.mjs` 验证 Codex/OpenCode/npm 打包契约、manifest 版本一致性、frontmatter 解析、宿主边界、禁用标记、上游引用隔离与仓库文档。
- `tests/bmad-gh/skills.test.mjs` 验证 BMAD v7 skill 布局、模块记录、唯一性、路由、workflow 固定 SHA、Story Sync 安装副本以及版本一致性。
- `tests/bmad-gh/sync-github-status.test.mjs` 验证同步计划、状态/标签映射、worktree/分支匹配、v2 issue map 接管和真实 CLI 入口；CLI 测试通过临时假 `uv`/`gh` 在隔离 PATH 上运行，不依赖网络。

## GitHub Actions 分工

### `.github/workflows/ci.yml`

- 在 push 与 pull_request 上运行。
- 使用 Node.js 26 执行 `npm ci`、`npm run check` 与 `npm test`。
- 检出固定提交的 BMAD Method，运行 `validate_manifests.py` 与逐 skill `validate_skills.py --strict`。
- 所有 actions 固定到完整提交 SHA，并在行尾保留 tag 注释。

### `.github/workflows/bmad-story-sync.yml`

- 由 `bmad-gh-story-setup-ci` 安装，触发事件为 `issues` 的 `closed`，并通过 `if: github.event.issue.state_reason == 'completed'` 只处理 completed 关闭。
- 权限为 `contents: write`、`issues: write`、`pull-requests: read`。
- 运行 `.github/scripts/bmad-story-sync.mjs --issue "$ISSUE_NUMBER" --event-repo "$GITHUB_REPOSITORY"`，只暂存报告中的 `changed_files` 并提交推送；CI 运行在 GitHub runner 中，不清理开发机 worktree。
- 它和 `.github/workflows/ci.yml` 使用相同的 `astral-sh/setup-uv` 固定提交；与手工 Story Sync 共用同一脚本逻辑。

## 扩展新宿主

接入新宿主时遵循以下扩展点：

1. 以 `skills/` 为唯一事实源，为新宿主增加清单或适配器，不复制 skill 内容。
2. 适配器必须发现所有包含 `SKILL.md` 的 skill 目录，并复用一致的 frontmatter 解析规则。
3. 新宿主 manifest 的名称与版本必须和 `package.json`、`.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`skills/bmod-bmad-gh/bmod.toml` 保持一致。
4. 更新 `package.json` 的 `files`、入口导出和打包测试，确保新宿主所需文件随包发布，同时继续排除 `tests/`、`_bmad/`、`_bmad-output/` 与 `.github/` 中的开发文件。
5. 增加真实宿主加载 smoke 与静态契约测试，并在 `ARCHITECTURE.md`、`README.md` 和 `CONTRIBUTING.md` 记录安装与验证方式。
