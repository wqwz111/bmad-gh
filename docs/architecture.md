# 仓库架构

本仓库用一个规范 skill 目录同时服务 Codex、OpenCode v2 和 BMAD v7，并把 GitHub 工单生命周期接到 BMAD v7 工单树上；可选的 BMAD Autopilot 在同一套 skill 入口中扩展自动消费、租约、模型 profile、时间窗与 PR guardrails。

## 单一事实源：`skills/`

- `skills/bmod-bmad-gh/` 是 BMAD v7 模块记录目录，包含 `bmod.toml`、占位 `SKILL.md` 与 `help/routing.toml`；它声明模块版本、来源、成员 skill、依赖和 `modules.bmad-gh.worktree_root` 配置问题。
- 13 个成员 skill 分别是 `bmad-gh-story-init`、`bmad-gh-story-build`、`bmad-gh-story-open-pr`、`bmad-gh-story-review`、`bmad-gh-story-pr-check`、`bmad-gh-story-sync-content`、`bmad-gh-story-sync`、`bmad-gh-story-setup-ci`、`bmad-gh-story-context`、`bmad-gh-github-ops`、`bmad-gh-feedback-intake`、`bmad-gh-autopilot` 与 `bmad-gh-story-setup-autopilot`。
- 每个成员 skill 目录包含 `SKILL.md` 和 `bmod.toml`；解析 BMAD 配置、store 与分支工单的共享步骤通过调用 `bmad-gh-story-context` 实现。`bmad-gh-story-context` 同时携带可分发场景规范与可选团队规则模板。
- `skills/bmad-gh-github-ops/scripts/github-core.mjs` 是仓库边界解析（`codeRepo`、`issueRepo`、`sameRepo`）、关闭引用、合并证明、PR 检查评估、失败摘要清洗与原子 GitHub CLI 的单一实现；C1/C2/C4、Story Sync 与 Autopilot 都复用它，不维护两套语义。`github-ops.mjs` 只开放 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks` 与 `comment` 五个低风险动作，分别在 `issueRepo` 处理 issue 数据、在 `codeRepo` 处理 PR/CI 数据。`skills/bmad-gh-story-context/scripts/resolve-repo.mjs` 将同一解析结果提供给手工 skill。
- `skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs` 基于 `tickets.py body` 做本地 title/body 到 Issue 的受控单向同步；`skills/bmad-gh-story-build/scripts/story-handoff.mjs` 提供显式 `ownership`/`stop_after` 结构化交接；任何状态同步都不进入正文修改路径。
- `skills/bmad-gh-story-sync/assets/bmad-story-sync.yml`、`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs`、`skills/bmad-gh-github-ops/scripts/github-core.mjs` 与 `skills/bmad-gh-autopilot/scripts/intake-core.mjs` 是 Story Sync CI 与脚本的规范来源；`.github/` 下的安装文件是它们的逐字节副本。`skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml` 是只部署到独立 issue 仓库的最小关闭事件 relay 模板，不在本仓库的 `.github/workflows/` 中运行。跨仓模式下，Story Sync 从 `issueRepo` 读取 issue 状态、标签与关闭事件，从 `codeRepo` 校验默认分支上的已合并 PR、同仓 head 和仓库限定关闭引用，只有合并证明成立才写回 `done`。
- `skills/bmad-gh-feedback-intake/` 提供四类外部反馈 Issue Forms（`assets/issue-templates/`）、共享 `scripts/feedback-core.mjs`、共享 `scripts/feedback-proposal.mjs` 与显式接纳核心 `scripts/feedback-acceptance.mjs`。`feedback-core.mjs` 负责策略规范化、表单结构识别、可信作者/权限判定、规范 `source_repo` 来源身份、不可信内容信封、限额、单一 `feedback:*` 状态族和 fail-closed 隔离；Autopilot 安装时把共享脚本逐字节复制到 `.github/scripts/`。`feedback-proposal.mjs` 提供模型提案共享契约：严格 allowlist/schema 校验、模型调用重试与 fail-closed、只读 issue/工单树引用校验、带版本 marker 的简体中文渲染、来源仓库绑定的来源哈希去重与幂等写回规划；模型是唯一语义引擎，不含关键词/规则分类、去重、摘要或规则回退，且只把提案作为建议。`feedback-acceptance.mjs` 只做授权与非语义硬边界复核，在物理 store 锁下把已校验提案两阶段材料化为独立 `backlog` 或现有 epic 子项，镜像 `parent`/`covers`/`after`/tracker/assignee 与 GitHub 父子、blocked-by、milestone、类型/风险/`hitl`/状态标签；接纳后外部编辑、关闭与重开保持本地工单不变并报告冲突，不调用模型或重新生成语义内容。
- `skills/bmad-gh-autopilot/` 包含 `SKILL.md`、`bmod.toml`、`scripts/autopilot.mjs`、`assets/bmad-gh-autopilot.yml`、`assets/gh-autopilot.toml` 与 `references/autonomy-model.md`；策略校验、按 IANA 本地日期求值的 weekday/date/`24:00` 全天调度、队列、租约、命令、生命周期、PR guardrails 与 Codex consume 由引擎实现。运行脚本从共享 `github-core.mjs` 复用 PR 检查评估与失败摘要，安装时同时复制同字节的 `.github/scripts/github-core.mjs`。自主执行参考只说明现有引擎的自主执行前提与人工闸门，不改变可执行行为。安装 skill `bmad-gh-story-setup-autopilot` 只负责调用安装流程。
- `skills/bmad-gh-autopilot/scripts/intake-core.mjs` 是 issue-first Intake 领域模型的 JS 共享源，定义仓库限定 Issue 身份、来源与接纳证据、生命周期状态、scratch 草稿边界、入口盘点与 `Ticket => live GitHub Issue` 不变量；`_bmad/method/scripts/tickets.py` 在 Python 侧镜像身份解析、scratch 边界与 readiness 过滤，并由跨语言 parity 测试保证语义一致；`.github/scripts/intake-core.mjs` 是逐字节安装副本。Story Sync 与 `github-ops.mjs` 直接复用 JS 共享源，`tickets.py` 的 ready 路径复用 Python 镜像，共同对正式工单缺少 live Issue 身份 fail-closed，并把纯本地 scratch/planning 草稿排除在正式缺口之外。Story 10.1 落地仓库限定身份校验、admission metadata 与 strict 哈希审计，`--adopt-v2` 写入 `legacy_backfill` provenance；统一 admit/materialize 事务、全量历史 backfill 与防静默漂移的完整机制不在本 story 范围。

## 宿主适配层

### Codex

- `.codex-plugin/plugin.json` 声明插件名、版本、描述、接口元数据和 `skills: "./skills/"`。
- `.agents/plugins/marketplace.json` 提供本地 marketplace 目录，使 `codex plugin marketplace add` 与 `codex plugin add bmad-gh@bmad-gh` 能发现同一插件。
- Codex 从清单直接发现 `skills/`，不复制 skill 内容。

### OpenCode v2

- `.opencode/plugins/bmad-gh.js` 导出 `{ id, setup(ctx) }`；`setup` 通过共享的 `host-adapter-contract.mjs` 动态枚举 `skills/*/SKILL.md`、解析 YAML frontmatter，并通过 `ctx.skill.transform` 注册 `{ id, name, description, path, content }`（`path` 为绝对路径）。单个 skill 解析或宿主 `editor.add` 失败时，插件输出 `[bmad-gh] skipped skill <id>: <reason>` 并继续注册其余条目。
- `index.js` 直接导出同一个 OpenCode 插件对象，供目录式入口使用；`package.json` 的 `main` 与 `exports` 指向 `.opencode/plugins/bmad-gh.js`，`engines.opencode` 要求 `>=2.0.0`。
- OpenCode v2.0.32 与 v2.6.7 的 `/api/skill` 在 session 创建后才物化技能；`scripts/opencode-v2-regression.mjs` 在隔离源快照中执行 `npm pack`，通过临时 Git 仓库执行 `opencode plugin add git+file://<temp-repo>`，启动真实 `opencode serve`，调用 `POST /api/session`，先轮询 `/api/plugin` 到 `bmad-gh` 包插件 `active`，再校验 `/api/skill` 并要求注册路径位于隔离宿主根目录内。门禁动态核对全部 `skills/*/SKILL.md`，仅豁免宿主绝对 `/builtin/` 内置路径与 v2.6.7 的规范 `skill://<id>/SKILL.md` 内置 URI（URI authority 必须等于条目 id，路径必须精确为 `/SKILL.md`），并注入坏 skill 验证失败隔离；JSON 报告与退出码 `0/1/2` 供本地和 CI 使用。
- `tests/fixtures/fake-opencode.mjs` 仅模拟门禁分支的真实安装与 HTTP 契约：拒绝 `file:`/本地路径，只接受带已提交 HEAD 的 `git+file://`，并在 `/api/session` 后物化 `/api/plugin` 与 `/api/skill`。fake 结果不作为真实宿主证据。

