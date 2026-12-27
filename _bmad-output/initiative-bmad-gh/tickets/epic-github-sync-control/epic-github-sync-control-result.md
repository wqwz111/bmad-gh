---
title: "受控 GitHub 同步与编排交接（C1–C4）结果"
ticket: "epic-github-sync-control"
source: "_bmad-output/spec-github-sync-c1-c4.md"
status: built
interactive: false
review: high
review_model: "继承当前会话模型（deepseek-flash；fresh isolated codex exec / collaboration reviewers）"
baseline_revision: "6753c620d51a3789075269561015d18a2bf86978"
branch: "feat/competitor-c1-c4"
---

# 受控 GitHub 同步与编排交接（C1–C4）结果

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E06-REQ-01 | `skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs:66,210,232,399-444` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs`；`npm test`；真实只读 `sync-issue-content --ticket 6.1 --dry-run/--check` | 通过；目标 title/body 只从 `tickets.py body` 取得；本地变化且远端等于基线时按同一计划写回，dry-run/check 不写入；真实 #38 当前为 noop |
| E06-REQ-02 | `skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs:66-131,350-444`；`skills/bmad-gh-github-ops/scripts/github-core.mjs:172,206,710`；`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs:383,803-820` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs tests/bmad-gh/sync-github-status.test.mjs`；`npm test`；真实只读容器 dry-run | 通过；远端编辑、双改、缺失基线分歧和写前并发编辑均 fail-closed；外部 store repo 使用显式 `-R`；状态同步只写标签/assignee、不改 title/body；真实容器 dry-run 报告 6 个 `baseline_missing` 冲突且未写回 |
| E06-REQ-03 | `skills/bmad-gh-story-build/scripts/story-handoff.mjs:81,131,166-180,240-276`；`skills/bmad-gh-story-build/SKILL.md:28-48,168` | `npx vitest run tests/bmad-gh/story-handoff.test.mjs`；`npm test` | 通过；显式 `ownership`/`stop_after` 输出结构化已执行/未执行副作用、真实 branch/head；默认行为不变；claim 停止无 worktree 路径时报告 `worktree: null`/`worktree_ready: false`；不读写持久 marker |
| E06-REQ-04 | `skills/bmad-gh-github-ops/scripts/github-ops.mjs:271,303,353,533,628,758`；`github-core.mjs:737` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；`npm test` | 通过；仅开放 `find-issue`、`ensure-issue-ref`、`update-status`、`pr-checks`、`comment` 五个动作；单 JSON、稳定退出码、写动作 dry-run 计划一致，外部 repo host 断言与 PR 完整 head 校验通过 |
| E06-REQ-05 | `skills/bmad-gh-github-ops/scripts/github-core.mjs:60,303,355,498,540,660,710,737`；Autopilot/Story Sync/C1/C2/C4 导入点；`.github/scripts/github-core.mjs` | `npx vitest run tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs`；`cmp` 三份安装副本；`npm test` | 通过；CI 评估、失败摘要清洗、repo host 解析与命令超时共用同一实现；三份 `.github/scripts` 安装副本与源逐字节一致 |
| E06-REQ-06 | `skills/bmad-gh-story-pr-check/scripts/pr-check.mjs:55-113`；`github-ops.mjs:493-615`；`github-core.mjs:355-461` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；`npm test`；真实只读 `pr-checks --pr 36 --expected-head <sha>` | 通过；默认单次检查、`--wait-seconds` 限定 0..60；五态严格区分；`no-checks` 不等于 green；已关闭/合并 PR 以 `pr_not_open` 非绿灯拒绝；真实 #36 已合并且被拒绝 |
| E06-REQ-07 | `skills/bmad-gh-github-ops/scripts/github-core.mjs:60,108,303-461`；`github-ops.mjs:163-188,603-613` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；GraphQL 摘要补全与恶意摘要用例；`npm test` | 通过；失败检查名称/链接/摘要经 HTML/控制字符清理和截断，最多 20 项并标记 truncated；摘要缺失有安全 fallback；GraphQL 失败不改 `failed` 结论 |
| E06-REQ-08 (OKR-6) | `skills/**`、`docs/**`、`README.md`、`AGENTS.md`、`CONTRIBUTING.md`、本地工单树与 `tests/**` | `npm run check`；`npm test`；`npm run test:opencode-v2`；`resolve_config.py --check`；`autopilot --check`；`tickets.py status/trace`；BMAD validators；`git diff --cached --check` | 通过；未修改版本、未创建 tag/release、未实现 C5–C8、未 push/PR/合并 |
| INV-2 | `sync-issue-content.mjs:66-131,399-452`；`github-ops.mjs:353-486,628-746`；`github-core.mjs:172` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs tests/bmad-gh/github-ops.test.mjs tests/bmad-gh/sync-github-status.test.mjs`；`npm test` | 通过；dry-run/check 与写反复用同一计划；冲突/仓库 host 不一致显式失败；状态同步不覆盖正文；外部编排不依赖静默 marker |
| INV-5 | `github-core.mjs:172,206,540,660,710,737`；`github-ops.mjs:200-255,397-486,493-615,628-746`；`sync-github-status.mjs:383,803-820`；`autopilot.mjs:554-566,2647-2670,3214-3223,4456-4485` | `npx vitest run tests/bmad-gh/github-ops.test.mjs tests/bmad-gh/autopilot-engine.test.mjs tests/bmad-gh/sync-github-status.test.mjs`；`npm test` | 通过；issue 动作限定 Sofia store repo，PR 动作限定 checkout repo；显式外域 host 拒绝；PR head 完整 SHA 与 PR 状态严格校验；GHE `--hostname` 保留；不向参数、日志或输出写入 token |
| INV-7 | `github-core.mjs`；`autopilot.mjs:50-55,2193`；`sync-github-status.mjs:52-65`；`sync-issue-content.mjs:22-38`；`story-handoff.mjs:13`；`pr-check.mjs:10-11`；`github-ops.mjs:14-38` | `npx vitest run tests/bmad-gh/skills.test.mjs tests/bmad-gh/github-ops.test.mjs`；`npm test` | 通过；共享模块成为仓库解析、检查评估、失败摘要、清洗与命令执行的单一实现；技能与 Autopilot 安装副本复用同一文件 |
| OKR-6 | Epic 6 / Story 6.1–6.3；`epic-github-sync-control.md` 的 S1–S3 映射 | `uv run _bmad/method/scripts/tickets.py --project-root . trace`；`npm test` | 通过；OKR-6 已由三张 story 覆盖，无未覆盖需求、无 dangling covers/invariants/context |
| AC-C1–C4 | `skills/bmad-gh-story-sync-content/`、`github-ops`、`story-handoff`、`story-pr-check`、shared core、docs 与 tests | 全部定向与全量检查、OpenCode v2 门禁、真实只读 GitHub 检查 | 通过；C1–C4 完整落地；C5/C6 未推进，C7/C8 未实现；版本仍为 0.2.0 |

### Executed verification

- `npm run check`：exit 0；`biome check .` 检查 28 个文件，无修复或错误。
- `npm test`：exit 0；12 个测试文件、641/641 项测试通过，耗时 588.43 秒。
- `npm run test:opencode-v2`：exit 0；OpenCode v2.6.7，13/13 skills 注册与载荷校验通过，坏 skill 隔离通过。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check`：exit 0；`ok=true`、`errors=[]`、`warnings=[]`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check`：exit 0；`ok=true`、`mode=auto`、策略 hash `537ef37a0d1f923e1fe3177d944f8612889e27fa82219f7ac9116b3e7457e0f6`。
- `uv run /tmp/bmad-method/skills/core-tools/bmad/scripts/validate_manifests.py --project-root .`：exit 0；12 skills、1 module records、1 knowledge documents。
- `env -u VIRTUAL_ENV -u PYTHONPATH uv run --with pydantic /tmp/bmad-method/tools/validate_skills.py --strict <skill>`（逐个 13 个目录）：全部通过（裸命令因当前 Python 环境 pydantic_core 不兼容失败，使用隔离环境后实际执行通过）。
- `compare` 安装副本：`.github/scripts/github-core.mjs`、`bmad-gh-autopilot.mjs`、`bmad-story-sync.mjs` 与 `skills/` 来源逐字节一致。
- 真实只读 GitHub 检查：`sync-issue-content --ticket 6.1 --dry-run/--check` 为 noop；容器 dry-run 读取 12 个工单并报告 6 个 `baseline_missing` 冲突、无写回；`find-issue`/`ensure-issue-ref` 验证 #38；`pr-checks` 对已合并 PR #36 返回 `pr_not_open`；#38/#39/#40 均保留 `hitl` 与 `autopilot:paused`，无运行中的 Autopilot。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace`：结果文件生成后复跑，工单树无 problems，新增三张 story result 作为本地 plan，`trace` `clean=true` 且无未覆盖需求、dangling covers/invariants/context。
- `git diff --cached --check`：exit 0。

