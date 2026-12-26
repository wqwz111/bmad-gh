# BMAD Autopilot

> 文档入口：[文档索引](../README.md) · [配置参考](configuration.md) · [仓库 README](../../README.md)

BMAD Autopilot 是可选扩展，用于让 BMAD 管理的仓库按一仓一策自动消费 GitHub Issues。它不替代 Sofia 的规划或 `bmad-build` 的实现；review 由代理独立执行，人工参与只在人工闸门触发或显式关闭自动合并时介入。Autopilot 把 issue 同步、队列选择、租约、Codex 调用、命令授权、PR 生命周期和自动合并 guardrails 放到同一个可审计流程中。

## 一仓一策

策略路径固定为 `_bmad/custom/gh-autopilot.toml`，属于团队共享配置，应提交到仓库。策略校验、计划、生命周期处理与 consume 都读取同一文件，并在报告中输出 SHA-256 `policy_hash`：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run
```

默认模板包含以下核心字段：

| 字段 | 说明 |
|---|---|
| `enabled`、`mode`、`timezone` | 总开关、运行模式（`observe` / `assist` / `auto`）与默认 IANA 时区。 |
| `intake.mode`、`require_labels`、`issue_edit` | 新 issue 进入/同步工单树的规则（`off` / `labeled` / `milestone` / `all`）与编辑冲突处理（`sync` / `warn` / `pause`）。默认 `labeled` 模式以 BMAD 标准类型标签 `story` 接纳新 issue，不依赖自定义 `bmad` 标签。 |
| `consume.statuses` | 可消费的 BMAD tickets 状态；默认 `backlog` 与 `ready`，其中 `ready` 对应 `tickets.py next` 的 `ready_to_start`。 |
| `consume.max_parallel`、`max_daily_runs` | 并发消费上限与按策略时区计算的每日运行上限。 |
| `consume.max_attempts`、`lease_ttl_minutes`、`execution_timeout_minutes`、`retry_backoff_minutes` | 最大尝试次数、租约 TTL、Codex implement/review 共享执行预算与失败退避；执行超时必须为正整数且严格小于租约 TTL（升级使用 `lease_ttl_minutes <= 45` 的旧策略时需显式配置更小值）。 |
| `consume.scope_labels`、`exclude_labels` | 可选的额外范围标签与排除标签。默认 `scope_labels = []`，已映射到工单树的 issue 无需 `bmad` 标签即可消费，但仍遵守排除标签、状态、assignee、`hitl` 与 blocked 约束。 |
| `consume.auto_merge`、`require_ci_green`、`ci_timeout_minutes` | 自动合并开关（安装模板默认关闭，本仓策略开启）、CI 绿灯要求与超时；自动合并还会校验同仓库/可信作者（Autopilot、可信 bot，或匹配 Autopilot success run；记录 `policy_hash` 时须与当前策略一致）、非 draft、无冲突、合并前重新读取的 head commit、路径 guardrails 与重新读取的 CI/合并状态。 |
| `consume.max_changed_files`、`allowed_paths`、`forbid_paths` | 改动规模与路径 guardrails。 |
| `consume.command_users` | `/bmad` 评论命令权限：`maintainers`、`collaborators` 或 `any`。 |
| `models.roles`、`models.profiles` | `triage` / `plan` / `implement` / `review` 到模型 profile 的映射；profile 支持 `provider`、`model`、`review_model`、`base_url`、`api_key_env`、`reasoning_effort`、`wire_api` 与独立联网搜索能力。consume 实际执行 implement 与 review 两个 Codex 阶段，review 阶段使用 `review_model`。 |
| `schedule.tick`、`on_outside_window`、`fallback_profile`、`allow_inflight_finish` | 调度周期、窗口外动作（`pause` / `fallback` / `run`）、回退 profile 与在途运行是否允许完成；schedule 事件按策略时区校验 `tick`（Actions 的最小触发间隔仍由 workflow cron 决定）。 |
| `[[schedule.windows]]` | 可重复的时间窗，包含 `name`、`timezone`、`start`、`end`、`model_profile`，以及 `days` 或 `dates` 至少一个选择器；`end = "24:00"` 表示半开全天窗口，`dates = ["YYYY-MM-DD", ...]` 按 window 的 IANA 时区本地日期生效，并与周期窗口重叠时优先匹配。支持跨午夜、跨年日期列表与 DST。 |

## DeepSeek 峰谷时段规则

按 DeepSeek 官方中文与英文定价页在 **2026-12-25** 核实的规则，模型名保持 `deepseek-flash`（当前版本 `DeepSeek-V4.1-Flash-1214`）与 `deepseek-v4-pro`（当前版本 `DeepSeek-V4-Pro-0813`），无需修改 `models.profiles.deepseek` 中的模型名。

- **高峰时段**：北京时间（`Asia/Shanghai`）周一至周五（不含中国法定节假日）`09:00–12:00` 与 `14:00–18:00`。策略保留 `on_outside_window = "pause"`，因此高峰时段不选择、不消费 issue。
- **空闲时段**：空闲价格为高峰的 5 折；工作日 `00:00–09:00`、`12:00–14:00`、`18:00–24:00`，以及周末全天和中国法定节假日全天。周末即使属于国务院调休上班日，仍按 DeepSeek 官方“周末全天”规则视为空闲。
- **本仓与模板**：本仓库 `_bmad/custom/gh-autopilot.toml` 当前使用 `mode = "auto"` 且 `auto_merge = true`；安装模板 `skills/bmad-gh-autopilot/assets/gh-autopilot.toml` 仍默认 `mode = "observe"` 且 `auto_merge = false`。真实 consume 前必须配置 GitHub Actions secret `DEEPSEEK_API_KEY`。
- **节假日维护**：模板与本仓策略已按国务院办公厅 2026、2027 年放假通知列出放假日（不含调休上班日），并用全天的 `dates` 窗口表达；后续年份需维护者按国务院办公厅年度通知更新。

官方来源：

- [DeepSeek 模型与价格（中文）](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)
- [DeepSeek Models & Pricing（英文）](https://api-docs.deepseek.com/quick_start/pricing)
- [国务院办公厅关于 2026 年部分节假日安排的通知](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm)
- [国务院办公厅关于 2027 年部分节假日安排的通知](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)

DeepSeek 官方价格与峰谷时段可能调整，修改窗口前请核对官方最新公告，并按仓库需要维护 `[[schedule.windows]]`。

模板与本仓策略直接使用仓库已有的 BMAD 标准类型标签：`intake.mode = "labeled"`、`intake.require_labels = ["story"]`、`consume.scope_labels = []`。带 `story` 标签的新 issue 会被接纳；无标签或只有旧 `bmad` 标签的 issue 不会被误接纳；已经进入工单树并映射到 issue 的工单无需额外的 `bmad` 标签即可消费。仓库仍可按需调整 `intake.require_labels` 与 `consume.scope_labels`。

`deepseek` profile 默认配置为 `provider = "deepseek"`、`model = "deepseek-flash"`、`review_model = "deepseek-v4-pro"`、`base_url = "https://api.deepseek.com/"`、`api_key_env = "DEEPSEEK_API_KEY"`、`wire_api = "responses"`。引擎只把 `DEEPSEEK_API_KEY` 环境变量名写入临时 `CODEX_HOME/config.toml`，不写密钥值；只有 consume 进程接收对应密钥，其他 `*_API_KEY` 会被移除。

时间窗外的行为由 `on_outside_window` 控制：`pause` 不选择新 issue；`fallback` 使用 `fallback_profile`；`run` 使用 `models.roles` 映射。`--now` 可注入 ISO 时间用于本地和测试验证；`schedule.tick` 通过策略时区校验，未到 tick 的 schedule 运行不会选择新 issue。

`issue_edit` 编辑冲突处理不会静默覆盖工单正文：首次记录 issue 内容基线时只写入隐藏 marker，不发可见评论；相同 `source_hash` 的后续 plan 不重复评论。`sync` 仅在标题或正文变化时发一条自然中文说明并继续同步状态/assignee 元数据，`warn` 评论提醒，`pause` 添加 `autopilot:paused` 并暂停消费。

## observe / assist / auto 差异

| 模式 | 计划与同步 | GitHub issue 写入 | 消费行为 |
|---|---|---|---|
| `observe` | 生成计划、队列与同步报告 | 不自动修改 issue | 永不执行 consume；安装模板默认模式。 |
| `assist` | 执行同步、授权命令与租约管理 | 只执行受控同步/命令动作 | 仅消费已由授权 `/bmad run` 批准的 issue。 |
| `auto` | 执行同步、命令、租约与调度选择 | 执行受控标签、评论与生命周期动作 | 在时间窗、并发、每日上限、依赖与 guardrails 内自动消费。 |

`--dry-run` 在任何模式下都不修改 GitHub issue、工单文件或调用 Codex；`mode = "observe"` 不会写 issue，也不会触发 consume。

本仓库当前 `_bmad/custom/gh-autopilot.toml` 使用 `mode = "auto"` 且 `auto_merge = true`，而安装到新仓库时的默认模板仍为 `mode = "observe"` 且 `auto_merge = false`；两者除 `mode`、`consume.auto_merge` 与说明注释外保持同一策略结构。

## PR 正文

新 PR 的正文由确定性中文模板生成：顶部写入带正确仓库前缀的 `Closes #N`，随后包含 `## 概要` 与按改动文件或目录聚合、超长自动截断的 `## 主要改动`；仅当改动包含测试或检查文件时补充保守的 `## 验证` 说明，不记录未确认的通过结果。正文不写入 `Run ID`、`policy_hash`、模型 profile、旧版 `## Autopilot` 元数据或内部 marker/JSON。

