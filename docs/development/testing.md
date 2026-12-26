# 测试与验证指南

本指南列出本仓库的自动化测试、BMAD v7 validators、宿主 smoke、Story Sync 与 BMAD Autopilot 本地验证方式。所有命令均从仓库根目录执行。

## 基础检查

```bash
npm ci
npm run check
npm test
```

- `npm run check` 运行 Biome 检查 `.opencode/**/*.js`、`scripts/**/*.mjs`、`skills/**/*.mjs` 与 `tests/**/*.mjs`。
- `npm test` 运行 Vitest 全部 6 个测试文件；测试不访问真实 GitHub，也不写入工单树。
- `npm run test:opencode-v2` 在隔离环境驱动真实 OpenCode v2 宿主门禁；缺少宿主或主版本不是 2 时以 `blocked` 非零退出。
- `npm ci` 按 `package-lock.json` 安装锁定依赖，适用于本地干净复现和 CI。

## 测试文件与覆盖范围

| 文件 | 覆盖范围 |
|---|---|
| `tests/packaging.test.mjs` | Codex 清单与 marketplace、OpenCode v2 插件与包入口、YAML frontmatter 解析、npm 打包文件集合、共享场景与 Autopilot 自主执行参考分发、场景规则模板 TOML 解析、版本一致性、宿主边界、禁用标记、上游引用隔离与中文文档约束。 |
| `tests/bmad-gh/skills.test.mjs` | skill 目录与 `bmod.toml`、自包含与去重、共享 reference 与 SKILL 指针、自主执行/人工闸门语义、模块记录和路由、workflow action 固定 SHA、Story Sync 已安装文件字节一致、权限与 completed 守卫、setup-uv pin 一致、版本一致性。 |
| `tests/bmad-gh/sync-github-status.test.mjs` | `sync-github-status.mjs` 的 store 配置解析、状态映射、标签清理、分支匹配、同步计划、旧 issue map 接管与 CLI 模式；CLI 测试用临时假 `uv`/`gh` 可执行文件驱动真实入口，不访问网络。 |
| `tests/bmad-gh/autopilot-policy.test.mjs` | Autopilot TOML 解析、完整 schema 校验、缺失/非法字段、`story` intake/空 scope 策略、`execution_timeout_minutes` 默认值/正整数/严格小于租约 TTL 校验、本仓与模板 180/120 超时与代码默认 60/45、`24:00` 全天窗口、`dates` 日期窗口、跨年、跨午夜、DST、多时区、窗口外 `pause|fallback|run`、DeepSeek 峰谷/节假日规则、本仓 `auto`/`auto_merge = true` 与模板 `observe`/`auto_merge = false` 和 Codex CLI/profile 构造。 |
| `tests/bmad-gh/autopilot-engine.test.mjs` | 队列优先级、blocked/after、hitl、assignee、无 scope 标签消费、并发/真实每日尝试上限（排除 `pr-*` 合成失败 marker）、租约 TTL、重试退避、`max_attempts`、自然中文评论与 marker 解析、meta 静默去重、marker 防伪/字符串 comment ID、命令授权、全部 issue/PR 生命周期、策略 hash 变化后的所有权/分支匹配、auto_merge ownership/head pin、路径重命名 guardrails、workspace/schedule tick、fake Codex 超时进程组终止与 fake `gh`/`uv`/`codex` 端到端。 |
| `tests/bmad-gh/opencode-v2-host.test.mjs` | OpenCode v2 隔离宿主门禁的通过、缺项、载荷损坏、宿主拒绝、安装失败、探针不支持、宿主缺失与 v1/v3 阻断；插件逐条解析/注册失败隔离；workflow 固定 SHA、最小权限、`**` 分支、无 fake 替代与上传报告契约；包脚本和 Biome 覆盖静态断言。 |

运行单个文件：

```bash
npx vitest run tests/packaging.test.mjs
npx vitest run tests/bmad-gh/skills.test.mjs
npx vitest run tests/bmad-gh/sync-github-status.test.mjs
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs
npx vitest run tests/bmad-gh/autopilot-engine.test.mjs
npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs
```