## Review

执行等级：`high`（四路独立评审 + 风险专项 + 唯一一次 fresh gap sweep；sweep 仅运行一次，未重复）。

评审目标、模型与 fallback：
- **冷控制流/移除行为**：尝试 `collaboration.spawn_agent(fork_turns="none")`，宿主未正确投递 cold 任务且该线程违反只读边界产生了改动；父代理逐项审阅其 diff、只保留经行为测试验证的修复，并在下方明确记录该限制。
- **冷跨文件/跨区域**：`codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories --effort high`，继承当前会话模型（`deepseek-flash`），输出 `/tmp/review-cold-cross.out`。
- **知情测试缺口**：独立 `collaboration` 代理，继承当前会话模型；读取 spec、仓库规则与验证结果，未运行测试。
- **知情契约/规范**：`codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories --effort high`，继承当前会话模型，输出 `/tmp/review-informed-contract.out`。
- **风险专项**：`codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories --effort high`，继承当前会话模型，输出 `/tmp/review-risk.out`。
- **Fresh gap sweep**：`codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories --effort high`，继承当前会话模型，输出 `/tmp/review-gap-c1-c4.out`；在最终代码修复后只运行一次。

### 1. 冷启动控制流与移除行为

- Checked：`github-core.mjs`、`github-ops.mjs`、`sync-issue-content.mjs`、`story-handoff.mjs`、CI rollup/失败摘要路径、状态文件与冲突写回路径、BOM/不可读文件、`--completed` 前缀与并发远端编辑。
- CONFIRMED（均已修复并重新验证）：畸形/未完成 CI 节点不能误判 green；`ensure-issue-ref` 未验证 remote 不得报 true；BOM frontmatter 与不可读工单文件必须 fail-closed；`--completed` 必须为真实前缀；纯 noop 不刷新既有基线时间；`waited_seconds` 在无等待时为 0；写前远端变化必须中止。
- PLAUSIBLE 0；REFUTED 0。
- 覆盖缺口：该路未满足只读 cold 隔离，父代理以 diff 审阅和行为测试替代独立证明。

