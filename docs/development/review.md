# 评审指南

本指南用于人工评审和 BMAD 自动评审。评审目标是发现真实缺陷、契约漂移和验证缺口，不以风格偏好代替可复现证据。

## 评审顺序

1. **先读 diff 和测试**：查看相对基线的完整 diff、未跟踪任务文件、受影响调用方和新增/修改的测试；先理解行为变化，再看作者说明。
2. **确认检查证据**：核对 `npm run check`、`npm test`、BMAD v7 validators、`resolve_config.py --check`、`resolve_customization.py --check` 的真实命令和退出结果。测试必须真实通过；未运行的检查必须标记为未验证，不能用静态阅读代替。
3. **检查可复现缺陷**：对每个发现给出文件/行号、触发条件、影响和最小修复；区分已确认（CONFIRMED）、合理待证（PLAUSIBLE）与已驳回（REFUTED）。
4. **查看覆盖缺口**：确认评审人实际检查了哪些文件、调用方和边界；缺失的必需视角不能以“未发现问题”代替。

## 核心评审标准

- **版本一致性**：当前版本在所有版本声明中一致，包括 `.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`package.json`、`package-lock.json` 与 `skills/bmod-bmad-gh/bmod.toml`；不得混入过期版本。
- **宿主边界**：`skills/` 是唯一事实源；Codex 清单、OpenCode v2 adapter 和 BMAD 模块不得复制或分叉 skill 内容；不得残留旧宿主标记或旧调用语法。
- **共享场景与自主执行参考**：可分发 BMAD 场景规范以 `skills/bmad-gh-story-context/references/bmad-scenarios.md` 为准，`docs/guides/bmad-scenarios.md` 只保留人读入口；Autopilot 自主执行前提、HITL 与人工闸门以 `skills/bmad-gh-autopilot/references/autonomy-model.md` 为准。核对场景名称、版本映射、review 默认、规则模板与模板保守默认一致，且文档和 skills 不残留按编号划分任务的旧表述。
- **中文文档与产物**：新增或修改的仓库文档、spec、plan、review 记录和 result 文档使用简体中文；代码、命令、标识符、路径、分支名、标签名和提交类型前缀保持原文。
- **上游引用泄漏**：除 README 中受测试约束的参考章节外，production files 与新增文档不得出现原始上游仓库、原参考作者或通用仓库所有者占位符。
- **Story Sync 与 CI**：`.github/workflows/bmad-story-sync.yml` 与 `.github/scripts/bmad-story-sync.mjs` 必须和 `skills/bmad-gh-story-sync/` 内模板/脚本逐字节一致；workflow 只在 `issues` 的 `closed` 事件且 `state_reason == 'completed'` 时运行，权限包含 `contents: write`、`issues: write`、`pull-requests: read`；与 `.github/workflows/ci.yml` 使用相同 `setup-uv` 固定提交。`.github/workflows/ci.yml` 的 push 与 pull_request 分支过滤必须是 `['**']`，确保 `story/*` 等带 `/` 分支触发主 CI `check`，且不得借此改变既有 action pin、权限或检查内容。
- **BMAD Autopilot 策略与安全**：`_bmad/custom/gh-autopilot.toml` 是唯一一仓一策；本仓库当前策略使用 `mode = "auto"` 与 `auto_merge = true`，安装模板必须保持 `mode = "observe"` 与 `auto_merge = false`；两者通过 `[intake.type_labels]` 映射 `story`/`spike`/`bug` 叶子类型与 `epic` 容器类型，并以 `[intake.triage].mode = "opt_in"`、显式 opt-in 标签、仓库所有者（owner）/成员（member）作者白名单和确定性规则处理缺类型标签 issue，不默认补 `story`，不把 `epic` 建成叶子工单，不调用模型。`require_labels` 与 `intake.mode` 保持旧语义；`scope_labels = []` 消费已映射工单，不依赖自定义 `bmad` 标签；真实消费需配置 `DEEPSEEK_API_KEY`。自动合并仍须满足 CI 绿灯、同仓库/可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 且 `status: succeeded`、`pr == pr.number` 的可信 run marker；策略 hash 变化不否定历史 PR，head branch 必须匹配对应 ticket）、非 draft、无冲突、路径 guardrails 与合并前 head commit 重验；`execution_timeout_minutes` 必须为正整数且严格小于 `lease_ttl_minutes`；本仓与模板将租约设为 180 分钟、执行预算设为 120 分钟，以容纳 BMAD high review 的独立多代理评审。DeepSeek 规则须反映 2026-12-25 核实的官方峰谷：北京时间工作日 `09:00–12:00`、`14:00–18:00` 高峰不消费，其余工作日时段、周末全天与国务院办公厅 2026/2027 年放假日全天空闲；后续年份须由维护者更新。检查 `--check`、`24:00` 全天窗口、`dates` 本地日期/跨年、跨午夜/DST、固定 `--now` 峰谷与节假日求值、`observe|assist|auto`、`pause|fallback|run`、租约/并发/真实每日尝试上限（`pr-*` 合成失败 marker 不计入且同 `run_id` 去重）/退避、`max_attempts`、执行超时、路径 guardrails、自动合并约束与命令权限。
- **Autopilot 消费与评论边界**：模型密钥只能注入 consume；临时 `CODEX_HOME/config.toml` 只能写 `api_key_env` 名称，不能包含密钥值；`AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、`BMAD_GH_GIT_TOKEN` 不得作为 `api_key_env`；issue 正文、PR 检查名称/结论/链接与上一轮错误摘要都必须按不可信数据处理，prompt 必须转义、截断并与系统约束隔离；可见评论中的检查名称与结论码使用安全 inline code，marker JSON 转义 `<`/`>`/`&`；Codex 子进程不得继承 `GH_TOKEN`/`GITHUB_TOKEN` 或未选中的模型密钥，`gh`/`uv`/普通本地 `git` 子进程也使用清理后的环境，父进程只通过临时 `GIT_ASKPASS` 执行 `git fetch`/`git push`。consume job 必须在工具安装后、`Consume selected issue` 前按锁文件安装仓库依赖（`package-lock.json` → `npm ci`；pnpm/Yarn Berry 通过显式固定 `corepack@0.37.0` 或仓库 `yarnPath` 执行 frozen/immutable 安装，Yarn Classic 使用 Yarn 1，无锁文件明确跳过，缺少可验证 Yarn Berry 版本或安装失败时使 job 失败）；紧随其后的 preflight 恢复步骤只注入 `GH_TOKEN`，调用引擎刷新确认 plan lease 后写入失败报告、移除 `in-progress`/assignee 并按退避回到 `backlog` 或标记 `autopilot:failed`，不得向安装或恢复步骤注入 model secrets 或调用 Codex。引擎仅在 worktree 的 Git 忽略规则覆盖 `node_modules/` 时把根检出依赖对账到工作树，每次复用补齐/更新/清理链接并把 workspace symlink 重映射到 worktree 内对应路径，确保 Codex 可实际运行 `npm test` / `npm run check` 且不污染改动集；Yarn PnP 必须以 `dependency_install_failed` fail-closed。历史或部分 failed marker 缺少 `error_summary` 时必须从可信前导 marker 评论的 `<details>/<pre>` 提取、清理、截断恢复，缺少 `failure_kind` 时才从安全的 `pr-*` run_id 推断 `failure_type`，无法恢复的 `failed_checks` 保持空数组，不得伪造检查详情。implement/review 调用不得禁用 Codex 子代理或 `multi_agent_v2`；prompt 必须要求按已安装 BMAD v7 skill 执行独立多代理评审（宿主确实不提供 subagent 工具时才按 BMAD 规则记录 fallback），并保留不 push/PR/merge 与 guardrails。重试 consume 必须先 fetch `origin/<baseBranch>`，新分支从最新远端 base 切出，复用已有远端/PR 分支须验证 open、同仓库、可信 Autopilot、同 base/head，再合入最新 base；冲突时 abort merge，push 前再次重验 PR，只有 guardrails 与重验通过才可用绑定旧远端 head SHA 的 `--force-with-lease` 重建推送，并发失败时恢复本地分支；人工/跨仓库/缺字段/远端无 PR fail-closed 且仍释放租约。implement/review 共享绝对截止时间：`execution_timeout_minutes`（本仓与模板为 120 分钟，租约 TTL 为 180 分钟）且不超过租约剩余时间；超时、崩溃或父进程收到 `SIGTERM`/`SIGINT` 必须终止整个子进程组（含 SIGKILL 升级），释放租约与 `in-progress`，按退避、`max_attempts`、issue 开关状态、排除标签与人工 assignee 决定重试或暂停，且不得让遗留进程继续持有工作树或写入；report/artifact 的阶段输出摘要必须先脱敏再截断，并保留关键阶段。失败原因必须由结构化错误码决定，不能被 Codex 输出文本伪造。所有 GitHub issue 评论使用自然中文并说明原因与下一步，顶部 HTML marker 的格式和解析保持兼容；可见主内容不得裸露 `Run ID`、`policy_hash`、`retry_after` 等英文键值，成功评论提供 PR 链接，失败评论说明是否重试及人工操作，技术摘要转义后放入折叠详情。相同 `source_hash` 必须静默幂等，首次只写 marker，内容变化时才评论；workflow 已有有效结构化报告时不得重复发表兜底评论，报告缺失或损坏时兜底评论必须带 `audit` marker、跨运行去重并提示人工 `/bmad retry`。内部评论 marker 只接受已知 GitHub Actions 登录（`github-actions`、`github-actions[bot]`）或当前令牌 viewer；缺失作者、普通 `CONTRIBUTOR`、`command_users = "any"` 与仅凭关联身份不得放行；只解析前导 marker，`/bmad` 命令绑定仍独立校验 source comment 授权；真实 comment ID 必须按不透明字符串处理。`AUTOPILOT_GITHUB_TOKEN` 只用于父进程 git fetch/push 与 PR 创建，issue 读取、标签、评论与 marker 必须保持 plan/consume 同一 `GITHUB_TOKEN`/`GH_TOKEN` 或本地 `gh` 身份，不能因该 secret 改变 issue marker 作者。`tickets.py mirror` 载荷不得泄露 `container` 等内部字段；consume 的校验、Codex、guardrail 与 PR 失败必须刷新确认当前租约是唯一活跃租约后释放、保留人工 assignee，并按实际情况回到可重试 `backlog` 或添加 `autopilot:failed`；refresh 失败、存在任意其他活跃租约、租约缺失/被替换或终态 `run_id` 重跑必须 fail-closed 并记录 `recovery_skipped`，部分恢复不能报告 `will_retry = true`；workflow 和 engine 添加内部标签前必须不区分大小写地确保标签存在且不使用 `--force`。真实 Codex 参数与 fake `codex`/`gh`/`uv`/真实临时 git 仓库测试必须能证明领取、worktree/分支刷新、冲突重建与 force-with-lease 绑定、失败上下文、提交、推送、PR、超时/取消进程组清理、失败恢复、token 身份隔离和 guardrails，不得只断言源码字符串。
- **Autopilot 生命周期与安装副本**：覆盖新建/编辑/标签/关闭/重开、blocked/after、hitl、assignee、`story`/`spike`/`bug` 类型映射、`epic` 容器跳过、无类型标签 issue 的授权 opt-in 确定性分诊、幂等与未授权/无规则/类型冲突防误收、`observe`/`assist`/`auto` 差异、已映射消费、completed 无 merged PR、`/bmad accept`、not planned、非工单关闭、PR 合并/关闭未合并、CI 失败/超时、`workflow_run` CI 完成触发、PR opened、plan job 互斥、consume 按 issue 串行、合并后显式关闭 issue 与同运行 done 回写、重开/活动租约/重复 ref/非默认分支/dropped 恢复边界、分支合并/冲突重建/非可信 PR fail-closed、epic 完成与清理建议。`.github/workflows/bmad-gh-autopilot.yml` 与 `.github/scripts/bmad-gh-autopilot.mjs` 必须和 `skills/bmad-gh-autopilot/` 内模板/脚本逐字节一致；Story Sync workflow 必须和 `skills/bmad-gh-story-sync/assets/bmad-story-sync.yml` 逐字节一致；`_bmad/custom/gh-autopilot.toml` 必须与策略模板保持同一非注释结构，仅允许 `mode`、`auto_merge` 与说明注释不同（本仓 `mode = "auto"`、`auto_merge = true`，模板 `mode = "observe"`、`auto_merge = false`）。workflow 必须 pin 完整 SHA、映射 plan job outputs、仅让短暂 `plan` job 使用 per-repo concurrency 并让 `consume` 按 `matrix.issue` 串行、覆盖 `pull_request` opened/synchronize/reopened/ready_for_review/closed 与显式 `workflow_run` PR CI 完成并保留既有事件过滤、`observe` 跳过 consume 且失败不改 issue、模型密钥只在 consume、上传 artifact 并写 job summary；Deploy Key secret `TICKET_SYNC_DEPLOY_KEY` 只进入 plan/sync checkout 的 `ssh-key`，未配置时保持 `GITHUB_TOKEN`/HTTPS，且不得进入 consume、Codex、模型环境、报告或 artifact；consume job 必须在工具安装后、`Consume selected issue` 前安装锁文件依赖、无锁文件时明确跳过，并在依赖安装失败时由 preflight 恢复步骤释放 plan lease。自动合并必须验证 CI 绿灯、同仓库/分支匹配/可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、重命名前后路径 guardrails，并在合并前重新确认 head commit；`gh pr merge` 必须使用 `--match-head-commit`；合入默认分支后由同一 plan 使用现有 `GITHUB_TOKEN` 显式关闭关联 issue、移除状态标签并回写 `done`；plan 引擎环境不得接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥，`TICKET_SYNC_DEPLOY_KEY` 只允许用于 plan/sync checkout 的 `ssh-key` 认证。
- **测试真实性**：优先检查能真实失败的行为测试、边界测试和安装副本测试；不得削弱既有断言、跳过失败测试或把源码字符串断言当作完整运行时证明。
- **仓库治理**：`_bmad/` 团队配置与脚本可跟踪，`_bmad-output/initiative-*/` 工单树可跟踪；个人配置、渲染缓存和非 initiative 草稿继续忽略。
- **安全边界**：评审未授权的外部副作用，包括创建 GitHub Issue、触发 workflow、推送、创建 tag/release 或修改本机个人配置。

## BMAD `review=high` 适用场景

以下改动默认使用 `review=high`：

- 权限、CI/workflow、发布或删除/清理逻辑发生变化。
- 同时修改多个宿主入口、共享 skill、安装副本或跨目录契约。
- 修改 Autopilot 策略 schema、调度/时区、租约、命令授权、密钥注入、路径 guardrails、自动合并、PR 生命周期或 GitHub Actions 权限。
- 涉及版本发布、版本一致性、BMAD 配置、工单树或持久化状态。
- 改动跨 3 个以上文件，或用户/工单明确要求高等级评审。

非平凡仓库治理任务应执行 `review=high` 的四条独立评审路径与一次 fresh gap sweep：

1. 冷启动控制流与删除行为评审。
2. 冷启动跨文件/跨区域评审。
3. 知情的测试覆盖缺口评审。
4. 知情的契约、源代码规范与仓库标准评审。

评审记录写入对应 result 文档的 `## Review`，至少包含：执行等级、评审目标或 fallback、每位评审人的 `Checked:` 覆盖清单、CONFIRMED/PLAUSIBLE/REFUTED 分类、已驳回发现的理由、覆盖缺口以及最后一次 gap sweep 结论。冷启动评审不提供 spec、仓库规则、验证结果或作者总结。

低风险且可逆的单文件文档修订可在 result 中说明理由后使用较低等级；任何权限、安全、版本或发布相关改动不得降级。