### 宿主无关契约与参考骨架

- `host-adapter-contract.mjs` 是宿主无关的公开技能适配契约：`discoverSkillIds` 统一发现含 `SKILL.md` 的 skill 目录，`parseSkill`/`loadSkills` 统一解析 frontmatter，`toSkillRegistration` 定义注册载荷转换，`registerSkills` 逐条注册并在解析或宿主注册失败时记录 skill id 后继续其余条目；适配器直接读取源 `SKILL.md`，不复制 skill 内容。
- `tests/fixtures/reference-host-adapter.mjs` 是测试专用的参考适配器骨架，只调用 `registerSkills` 公共契约；它不在 `package.json` 的 `files` 中，也不会进入 npm 发布包。Codex 与 OpenCode v2 的生产清单、入口导出和启动契约保持不变。
- `scripts/host-adapter-contract.mjs` 在隔离 `HOME`/缓存与临时打包快照中执行 `npm pack`，解包后注入测试专用骨架并加载打包产物的 `skills/`，校验注册 id、description、绝对路径、去 frontmatter 正文、无文件复制与坏 skill/宿主拒绝失败隔离。
- `scripts/host-compat-gate.mjs` 在同一份可失败输出中运行参考适配器契约与现有 OpenCode v2 宿主回归：JSON 报告包含 `hosts.reference-adapter` 与 `hosts.opencode-v2`，并写入 `GITHUB_STEP_SUMMARY`；两组结果任一失败或阻断时命令以非零退出。

