# 贡献指南

本指南覆盖本地开发、分支与提交、BMAD 工单交付、版本发布和中文产物要求。代码与命令相关说明均对应本仓库当前结构。

## 本地开发环境

- Node.js v22+；CI 使用 Node.js 26。
- npm，用于 `npm ci`、`npm run check` 与 `npm test`。
- `uv`，用于 BMAD 脚本、配置解析和 validators。
- `gh` CLI 2.94+，并已执行 `gh auth login`。
- BMAD v7.2.1+ 与 Codex CLI 或 OpenCode v2，按实际宿主选用。

从主检出安装依赖并执行基础验证：

```bash
npm ci
npm run check
npm test
```

修改测试、BMAD validators 或宿主 smoke 时，按 [测试与验证指南](docs/development/testing.md) 执行完整验证。

## 分支与提交约定

- 从最新目标分支创建英文功能分支，例如 `feat/github-sync-guard`、`fix/worktree-cleanup`、`chore/bmad-governance` 或 `docs/chinese-guides`。
- 提交类型前缀使用英文 Conventional Commits：`feat:`、`fix:`、`docs:`、`test:`、`refactor:`、`chore:`、`ci:`。
- 分支名、tag、代码、命令、标识符、路径与标签名保持英文原名；仓库文档与 BMAD 产物正文默认使用简体中文。
- 一次提交聚焦一个任务，只暂存任务文件。禁止提交 `node_modules/`、`coverage/`、`_bmad/render/`、`_bmad/custom/*.user.toml`、`_bmad/custom/bmad-state.user.toml` 或 `_bmad-output/` 下的非 initiative 草稿。
- 默认只做本地提交；只有用户明确要求时才推送或创建 PR。

## BMAD 工单流程

本仓库把 `_bmad-output/initiative-*/` 作为可提交的工单树，并通过 Sofia 的 GitHub Issues store 交付：