复用已有 PR 时，检测到旧模板标志（`## Autopilot`、`Policy hash:`、`Run ID:`、`Model profile:` 或 `Automated BMAD implementation`）会自动替换为新版中文正文；不含这些标志的人工正文保持不变，只在缺少关闭引用时补充 `Closes #N`，避免重复追加。

## 自主执行与人工闸门

完整的自主执行前提、人工闸门、HITL 语义与策略字段对应见 `skills/bmad-gh-autopilot/references/autonomy-model.md`。该参考只说明现有行为，不改变引擎、workflow 或模板默认值。

### 自动执行前提

开始自动执行前，工单必须已细化并具备可验证的验收条件，没有阻塞性开放问题；`after`/blocked-by 等依赖已满足，`tickets.py next --synced` 能把它识别为 `ready_to_start`。新 intake issue 需满足 `intake.mode` 与 `require_labels`；已映射工单带有效 `tracker_id` 时无需额外 intake 标签，但仍需满足状态、scope/exclude 标签、assignee 与 `hitl` 约束。同时必须不存在租约冲突、人工 assignee、`autopilot:paused`/`autopilot:failed` 或命中 `consume.exclude_labels` 的标签，并满足路径/规模/并发/租约/超时/模型 guardrails。

风险为低或中时才进入默认自主路径。高风险、安全、迁移或共享契约变更必须通过 `hitl=true`、排除标签、暂停策略或人工批准编码为人工闸门；当前策略 schema 没有独立 `risk` 放行字段，引擎本身不读取工单 `risk` 字段。