### BMAD v7 模块

- `skills/bmod-bmad-gh/bmod.toml` 声明 `bmad-gh` 模块、版本、更新源、依赖的 Method skill、成员 skill 和 `worktree_root` 配置问题。
- `bmad` 的官方 `setup.py` 根据安装根发现三个模块：`core-tools`、`method` 和 `bmad-gh`，并把答案写入 setup 管理的 `_bmad/config.toml`。
- 运行时脚本由 setup 安装到 `_bmad/scripts/`；BMAD Method 的工单脚本位于 `_bmad/method/scripts/`。

## BMAD 配置与工单输出

### `_bmad/`

- `_bmad/config.toml`：setup 管理的团队配置，当前包含 `core.output_folder`、`modules.method.repo_topology` 和 `modules.bmad-gh.worktree_root`。
- `_bmad/scripts/`、`_bmad/method/scripts/`：BMAD v7 解析、配置、渲染和工单 CLI 脚本。
- `_bmad/custom/ticketing-store-config.toml`：团队共享的 Sofia store 配置，当前为 GitHub Issues store，`repo = ""` 使用当前仓库。
- `_bmad/custom/gh-autopilot.toml`：团队共享的一仓一策；本仓库当前为 `enabled = true`、`mode = "auto"`、`auto_merge = true`、`intake.require_labels = []`、`[intake.type_labels]` 白名单（`story`/`spike`/`bug` 叶子类型与 `epic` 容器类型）、`[intake.triage].mode = "opt_in"`、`external_feedback.enabled = false`（外部反馈入口默认关闭）、`consume.scope_labels = []`、`lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60`（两阶段独立预算并留出租约恢复余量），含 `Asia/Shanghai` 的 DeepSeek 工作日空闲窗口、周末全天与国务院办公厅 2026/2027 年放假日窗口。自动合并仅在 CI 绿灯、同仓库/分支匹配/可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、路径 guardrails 均通过且合并前重新确认 head commit 未变化时执行，`gh pr merge` 使用 `--match-head-commit`。安装模板保持 `mode = "observe"`、`auto_merge = false`、`require_ci_green = true`，结构相同但 `mode`、`auto_merge` 与说明注释不同；维护者审阅计划与 guardrails 后显式配置，才进入受控无人值守交付。
- `_bmad/custom/rules.toml`：跨 skill 的团队规则，给支持 `persistent_facts` 的 agent/workflow surface 注入简体中文产物规则、配置与文档小改、单次小改默认 `review=medium`，以及完整场景遵循 `skills/bmad-gh-story-context/references/bmad-scenarios.md` 与 Autopilot 自主执行遵循 `skills/bmad-gh-autopilot/references/autonomy-model.md` 的团队事实。
- `_bmad/custom/config.user.toml`、`_bmad/custom/*.user.toml`、`_bmad/custom/bmad-state.user.toml`：个人配置和状态，不提交。
- `_bmad/render/`：按宿主和 skill 渲染出的临时 workflow，不提交。

### `_bmad-output/`

- `_bmad-output/initiative-*/`：可提交的 BMAD v7 工单树，是本地工作副本与事实源，包含 initiative 文档、epic/story 子目录和 `tickets.toml`；GitHub Issues 是其协作镜像，关系与归档实践见 [本地工单树与 GitHub Issues](guides/ticket-tree.md)。
- `_bmad-output/` 下的 spec、plan、result、评审记录和其他临时草稿默认本地忽略；除非仓库规则另行指定，不应提交。
- `_bmad-output/.archive/`：已完成 initiative 工单树的本地归档位置，默认由忽略规则排除；Git 历史保留活动工单树的最终内容。
- `core.active_initiative` 记录当前 initiative 名称；`worktree_root` 决定 Story Build 的 worktree 放置位置，本仓库默认在仓库同级的 `bmad-gh-worktrees`。