### 2. 冷启动跨文件/跨区域

- Checked：完整 baseline diff、共享 core、Autopilot/Story Sync/内容同步/PR 检查/交接调用链、安装副本、bmod 与策略模板、真实 CLI 与临时 Git 测试。
- CONFIRMED（均已修复）：Autopilot 默认/策略/template 的 `forbid_paths` 漏保护 `github-core.mjs`；重复 `tracker_id` 导致部分写入与基线错配；host 缺失时 repo 断言接受错误 host；`@me` 在外部 store host 上查错账号；Story Build 将非根目录当作 worktree；`pr-check --expected-head` 可绕过本地 HEAD 绑定（评审当时为 PLAUSIBLE，后按不可绕过原则修复）。
- PLAUSIBLE：安装元数据未列出新共享 core 写入（已修复并补测试）；非根 worktree 校验已加真实 Git 根路径断言。
- REFUTED 0。
- 覆盖缺口：评审未重跑测试；父代理修复后执行了定向与全量验证。

### 3. 知情测试缺口

- Checked：`tests/bmad-gh/github-ops.test.mjs`、`sync-issue-content.test.mjs`、`story-handoff.test.mjs`、`autopilot-engine.test.mjs`、`sync-github-status.test.mjs`、`skills.test.mjs`、`packaging.test.mjs` 与实现边界。
- CONFIRMED（均已补回归）：真实 `gh pr view` CheckRun 缺摘要需 GraphQL 补全；缺失 PR 文案匹配；批量中首项成功后失败需持久化首项基线；`ensure-issue-ref` 缺 remote；读动作顶层 `dry_run`；`--dry-run` 冲突退出码；畸形 rollup；GHE `prFiles` host；默认 `forbid_paths` 遗漏 shared core。
- PLAUSIBLE 0；REFUTED 0。
- 覆盖缺口：评审遵守只读未执行测试；父代理在最终代码上执行 641/641 全量测试。