### 受控无人值守路径

当 `mode = "auto"`、工单 `hitl=false`、风险为低/中、依赖与 guardrails 均满足、`auto_merge = true` 且 `require_ci_green = true` 时，正常无人交付路径为：issue → consume → build → review → PR → CI 绿灯 → auto_merge → Story Sync 回写 `done`。这条路径无需人工闸门；`auto_merge = false` 时交付停在 PR 与 CI 之后，等待人工合并。

### 人工闸门

guardrail 违反、CI 失败/超时等可重试失败会先按 `retry_backoff_minutes` 自动重试；合并前 head 变化会跳过当次合并并在后续计划重新读取状态。以下情况会直接阻断或升级为人工闸门：`hitl=true` 且未获授权 `/bmad run`；高风险/安全/迁移/共享契约未获策略与维护者放行；工单未细化、存在阻塞问题或依赖未满足；guardrail 违反或 CI 失败/超时超过重试或达到 `max_attempts`；PR 冲突未解除、head 变化后仍无法通过校验或 lease 恢复出现 `recovery_skipped`；策略处于 `mode = "assist"`；issue 带 `autopilot:paused` 或命中 `consume.exclude_labels`（安装模板包含 `needs-human`）。

`hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。`hitl=true` 的 issue 可由授权 `/bmad run` 提供人工批准；`hitl=false` 不会绕过依赖、排除标签、租约或路径 guardrails。

### Review 与人工参与

review 与人工参与解耦。BMAD v7.3+ 的 `bmad-agent-dev`/`bmad-code-review` 默认 `review=medium`，高风险使用 `review=high`；BMAD v7.2.1 与 Story Build/Autopilot 的 `bmad-build` 路径只接受 `none|quick|thorough|auto`，常规评审按风险选择 `quick` 或 `thorough`，不直接传 `medium`/`high`。`bmad-gh-story-review` 追加一轮评审时不会自动提升默认 `medium`，高风险变更仍需确保 high 或对应的 thorough 级评审。`gh-autopilot.toml` 不设置 review depth；Autopilot 的 implement 与 review 两个 Codex 阶段由对应 profile 独立执行。`bmad-agent-dev auto` 正常停在 `built`，端到端无人交付由 Autopilot 的 `auto_merge` 与 Story Sync 完成。

安装模板保持保守默认 `mode = "observe"`、`auto_merge = false` 与 `require_ci_green = true`；维护者审阅 `--check`、`plan --dry-run`、密钥与 guardrails 后显式配置，才进入受控无人值守交付。

## 支持的全部场景

| 场景 | Autopilot 行为 |
|---|---|
| 新建 issue | 按 `intake.mode` 与 `require_labels` 判断是否接管/同步；默认只接纳带 BMAD 标准 `story` 标签的 issue，不使用自定义 `bmad` 标签；可建立工单、写入 `tracker_id`/`remote`/状态/assignee 并记录审计。 |
| 编辑 issue | 按 `source_hash` 比较内容；首次静默记录 marker，相同内容不重复评论；内容变化时按 `issue_edit = sync | warn | pause` 发出自然中文说明，不静默覆盖工单或丢弃编辑。 |
| 标签/assignee 变更 | 校正多余或缺失的状态标签，并将 issue assignee 镜像到工单；排除标签与 scope 标签参与选择。 |
| 选择可消费工单 | 遵守 `tickets.py next --synced`、`after`/blocked-by、`hitl`、assignee、状态、标签、活跃租约、并发上限、每日上限和时间窗；按 `tickets.py next` 顺序、FIFO 创建时间与 issue 编号确定性排序。 |
| 领取与租约 | 添加 `in-progress`、assignee 与自然中文领取评论，说明第几次尝试、预计完成时间与模型；`run_id`、时间戳、TTL、策略 hash 与模型 profile 保留在评论顶部 HTML marker 中供审计与解析。plan/consume 识别 GitHub Actions 的 `github-actions` 与 `github-actions[bot]` 评论作者，重复触发不会重复领取。 |
| 租约超时/重试 | 过期租约自动回收；consume 校验、Codex 超时、子进程崩溃或执行失败会先终止遗留进程组、刷新确认当前租约是唯一活跃租约，再释放租约、移除 `in-progress`/`review` 且保留人工 assignee；未达上限时从失败完成时刻起退避回到 `backlog`，达到 `max_attempts` 后添加 `autopilot:failed` 并暂停。失败评论用自然中文说明原因、是否重试、下次时间与人工下一步，技术摘要放入折叠详情。refresh 失败、存在其他活跃租约或所有权不匹配时记录 `recovery_skipped`；终态 `run_id` 不会被 Actions 重跑复用。 |
| 消费执行 | 在独立 worktree/分支中调用真实 Codex CLI 非交互模式：implement 阶段结合 BMAD skills 完成计划、实现与本地提交，review 阶段调用 `bmad-code-review` 并使用 `review_model`。两个阶段共享 `execution_timeout_minutes` 执行预算且受租约剩余时间约束；超时、崩溃或父进程收到停止信号时终止整个子进程组，不在后台继续持有工作树或写入文件。guardrails 通过后由 Autopilot 推送、创建带 `Closes #N` 与新版中文介绍正文的 PR、标签与 `review` 状态，并在 report/artifact 中保留脱敏后的阶段与输出摘要。 |
| PR 合并 | 对应 issue 以 completed 关闭后按 Story Sync 相同字段回写 `done`，生成 epic 完成报告与清理建议。 |
| PR 关闭未合并 | 工单退回 `backlog`、移除 `review`/`in-progress`、记录失败与退避，并输出 worktree/分支清理建议。 |
| CI 失败/超时 | 记录失败并按剩余尝试次数重试或暂停/标记失败。 |
| 自动合并 | 仅 `auto_merge = true`、同仓库/可信作者（Autopilot、可信 bot，或匹配 Autopilot success run；记录 `policy_hash` 时须与当前策略一致）的 PR、CI 绿灯、非 draft、无冲突、路径 guardrails 通过，并在合并前重新确认 head commit 未变化时执行；`gh pr merge` 使用 `--match-head-commit`。安装模板默认关闭，本仓库已开启。 |
| completed 无 merged PR | 默认发出警告并暂停；可用策略 `accept_unmerged_close` 或授权 `/bmad accept` 处理。 |
| not planned / 非工单关闭 | not planned 镜像为 `dropped` 并清理标签；非工单关闭 issue 清理状态/内部标签。 |
| issue reopen | 恢复 `backlog` 并同步工单状态，清除暂停/失败标记后重新入队。 |
| epic 完成与清理 | 输出完成 epic 报告以及 worktree/分支清理建议；不会在未确认时强制删除脏工作区。 |