## 测试架构

- `tests/packaging.test.mjs` 验证 Codex/OpenCode/npm 打包契约、manifest 版本一致性、frontmatter 解析、宿主边界、禁用标记、上游引用隔离与仓库文档。
- `tests/bmad-gh/skills.test.mjs` 验证 BMAD v7 skill 布局、模块记录、唯一性、路由、workflow 固定 SHA、Story Sync 安装副本以及版本一致性。
- `tests/bmad-gh/sync-github-status.test.mjs` 验证同步计划、状态/标签映射、worktree/分支匹配、v2 issue map 接管和真实 CLI 入口；CLI 测试通过临时假 `uv`/`gh` 在隔离 PATH 上运行，不依赖网络。
- `tests/bmad-gh/github-ops.test.mjs`、`tests/bmad-gh/sync-issue-content.test.mjs` 与 `tests/bmad-gh/story-handoff.test.mjs` 分别验证 5 个原子 CLI 动作（含手动 Story PR CI 入口的短等待、五态结果与分支保护）、内容同步的 dry-run/check/冲突/外部 repo 语义，以及 Story Build 显式交接的真实 Git branch/head 与无 marker 约束。
- `tests/bmad-gh/autopilot-policy.test.mjs` 验证策略解析/schema、`story` intake 与空 scope、`implement_timeout_minutes`/`review_timeout_minutes` 独立预算与旧 `execution_timeout_minutes` 回退校验、`24:00` 全天与 `dates` 日期窗口、跨年/跨午夜/DST/多时区、窗口外动作、DeepSeek 峰谷与节假日规则、本仓 `auto`/`auto_merge = true` 与模板 `observe`/`auto_merge = false` 和 Codex profile 参数/配置。
- `tests/bmad-gh/autopilot-engine.test.mjs` 验证选择优先级、blocked/after、hitl、assignee、无 scope 标签消费、并行/真实每日尝试上限（排除 `pr-*` 合成失败 marker）、租约回收、自然中文评论与静默 meta 去重、重试退避、命令授权、issue/PR 生命周期、策略 hash 变化后的 PR 所有权、auto_merge guardrails、Codex 超时进程组终止与 fake `gh`/`uv`/`codex` 端到端。
- `tests/bmad-gh/feedback-intake.test.mjs` 验证四类 Issue Forms 结构、来源/权限矩阵、单一 `feedback:*` 状态族、不可信内容信封、限额与查询失败 fail-closed，以及真实临时工单树中没有未接纳反馈的 Story Build 候选。
- `tests/bmad-gh/feedback-proposal.test.mjs` 验证模型唯一语义字段与 bug 结构、strict JSON/allowlist/安全字段阻断、模型重试/fail-closed/超时/脱敏、只读 issue 与临时工单树引用/去重/归属、中文 marker 与防伪/篡改、来源哈希去重、同键 no-op、人工编辑保护、标签切换与失败回滚，以及 observe/dry-run 零写入。
- `tests/bmad-gh/feedback-pipeline.test.mjs` 验证 `[external_feedback.analysis]` profile/role 解析与密钥分离、隔离环境哨兵、无工具 HTTP 模型调用、不可信信封、模型重试/schema 拒绝、人工与 Autopilot 双路径共享 schema/状态机/渲染器、三阶段 CLI `collect → analyze → writeback` 端到端、人工编辑保护、写回标签 allowlist/回滚、observe/dry-run/disabled 零写入与 OKR-7 指标。
- `tests/bmad-gh/opencode-v2-host.test.mjs` 验证 OpenCode v2 门禁的真实安装契约、session 物化后的 `/api/plugin` 与 `/api/skill` 校验、`/builtin/` 与 `skill://<id>/SKILL.md` 内置技能过滤、全部 skill 载荷、负向失败隔离、宿主版本/启动阻断、插件逐条失败隔离，以及 workflow 固定 SHA、最小权限、上传报告与 package/Biome 接入。
- `scripts/release-check.mjs` 是只读发布前检查器：读取五处版本声明（`package-lock.json` 含两处），检查 Git 工作树与目标 `v<version>` tag，并顺序执行 `npm run check`、`npm test`、BMAD 配置校验与 Autopilot `--check`；向 stdout 输出单个 JSON（顶层含布尔 `ok` 与 `blockers`），本地与 CI 可复用同一报告契约。默认本地模式要求目标 tag 不存在；`--verify-tag <v-semver>` 模式从现有 tag 推导目标版本，要求该 tag 解析到当前 `HEAD` 提交，并把版本不一致、tag 缺失、非提交对象或指向其他提交记为阻断。它不修改版本，不创建提交或 tag，不 push，不调用 `gh`，也不创建 GitHub Release。
- `tests/bmad-gh/release-check.test.mjs` 在临时 Git 仓库通过真实 CLI、fake `npm`/`uv`/`gh` 与临时 Autopilot 入口验证一致/不一致版本、默认阻断语义、`--verify-tag` 对轻量/附注 tag、版本不一致、错误目标提交与非提交对象的校验、多阻断聚合、JSON 参数错误与只读边界。