## BMAD v7 validators

CI 固定检出 BMAD v7.2.1，再运行两个确定性校验器。本地复现可使用：

```bash
BMAD_METHOD=/tmp/bmad-method
git clone --depth 1 --branch v7.2.1 https://github.com/bmad-code-org/BMAD-METHOD.git "$BMAD_METHOD"
uv run "$BMAD_METHOD/skills/core-tools/bmad/scripts/validate_manifests.py" --project-root .
for skill in skills/*/; do
  uv run "$BMAD_METHOD/tools/validate_skills.py" --strict "$skill"
done
```

`validate_manifests.py` 校验模块记录、成员列表、帮助路由和 required/recommended skill；`validate_skills.py --strict` 逐目录校验 frontmatter、命名、引用路径、脚本与模板表达式。升级 BMAD v7 pin 时，同步更新 `.github/workflows/ci.yml`、本指南、[README](../../README.md) 与 `skills/bmod-bmad-gh/bmod.toml`。

### BMAD 配置校验

项目级配置和跨 skill 规则还应通过：

```bash
uv run _bmad/scripts/resolve_config.py --project-root . --check
for skill in "$HOME"/.codex/plugins/cache/bmad/*/*/skills/*; do
  [ -f "$skill/customize.toml" ] || continue
  uv run _bmad/scripts/resolve_customization.py --skill "$skill" --project-root . --check
done
```

`resolve_customization.py --check` 需对所有已安装且带 `customize.toml` 的 BMAD skill 分别运行；本仓库的 `_bmad/custom/rules.toml` 只匹配实际暴露 `persistent_facts` 的 10 个 agent 与 22 个 workflow surface，因此全部检查应得到零 error、零 warning。如需确认规则实际生效，可对支持该键的 skill 追加 `--key agent.persistent_facts` 或 `--key workflow.persistent_facts`，应得到五条团队持久事实（简体中文产物规则、配置与文档小改、单次小改默认 `review=medium`、共享场景规范 `skills/bmad-gh-story-context/references/bmad-scenarios.md` 与 Autopilot 自主执行参考 `skills/bmad-gh-autopilot/references/autonomy-model.md`）。

## 隔离 `CODEX_HOME` 的 Codex 插件 smoke

该检查不修改本机真实 `~/.codex`，用于确认本地 marketplace、插件安装与列表输出：

```bash
SMOKE_HOME=$(mktemp -d)
CODEX_HOME="$SMOKE_HOME" codex plugin marketplace add "$PWD" --json
CODEX_HOME="$SMOKE_HOME" codex plugin add bmad-gh@bmad-gh --json
CODEX_HOME="$SMOKE_HOME" codex plugin list --marketplace bmad-gh --json
```

预期输出包含 `bmad-gh@bmad-gh`、与 `package.json` 一致的版本、`installed: true` 和 `enabled: true`。完成 smoke 后可删除临时目录。

## OpenCode v2 隔离宿主回归门禁

真实宿主门禁在隔离的临时 `HOME`、XDG 配置/数据/缓存与 npm 缓存中执行 `npm pack`、解包，并通过本地 tarball 调用真实 `opencode plugin add`。门禁先动态比较仓库与打包产物的 `skills/*/SKILL.md` id 集合，并以源 `SKILL.md` 作为 description 与正文的预期值；再从真实宿主注册清单逐项校验稳定 `id`、与源一致的 `description`、绝对 `SKILL.md` 路径与去 frontmatter 正文，同时确认启动日志没有 `[bmad-gh]` 插件错误。负向阶段在解包副本中注入缺少 `description` 的 `a-broken-opencode-smoke` 临时 skill 重新打包安装，确认坏条目未注册、其余 skill 完整且诊断包含坏条目 id 与原因。

```bash
npm run test:opencode-v2
node scripts/opencode-v2-regression.mjs --help
node scripts/opencode-v2-regression.mjs --report /tmp/opencode-v2-report.json
```