## 人工命令与权限

仅 `command_users` 授权作者可执行：

| 命令 | 行为 |
|---|---|
| `/bmad status` | 评论 issue、工单、调度与租约状态。 |
| `/bmad run` | `assist` 模式下批准消费，或为 `hitl` issue 提供人工批准。 |
| `/bmad pause` / `/bmad resume` | 暂停或恢复自动消费。 |
| `/bmad retry` | 清除失败状态并允许立即重试。 |
| `/bmad drop` | 以 not planned 关闭并同步为 `dropped`。 |
| `/bmad accept` | 接受无 merged PR 的 completed 关闭。 |
| `/bmad model <profile>` | 为当前 issue 选择已有模型 profile。 |

未授权命令会被忽略，不改变消费状态，并记录到 plan JSON 的 `commands.ignored` 与审计评论。

## 安全边界

- issue 标题与正文按不可信数据处理，在 Codex prompt 中与系统指令明确隔离；内部 HTML 状态 marker 只接受已知 GitHub Actions 登录（`github-actions`、`github-actions[bot]`）或当前执行令牌 viewer，缺失作者、普通 contributor、`command_users = "any"` 与仅凭关联身份均不能伪造 marker；`/bmad` 命令授权单独校验并绑定真实 source comment ID；评论命令只取首行命令，代码块或引用中的文本不会执行。
- 模型密钥只在 consume 注入；plan 不接收密钥；临时 `CODEX_HOME/config.toml` 只包含 `env_key` 名称，不包含密钥值。Codex 子进程使用最小环境白名单，不继承 `GH_TOKEN`、`GITHUB_TOKEN`、Actions 凭据或未选中的模型密钥；`HOME` 指向隔离临时目录。
- `api_key_env` 不得填写 `GH_TOKEN`、`GITHUB_TOKEN` 或 `ACTIONS_*` 等 GitHub/Actions 凭据变量名，策略校验会直接拒绝。
- consume checkout 使用 `persist-credentials: false`；Codex 结束并通过 guardrails 后，仅父进程通过临时 `GIT_ASKPASS` 使用 `GH_TOKEN` 推送，不把 token 写入 `.git/config`。
- 推送前校验 `max_changed_files`、`allowed_paths`、`forbid_paths`；通过 `git diff --no-renames -z` 与 PR files API 检查重命名前后路径和非 ASCII 路径；违反 guardrails 时不推送、不创建 PR。
- 默认 `forbid_paths` 保护 Autopilot 控制面与 CI（`_bmad/custom/gh-autopilot.toml`、`.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`、`.github/workflows/ci.yml`）；需要自动修改这些文件的仓库必须显式调整策略。
- workflow 采用 `contents: write`、`issues: write`、`pull-requests: write` 权限、per-repo 单实例 concurrency、`plan` job outputs 到动态 consume matrix 与固定版本/setup-uv pin；`mode = observe` 不执行 consume，observe/无效策略下的 plan 失败处理器也不会修改 issue。
- 工作流写入 `$GITHUB_STEP_SUMMARY` 并上传 plan/consume JSON artifact（报告原子替换，避免半写文件）；`AUTOPILOT_GITHUB_TOKEN` 只用于 git push 与 PR 创建，issue/comment/lease/run marker 仍使用 `GITHUB_TOKEN` 身份（未设置时使用本地 `gh` 登录，不借用该 secret）；consume 报告带有 `recovery_skipped` 时 workflow 不修改 issue，失败仅在报告缺失或终态失败时补 `autopilot:failed`，失败步骤会先不区分大小写地确保该标签存在且不使用 `--force`；已有有效结构化报告时 workflow 不重复发表兜底评论，报告缺失、损坏或不可解析时才发一条带 `audit` marker 的自然中文兜底，按 marker 跨运行去重并提示人工检查后 `/bmad retry`。可重试失败由引擎按退避退回 `backlog` 并保留重试。同步工单时发送给 `tickets.py mirror` 的载荷只保留其接受的字段，不携带内部 `container`。