## GitHub Actions 分工

### `.github/workflows/ci.yml`

- 在 push 与 pull_request 的所有分支（`branches: ['**']`）上运行，包括 `story/*` 等带 `/` 分支，确保主 CI `check` 覆盖这些分支。
- 使用 Node.js 26 执行 `npm ci`、`npm run check` 与 `npm test`。
- 检出固定提交的 BMAD Method，运行 `validate_manifests.py` 与逐 skill `validate_skills.py --strict`。
- 所有 actions 固定到完整提交 SHA，并在行尾保留 tag 注释。

### `.github/workflows/release.yml`

- 仅在推送匹配 `v*` 的 tag 时运行，只申请 `contents: write` 权限；checkout 固定事件 ref、关闭凭证持久化，`setup-node` 与 `setup-uv` 沿用仓库既有固定提交。
- 先执行 `npm ci`，再复用 `node scripts/release-check.mjs --verify-tag "$RELEASE_TAG" --timeout-ms 900000` 校验 tag 为合法 SemVer、指向当前提交、与五处版本声明一致、工作树干净且四项必跑命令通过；workflow 不复制版本或必跑检查逻辑，并使用 15 分钟单命令预算覆盖完整测试套件。
- 校验成功后使用内置 `github.token` 查询远端 tag ref，要求其仍指向本地已校验的同一 tag 对象；随后调用 `gh release create "$RELEASE_TAG" --verify-tag --generate-notes` 创建带自动生成 release notes 的 GitHub Release。任一校验或 tag 复核失败都会在创建 Release 前中止。
- 不依赖额外 secret，不执行 `npm publish`，不向 npm registry 发布。

### `.github/workflows/bmad-story-sync.yml`

- 由 `bmad-gh-story-setup-ci` 安装。同仓保留既有 `issues` 的 `closed` 触发器和 completed 守卫；跨仓增加 `workflow_dispatch`（单 issue 或全量）、每小时 `schedule` 与 `repository_dispatch` 类型 `bmad-story-sync-closed`。同仓 `schedule` 由事件计划显式跳过，不产生额外写回。
- 权限为 `contents: write`、`issues: write`、`pull-requests: read`。
- 先运行 `.github/scripts/bmad-story-sync.mjs --workflow-plan` 解析 `issueRepo`/`codeRepo` 和事件类型，不调用 GitHub；同仓单 issue 继续运行 `--issue "$ISSUE_NUMBER" --event-repo "$GITHUB_REPOSITORY"`，跨仓事件运行 `--dispatch` 复核四字段 payload 与真实 issue，或按 `workflow_dispatch`/`schedule` 运行单 issue/全量同步，只暂存报告中的 `changed_files` 并提交推送；CI 运行在 GitHub runner 中，不清理开发机 worktree。
- 同仓 mirror 步骤只接收 `GH_TOKEN: ${{ github.token }}`；跨仓 mirror 步骤接收代码仓库 `GH_TOKEN` 与仅用于 `issueRepo` 操作的 `TICKET_ISSUE_TOKEN`。脚本按调用分开发送 token，GitHub Enterprise Server 上映射为 `GH_ENTERPRISE_TOKEN`/`GH_HOST`；外部 issue 仓库不回退到 `GITHUB_TOKEN`，缺 `TICKET_ISSUE_TOKEN` 时 fail-closed；`TICKET_BRIDGE_TOKEN` 不进入代码仓库 workflow，任何 token 不写入报告、日志或 artifact。
- `TICKET_SYNC_DEPLOY_KEY` 只作为 checkout 的可选 `ssh-key`，未配置时保持现有 `GITHUB_TOKEN`/HTTPS 路径；跨仓 issue 仓库的即时事件由独立 relay 触发，relay 使用 `permissions: {}`、不 checkout 代码仓库、不写 issue，只向 `TICKET_BRIDGE_TARGET_REPO` 发送 `{kind, event_repo, issue, state_reason}`。
- 安装 `github-core.mjs` 与 `intake-core.mjs` 同字节副本，供 Story Sync 与 Autopilot 的已安装脚本共享仓库解析、检查评估、清洗与 Intake 不变量逻辑。
- 它和 `.github/workflows/ci.yml` 使用相同的 `astral-sh/setup-uv` 固定提交；与手工 Story Sync 共用同一脚本逻辑。