- 脚本先执行 `opencode --version`，只有主版本严格为 `2` 才继续；可执行文件缺失、版本输出无法解析或主版本为 `1`/`3` 时以 `blocked` 结束。
- 默认按集中配置依次探测 `skill list --json`、`skills --json`、`debug skills --json` 与 `debug skill --json`；特定 OpenCode v2 版本可用 `OPENCODE_V2_SKILLS_ARGS`（JSON 字符串数组或空白分隔参数）或 `--probe-args` 覆盖单条探测命令，用 `OPENCODE_BIN` 或 `--opencode` 指向真实宿主可执行文件。
- JSON 报告输出到 stdout 和 `--report`，并在设置 `GITHUB_STEP_SUMMARY` 时追加中文摘要；报告记录 `E01-REQ-01`、`E01-REQ-02`、`E01-REQ-03`、`E01-REQ-06` 的 `passed`/`failed`/`blocked`，退出码固定为 `0`（passed）、`1`（failed）、`2`（blocked）。
- `.github/workflows/opencode-v2-regression.yml` 在 push 与 pull_request 的 `**` 分支上安装真实 `@opencode/cli@2` 并执行该门禁，使用 `contents: read` 最小权限、上传 JSON 报告，非 `passed` 结果会阻断合并。分支保护仍需把该 workflow 检查设为必需项。
- `tests/fixtures/fake-opencode.mjs` 只用于验证门禁的通过/失败/阻断分支，不进入发布包，也不作为真实宿主通过证据；workflow 不得引用 fake 环境或 fixture。

发布后可用远程源复核实际安装：

```bash
opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"
```

重启 OpenCode 后确认启动日志没有插件加载错误，宿主注册清单包含打包产物全部 9 个成员 skill 与 `bmod-bmad-gh` 模块记录（模块记录不单独调用）；真实宿主自动化证据以隔离宿主门禁报告和 CI 结果为准。

## Story Sync 本地 dry-run

在主检出、`main` 分支且 `gh auth status` 正常时，可用只读 dry-run 检查同步计划：

```bash
node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run
node .github/scripts/bmad-story-sync.mjs --dry-run
```

脚本从 `_bmad/custom/ticketing-store-config.toml` 读取 `github` store，向 stdout 输出 JSON 报告，dry-run 不写工单、不修改标签。离线或不需要访问 GitHub 时，改用 `npm test` 中的 fake `uv`/`gh` 测试。不要通过创建测试 Issue 来验证 Story Sync CI。

## BMAD Autopilot 本地验证

