# 快速开始与安装

本指南是 `bmad-gh` 安装、首次验证与故障排查的单一入口。项目总览见 [README](../../README.md)，GitHub 布局与工单流程见 [本地工单树与 GitHub Issues](ticket-tree.md)，完整策略与配置见 [BMAD Autopilot 参考](../reference/autopilot.md) 与 [配置参考](../reference/configuration.md)。

> **支持边界：仅支持 BMAD v7。** 需要 BMAD v7.2.1+、Method 模块和 v7 工单树；不支持 BMAD v6。OpenCode 仅支持 v2。

## 前置条件

- 一个带有 `origin` 远程仓库的 Git 项目；也可以把 Issues 放在单独仓库中并在 Sofia 的 store 配置里指定。
- [`gh` CLI](https://cli.github.com/) **2.94+**，并已运行 `gh auth login`。发布子 issue、设置 blocked-by 关系和查询 PR 依赖这个版本提供的 GitHub CLI 能力。
- [Node.js](https://nodejs.org/) v22+，用于运行 OpenCode v2 插件和状态同步脚本。
- [`uv`](https://docs.astral.sh/uv/)：BMAD 通过 `uv run` 调用 `resolve_config.py` 和 `tickets.py`。
- **BMAD v7.2.1+**，包含 Method 模块与 v7 工单树。bmad-gh **仅支持 BMAD v7，不支持 BMAD v6**。
- **TEA 4.10.3**（`bmad-tea@bmad`）及 `_bmad/config.toml` 中的 `[modules.tea].test_artifacts`。TEA 是 bmad-gh 的固定测试门禁，不按可选建议处理；未安装/未配置时 Story Build/Review 与 Autopilot consume 会 fail-closed。
- Codex CLI 或 OpenCode v2，按实际使用的宿主二选一。
- 默认集成的 BMAD Autopilot 需要 Codex CLI 与对应模型 profile 的 API 密钥（例如 consume 的 `DEEPSEEK_API_KEY` 或 `OPENAI_API_KEY`）；启用 triage/外部反馈时另需对应隔离分析密钥，其中只有官方 DeepSeek triage profile 在未配置独立 `TRIAGE_API_KEY` 时可在隔离 `triage-analyze` job 内回退已有 `DEEPSEEK_API_KEY`。模型密钥只注入对应隔离分析或 consume job。

## 安装方式

同一宿主只需要选择一种安装方式。Codex/OpenCode 插件和 BMAD 模块都会注册相同的 skill，同时安装会得到重复条目。

### Codex CLI

先添加仓库 marketplace，再安装根插件：

```bash
codex plugin marketplace add wqwz111/bmad-gh
codex plugin add bmad-gh@bmad-gh
```

运行 `codex plugin list` 应能看到已启用的 `bmad-gh@bmad-gh`。Codex 从 `.codex-plugin/plugin.json` 读取清单，并发现 `skills/` 下的 skill。

Codex 使用 TEA 4.10.3 时，按官方 marketplace 安装固定测试门禁并在项目内完成配置：

```bash
codex plugin marketplace add bmad-code-org/bmad-plugins \
  --ref 5017d550e88fd046e4401d56c9d8aaa18967eec3 # TEA 4.10.3
codex plugin add bmad-tea@bmad --json
```

随后在项目内让 `bmad` agent 执行 `bmad setup tea`，确认 `_bmad/config.toml` 的 `[modules.tea].test_artifacts` 已配置（默认位于 `_bmad-output/test-artifacts`）且 `bmod-tea/bmod.toml` 的版本为 `4.10.3`。Autopilot workflow 会在 runner 上固定安装 `bmad-tea@bmad` 4.10.3，但不会替消费仓库生成该配置。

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

随后让 `bmad` agent 执行 `bmad setup bmad-gh`。设置过程会检查 Method 模块并询问 Story Build 使用的工作树根目录。`--skill '*'` 不能省略，因为模块记录 `bmod-bmad-gh` 必须与 13 个成员 skill 一起安装，BMAD 才能识别模块、帮助路由和配置项。
安装后可用 `bmad-gh-story-sync-content` 在本地 refine 后安全同步 Issue 正文、用 `bmad-gh-story-pr-check` 查看手动 Story PR 检查，或直接调用 `bmad-gh-github-ops` 的原子 JSON CLI。

### 从本地检出安装

如果从 `bmad-gh` 检出切入一次性 BMAD v7 项目，`$OLDPWD` 指向该检出，可直接安装本地 `skills/`：

```bash
npx skills add "$OLDPWD/skills" --skill '*'
```

在其他目录试用时，把 `$OLDPWD/skills` 换成实际检出路径，随后同样执行 `bmad setup bmad-gh`。Codex CLI 的本地隔离 smoke 见[隔离 `CODEX_HOME` 的 Codex 插件 smoke](../development/testing.md#隔离-codex_home-的-codex-插件-smoke)；OpenCode v2 可在仓库根目录运行 `npm run test:opencode-v2`，完整说明见 [OpenCode v2 隔离宿主回归门禁](../development/testing.md#opencode-v2-隔离宿主回归门禁)。

### 默认集成：BMAD Autopilot

Autopilot 是 bmad-gh 的默认组成部分。确认当前仓库已提交 `_bmad/`、`_bmad/scripts/resolve_config.py`、`_bmad/method/scripts/tickets.py` 与 `_bmad/custom/ticketing-store-config.toml` 后，`bmad-gh-story-init` 会在主检出自动调用幂等安装器，安装并启用统一 Intake workflow、脚本与 v2 策略；无需额外安装步骤。

安装结果包括（consume job 固定安装 TEA 4.10.3）：

- `.github/workflows/bmad-gh-autopilot.yml`
- `.github/scripts/bmad-gh-autopilot.mjs`、`intake-core.mjs`、`intake-reducer.mjs`、`intake-migrate.mjs`、`triage-pipeline.mjs`、`github-core.mjs` 与 `feedback-*.mjs`（全部与 `skills/` 规范源逐字节一致）
- `_bmad/custom/gh-intake.toml`（v2；旧 `gh-autopilot.toml` 仍可兼容加载）

生成的模板默认 `enabled = true`、`intake.mode = "auto"`、`consume.mode = "auto"`、`auto_merge = false`、`require_ci_green = true` 与 `[intake.external_feedback].enabled = false`。新仓库会按策略接纳显式类型 Issue、消费就绪工单并完成 PR/CI，然后停在人工合并前；受控自动合并、外部反馈与 `triage.mode = "auto"` 仍须显式开启。路径 guardrails、最小 job 权限、模型密钥隔离、TEA 4.10.3 与 `needs-human`/`hitl` 人工 gate 保持不变。所有正式工单必须先有 live GitHub Issue，经统一 `admit/materialize` 建立本地规划工作副本；显式 `[intake.type_labels]` 是快速路径，缺类型走统一模型 proposal（`[intake.triage]`），模型失败保持未接纳且不回退关键词规则。

已有仓库升级时，Story Init 只补齐缺失的 workflow/脚本；已有策略文件（包括 `gh-autopilot.toml`）保持原样，不静默覆盖或迁移。已有 workflow/脚本与规范源不同时会报告 `conflicts` 并保留原文件；明确要求刷新时，再通过 `bmad-gh-story-setup-autopilot` 运行带 `--force` 的安装器。显式关闭使用 `enabled = false`（或把 intake/consume 设为 `off`），也可运行安装器 `--disabled`；后续 Story Init 会保持关闭，直到维护者显式 `--enable`。本仓库 dogfood 策略由维护者显式保留 `auto_merge = true`，该高权限不会由模板扩散。

安装后运行 `node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml`，再按需执行 `audit --strict` 与 `plan --dry-run`。维护者在 Actions secrets 中按 job 配置 `DEEPSEEK_API_KEY`、`TRIAGE_API_KEY`、`EXTERNAL_FEEDBACK_API_KEY` 或策略指定密钥及可选 `AUTOPILOT_GITHUB_TOKEN`；`triage-analyze` 优先读取独立 `TRIAGE_API_KEY`，仅当所选 triage profile 为官方 DeepSeek 端点且缺失独立 secret 时才在该隔离 job 内回退已有 `DEEPSEEK_API_KEY`，策略仍使用专用环境名 `TRIAGE_API_KEY`，外部反馈密钥保持独立。workflow 顶层 `permissions: {}`；`plan` 与 `consume` 声明 `contents: write`/`issues: write`/`pull-requests: write`，triage/feedback 分析 job 无 GitHub token 且无 checkout，写回 job 仅做最小 Issue 写入。`auto_merge` 只在 [BMAD Intake 与 Autopilot 参考](../reference/autopilot.md) 规定的 CI、所有权、目标默认分支、分支匹配、draft、冲突、路径 guardrails 与 head commit 校验全部满足时执行，`gh pr merge` 使用 `--match-head-commit`；每次 consume 的 implement/review 分别使用 `implement_timeout_minutes`/`review_timeout_minutes` 并受 lease 剩余时间约束，失败现场可保存到 `autopilot-recovery/` 分支。引擎不创建或写入任何 `autopilot:*` 标签；旧标签只保留迁移双读与显式转换。

当 issue 位于独立仓库时，在 `_bmad/custom/ticketing-store-config.toml` 的 `[tickets] repo` 配置 `owner/repo` 或 `host/owner/repo`；Autopilot、Story Sync 与外部反馈复用同一配置，策略不重复配置仓库，plan/consume 与反馈报告会记录解析后的 `issue_repo`、`code_repo`、`same_repo` 与来源 `source_repo`。代码仓库 Actions 需配置仅授予 issue 仓库 issue/metadata 访问的 secret `TICKET_ISSUE_TOKEN`，用于 Story Sync、Autopilot 以及外部反馈 `feedback-collect`/`feedback-writeback` 的 issue 调用；跨仓 Actions 缺少该 secret 时在首次 issue 仓库操作前 fail-closed，`AUTOPILOT_GITHUB_TOKEN` 仍只用于代码 push/PR。GitHub Enterprise Server 上按 scope 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`。需要通过即时事件触发时，将 `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 原样复制到 issue 仓库 `.github/workflows/`，在该仓库配置 `TICKET_BRIDGE_TOKEN`（代码仓库 `contents: write`）与变量 `TICKET_BRIDGE_TARGET_REPO`（`[host/]owner/repo`）；不安装桥接时可使用 `schedule` 或 `workflow_dispatch`。跨仓高影响 `/bmad` 命令与自动合并在 `codeRepo` 还要求执行者具备 `write`、`maintain` 或 `admin`，权限无法验证时 fail-closed。

外部反馈入口默认 `[intake.external_feedback].enabled = false` 且默认人工接纳。迁移时先升级并验证未接纳隔离，再把 `skills/bmad-gh-feedback-intake/assets/issue-templates/*.yml` 安装到 `.github/ISSUE_TEMPLATE/` 并创建 `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` 状态标签，最后在 `[intake.external_feedback.analysis]` 配置独立 profile 与密钥后显式启用。未接纳外部反馈不会创建或消费工单；模型只产出经 schema/allowlist/来源/哈希校验的 proposal，模型失败不回退关键词规则。`feedback-collect` 只读，`feedback-analyze` 权限 `{}` 且无 checkout/GitHub 凭据，`feedback-writeback` 不持有模型密钥并重读 Issue 校验。维护者通过 `/bmad accept-feedback <story|spike|bug>` 接纳，默认仅 owner/member；接纳复用统一 admit/materialize 并移除 `feedback:*`。跨仓 `source_repo`/`source_ref`/`remote` 必须匹配 `issueRepo`，原始 Issue 保留为来源记录。

完整策略字段、运行模式、命令权限与安全边界见 [BMAD Autopilot 参考](../reference/autopilot.md)；受控无人值守的自动执行前提与人工闸门见 [自主执行与人工闸门参考](../../skills/bmad-gh-autopilot/references/autonomy-model.md)。

## 首个验证命令

在克隆的 `bmad-gh` 仓库中首次验证：

```bash
npm ci
npm test
```

`npm test` 是仓库的首个验证命令，会运行全部 Vitest 测试；完整检查顺序见 [测试与验证指南](../development/testing.md)。安装 Codex 插件后，另行运行 `codex plugin list` 确认 `bmad-gh@bmad-gh` 已启用。

## 故障排查与边界

- **OpenCode 仅支持 v2。** `package.json` 和 `package-lock.json` 都要求 `engines.opencode >=2.0.0`。请使用 `opencode plugin add` 安装并重启；低于 v2 的 OpenCode 不在支持范围内。
- **BMAD 仅支持 v7。** 需要 BMAD v7.2.1+、Method 模块和 v7 工单树；不支持 BMAD v6。缺少 `_bmad/method/scripts/tickets.py` 或 `resolve_config.py` 失败时，skill 会直接停止并提示升级。
- **`gh` 版本或登录异常。** 确认 `gh --version` 不低于 2.94，并执行 `gh auth login`。Story Sync CI 需要 `contents: write`、`issues: write` 与 `pull-requests: read`；Intake/Autopilot workflow 顶层权限为 `{}`，由 `plan`/`consume` 按 job 声明 `contents: write`、`issues: write` 与 `pull-requests: write`，分析与写回 job 使用最小权限。
- **缺少 `uv` 或配置无法解析。** 安装 `uv` 后重试；自定义 `worktree_root` 应写入 `_bmad/custom/` 配置层，不要直接编辑 setup 管理的 `_bmad/config.toml`。
- **store 不是 `github`。** 先运行 `bmad-gh-story-init`，让 Sofia 配置 GitHub Issues store；同步脚本遇到其他 store 会停止。
- **Issues 位于其他仓库。** 在代码仓库安装同一 Story Sync workflow、`bmad-story-sync.mjs` 与 `github-core.mjs`，并配置只访问 `issueRepo` 的 Actions secret `TICKET_ISSUE_TOKEN`（`issues: write`、`metadata: read`）；外部 issue 场景不会回退到代码仓库 `GITHUB_TOKEN`。合并后可运行 `workflow_dispatch`（单 issue 或全量）、等待跨仓每小时 `schedule` 或手工运行 `bmad-gh-story-sync`。需要即时事件时，把 `skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml` 原样复制到 issue 仓库 `.github/workflows/`，在该仓库配置 `TICKET_BRIDGE_TOKEN`（代码仓库 `contents: write`）与变量 `TICKET_BRIDGE_TARGET_REPO`（`[host/]owner/repo`）；事件桥 `permissions: {}`、不 checkout 代码、不写 issue，只发送最小 completed 关闭事件。
- **CI 没有回写工单。** 确认 `_bmad/`、`_bmad/custom/ticketing-store-config.toml`、workflow、`bmad-story-sync.mjs` 与共享 `github-core.mjs` 已提交，且状态标签名称与配置一致。
- **worktree 没有自动清理。** 只有 PR 状态为 `MERGED` 且工作区干净时才会删除；对未合并、已关闭、缺失 PR 或含未提交改动的目录都会保留并报告。
- **Autopilot 没有运行。** 检查 `_bmad/custom/gh-intake.toml` 是否被设为 `enabled = false` 或模式 `off`，确认模型密钥、TEA、时间窗、`needs-human` 标签、租约与依赖状态；已有 workflow/脚本与规范源不一致时安装器会报告 `conflicts` 并保留原文件，需由维护者确认后通过 `bmad-gh-story-setup-autopilot` 运行 `--force` 刷新。
- **重复出现 skill。** 同一宿主只保留 Codex/OpenCode 插件或 BMAD 模块中的一种安装方式。