### `.github/workflows/opencode-v2-regression.yml`

- 在 push 与 pull_request 的 `branches: ['**']` 上运行，只请求 `contents: read` 权限；所有 actions 固定到完整提交 SHA 并保留 tag 注释。
- checkout 关闭凭证持久化；安装真实 `@opencode/cli@2.0.32`（可通过仓库变量 `OPENCODE_V2_VERSION` 覆盖）后执行 `node scripts/host-compat-gate.mjs --report host-compat-report.json`，并在 `if: always()` 条件下上传合并后的门禁报告 artifact。门禁同时运行参考适配器契约与 OpenCode v2 宿主回归，写入同一份 JSON 与 step summary；安装步骤 outcome 通过 `OPENCODE_INSTALL_OUTCOME` 传入，安装失败时直接输出 `blocked` 结果且不使用预装二进制。
- 门禁步骤不设置 `continue-on-error`，`failed`/`blocked` 以非零退出阻断合并；workflow 不引用 fake-host fixture 或 `FAKE_OPENCODE*` 环境变量。分支保护需将该检查设为必需项。

### `.github/workflows/bmad-gh-autopilot.yml`

- 由 `bmad-gh-story-setup-autopilot` 安装，触发 `issues`（opened/edited/labeled/unlabeled/reopened/closed/assigned/unassigned）、`issue_comment`、`pull_request`（opened/synchronize/reopened/ready_for_review/closed）、显式 PR CI 工作流的 `workflow_run`（completed；本仓为 `CI` 与 `OpenCode v2 Host Regression`，其他仓库安装时可调整为实际名称，本仓副本与模板逐字节一致）、每 30 分钟 `schedule`、`workflow_dispatch` 与经最小事件桥发送的 `repository_dispatch`（`bmad-autopilot-issue-event`）。GitHub 不会为 Actions 创建的检查套件触发 `check_suite`，因此不再监听该事件；`workflow_run` 条件接受未取消、名称不为 `BMAD Autopilot` 的 `pull_request` 或非默认分支 `push` 完成运行，排除默认分支镜像推送以避免自触发循环，并覆盖 push/PR 双触发时最后完成的检查。
- 顶层权限为 `contents: write`、`issues: write`、`pull-requests: write`；外部反馈 job 在 job 层收紧：`feedback-collect` 为 `contents: read`/`issues: read`，`feedback-analyze` 为 `{}` 且无 checkout，`feedback-writeback` 为 `contents: read`/`issues: write`。跨仓时 `feedback-collect` 与 `feedback-writeback` 仅在 step env 接收 `TICKET_ISSUE_TOKEN` 访问 `issueRepo`（GHE 映射为 `GH_ENTERPRISE_TOKEN`/`GH_HOST`），不回退代码仓库 `GITHUB_TOKEN`；`feedback-analyze` 保持无 GitHub/Issue/Deploy/consume 凭据。concurrency group 只施加在短暂的 `plan` job（`bmad-gh-autopilot-plan-<repo>`）且不取消进行中运行，`consume`、`feedback-analyze`、`feedback-writeback` 使用按 `matrix.issue` 的独立组，既保持每仓库 plan 互斥、阻止同一 issue 的恢复任务与旧 consume 并发，也不让长时间 job 阻塞或取消 PR/schedule 触发的 plan。
- `plan` job 调用 `.github/scripts/bmad-gh-autopilot.mjs plan` 执行同步、命令、租约回收、PR 自动合并与选择，生成 `mode`、`max_parallel`、`has_issues`、`feedback_collect`、`issue_repo`、`code_repo`、`same_repo` 和动态 matrix 并映射为 job outputs，写 `$GITHUB_STEP_SUMMARY` 并上传 plan artifact；自动合并仅接受目标默认分支的受信任 PR，合入后同一 plan 显式关闭匹配 issue、移除状态标签并把工单镜像为 `done`（同仓使用 `GH_TOKEN`，跨仓只使用 `TICKET_ISSUE_TOKEN` 指向 `issueRepo`），随后由工单文件提交步骤推送，不依赖仓库自动关闭设置或二次 workflow。`tickets.py mirror` 载荷只保留 `ref`、`tracker_id`、`remote`、`tracker_status`、`assignee` 与 `after`，本地 `container` 仅用于报告；工单镜像只提交 `sync.changed_files` 列出的文件；`mode = observe` 时 `has_issues=false`，consume job 不运行，observe/无效策略的 plan 失败处理器不修改 issue。
- 跨仓场景下，`plan` 只接收 `GH_TOKEN`、`TICKET_ISSUE_TOKEN` 与可选 `TICKET_SYNC_DEPLOY_KEY`（仅 checkout `ssh-key`），不接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥；`consume` 按 scope 使用 issue token 与代码/PR token，且所有子进程环境剔除凭据。外部 issue 事件的最小 relay `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 只部署在 issue 仓库，`permissions: {}`、无 checkout、无 issue 写入，仅用 `TICKET_BRIDGE_TOKEN` 发送四字段 payload；代码仓库收到后必须重新读取 live issue。事件、配置仓库、工单 `remote` 或 token 身份不匹配时 `plan` 零写入并输出结构化原因；高影响 `/bmad` 命令与自动合并还校验 `codeRepo` 的 `write`/`maintain`/`admin` 权限。
- 启用 `[external_feedback]` 时，plan 在命令、triage、intake 与选择前运行共享反馈核心：可信作者元数据、collaborator 权限与配置表单结构共同确认外部来源，首次只写固定文本的 feedback marker 与 `feedback:new`；只有单一状态族、限额通过且非 observe/dry-run 才写入，并输出 `analysis_candidates` 与 OKR-7 统计。独立 `issueRepo` 下，forms、标签、marker、评论、提案与写回全部路由到 `issueRepo`；新来源身份与审计 marker 携带规范 `source_repo`/`source_ref`/`remote`，旧版数字 `source_issue` 仅在 `remote` 匹配时兼容。未接纳反馈即使被人工添加类型标签或移除状态标签也不会创建、选中或消费工单，所有外部内容只封装为不可信数据，不执行命令或 URL。`feedback-collect` 只读生成不可信信封与只读引用 artifact；`feedback-analyze` 在无 checkout、无 GitHub/Issue/Deploy/consume token、无 shell/git/gh/仓库写工具且只持有专用模型密钥的隔离上下文中运行 `feedback-analysis.mjs`；`feedback-writeback` 不接收模型密钥，重新校验新鲜 issue、来源仓库/来源/策略哈希、目标引用与 allowlist 后复用共享 planner/executor 幂等写回标签与中文提案。`/bmad accept-feedback` 把本地工单的 `tracker_id`/`remote` 指向 `issueRepo`，关系与标签只镜像到 `issueRepo`，Story Init 跳过已接纳工单。人工 BMAD 路径以宿主模型生成同一语义 JSON，经 `feedback-pipeline.mjs prepare` 校验/重算哈希后由同一写回路径落盘。
- `consume` job 按选中 issue 动态 matrix 运行，最多 `max_parallel`；checkout 关闭凭证持久化，安装固定版本 Codex CLI、BMAD v7.2.1 与固定提交的 bmad-gh 插件，随后在 `Consume selected issue` 前按锁文件安装仓库依赖（`package-lock.json` → `npm ci`；pnpm/Yarn Berry 通过固定 `corepack@0.37.0` 或仓库 `yarnPath` 执行 frozen/immutable 安装，Yarn Classic 使用 Yarn 1；无锁文件时明确跳过）。安装失败使 job 失败，并由恢复步骤调用引擎 preflight failure 路径刷新确认 lease、写入失败报告、移除 `in-progress`/assignee 并按退避回到 `backlog` 或标记 `autopilot:failed`；安装与恢复步骤不注入 model secrets。只在 consume 步骤注入模型密钥与可选 `AUTOPILOT_GITHUB_TOKEN`（只用于父进程 git fetch/push 与 PR 创建以触发 CI；same-repo 的 issue 读取、标签、评论、lease 与 run marker 使用 `GH_TOKEN`/`GITHUB_TOKEN` 或本地 `gh` 登录；cross-repo 只使用 `TICKET_ISSUE_TOKEN`，不借用该 secret）。`autopilot.mjs consume` 使用最小环境白名单运行 implement/review 两个 Codex 阶段（实现与评审默认均使用 `deepseek-flash`，review 可通过 `review_model` 覆盖）；创建或刷新 worktree 后，仅在 worktree 的 Git 忽略规则覆盖 `node_modules/` 时把根检出依赖对账到 worktree：每次复用补齐缺失链接、更新可管理 symlink、清理失效链接，并把 workspace symlink 重映射到 worktree 内对应包路径，使 Codex 可实际运行 `npm test` / `npm run check` 且依赖不进入改动集；Yarn Plug'n'Play 无法安全映射时以 `dependency_install_failed` fail-closed 并走失败恢复。重试前 fetch `origin/<baseBranch>` 与 story 分支，从最新远端 base 新建或合并分支，冲突时只在分支匹配 ticket 且对应 PR 为同仓库可信 Autopilot PR 后重建，并用绑定旧远端 SHA 的 `--force-with-lease` 推送；CI 失败上下文以不可信数据边界传入 implement/review prompt，历史或部分结构化的 failed marker 缺少 `error_summary` 时会从可信失败评论 `<details>/<pre>` 提取、清理与截断恢复，缺少 `failure_kind` 时才按 `pr-*` run_id 推断安全 `failure_type`，无法恢复的 `failed_checks` 保持空数组；分支刷新与上一轮失败摘要写入 report/lifecycle。implement 与 review 分别在各自阶段开始时使用 `implement_timeout_minutes` 与 `review_timeout_minutes`，每阶段有效预算取阶段配置与“当前租约剩余时间减清理余量”的较小值（清理余量为租约预算 10%，限制在 2 秒至 2 分钟）；准备和 worktree 同步耗时只消耗租约剩余时间，不提前扣减 implement 阶段预算。implement prompt 明确跳过 `bmad-build` 的完整评审，把一次 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）多代理独立评审留给 review 阶段，两个阶段都不禁用 Codex subagent/collaboration 能力。超时、崩溃、父进程收到停止信号或子进程退出时会终止 Codex 进程组；错误消息与 report 的 `execution`/`execution.stages` 记录配置预算、有效预算、租约限制、实际耗时与脱敏阶段摘要，成功 marker 的 `finished_at` 与 `succeeded_at` 使用真实完成时刻。失败前存在允许路径内改动或未推送提交时，引擎先按路径 guardrails 与已知密钥（含历史 blob、路径、符号链接目标）扫描生成增量快照，确认当前租约仍唯一有效后才用 workflow token 推送到独立 `autopilot-recovery/` 分支，并在推送后再次确认租约仍归当前 run；若所有权丢失或失败 marker 未成功写入，则不修改 issue 且不移除 worktree；下一 attempt 校验 branch/head/parent/文件数，并对累积恢复树相对当前 base 校验当前 guardrails 后继续，不把未验证内容推送到 PR 分支或 `main`；恢复分支缺失、变化、冲突或保存失败时 fail-closed。父进程校验路径 guardrails、用临时 `GIT_ASKPASS` 推送并创建 PR；拥有租约后的校验、超时/崩溃、guardrail 与 PR 失败会先刷新确认当前租约是唯一活跃租约，再统一释放当前租约并移除 `in-progress`/`review`；仍打开且未达上限、未带既有 `autopilot:failed` 标签时退回 `backlog`，暂停/排除标签或人工 assignee 会记录在 `retry_blocked_by` 中，清除前不会被选择；仅在 issue 已关闭、达到上限、已有失败标签或状态恢复失败时添加 `autopilot:failed` 并保留人工 assignee。issue 评论统一为自然中文，顶部 HTML marker 保持机器可读，失败原因由结构化错误码决定而非子进程输出文本。refresh 失败、存在其他活跃租约、租约缺失/被替换或终态 `run_id` 重跑时记录 `recovery_skipped` 并跳过 issue 修改。workflow 对 `recovery_skipped` 直接退出；已有有效结构化报告时不重复评论，报告缺失、损坏或不可解析时才发表带 `audit` marker 且按 marker 跨运行去重的失败兜底，仅在终态失败或缺失可用报告时补充 `autopilot:failed`，补充前不区分大小写地检查并在缺失时创建标签，不使用 `--force`。
- 与 `.github/workflows/ci.yml`、Release workflow 及 Story Sync 模板使用同一 `setup-uv` 固定提交；所有 actions 都固定到完整 SHA 并带 tag 注释。

## 扩展新宿主

接入新宿主时遵循以下扩展点：

1. 以 `skills/` 为唯一事实源，为新宿主增加清单或适配器，不复制 skill 内容。
2. 适配器通过 `host-adapter-contract.mjs` 的 `registerSkills` 复用统一的技能发现、frontmatter 解析、注册转换与失败隔离契约；需要自定义注册载荷时只传入 `transform`，不得另写解析器或复制 `SKILL.md`。
3. 新宿主 manifest 的名称与版本必须和 `package.json`、`.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`skills/bmod-bmad-gh/bmod.toml` 保持一致。
4. 更新 `package.json` 的 `files`、入口导出和打包测试，确保新宿主所需文件随包发布，同时继续排除 `tests/`、`_bmad/`、`_bmad-output/` 与 `.github/` 中的开发文件。
5. 增加真实宿主加载 smoke 与静态契约测试，验证真实安装与注册 API，不把 fake-host 输出当作宿主证据；在 `docs/guides/getting-started.md`、`docs/architecture.md`、`README.md` 和 `CONTRIBUTING.md` 记录安装与验证方式。