Autopilot 的一仓一策固定为 `_bmad/custom/gh-autopilot.toml`。本仓库当前为 `mode = "auto"` 且 `auto_merge = true`；安装模板仍默认 `mode = "observe"` 且 `auto_merge = false`。真实 consume 前需配置 `DEEPSEEK_API_KEY`。合法性与固定时间的只读计划分别验证：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z
```

- `--check` 校验 schema、`execution_timeout_minutes`、IANA 时区、cron、`24:00` 全天窗口、真实 `YYYY-MM-DD` 日期、跨年/跨午夜/多窗口、profile 引用与路径 guardrails；失败时非零退出并输出字段路径。
- `plan --dry-run` 输出 `policy_hash`、当前时间/窗口判定、`queue`、`selected`、动作、同步、租约、生命周期、PR 与清理建议，不写 GitHub、不写工单、不调用 Codex。上面两个固定时间中，`2026-12-28T04:30:00Z` 是北京时间周一 `12:30`（空闲，允许选择），`2026-12-28T02:00:00Z` 是北京时间周一 `10:00`（高峰，`on_outside_window = "pause"` 下不选择）。
- `plan` JSON 的 `sync.changed_files` 包含现有镜像、新 intake 工单文件与 `tickets.toml` 路径，workflow 只提交这些路径；发送给 `tickets.py mirror` 的载荷只含 BMAD 接受的字段且不含内部 `container`；`schedule` 事件会按策略时区校验 `schedule.tick`。
- workflow 契约测试校验 `check_suite: types: [completed]`、非默认分支与 completed 状态过滤、`head_branch` 非空及默认分支/自身链式触发说明、既有 `issue_comment`/PR 过滤、action 完整 SHA pin、setup-uv pin 与安装副本逐字节一致。
- `check_suite` 事件测试用缺少 `issues` 字段的真实事件 JSON 驱动 `plan`，确认 CI 失败进入 `retry`、失败/超时检查名称/结论/安全链接进入 marker/report/自然中文评论、Markdown 注入文本以 inline code 渲染，跨仓库 PR 被跳过且不改 issue，CI 绿灯且满足条件时进入自动合并评估。
- `mode = "observe"`、`auto_merge = false`（安装模板默认值）的正常 `plan` 不会修改 GitHub issue，也不会触发 consume；本仓库策略的 `mode = "auto"`、`auto_merge = true` 仍受时间窗、并发、每日真实尝试上限与 guardrails 约束，且自动合并仅在 CI 绿灯、同仓库/分支匹配/可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、路径 guardrails 均通过及合并前重新确认 head commit 未变化时执行（`--match-head-commit`）。
- 受控无人值守的自动执行前提、人工闸门、HITL 属性与 review/人工参与分工见 `skills/bmad-gh-autopilot/references/autonomy-model.md`。模板保持 `mode = "observe"`、`auto_merge = false`、`require_ci_green = true`，维护者显式配置后才进入受控无人值守交付。
- 本仓策略和模板按 2026-12-25 核实的 DeepSeek 规则覆盖工作日三个空闲窗口、周末全天及国务院办公厅 2026/2027 年放假日；后续年份需维护者按年度通知更新 `dates`。周末的调休上班日仍按 DeepSeek 规则全天空闲。
- 测试中的 fake `gh`/`uv`/`codex` 与真实临时 git 仓库驱动真实 CLI 入口，验证 Codex 参数、临时 `CODEX_HOME/config.toml`、模型密钥隔离、路径 guardrails、租约回收、重试退避与失败恢复，不需要真实模型调用。fake `gh` 可模拟真实 `author.login = "github-actions"`、`authorAssociation = "CONTRIBUTOR"` 的跨进程 plan/consume 评论结构，以及不同 token 对应的 viewer/comment/PR 身份；fake `codex` 可推进失败时间、模拟远端并发推送、启动子进程、忽略 `SIGTERM` 并向 stdout/stderr 输出测试文本；超时用例覆盖 SIGTERM 后 SIGKILL 升级、父进程收到 `SIGTERM` 时清理 detached 进程组、租约剩余时间上限、不稳定子进程不再写文件、report 为 `failed`/`will_retry` 且标签、租约和评论已恢复；fake `uv mirror` 按真实 `tickets.py` 键集合拒绝未知字段。
- 分支刷新回归使用真实临时 git 仓库与远端 `origin/main`：本地 main 过期时新分支仍从最新 `origin/main` 切出；复用分支无冲突时合并最新 base 后普通推送；冲突时 abort merge、重置到 `origin/main` 并以绑定旧远端 SHA 的 `--force-with-lease` 推送同一 PR 分支；并发远端更新会被 force-with-lease 拒绝并回滚干净本地分支；push 前会重验 PR 仍 open 且 base/head/信任未变化；远端无 PR、缺少 base/同仓库字段、人工或跨仓库 PR 均 fail-closed、不 force push 且释放租约；冲突重建后 guardrails 拒绝时不 force push；重试 prompt 的失败检查与错误摘要经过不可信数据转义/截断并在成功后不再携带旧历史。
- 安全回归覆盖：未授权评论、普通 contributor、`command_users = "any"` 与缺失作者伪造 marker 不生效、GitHub Actions 真实评论作者可识别、HTML 状态 marker 只解析前导块并允许 `-->`/花括号转义数据、评论可见正文为自然中文且不裸露 `run_id`/`policy_hash`/`retry_after`、同一 `source_hash` 不重复评论且 marker 仍可解析、`AUTOPILOT_GITHUB_TOKEN` 只用于父进程 git fetch/push 与 PR 创建而 issue marker 保持 Actions/本地 `gh` 身份、`GH_TOKEN`/`GITHUB_TOKEN`/未选中模型密钥不会进入 Codex 子进程且不会出现在 report/评论、输出先脱敏再截断（覆盖无固定前缀的不透明密钥与 64 KiB 边界）、HTML/comment 注入被转义、Child stderr 中的 `execution timeout`/`CI failed` 不能伪造结构化失败原因、超时与子进程崩溃终止进程组并恢复租约、失败租约回滚与恢复、refresh 失败或出现任意其他（更新或更旧）活跃租约时 fail-closed、复测失败完成时刻计算退避、终态 `run_id` 重跑被拒绝、部分恢复不误报 `will_retry`、人工 assignee 保留、内部标签大小写检查不重建且不使用 `--force`、策略 hash 变化后维护者 PR 凭可信 succeeded run marker 仍可信、缺证据/缺作者/跨仓库/分支不匹配 PR 不自动合并或触发 CI 修改、非 Autopilot PR 不自动合并、合并前校验 head commit 与重命名前路径；workflow 消费失败步骤用可执行 fake `gh`/`jq` 验证损坏报告回退、`audit` marker 与跨运行去重。
- 本地真实 consume 需要 Codex CLI、所选 profile 的 `api_key_env` 以及 GitHub 权限；不要用真实密钥做测试，也不要在 issue 正文写入密钥。

排障顺序：先运行 `--check`；再核对 `tickets.py next --synced` 的 `ready_to_start`/`blocked`、`after`、`hitl`、assignee、`exclude_labels` 与默认空 `scope_labels`；最后检查 `schedule` 窗口、`lease_ttl_minutes`、`execution_timeout_minutes`、`max_parallel`、`max_daily_runs`、`max_attempts`、consume report 的 `execution.stages` 和 changed files guardrails。

## 已知外部前提

- **真实发布后的远程安装验证**：`codex plugin marketplace add wqwz111/bmad-gh`、`opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"`、`npx skills add wqwz111/bmad-gh/skills --skill '*'` 指向远程源；在提交推送并发布前只能验证本地路径和打包内容，不能声称远程安装已通过。
- **OpenCode v2 宿主**：`.github/workflows/opencode-v2-regression.yml` 安装真实 `@opencode/cli@2` 并运行隔离门禁；宿主包或可执行文件不可用时脚本明确返回 `blocked` 与退出码 `2`，不得以 fake-host 结果替代。需在分支保护中将该工作流检查设为必需项以阻断合并。
- **GitHub Actions 运行时**：Story Sync workflow 只在 issue completed 关闭时触发；Autopilot workflow 覆盖 `issues`、`issue_comment`、`pull_request`、`check_suite`、`schedule` 与 `workflow_dispatch`，并采用 per-repo 单实例 concurrency。本地测试校验静态契约和脚本行为，不触发远程 workflow。Story Sync 至少需要 `contents: write`、`issues: write` 与 `pull-requests: read`；Autopilot 需要 `contents: write`、`issues: write` 与 `pull-requests: write`。
- **GitHub Actions 机器人推送**：Story Sync CI 使用默认 `GITHUB_TOKEN` 推送到 `main`；GitHub 不会自动为该推送触发 `ci.yml`，runner 也不会清理开发机 worktree。需要额外验证或本机清理时由维护者执行对应检查与手工 Story Sync。
- **`gh` 网络与权限**：dry-run 未使用 fake `gh` 时会读取 GitHub Issues，需要有效 `GH_TOKEN`/`gh auth login` 和仓库只读权限。
- **Autopilot 模型密钥**：GitHub Actions secrets 只在 consume job 注入；默认 DeepSeek profile 使用 `DEEPSEEK_API_KEY`，OpenAI profile 使用 `OPENAI_API_KEY`，其他 profile 需按 `api_key_env` 名称添加并注入。密钥为空时 consume 在调用 Codex 前失败并释放租约；不要把真实密钥写入策略、工作流或测试。
- **Autopilot PR 触发 CI**：由 `GITHUB_TOKEN` 创建的 PR/push 可能不会触发后续 workflow，或需要人工审批；需要无人值守 CI 绿灯与 auto_merge 时，配置可选的 `AUTOPILOT_GITHUB_TOKEN`（PAT 或 GitHub App token）secret，并保持 model `api_key_env` 不使用 GitHub/Actions 凭据变量名。
