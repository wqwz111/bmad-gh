# 仓库架构

本仓库用一个规范 skill 目录同时服务 Codex、OpenCode v2 和 BMAD v7，并把 GitHub 工单生命周期接到 BMAD v7 工单树上；BMAD Intake/Autopilot 以 live GitHub Issue 为正式工单前置身份，统一处理接纳、proposal、事件归约、租约、模型 profile、时间窗、受控无人值守消费与 PR guardrails。

## 单一事实源：`skills/`

- `skills/bmod-bmad-gh/` 是 BMAD v7 模块记录目录，包含 `bmod.toml`、占位 `SKILL.md` 与 `help/routing.toml`；它声明模块版本、来源、成员 skill、依赖和 `modules.bmad-gh.worktree_root` 配置问题。
- 13 个成员 skill 分别是 `bmad-gh-story-init`、`bmad-gh-story-build`、`bmad-gh-story-open-pr`、`bmad-gh-story-review`、`bmad-gh-story-pr-check`、`bmad-gh-story-sync-content`、`bmad-gh-story-sync`、`bmad-gh-story-setup-ci`、`bmad-gh-story-context`、`bmad-gh-github-ops`、`bmad-gh-feedback-intake`、`bmad-gh-autopilot` 与 `bmad-gh-story-setup-autopilot`。
- 每个成员 skill 目录包含 `SKILL.md` 和 `bmod.toml`；解析 BMAD 配置、store 与分支工单的共享步骤通过调用 `bmad-gh-story-context` 实现。`bmad-gh-story-context` 同时携带可分发场景规范与可选团队规则模板。
- `skills/bmad-gh-github-ops/scripts/github-core.mjs` 是仓库边界解析（`codeRepo`、`issueRepo`、`sameRepo`）、关闭引用、合并证明、PR 检查评估、失败摘要清洗与原子 GitHub CLI 的单一实现；C1/C2/C4、Story Sync 与 Autopilot 都复用它，不维护两套语义。`github-ops.mjs` 只开放 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks` 与 `comment` 五个低风险动作，分别在 `issueRepo` 处理 issue 数据、在 `codeRepo` 处理 PR/CI 数据。`skills/bmad-gh-story-context/scripts/resolve-repo.mjs` 将同一解析结果提供给手工 skill。
- `skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs` 基于 `tickets.py body` 做本地 title/body 到 Issue 的受控单向同步；`skills/bmad-gh-story-build/scripts/story-handoff.mjs` 提供显式 `ownership`/`stop_after` 结构化交接；任何状态同步都不进入正文修改路径。
- `skills/bmad-gh-story-sync/assets/bmad-story-sync.yml`、`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` 与 `skills/bmad-gh-github-ops/scripts/github-core.mjs` 是 Story Sync CI 与脚本的规范来源；`.github/` 下的安装文件是它们的逐字节副本。`skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml` 是只部署到独立 issue 仓库的最小关闭事件 relay 模板，不在本仓库的 `.github/workflows/` 中运行。跨仓模式下，Story Sync 从 `issueRepo` 读取 issue 状态、标签与关闭事件，从 `codeRepo` 校验默认分支上的已合并 PR、同仓 head 和仓库限定关闭引用，只有合并证明成立才写回 `done`。
- `skills/bmad-gh-feedback-intake/` 提供四类外部反馈 Issue Forms（`assets/issue-templates/`）、共享 `scripts/feedback-core.mjs`、共享 `scripts/feedback-proposal.mjs` 与显式接纳核心 `scripts/feedback-acceptance.mjs`。`feedback-core.mjs` 负责策略规范化、表单结构识别、可信作者/权限判定、规范 `source_repo` 来源身份、不可信内容信封、限额、单一 `feedback:*` 状态族和 fail-closed 隔离；Autopilot 安装时把共享脚本逐字节复制到 `.github/scripts/`。`feedback-proposal.mjs` 提供模型提案共享契约：严格 allowlist/schema 校验、模型调用重试与 fail-closed、只读 issue/工单树引用校验、带版本 marker 的简体中文渲染、来源仓库绑定的来源哈希去重与幂等写回规划；模型是唯一语义引擎，不含关键词/规则分类、去重、摘要或规则回退，且只把提案作为建议。`feedback-acceptance.mjs` 只做授权与非语义硬边界复核，在物理 store 锁下把已校验提案两阶段材料化为独立 `backlog` 或现有 epic 子项，镜像 `parent`/`covers`/`after`/tracker/assignee 与 GitHub 父子、blocked-by、milestone、类型/风险/`hitl`/状态标签；接纳后外部编辑、关闭与重开保持本地工单不变并报告冲突，不调用模型或重新生成语义内容。
- `skills/bmad-gh-autopilot/` 包含 `SKILL.md`、`bmod.toml`、`scripts/autopilot.mjs`、`scripts/intake-core.mjs`、`scripts/intake-reducer.mjs`、`scripts/intake-migrate.mjs`、`scripts/triage-pipeline.mjs`、`assets/bmad-gh-autopilot.yml`、`assets/gh-intake.toml` 与 `references/autonomy-model.md`。共享领域层定义 live Issue/repository 身份、来源哈希、admit/materialize 与旧策略兼容；reducer 从可信评论事件双读新前缀与历史 marker，并派生暂停、失败、重试、lease 冲突与 gate；triage/feedback 流水线把不可信内容封装后交给无 GitHub token 的隔离分析 job，再校验 schema/allowlist/来源/哈希后写回 proposal。运行脚本从共享 `github-core.mjs` 复用仓库边界、PR 检查与失败摘要，安装时同时复制同字节的 `intake-*.mjs`、`triage-pipeline.mjs` 与 `feedback-*.mjs`。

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
- `_bmad/custom/gh-intake.toml`：团队共享的 v2 一仓一策；本仓库由维护者显式保留 `intake.mode = "auto"`、`consume.mode = "auto"`、`consume.auto_merge = true`、`intake.legacy_backfill = "closed"`、`[intake.external_feedback].enabled = false`，并使用 `[intake.type_labels]` 映射 `story`/`spike`/`bug` 与 `epic` 容器、`[intake.triage].mode = "proposal"` 与独立 model profile。旧 `_bmad/custom/gh-autopilot.toml` 由兼容加载器迁移到 v2 内存结构并输出提示；Story Init 默认安装的模板 `skills/bmad-gh-autopilot/assets/gh-intake.toml` 同样启用 `intake.mode = "auto"` 与 `consume.mode = "auto"`，但保持 `auto_merge = false`、外部反馈关闭与全部 guardrails，不扩散本仓自动合并权限。
- `_bmad/custom/rules.toml`：跨 skill 的团队规则，给支持 `persistent_facts` 的 agent/workflow surface 注入简体中文产物规则、配置与文档小改、单次小改默认 `review=medium`，以及完整场景遵循 `skills/bmad-gh-story-context/references/bmad-scenarios.md` 与 Autopilot 自主执行遵循 `skills/bmad-gh-autopilot/references/autonomy-model.md` 的团队事实。
- `_bmad/custom/config.user.toml`、`_bmad/custom/*.user.toml`、`_bmad/custom/bmad-state.user.toml`：个人配置和状态，不提交。
- `_bmad/render/`：按宿主和 skill 渲染出的临时 workflow，不提交。

### `_bmad-output/`

- `_bmad-output/initiative-*/`：可提交的 BMAD v7 工单树，是所有正式工单先有 live GitHub Issue 后经统一 `admit/materialize` 建立的规划内容工作副本与事实源，包含 initiative 文档、epic/story 子目录、`tickets.toml` 与 `tracker_id`/`remote`/`origin`/`admitted_at`/`admitted_from_hash`；GitHub Issue 继续承担身份、公开控制面与生命周期入口。
- `_bmad-output/` 下的 spec、plan、result、评审记录和其他临时草稿默认本地忽略；除非仓库规则另行指定，不应提交。
- `_bmad-output/.archive/`：已完成 initiative 工单树的本地归档位置，默认由忽略规则排除；Git 历史保留活动工单树的最终内容。
- `core.active_initiative` 记录当前 initiative 名称；`worktree_root` 决定 Story Build 的 worktree 放置位置，本仓库默认在仓库同级的 `bmad-gh-worktrees`。

## 测试架构

- `tests/packaging.test.mjs` 验证 Codex/OpenCode/npm 打包契约、manifest 版本一致性、frontmatter 解析、宿主边界、禁用标记、上游引用隔离与仓库文档。
- `tests/bmad-gh/skills.test.mjs` 验证 BMAD v7 skill 布局、模块记录、唯一性、路由、workflow 固定 SHA、Story Sync 安装副本以及版本一致性。
- `tests/bmad-gh/sync-github-status.test.mjs` 验证同步计划、状态/标签映射、worktree/分支匹配、v2 issue map 接管和真实 CLI 入口；CLI 测试通过临时假 `uv`/`gh` 在隔离 PATH 上运行，不依赖网络。
- `tests/bmad-gh/github-ops.test.mjs`、`tests/bmad-gh/sync-issue-content.test.mjs` 与 `tests/bmad-gh/story-handoff.test.mjs` 分别验证 5 个原子 CLI 动作（含手动 Story PR CI 入口的短等待、五态结果与分支保护）、内容同步的 dry-run/check/冲突/外部 repo 语义，以及 Story Build 显式交接的真实 Git branch/head 与无 marker 约束。
- `tests/bmad-gh/autopilot-policy.test.mjs` 验证 v2 `gh-intake.toml` schema、v1 `gh-autopilot.toml` 兼容迁移提示、issue-first admission、禁止关键词 triage 与内部标签、默认启用模板与 dogfood `auto_merge` 差异、阶段预算与旧回退、`24:00`/日期/跨年/跨午夜/DST/DeepSeek 峰谷节假日规则。
- `tests/bmad-gh/autopilot-install.test.mjs` 在临时项目执行真实安装器，验证新仓库默认安装、规范源逐字节一致、已有策略/自定义文件保留、非法策略拒绝、目标父目录 symlink 防护、`--check`/`--force`、`--disabled`/`--enable` 与旧 `gh-autopilot.toml` 兼容。
- `tests/bmad-gh/autopilot-engine.test.mjs` 验证 live Issue/repository 边界、admit/materialize、模型 proposal 不回退关键词、事件 reducer（乱序 pause/resume/retry、双活跃 lease、旧 marker 双读）、写后重读并发 claim、统一选择/租约/重试恢复、命令授权、PR 与 auto_merge guardrails、固定 TEA、跨仓 token 隔离和真实 fake `gh`/`uv`/`codex` 边界。
- `tests/bmad-gh/feedback-intake.test.mjs` 验证四类 Issue Forms 结构、来源/权限矩阵、单一 `feedback:*` 状态族、不可信内容信封、限额与查询失败 fail-closed，以及真实临时工单树中没有未接纳反馈的 Story Build 候选。
- `tests/bmad-gh/feedback-proposal.test.mjs` 验证模型唯一语义字段与 bug 结构、strict JSON/allowlist/安全字段阻断、模型重试/fail-closed/超时/脱敏、只读 issue 与临时工单树引用/去重/归属、中文 marker 与防伪/篡改、来源哈希去重、同键 no-op、人工编辑保护、标签切换与失败回滚，以及 observe/dry-run 零写入。
- `tests/bmad-gh/feedback-pipeline.test.mjs` 验证 `[intake.external_feedback.analysis]` profile/role 解析与密钥分离、隔离环境哨兵、无工具 HTTP 模型调用、不可信信封、模型重试/schema 拒绝、共享 proposal schema/状态机/渲染器、三阶段 CLI `collect → analyze → writeback` 端到端、人工编辑保护、写回标签 allowlist/回滚、observe/dry-run/disabled 零写入与 OKR-7 指标。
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
- 安装 `github-core.mjs` 同字节副本，供 Story Sync 与 Autopilot 的已安装脚本共享仓库解析、检查评估与清洗逻辑。
- 它和 `.github/workflows/ci.yml` 使用相同的 `astral-sh/setup-uv` 固定提交；与手工 Story Sync 共用同一脚本逻辑。

### `.github/workflows/opencode-v2-regression.yml`

- 在 push 与 pull_request 的 `branches: ['**']` 上运行，只请求 `contents: read` 权限；所有 actions 固定到完整提交 SHA 并保留 tag 注释。
- checkout 关闭凭证持久化；安装真实 `@opencode/cli@2.0.32`（可通过仓库变量 `OPENCODE_V2_VERSION` 覆盖）后执行 `node scripts/host-compat-gate.mjs --report host-compat-report.json`，并在 `if: always()` 条件下上传合并后的门禁报告 artifact。门禁同时运行参考适配器契约与 OpenCode v2 宿主回归，写入同一份 JSON 与 step summary；安装步骤 outcome 通过 `OPENCODE_INSTALL_OUTCOME` 传入，安装失败时直接输出 `blocked` 结果且不使用预装二进制。
- 门禁步骤不设置 `continue-on-error`，`failed`/`blocked` 以非零退出阻断合并；workflow 不引用 fake-host fixture 或 `FAKE_OPENCODE*` 环境变量。分支保护需将该检查设为必需项。

### `.github/workflows/bmad-gh-autopilot.yml`

- 由 `bmad-gh-story-init` 默认调用 `bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs` 安装（该 setup skill 仍用于刷新、修复与显式 opt-out）。触发 `issues`（opened/edited/labeled/unlabeled/reopened/closed/assigned/unassigned）、`issue_comment`、`pull_request`（opened/synchronize/reopened/ready_for_review/closed）、显式 PR CI `workflow_run`（completed；本仓为 `CI` 与 `OpenCode v2 Host Regression`）、每 30 分钟 `schedule`、`workflow_dispatch` 与跨仓 `repository_dispatch`（`bmad-autopilot-issue-event`）。`workflow_run` 排除取消与自身，避免链式循环。
- workflow 顶层 `permissions: {}`；各 job 独立最小授权：`plan` 为 `contents: write`/`issues: write`/`pull-requests: write`（自动合并）/`checks: read`/`statuses: read`，`consume` 同样声明 `contents: write`/`issues: write`/`pull-requests: write`，`triage-collect`/`feedback-collect` 只读 Issue 与代码，`triage-analyze`/`feedback-analyze` 为 `{}` 且无 checkout/GitHub token，`triage-writeback`/`feedback-writeback` 仅 `contents: read`/`issues: write`。`triage-analyze` 优先读取独立 `TRIAGE_API_KEY`，仅当 collect 确认所选 profile 为官方 DeepSeek 端点且独立 secret 缺失时，才在该隔离 job 内回退已有 `DEEPSEEK_API_KEY`，`env -i` 仍只以 `TRIAGE_API_KEY` 名传给分析器；外部反馈分析不参与回退。并发组只约束短暂 `plan` 与按 `matrix.issue` 串行的 `consume`/分析/写回，避免阻塞或取消 PR/CI 触发的 plan。
- 所有 checkout 继续保持 `ref: main` 安全边界。策略消费前先运行 `Select intake policy`：优先选择 `_bmad/custom/gh-intake.toml`，仅当该文件不存在时回退到 `_bmad/custom/gh-autopilot.toml`，两者都不存在则明确失败；`plan`、失败上报及 triage/feedback collect 与 writeback 复用同一选择结果，避免迁移 PR 在 `main` 尚未切换策略路径时因硬编码新路径失败。
- `plan` job 调用 `.github/scripts/bmad-gh-autopilot.mjs plan --policy "$POLICY_PATH"` 执行 live Issue 读取、proposal 候选、可信命令、reducer 状态、租约回收、PR 自动合并与选择，输出 `mode`/`max_parallel`/`has_issues`/`feedback_collect`/`triage_collect`/`issue_repo`/`code_repo`/`same_repo` 与动态 matrix，写 `$GITHUB_STEP_SUMMARY` 并上传 artifact。合并后同一 plan 用 `issueRepo` 身份关闭关联 issue 并镜像 `done`；镜像提交只暂存 `sync.changed_files`，不依赖仓库自动关闭设置。
- 跨仓场景下，`plan` 只接收 `GH_TOKEN`、`TICKET_ISSUE_TOKEN` 与可选 `TICKET_SYNC_DEPLOY_KEY`（仅 checkout `ssh-key`），不接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥；`consume` 按 scope 使用 issue token 与代码/PR token，且所有子进程环境剔除凭据。外部 issue 事件的最小 relay `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` 只部署在 issue 仓库，`permissions: {}`、无 checkout、无 issue 写入，仅用 `TICKET_BRIDGE_TOKEN` 发送四字段 payload；代码仓库收到后必须重新读取 live issue。事件、配置仓库、工单 `remote` 或 token 身份不匹配时 `plan` 零写入并输出结构化原因；高影响 `/bmad` 命令与自动合并还校验 `codeRepo` 的 `write`/`maintain`/`admin` 权限。
- 启用 `[intake.external_feedback]` 时，plan 在命令、triage、接纳与选择前运行共享反馈核心：可信作者、collaborator 权限与配置表单确认外部来源，首次只写固定 feedback marker 与 `feedback:new`；标签单独不授权，未接纳内容不进入 intake/选择/Story Build。标题、正文、评论、链接、日志只进入清洗、脱敏、截断的不可信信封。`feedback-collect` 只读生成输入 artifact；`feedback-analyze` 在权限 `{}`、无 checkout/GitHub 凭据的隔离 job 只持有专用模型密钥并输出严格 JSON；`feedback-writeback` 不接收模型密钥，重读新鲜 Issue 并校验 schema/allowlist/来源与策略哈希后幂等写回。跨仓 forms、标签、marker、评论、提案与接纳关系全部路由到 `issueRepo`；`/bmad accept-feedback` 复用统一 admit/materialize 与 `feedback-acceptance.mjs` 审计，不调用模型。
- `consume` job 按选中 issue 动态 matrix 运行，最多 `max_parallel`；checkout 关闭凭证持久化，安装固定版本 Codex CLI、BMAD v7.2.1 与固定提交的 bmad-gh 插件，按锁文件安装依赖并在失败时由 preflight 恢复步骤复核 lease 后释放。模型密钥只注入 `consume`，`AUTOPILOT_GITHUB_TOKEN` 只用于父进程 fetch/push 与 PR；Issue 操作在同仓使用现有 token、跨仓只使用 `TICKET_ISSUE_TOKEN`，代码/PR 操作不借用 Issue token。Codex 使用最小环境白名单、隔离 `CODEX_HOME` 与真实进程组清理；implement/review 分别受 `implement_timeout_minutes`/`review_timeout_minutes` 与 lease 剩余时间约束，固定执行 TEA 4.10.3 test-design/automate/test-review/trace，review 使用 `bmad-code-review` 的 `medium`（v7.3+）或 `thorough`（v7.2.1）。失败前按路径/密钥 guardrails 保存 `autopilot-recovery/` 快照，重试恢复、分支刷新与 `--force-with-lease` 均以当前 lease、PR 可信证明和最新 base 重验为条件。成功/失败由自然中文评论与新前缀 marker 表达，暂停、失败达到上限与 `recovery_skipped` 由事件 reducer fail-closed，不创建或写入任何 `autopilot:*` 内部标签。
- 与 `.github/workflows/ci.yml`、Release workflow 及 Story Sync 模板使用同一 `setup-uv` 固定提交；所有 actions 都固定到完整 SHA 并带 tag 注释。

## 扩展新宿主

接入新宿主时遵循以下扩展点：

1. 以 `skills/` 为唯一事实源，为新宿主增加清单或适配器，不复制 skill 内容。
2. 适配器通过 `host-adapter-contract.mjs` 的 `registerSkills` 复用统一的技能发现、frontmatter 解析、注册转换与失败隔离契约；需要自定义注册载荷时只传入 `transform`，不得另写解析器或复制 `SKILL.md`。
3. 新宿主 manifest 的名称与版本必须和 `package.json`、`.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`skills/bmod-bmad-gh/bmod.toml` 保持一致。
4. 更新 `package.json` 的 `files`、入口导出和打包测试，确保新宿主所需文件随包发布，同时继续排除 `tests/`、`_bmad/`、`_bmad-output/` 与 `.github/` 中的开发文件。
5. 增加真实宿主加载 smoke 与静态契约测试，验证真实安装与注册 API，不把 fake-host 输出当作宿主证据；在 `docs/guides/getting-started.md`、`docs/architecture.md`、`README.md` 和 `CONTRIBUTING.md` 记录安装与验证方式。