### 4. 知情契约、数据库/仓库标准与文档

- Checked：spec、epic/story、AGENTS.md、CONTRIBUTING.md、README、docs 索引/配置/测试指南、工单树、共享模块、skills 与安装副本。
- CONFIRMED（均已修复）：ambient `GH_REPO`/`GH_HOST` 可重定向 gh；`--project-root` issue 动作错误取 caller cwd；hostless store 接受任意 remote host；失败摘要可为 null；父容器伪干净；安装文档文件数过期；测试指南的 handoff 示例在 main 无法运行；README 跨 skill 依赖例外不完整。
- PLAUSIBLE 0；REFUTED 0。
- 覆盖缺口：评审未重跑命令；父代理完成最终全量检查并更新结果文档。

### 5. 风险专项（授权、同步、并发与网络边界）

- Checked：C1 基线/冲突状态机、写前重读与状态文件安全；C3 `--repo`/PR head/评论写前校验；C4 关闭/缺失/head 不匹配/五态与安全摘要；C2 所有权/停止点/无 marker；共享模块和安装副本；Autopilot/Story Sync 的 `GH_REPO`/`GH_HOST` 与 GHE host；控制面路径 guardrails。
- CONFIRMED（均已修复）：Autopilot/Story Sync 继承 ambient `GH_REPO`/`GH_HOST`；GHE checkout host 在 hostless store 下丢失；畸形检查节点可判绿；Story handoff 缺 ticket 或 branch/ticket 不匹配；默认策略 guardrail 漏 shared core（后续 gap sweep 再次确认并补齐默认对象）。
- PLAUSIBLE（已按风险修复）：`pr-checks` 的 gh 调用缺少硬超时，现为每调用 15 秒超时并把 `ETIMEDOUT` 转为非绿灯 `command_timeout`；不宣称 60 秒以外绝无命令延迟。
- REFUTED 0。
- 覆盖缺口：真实 GHE 网络、真实 Actions/GraphQL 与真实 GitHub 写操作未执行；父代理仅运行只读真实 GitHub 边界检查。

### 6. Fresh Gap Sweep（唯一一次）

- Checked：最终完整 staged diff、spec、仓库规则、全部新增/变更脚本与其调用方、`.github/scripts` 三份安装副本、Autopilot/Story Sync 策略与文档、`tickets.py`/`config_utils.py`、测试与工单树。
- CONFIRMED（均在本次修复并重跑全量测试）：
  1. `defaultPolicyObject().consume.forbid_paths` 仍漏 `.github/scripts/github-core.mjs`，省略可选 `forbid_paths` 的策略不会保护共享控制面。
  2. `prFiles()` 在 GHE checkout 下漏传 `--hostname`；已补 `target.host` 参数。
  3. Story Sync 与 Autopilot 的 `eventRepo` 检查在 hostless store + 显式外域 host 时仍被 `sameRepo` 通配接受；已新增共享 host-aware `repoMatchesResolved()` 并在两处使用。
  4. `stop_after=claim` 未传 `--worktree` 时误把主检出报告为 ready worktree；已改为 `worktree: null`/`worktree_ready: false` 并同步 Phase 5 文档。
- PLAUSIBLE 0；REFUTED 0。
- 结论：四项确认问题均已按 RED（失败测试）→ 修复 → 全量验证关闭；未执行第二次 gap sweep。

### 已驳回发现与覆盖缺口