1. **规划与拆分**：Sofia（`bmad-agent-po`）先创建 live GitHub Issue（epic 容器与 story/spike/bug），再通过统一 `admit/materialize` 在 `_bmad-output/initiative-*/` 建立本地规划工作副本并维护 `tickets.toml`、父子、blocked-by、前置依赖和验收内容。纯本地 scratch/planning 草稿不属于正式工单。
2. **校验与连接**：`bmad-gh-story-init` 校验每个正式工单都已有属于 `issueRepo` 的 live Issue 与完整 `tracker_id`/`remote`/准入来源；它只初始化 store、采纳旧 v2 issue map 并拒绝 local-only 或跨仓映射，不再从本地工单补建 Issue。
3. **领取与构建**：`bmad-gh-story-build` 先同步再选择指定或下一个就绪工单，领取 issue，创建或复用 `story/<ticket_key>` worktree，并调用 `bmad-build` 完成计划、实现、验证和本地提交。
4. **PR 与评审**：Story Build 在 Phase 8 自动调用 `bmad-gh-story-open-pr` 推送分支、创建或更新 PR、写入 `Closes #N` 并同步标签；该 skill 也可手工执行。需要 PR CI 状态与失败摘要时运行 `bmad-gh-story-pr-check`；需要额外代码评审时运行 `bmad-gh-story-review`；底层 issue/PR 原子动作统一通过 `bmad-gh-github-ops` 的 JSON CLI 执行。`bmad-gh-story-context` 是内部解析 skill，不直接面向用户。外部编排器可以在 Story Build 传入显式 `ownership`/`stop_after`，停止后读取结构化副作用、分支与 head。
5. **合并与同步**：人工审查并合并 PR 后，手工运行 `bmad-gh-story-sync`，或由 issue completed 关闭触发 Story Sync CI。状态同步永不改 Issue title/body；本地工单 refine 后用 `bmad-gh-story-sync-content` 做带 dry-run、check 与冲突检测的单向正文同步。Autopilot 自动合并受信任 PR 时，会在同一 `plan` 使用现有 `GITHUB_TOKEN` 显式关闭关联 issue 并把工单写为 `done`，不依赖仓库自动关闭 issue 设置或二次 workflow。手工 Story Sync 会把 GitHub 状态映射回工单并清理已合并 PR 的本地 worktree；CI 运行在 GitHub runner 中，只回写工单文件并推送提交，不清理开发机 worktree。没有已合并 PR 的人工关闭必须明确使用 `--accept-closed`。
6. **默认自动消费**：Story Init 默认调用 `bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs` 集成并启用 `.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`、`intake-core.mjs`、`intake-reducer.mjs`、`intake-migrate.mjs`、`triage-pipeline.mjs`、共享 `github-core.mjs`、`feedback-*.mjs` 与 `_bmad/custom/gh-intake.toml`。安装模板默认 `enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、`require_ci_green = true`、`[intake.external_feedback].enabled = false`，通过 `[intake.type_labels]` 显式映射 `story`/`spike`/`bug` 叶子与 `epic` 容器；缺类型 Issue 只走统一模型 proposal，模型失败保持未接纳且不回退关键词规则。已有策略、旧 `gh-autopilot.toml` 与自定义 workflow/脚本默认保留并报告差异；刷新通过 `bmad-gh-story-setup-autopilot` 明确运行 `--force`，显式 opt-out 使用 `enabled = false` 或安装器 `--disabled`，恢复使用 `--enable`。外部反馈启用前须审阅作者关联、限额与模板结构，把 `bmad-gh-feedback-intake/assets/issue-templates/*.yml` 复制到 `.github/ISSUE_TEMPLATE/` 并创建单一 `feedback:*` 状态族。本仓库 dogfood 策略由维护者显式保留 `auto_merge = true`，真实消费前须配置 `DEEPSEEK_API_KEY`；triage profile 继续使用专用策略环境名 `TRIAGE_API_KEY`，仅当所选 triage profile 为官方 DeepSeek 端点且未配置独立 `TRIAGE_API_KEY` secret 时，隔离 `triage-analyze` job 才可回退读取已有 `DEEPSEEK_API_KEY`，外部反馈密钥仍保持独立；并确认 dry-run 计划、阶段预算、路径 guardrails、失败现场恢复与自动合并安全条件。

接纳前以 live GitHub Issue 与经校验提案为准；接纳后本地 `_bmad-output/initiative-*/` 作为已接纳 BMAD 规划内容的工作副本，GitHub Issue 继续承担身份、公开控制面与生命周期入口。完整关系、同步方向与完成后归档到 `_bmad-output/.archive/` 的步骤见 [本地工单树与 GitHub Issues](docs/guides/ticket-tree.md)。

团队共享的 GitHub Issues store 位于 `_bmad/custom/ticketing-store-config.toml`：

```toml
[tickets]
store = "github"
repo = ""
```

`repo = ""` 时同步脚本不传 `-R`，由 `gh` 解析当前/默认仓库（通常为 `origin`）；若设置了 `GH_REPO` 或使用非 `origin` 默认仓库，请显式配置 `repo`。个人 `_bmad/custom/config.user.toml` 用于保存 `core.active_initiative = "initiative-bmad-gh"`，该文件不提交。Story Sync CI 的安装与刷新由 `bmad-gh-story-setup-ci` 负责，workflow、`bmad-story-sync.mjs` 与共享 `github-core.mjs` 安装文件必须与 `skills/` 中的来源逐字节一致。

统一 Intake 的一仓一策为 v2 `_bmad/custom/gh-intake.toml`，属于团队共享文件；旧 `_bmad/custom/gh-autopilot.toml` 仅保留兼容加载和迁移提示。`.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`、`.github/scripts/intake-{core,reducer,migrate}.mjs`、`.github/scripts/triage-pipeline.mjs`、`.github/scripts/github-core.mjs` 与 `.github/scripts/feedback-*.mjs` 必须与 `skills/` 内来源逐字节一致；本仓策略与 `skills/bmad-gh-autopilot/assets/gh-intake.toml` 保持相同非注释结构，只允许 `consume.auto_merge` 与说明注释不同（本仓由维护者显式保留 `true`，模板为 `false`）。自动合并仍须满足 CI 绿灯、同仓库/可信作者、非 draft、无冲突、目标默认分支、路径 guardrails，并在合并前重新确认 head commit 未变化且使用 `--match-head-commit`。两者通过 `[intake.type_labels]` 映射 `story`/`spike`/`bug` 与 `epic` 容器，`consume.scope_labels = []` 消费已映射工单；旧 `autopilot:*` 标签不再写入，仅由迁移工具双读转换并清理。阶段预算通过 `implement_timeout_minutes` 与 `review_timeout_minutes` 配置，均须严格小于 `lease_ttl_minutes`（本仓与模板为 `180`/`90`/`60`）。策略窗口遵循 2026-12-25 核实的 DeepSeek 北京时间峰谷规则。

- `.github/workflows/bmad-gh-autopilot.yml`
- `.github/scripts/bmad-gh-autopilot.mjs`
- `.github/scripts/intake-core.mjs`
- `.github/scripts/intake-reducer.mjs`
- `.github/scripts/intake-migrate.mjs`
- `.github/scripts/triage-pipeline.mjs`
- `.github/scripts/github-core.mjs`
- `.github/scripts/feedback-core.mjs`
- `.github/scripts/feedback-proposal.mjs`
- `.github/scripts/feedback-analysis.mjs`
- `.github/scripts/feedback-pipeline.mjs`
- `.github/scripts/feedback-acceptance.mjs`
- `_bmad/custom/gh-intake.toml`

Story Init 默认调用 `bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs` 完成安装；已有策略与自定义文件由安装器保留，覆盖确认、刷新、修复与显式关闭由 `bmad-gh-story-setup-autopilot` 负责。workflow 顶层 `permissions: {}`，由各 job 最小授权：plan 读/写 Issue、镜像工单并在自动合并路径写 PR，consume 同样具备 PR 写权限以执行实现交付，triage/feedback 分析 job 无 GitHub token、无 checkout，写回 job 仅写 Issue；模型密钥只注入对应分析/consume job，例如 `DEEPSEEK_API_KEY`、`TRIAGE_API_KEY`、`EXTERNAL_FEEDBACK_API_KEY`。`triage-analyze` 优先使用独立 `TRIAGE_API_KEY`，仅当所选 triage profile 为官方 DeepSeek 端点且独立 secret 缺失时，才在该 job 内回退已有 `DEEPSEEK_API_KEY`，并继续以 `TRIAGE_API_KEY` 环境名传入隔离分析器；外部反馈分析不参与该回退。不得写入策略、README 或测试夹具中的真实值。提交 Intake 变更前必须运行：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --policy _bmad/custom/gh-intake.toml --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --policy _bmad/custom/gh-intake.toml --now 2026-12-28T02:00:00Z
node .github/scripts/bmad-gh-autopilot.mjs audit --strict
npx vitest run tests/bmad-gh/autopilot-install.test.mjs tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs
```

