# 术语表

本表解释 `bmad-gh` 与 BMAD v7 工单流程中反复出现的术语，术语本身保持英文标识，说明使用简体中文。

| 术语 | 含义 |
|---|---|
| BMAD | 本仓库支持的需求、规划、拆分、开发、评审和回顾方法框架；本仓库仅支持 BMAD v7。 |
| TEA | BMAD Test Architecture Enterprise 可选模块（`bmad-tea@bmad` 4.10.3）；在 bmad-gh 中固定用于测试设计、测试自动化、测试质量评审与 AC/REQ 追踪。 |
| TEA Gate | 固定的 PR 前门禁：实现前用 `bmad-tea-test-design`，实现时用 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN，PR 前用 `bmad-tea-test-review` 与 `bmad-tea-trace`，修复 CONFIRMED 缺口并重跑；缺失、失败或未通过时 fail-closed。人工流程中只有维护者显式 waiver 并记录在 story result/PR 后才可继续，Autopilot 始终拒绝 `WAIVED`。 |
| `{test_artifacts}` | `_bmad/config.toml` 中 `[modules.tea].test_artifacts` 解析出的 TEA 产物目录，默认 `{project-root}/_bmad-output/test-artifacts`；测试设计、自动化、test-review 与 trace 产物只能写在这里，不混入源码目录。 |
| Sofia | BMAD Method 的产品负责人 agent（`bmad-agent-po`），负责把输入拆成 program、initiative、epic、story、spike 或 bug，并维护工单树与 store 发布。 |
| Initiative | 一组相关 epic 和工单的顶层交付范围，通常位于 `_bmad-output/initiative-*/`；在 GitHub Issues store 中映射为 milestone。 |
| Epic | 一组相关 story 的容器，在 GitHub 上表示为带 `epic` 标签的父 issue；可以是 initiative 的子项或独立容器。 |
| Story | 可独立交付的工单单元，对应 story 类型标签；通常由 `bmad-gh-story-build` 在独立 worktree 中实现。 |
| Spike | 用于降低技术不确定性的调研工单，对应 `spike` 标签。 |
| Bug | 已记录缺陷的工单，对应 `bug` 标签；修复前应尽量复现。 |
| ticket tree | `_bmad-output/initiative-*` 下由目录、Markdown 工单、容器文档与 `tickets.toml` 组成的本地规划工作副本与事实源；所有正式工单必须先有 live GitHub Issue，再经统一 `admit/materialize` 建立或关联。 |
| tickets.toml | 容器内的 BMAD v7 索引，保存 initiative、epic 或 entry 的结构、顺序、依赖与工单元数据。 |
| tracker_id | 工单在外部 tracker 中的标识；GitHub Issues store 使用 issue 编号。 |
| remote | 工单在外部 tracker 中的远程地址；GitHub Issues store 下通常是 issue 的网页 URL。 |
| worktree_root | `modules.bmad-gh.worktree_root`，Story Build 创建独立 git worktree 的根目录；本仓库默认 `{project-root}/../bmad-gh-worktrees`。 |
| GitHub Issues store | Sofia 的 GitHub 协作与生命周期入口，以 GitHub Issues、公开标签、sub-issues、blocked-by 与 milestone 表示工单身份；配置位于 `_bmad/custom/ticketing-store-config.toml`，接纳后本地工单树承担规划内容。 |
| 归档 | 已完成 initiative 的全部工单与 GitHub 状态同步完成后，把 `_bmad-output/initiative-*` 移动到 `_bmad-output/.archive/` 的本地保留实践；GitHub Issues 保持关闭记录。 |
| `backlog` | 状态标签，表示工单已发布但尚未领取。 |
| `in-progress` | 状态标签，表示工单已被 agent 领取并开始构建；同时使用 GitHub assignee 协调占用。 |
| `review` | 状态标签，表示 PR 已打开并等待评审或合并。 |
| `epic` | 类型标签，表示父 issue 是 epic。 |
| `story` | 类型标签，表示 story 类型工单。 |
| `spike` | 类型标签，表示调研工单。 |
| `bug` | 类型标签，表示缺陷工单。 |
| `feedback:new`、`feedback:proposed`、`feedback:needs-clarification` | 外部反馈的可配置单一用户可见状态族，只表达未接纳提案生命周期；每 issue 至多一个，不能作为来源或授权依据，也不替代 `story`/`spike`/`bug`/`epic` 类型标签。 |
| 未接纳外部反馈 | 通过外部 Issue Forms 提交、尚无维护者显式接纳映射的 GitHub issue；内容按不可信数据封装，不创建、不选中、不消费工单，Story Build 看不到候选。 |
| Story Sync | `bmad-gh-story-sync` 及其脚本/CI，把 GitHub issue 状态与 assignee 镜像回工单树，并同步/清理 GitHub 状态标签；在本地运行时还会清理已合并 PR 的 worktree，CI 只回写工单并推送提交。 |
| Story Build | `bmad-gh-story-build`，选择就绪工单、领取 issue、创建 worktree、调用 `bmad-build`，并在最后自动调用 Story Open PR 创建关闭 issue 的 PR。 |
| Story Open PR | `bmad-gh-story-open-pr`，推送工单分支、创建或更新 PR、写入 `Closes #N`（跨仓源为 `Closes owner/repo#N`）并应用共享标签；通常由 Story Build 自动调用，也可手工执行。 |
| Story Review | `bmad-gh-story-review`，在现有 PR 上追加 `bmad-code-review`、修复确认问题并推送。 |
| Story PR Check | `bmad-gh-story-pr-check`，在手动 Story worktree 中只读查询当前 PR 的 CI，输出 `green|pending|failed|timeout|no-checks`、失败检查名称/链接/安全摘要与下一步建议；默认单次检查或不超过 60 秒短等待。 |
| Story Sync Content | `bmad-gh-story-sync-content`，使用 `tickets.py body` 把本地工单 title/body 安全单向同步到 GitHub Issue；支持 `--dry-run`/`--check`，在远端人工编辑、双改或缺失基线分歧时报告冲突。 |
| GitHub Ops | `bmad-gh-github-ops`，共享 GitHub/CI 模块与最小原子 CLI，开放 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment` 五个低风险动作。 |
| `ownership` / `stop_after` | Story Build 的显式外部编排交接参数：声明谁拥有后续副作用，以及 bmad-gh 应在 `claim`、`worktree` 或 `build` 后停止；默认不传时行为不变，不使用持久化 marker。 |
| `no-checks` | PR 没有任何 `statusCheckRollup` 项时的独立状态；它不等于 `green`，必须提示确认 CI 与分支保护配置。 |
| 内容同步基线 | `_bmad-output/.bmad-gh/issue-content-state.json` 中按 issue repo 与编号保存的 title/body/content SHA-256；只用于检测远端人工编辑和本地/远端同时变化，不保存正文，也不切换执行模式。 |
| Story Setup CI | `bmad-gh-story-setup-ci`，安装或刷新 `.github/workflows/bmad-story-sync.yml` 与 `.github/scripts/bmad-story-sync.mjs`。 |
| Story Context | `bmad-gh-story-context`，内部解析项目根、worktree、工单树、store 配置和分支所属工单的共享 skill。 |
| BMAD Autopilot | bmad-gh 默认集成的 issue-first Intake 与受控消费能力，由策略引擎、GitHub Actions workflow、租约、命令授权和 Codex consume 组成。 |
| Story Setup Autopilot | `bmad-gh-story-setup-autopilot`，默认安装器的检查、刷新、修复与显式关闭入口：保留已有策略/自定义文件，说明权限与密钥，并支持 `--disabled`/`--enable`。 |
| 一仓一策 | 每个仓库固定在 v2 `_bmad/custom/gh-intake.toml` 维护一份团队共享策略，并在计划中输出其 `policy_hash`；旧 `gh-autopilot.toml` 仅兼容加载。 |
| `observe` / `assist` / `auto` | Autopilot 三种模式：`observe` 不自动改 issue/不消费；`assist` 仅在授权 `/bmad run` 后消费；`auto` 在时间窗、并发与 guardrails 内自动消费。 |
| lease（租约） | 领取 issue 时写入的审计评论；可见正文以自然中文说明尝试次数、预计完成时间与模型，顶部 HTML marker 保存 `run_id`、时间戳、TTL、策略 hash 与模型 profile。活跃租约防止重复消费，consume 失败或超时会写入终态 marker 释放当前租约，过期租约自动回收。 |
| `implement_timeout_minutes`、`review_timeout_minutes`、`execution_timeout_minutes` | implement 与 review 各自独立的 Codex 阶段预算；二者都必须为正整数且严格小于 `lease_ttl_minutes`，实际可用时间为 `min(阶段预算, max(0, 当前租约剩余时间 - 清理余量))`；清理余量按本次租约预算的 10% 计算并限制在 2 秒至 2 分钟之间，用于超时后的恢复与释租。本仓与安装模板使用 `lease_ttl_minutes = 180`、implement `90`、review `60`；旧 `execution_timeout_minutes`（默认 `45`）仅作为未显式配置阶段预算时的回退。超时、崩溃或父进程收到停止信号时终止整个 Codex 进程组、清理临时 `CODEX_HOME`；有允许路径内的现场时先保存到独立 `autopilot-recovery/` 分支，再按失败恢复路径释放租约。 |
| model profile | `models.profiles` 中的模型配置（provider、model、review_model、base_url、api_key_env、reasoning_effort、wire_api 等），由 `models.roles` 映射到 triage/plan/implement/review。 |
| schedule window | `[[schedule.windows]]` 定义的带 IANA 时区、`days` 或 `dates` 选择器、起止时间与 model profile 的时间窗；`end = "24:00"` 可表达半开全天窗口，`dates` 按 window 的本地日历日期生效并在重叠时优先于周期窗口，支持跨年、跨午夜、多窗口与 DST。 |
| DeepSeek 峰谷时段 | DeepSeek 官方按北京时间计价的时段：周一至周五（不含中国法定节假日）`09:00–12:00`、`14:00–18:00` 为高峰，其余时段、周末全天与中国法定节假日全天为空闲，空闲价格为高峰的一半。 |
| 法定节假日窗口 | 按国务院办公厅年度放假通知列出的 `dates` 全天窗口；只列放假日，不含调休上班日。即使周末被安排为调休上班日，也按 DeepSeek 规则仍属于周末空闲。 |
| `/bmad` 命令 | 受 `command_users` 授权约束的 issue 评论命令：`status|run|pause|resume|retry|drop|accept|model <profile>`。 |
| auto_merge guardrails | `auto_merge = true` 时必须同时满足 CI 绿灯、非 draft、无冲突、目标默认分支、可信同仓库所有权及 `allowed_paths`/`forbid_paths`/`max_changed_files` 检查；合入默认分支后由同一 plan 使用现有 `GITHUB_TOKEN` 关闭关联 issue 并回写 `done`。 |
| 临时 `CODEX_HOME` | consume 为选定 profile 生成的隔离 Codex 配置目录；只记录 `api_key_env` 名称，不写入密钥值，并在运行后清理。 |
| OpenCode v2 | 本仓库支持的 OpenCode 宿主版本；通过 `.opencode/plugins/bmad-gh.js` 的 `setup(ctx)` 与 `ctx.skill.transform` 注册 skills。 |
| Codex plugin | 由 `.codex-plugin/plugin.json` 与 `.agents/plugins/marketplace.json` 声明的 Codex 插件入口，直接从 `skills/` 发现 skill。 |
| bmod | BMAD v7 模块记录格式；本仓库使用 `skills/bmod-bmad-gh/bmod.toml` 声明 `bmad-gh` 模块、成员 skill、依赖和配置问题。 |