- 未驳回任何经代码核实且属于本次变更范围的 finding；cold control 的未授权编辑不自动采纳，只保留经测试证明的修复。
- 冷控制流无法形成严格只读独立会话，已用后续只读跨文件/契约/风险评审和唯一一次 gap sweep 交叉覆盖。
- 真实 GitHub Actions、真实 GitHub Enterprise、SSH Deploy Key、真实多代理 Codex consume 未在本机执行；真实只读 GitHub CLI 检查与 fake/真实临时 Git 测试不能替代远端 Actions 运行证明。

## Rulings

- **Ruling**：C1 不另造正文格式器，必须从 `tickets.py body` 取得 title/body；仅以本地内容哈希基线和写前重读实现冲突保护。缺失基线且内容不同时 fail-closed，第一轮需人工对齐。
- **Ruling**：C2 的所有权与停止点只来自本次显式参数；claim 停止点没有 worktree 路径时返回 `worktree: null`，不把主检出伪装成已准备 worktree。
- **Ruling**：C3 只开放五个低风险动作；`--repo` 是断言而非覆盖；`no-checks` 永远是独立状态，不折算为 green。
- **Ruling**：共享模块以 `skills/bmad-gh-github-ops/scripts/github-core.mjs` 为单一事实源；Autopilot/Story Sync 的安装副本逐字节同步，默认策略也保护该控制面文件。
- **Ruling**：本次不改变版本号、不创建 tag/release、不 push/PR/合并，不实现 C5–C8；远端 #38–#40 的人工闸门由维护者在评审后的明确操作解除。

## Unverified Risks

- 真实 GitHub Actions 触发（含 `workflow_run` / `schedule`）与真实 GitHub Enterprise 认证未在本次会话执行；本地只验证了脚本契约、fake/真实临时 Git 边界和只读 gh 调用。
- 真实 Codex 多代理 consume 与真实模型密钥路径未执行；相关路径由现有 Autopilot 引擎回归与 fake 边界测试覆盖，不能等同于真实模型运行结果。
- C1 基线文件是本地状态；跨机器或未初始化基线的首次同步会按设计报告 `baseline_missing`，需要人工协调，而不是自动覆盖远端正文。
- C2 的 `--completed` 是调用方声明；脚本验证前缀和真实 Git branch/head，但无法仅凭本地 Git 证明 GitHub 上所有已声明副作用均已执行。
- `pr-checks` 短等待上限为 60 秒且每次 gh 调用有 15 秒超时，但没有独立的总墙钟计时器；命令延迟可能叠加在等待时间之外。

## Delivery

- 分支：`feat/competitor-c1-c4`。
- 基线：`6753c620d51a3789075269561015d18a2bf86978`。
- 本地提交：提交信息 `feat(github): 实现 C1–C4 受控同步与编排交接`；仅本地提交，未 push、未打开 PR、未合并、未创建 tag/release、未发布 npm。
- GitHub Issues：#37（Epic）、#38（Story 6.1）、#39（Story 6.2）、#40（Story 6.3）。#38–#40 保留 `hitl` 与 `autopilot:paused`；维护者完成本会话后的复核后，需移除 `autopilot:paused` 并决定是否保留 `hitl`，再允许 Autopilot 消费。
- 远端 `main` 曾在竞态中写入 Epic 3 intake 的误映射；本分支包含对应删除/修正，需随本分支后续合并清理，未在本会话 push。
- 版本：保持 `0.2.0`；未执行 C5/C6/C7/C8 或发布动作。

## Final Summary

~~~json
{
  "result": "_bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/epic-github-sync-control-result.md",
  "status": "built",
  "blocked_reason": null,
  "unverified_risks": [
    "真实 GitHub Actions、GitHub Enterprise 与真实多代理 Codex consume 未在本机执行；已完成真实只读 gh 边界与 fake/真实临时 Git 回归。",
    "C1 本地基线首次初始化在内容分歧时按设计 fail-closed，需人工对齐。",
    "C2 --completed 由调用方声明，脚本不能仅凭本地 Git 证明 GitHub 副作用已执行。"
  ]
}
~~~