## Autopilot 测试与排障

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs
```

- 策略校验失败：命令会非零退出并列出字段路径与中英文原因；先修正 `_bmad/custom/gh-autopilot.toml`。
- 时间窗外不消费：检查 `schedule.on_outside_window`、窗口 IANA 时区、`dates` 本地日期与 `--now`；北京时间工作日 10:00 属于高峰，12:30 属于空闲。必要时使用 `fallback`/`run` 或多窗口。
- 队列为空：检查 `tickets.py next --synced`、`after`/blocked-by、`hitl`、assignee、`exclude_labels`（默认 `scope_labels` 为空）、租约、`max_parallel` 与 `max_daily_runs`；新 issue 还需带标准 `story` 标签才会进入 intake。
- 模型调用失败或耗时过长：确认 consume job 已注入所选 profile 的 `api_key_env` secret，检查 `execution_timeout_minutes` 是否小于 `lease_ttl_minutes`，并从 consume artifact 的 `execution.stages` 查看失败阶段与脱敏输出摘要；密钥值不会出现在日志、策略、评论或配置中。
- observe 未消费：安装模板的预期行为；必须在审阅 dry-run 计划、配置 `DEEPSEEK_API_KEY` 后由维护者切换到 `assist` 或 `auto`。本仓库策略当前已是 `mode = "auto"` 且 `auto_merge = true`，高峰或 `autopilot:paused` 状态下仍不会消费。
- 重试未发生：`will_retry = true` 的失败由引擎按 `retry_backoff_minutes` 退回 `backlog`，workflow 不会添加 `autopilot:failed`；达到 `max_attempts` 后才标记失败。
- PR 未自动合并：确认 PR 位于当前检出仓库、由 Autopilot/可信 bot 拥有（或匹配 Autopilot success run；记录 `policy_hash` 时须与当前策略一致）、CI 为 green、非 draft、无冲突、head commit 自检查后未变化，且 changed files（含重命名前路径）通过 guardrails；合并命令固定使用 `--match-head-commit`。