## 版本号一致性与 0.x 语义化

当前版本是 `0.3.0`。仓库内五处版本声明文件必须保持同一版本：

- `.codex-plugin/plugin.json` 的 `version`
- `.agents/plugins/marketplace.json` 中 `plugins[0].version`
- `package.json` 的 `version`
- `package-lock.json` 的根 `version` 与 `packages[""].version`
- `skills/bmod-bmad-gh/bmod.toml` 的 `[bmod] version`

`tests/packaging.test.mjs` 与 `tests/bmad-gh/skills.test.mjs` 会检查这些值。

发布前使用只读检查器 `npm run release:check` 或 `node scripts/release-check.mjs --version <version>`（未指定 `--version` 时取 `package.json` 版本）。四项必跑命令的单项超时默认 `300000ms`，可用 `--timeout-ms <ms>`（兼容 `--timeout-ms=<ms>`）或 `RELEASE_CHECK_TIMEOUT_MS` 覆盖；CLI 优先于环境变量，非法值会以 `invalid_arguments` 非零退出。它一次核对上述五处版本声明（`package-lock.json` 含两处）、Git 工作树、目标 `v<version>` tag 与 `npm run check`、`npm test`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check` 四项必跑命令，向 stdout 输出单个 JSON 报告；顶层固定含布尔 `ok` 与 `blockers` 数组，版本不一致时 `checks.versions.mismatched_files` 与 `blockers` 列出全部不一致文件（`blockers[].code = "version_mismatch"`）。默认本地模式要求目标 tag 尚不存在，因此工作树不干净、目标 tag 已存在或任一必跑检查失败都会非零退出并一次列出全部阻断项（`dirty_worktree`、`tag_exists`、`required_check_failed`）。

tag 触发 CI 时，目标 tag 已由推送创建且检出工作树应当干净，因此 workflow 使用 `node scripts/release-check.mjs --verify-tag <v-semver> --timeout-ms 900000`：该模式从 tag 推导目标版本，要求该 tag 解析到当前 `HEAD` 提交，并继续校验五处版本声明、干净工作树与四项必跑命令；tag 与 package/声明版本不一致、tag 指向其他提交、tag 缺失或无法解析到提交时都会阻断。15 分钟单命令预算用于覆盖完整测试套件，避免 runner 上的正常耗时触发默认 5 分钟超时。检查器严格只读，不会修改版本、创建提交、push、创建 tag、调用 `gh` 或创建 GitHub Release；`ok: true` 只表示自动发布前校验通过。

仓库采用 `0.x` 语义化版本（SemVer）：版本形如 `0.MINOR.PATCH`；兼容的新能力提升 `MINOR`，兼容修复提升 `PATCH`，影响公开契约的变更提升 `MINOR` 并在 release note 中明确说明。公开 API 在 `0.x` 阶段仍可能调整，不得复用已发布版本号。

## 发布 tag 与自动 release 流程

只有维护者在明确安排发布时执行以下流程：

1. 同步更新五处版本声明文件（`package-lock.json` 含两处值），并同步 `skills/bmod-bmad-gh/bmod.toml` 中所需 BMAD skill 版本与文档记录的当前版本。
2. 在本地提交版本变更，例如 `chore(release): 0.3.0`，确认目标分支工作树干净；先运行 `npm ci` 验证干净安装，再在发布提交上运行 `npm run release:check -- --version 0.3.0`（或 `node scripts/release-check.mjs --version 0.3.0`）并运行 BMAD validators。低算力环境可追加 `--timeout-ms 900000`，或设置 `RELEASE_CHECK_TIMEOUT_MS=900000`。本地预检只读汇总五处版本声明、工作树、尚不存在的 `v0.3.0` tag 与四项必跑命令，向 stdout 输出单个 JSON；只有 `ok: true` 且 `blockers: []` 才可继续，任一阻断都会非零退出并一次列出全部 `blockers`（`version_mismatch`、`dirty_worktree`、`tag_exists`、`required_check_failed`）。
3. 由维护者显式推送发布提交并创建、推送带 `v` 前缀的 SemVer tag，例如 `v0.3.0`。`release:check` 不会执行 `git push`、创建 tag 或修改版本，也不会把 `ok: true` 当作发布授权。
4. 推送 `v*` tag 会触发 `.github/workflows/release.yml` 自动发布。workflow 只申请 `contents: write`，所有 action 固定完整提交 SHA；它安装锁定依赖后运行 `node scripts/release-check.mjs --verify-tag "$RELEASE_TAG" --timeout-ms 900000`，确认事件 tag 是合法 SemVer、指向当前发布提交、与五处版本声明一致，并重跑全部必跑检查。校验通过后，workflow 使用内置 `github.token` 查询远端 tag ref，确认运行期间 tag 仍指向本地已校验的同一对象；若 tag 被移动则中止。随后执行：

   ```bash
   gh release create "$RELEASE_TAG" --verify-tag --generate-notes
   ```

   校验失败时不会创建 GitHub Release。该流程不执行 `npm publish`（本包不在 npm registry 发布），不依赖额外 secret。维护者不需要手工重复创建同一 Release。
5. 在 release 发布后验证远程安装：Codex marketplace、OpenCode v2 git/npm 安装和 BMAD 模块更新源均能解析到同一版本。

本仓库的常规开发任务不得自行 bump 版本、创建 tag 或发布 release。

## 中文产物与文档更新

- 所有 BMAD 产物默认使用简体中文：GitHub issues/tickets、spec、plan、review 记录、result 文档、repo-native docs 与 README/docs 更新。
- 代码、命令、标识符、路径、分支名、标签名与提交类型前缀保持英文。
- 修改命令、配置键、工作流、目录边界、版本流程或测试入口时，同步更新 [AGENTS.md](AGENTS.md)、[快速开始与安装](docs/guides/getting-started.md)、[测试与验证指南](docs/development/testing.md)、[评审指南](docs/development/review.md)、[术语表](docs/glossary.md)、[仓库架构](docs/architecture.md)、[开发指南](docs/development/development.md)、[配置参考](docs/reference/configuration.md) 或 [本地工单树与 GitHub Issues](docs/guides/ticket-tree.md) 中受影响的文档。
- Autopilot 的策略字段、时间窗、模型 profile、`/bmad` 命令、PR 生命周期、安全边界或安装步骤变化时，同步更新 [快速开始与安装](docs/guides/getting-started.md)、[README.md](README.md)、[仓库架构](docs/architecture.md)、[测试与验证指南](docs/development/testing.md)、[评审指南](docs/development/review.md)、[术语表](docs/glossary.md) 与 [BMAD Autopilot 参考](docs/reference/autopilot.md)。
- 新增、移动或重命名仓库文档时，同步更新 [文档索引](docs/README.md) 与所有相对链接。
- 文档中的路径和命令必须可在本仓库验证；不得引入已废弃的宿主标记、原始上游引用或通用占位符。
