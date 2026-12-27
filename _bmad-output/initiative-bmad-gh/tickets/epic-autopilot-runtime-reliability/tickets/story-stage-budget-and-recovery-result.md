---
title: "Autopilot 阶段预算、准确时间与失败现场恢复"
ticket: 1
status: built
interactive: false
review: high
review_model: "deepseek-flash (high reasoning; fresh read-only codex exec reviewers; no separate review_model)"
baseline_revision: "db48a1f2875d5d30dfb4e1b8145635d48f269e68"
branch: "fix/autopilot-timeout-budget-recovery"
---

# Autopilot 阶段预算、准确时间与失败现场恢复

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E05-REQ-01 | `skills/bmad-gh-autopilot/scripts/autopilot.mjs:500,674,8497-8505,9241-9294`；`skills/bmad-gh-autopilot/assets/gh-autopilot.toml`；`_bmad/custom/gh-autopilot.toml` | `npx vitest run tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs -t 'validates independent stage budgets|starts review with its own budget|gives implement its own stage budget|caps direct-consume stage budgets'`；`npx vitest run --testTimeout=15000` | 通过；implement/review 各自在阶段开始时取 `min(阶段预算, max(0, 当前租约剩余时间 - 清理余量))`（清理余量为租约预算 10%，限制在 2 秒至 2 分钟）；直接 consume 新建的租约 TTL 真实截断超长阶段预算；旧 `execution_timeout_minutes` 回退与非法预算校验保持有效。 |
| E05-REQ-02 | `autopilot.mjs:7703-7735,8121-8270,8384-9745` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'caps the review budget by the remaining lease|reports an in-budget Codex review timeout|reports an exhausted implement budget|reports positive setup elapsed'`；`npx vitest run --testTimeout=15000` | 通过；超时错误、失败评论与 report 记录阶段配置预算、有效预算、租约限制、清理余量与实际耗时；启动前预算耗尽也报告正的实际等待耗时；阶段预算预留恢复清理余量以保证租约内完成恢复与释租；租约到期或所有权丢失时按 fail-closed 跳过恢复发布与 issue 修改。 |
| E05-REQ-03 | `autopilot.mjs:9480-9506` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'records real completion times'`；`npx vitest run --testTimeout=15000` | 通过；成功 marker 同时保留 `started_at` 与真实 `finished_at`，`report.succeeded_at` 与 marker 一致。 |
| E05-REQ-04 | `autopilot.mjs:6642-6650,7021-7078,7255-7305,8850-8890,9523-9745` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'preserves a failed dirty worktree|revalidates cumulative inherited|fails recovery closed when inherited|uses a bounded canonical recovery branch|skips recovery publication and issue mutation|revalidates active lease ownership after publishing recovery|does not report a scheduled retry when recovery only partially succeeds'`；`npx vitest run --testTimeout=15000` | 通过；恢复分支使用定长安全哈希名，候选净增量先过滤并扫描密钥，继承内容须满足当前 guardrails，恢复前按累积树相对当前 base 重验；推送后再次刷新租约，过期租约、所有权丢失或 marker 写入失败时不发布/不改 issue/不删除工作树。 |
| E05-REQ-05 | `autopilot.mjs:7820-7905,9270-9295` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'escapes and bounds untrusted|commits guarded worktree changes|supports review_model|consumes end-to-end'`；`npx vitest run --testTimeout=15000` | 通过；issue 内容经 JSON 转义与长度截断后进入 prompt；implement 遗留脏改动在 review 前提交检查点；review prompt 覆盖 committed/staged/unstaged/untracked；Codex 调用未禁用 subagent 或多代理能力。 |
| E05-REQ-06 (OKR-5) | `autopilot.mjs:2115-2150,2346-2510,8310-8383,9523-9745` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'workflow token|force-with-lease when publishing|stale-snapshot recovery|recognized status|committed history|reuses an existing blob|raw recovery file count'`；`npx vitest run --testTimeout=15000` | 通过；恢复元数据跨失败 marker 保留；lease 丢失或过期时不会远端推送；恢复 push 使用 workflow token 与 `--force-with-lease`；路径、累计改动数、密钥与 metadata 全部 fail-closed。 |
| OKR-5 | 本 epic 的 Story 5.1 全部实现与回归 | `uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh`；`npx vitest run --testTimeout=15000` | 通过；`OKR-5` 由 Story 5.1 覆盖，trace `clean=true`；全量测试 6 文件 512/512 通过。 |
| INV-5 | `autopilot.mjs:7820-7905`；`autopilotSecretValues` 覆盖 GitHub/Deploy Key/模型/自定义 API key；`docs/reference/autopilot.md` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'rejects known secrets|workflow token secrets|symlink targets|isolates automation|escapes and bounds untrusted'`；`npx vitest run --testTimeout=15000` | 通过；issue 内容与历史失败摘要按不可信数据转义；模型、GitHub、workflow token 文件、路径名、符号链接、历史 blob 与提交消息均在推送前脱敏/拒绝。 |
| INV-6 | `autopilot.mjs:2115-2150,7021-7078,7255-7305,8850-8890,9523-9560` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'literal pathspecs|rejects known secrets|fails recovery closed|revalidates restored recovery|parent head does not match|仅有本地分支且无可信 PR|skips recovery publication|revalidates active lease ownership after publishing recovery'`；`npx vitest run --testTimeout=15000` | 通过；恢复只写入独立 `autopilot-recovery/<ticket-hash>/<run-hash>` 分支，不写入 PR 分支或 `main`；所有权失败、过期租约、恢复后租约丢失或 marker 未持久化均不修改 issue 且保留本地工作树。 |
| REQ-INT-01/02 | 变基至 `db48a1f`；保留 main 的 Epic 4 / Story 4.1 并顺延本分支为 Epic 5 / Story 5.1 / CAP-5 / OKR-5 / E05-REQ-* | `git diff --check`；`uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh` | 通过；全部冲突按双边语义解决，main 的 PR #26/#29 代码、工单、文档与测试保留；ticket tree `clean=true`，无重复编号或覆盖漂移。 |
| REQ-INT-03/04 | main 自动合并/关闭链路与分支恢复/预算、workflow/token 边界、review 检查点与不可信 prompt 边界 | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'Autopilot 自动合并触发|恢复现场重试成功并打开 PR 后|CI 失败分支在 observe 与 dry-run|commits guarded worktree changes|escapes and bounds untrusted|revalidates active lease ownership|reports positive setup elapsed|does not report a scheduled retry'`；`npx vitest run --testTimeout=15000` | 通过；main 自动合并/关闭 16 项回归保留；新增恢复→重试→workflow_run 自动合并/关闭、恢复后租约复验、marker 失败保留工作树、清理余量与启动前正耗时、observe/dry-run CI 失败只读守卫、review 前检查点、不可信 issue 边界等集成回归并通过。 |
| REQ-INT-05 | 全量验证与副本/协议检查 | `npm run check`；`npx vitest run --testTimeout=15000`；`node .github/scripts/bmad-gh-autopilot.mjs --check`；两项 `cmp`；`tickets.py trace`；BMAD validators；配置校验；固定版本 OpenCode v2 门禁 | 通过；见下方命令实跑记录。原任务以仓库 CI 固定版本 `2.0.32` 通过；后续在 `0378613` 上补齐 v2.6.7 `skill://` 宿主内置技能兼容后，本机真实 `opencode 2.6.7` 也已实测通过，详见 Follow-up。 |

Executed verification commands:

```text
npm run check -> exit 0; 12 files checked; no fixes or warnings
npx vitest run --testTimeout=15000 -> exit 0; 6 files, 512/512 passed; 573.78s
node .github/scripts/bmad-gh-autopilot.mjs --check -> exit 0; ok=true, mode=auto
uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; ok=true, errors=[], warnings=[]
resolve_customization.py --check -> exit 0; all installed skills ok
validate_manifests.py -> exit 0; bmod files valid
validate_skills.py --strict skills/* -> exit 0; all skills pass
uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh -> exit 0; clean=true
cmp skills/bmad-gh-autopilot/scripts/autopilot.mjs .github/scripts/bmad-gh-autopilot.mjs -> exit 0
cmp skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml .github/workflows/bmad-gh-autopilot.yml -> exit 0
git diff --check -> exit 0
OPENCODE_BIN=/tmp/opencode-v2-2.0.32/node_modules/.bin/opencode npm run test:opencode-v2 -> exit 0 (pinned OpenCode v2.0.32; hostBuiltinSkillIds=["opencode","report"])
```

RED baseline（集成）：在变基前 HEAD `9dceed2` 上运行 `origin/main` 的自动合并/关闭回归失败；修复阶段对累计恢复 guardrails、规范恢复分支名、所有权失败不恢复、过期租约清理、预算耗尽耗时、不可信 issue JSON 边界与 review 检查点新增/强化回归，均先在未修复代码上观察到失败，再统一修复。

## Follow-up: OpenCode v2.6.7 宿主内置技能 URI 兼容（baseline 0378613）

- Spec: `_bmad-output/spec-opencode-v2-host-skill-uri.md`。

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| INV-1 | `scripts/opencode-v2-regression.mjs:960-991` | 真实 `opencode v2.0.32` 与 `opencode v2.6.7` 分别运行 `npm run test:opencode-v2` | 两版本门禁均退出 0；旧 `/builtin/` 内置技能继续被识别，v2.6.7 `skill://<id>/SKILL.md` 不再被误判为 unexpected skill。 |
| INV-2 | `scripts/opencode-v2-regression.mjs:973-990` | `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000 -t 'forged skill URI'` | 3/3 通过；authority 与 id 不匹配、路径穿越、含凭据/查询的 `skill://` 路径均按 unexpected skill 失败。 |
| INV-3 | `scripts/opencode-v2-regression.mjs:960-991`；`tests/bmad-gh/opencode-v2-host.test.mjs` | `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000` | 62/62 通过；原有载荷、路径、负向隔离、宿主版本/启动阻断与报告断言未削弱。 |
| REQ-01 | `scripts/opencode-v2-regression.mjs:960-991` | 真实 `opencode v2.0.32`、`opencode v2.6.7` 门禁 | 保留绝对 `/builtin/` 路径识别，并新增严格匹配条目 id 的 `skill://<id>/SKILL.md` URI 识别。 |
| REQ-02 | `tests/fixtures/fake-opencode.mjs:29-42,287-296,498-502`；`tests/bmad-gh/opencode-v2-host.test.mjs:361-379` | `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000 -t 'accepts legacy and v2.6.7 skill URI host builtins together'` | 通过；fake 宿主同时返回 `/builtin/` 与 v2.6.7 `skill://` 内置技能时，正负阶段均通过且 `hostBuiltinSkillIds = ["browser","opencode","report"]`。 |
| REQ-03 | `tests/bmad-gh/opencode-v2-host.test.mjs:649-674` | `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000 -t 'forged skill URI'` | 通过；伪造或不匹配的 `skill://` 路径均触发 `unexpected skills` 并令门禁失败。 |
| REQ-04 | `docs/development/testing.md:27,92,159`；`docs/architecture.md:25,60`；`docs/development/development.md:17` | `npx vitest run tests/packaging.test.mjs tests/bmad-gh/skills.test.mjs --testTimeout=15000`；`git diff --name-only -- README.md` | 141/141 通过；文档说明两种内置技能形态，README 保持未改动。 |
| REQ-05 | 本 result 与工单树 result；`scripts/opencode-v2-regression.mjs:960-991` | `npm run test:opencode-v2`（真实 `/usr/bin/opencode`，`opencode v2.6.7`） | 退出 0；`status=passed`，正负阶段均注册 10/10 个打包 skill，`E01-REQ-01/02/03/06` 全通过，`hostBuiltinSkillIds = ["browser","opencode","report"]`。 |

Executed verification commands:

```text
npm run test:opencode-v2 (global /usr/bin/opencode, opencode v2.6.7) -> exit 0; status=passed; E01-REQ-01/02/03/06 passed; positive/negative 10/10; hostBuiltinSkillIds=["browser","opencode","report"]
OPENCODE_BIN=/tmp/opencode-v2-2.0.32/node_modules/.bin/opencode npm run test:opencode-v2 -> exit 0; opencode v2.0.32; status=passed; positive/negative 10/10; hostBuiltinSkillIds=["opencode","report"]
npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000 -> exit 0; 62/62 passed; 112.58s
npx vitest run tests/packaging.test.mjs tests/bmad-gh/skills.test.mjs --testTimeout=15000 -> exit 0; 141/141 passed
npm run check -> exit 0; 12 files checked; no fixes or warnings
uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh -> exit 0; clean=true
git diff --check -> exit 0
```

RED baseline（follow-up）：在 `0378613` 上实跑 `npm run test:opencode-v2`（`opencode v2.6.7`）退出 1，报 `unexpected skills: browser, opencode, report`；新增 mixed fake-host 回归也在未修复代码上失败（门禁返回 1）。修复后真实 v2.6.7 与 v2.0.32 门禁及定向测试均通过。

### Pre-merge ticket-tree cleanup verification (baseline 1a9d1bf)

```text
git show --stat --oneline --summary 7daee7ca093072a5ac73f385110041d4c5ec660f -> exit 0; merge parents 1a9d1bf 与 ec921a9；无冲突解决
npm run check -> exit 0; 12 files checked; no fixes applied
git diff --check -> exit 0
uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh -> exit 0; clean=true
uv run _bmad/method/scripts/tickets.py --project-root . status _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake -> exit 0; next_id=4; Story 3.1/3.2 保持 built/done
uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; ok=true; errors=[]; warnings=[]
node .github/scripts/bmad-gh-autopilot.mjs --check -> exit 0; ok=true; mode=auto
```

本轮合入的 `origin/main` 仅修改工单树文件，不涉及代码或测试；工作树清理后重新执行上述全部检查并通过。

## Review

### Pre-merge ticket-tree cleanup review (baseline 1a9d1bf)

- **Executed level:** `medium`（1 个全新独立只读 reviewer 执行冷 diff 与契约规范两遍协议）。
- **Reviewer target/model/fallback:** 独立评审由 `collaboration.spawn_agent(fork_turns="none")` 启动；其内部子评审未返回输出后，按 fallback 使用独立只读 `codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories --effort high` 完成两遍协议，继承 `deepseek-flash`（high reasoning）。只读评审会话未修改工作树；主流程复核后应用确认修复并本地提交。
- **Checked — Pass 1（spec-blind 冷 diff）：** 合并提交 `7daee7c` 相对两个父提交及 combined diff；合入的 Epic 3、Epic 4、Story 3.3 与 Epic 3 `tickets.toml` 全部 hunk；工作树 6 个清理文件；`tickets.py` 的加载、重复 `tracker_id` 校验、`next_id()`、`add`、`move`、`status` 与 `trace` 路径；Autopilot 工单加载、issue 关联、mirror、分支匹配与 ticket key 生成；根 `tickets.toml` 与 Epic 3/4/5 容器。
- **Checked — Pass 2（契约与标准）：** 原始 spec、Story 5.1、`AGENTS.md`、`CONTRIBUTING.md`、`docs/development/review.md`、`docs/glossary.md`、`docs/guides/ticket-tree.md`；确认基线 `1a9d1bf` 到合并提交之间治理规则未变；核对 `90ba4ff`、`ec921a9`、`c32b6e3` 的上游状态变化，以及本 result 与交付备注。
- **Findings:** CONFIRMED 1：删除误建 Story 3.3 后若不在 Epic 3 `tickets.toml` 保留 `next_id = 4`，`tickets.py next_id()` 会把下一个新工单再次分配为 `3.3`，与 `move` 维护的编号不复用语义冲突，且 `ec921a9` 已将该误建工单镜像为 `in-progress`；已加入 `next_id = 4`，并用 `tickets.py status` 验证返回 `next_id=4`、`tickets.py trace` 保持 clean。PLAUSIBLE 0，REFUTED 0。
- **Coverage gaps / unverified risks:** `Cannot verify from diff`：GitHub issue #31 当前标签、assignee、父级关系，以及 PR #32 的 head/base/所有权状态需以 GitHub 实际状态确认；远端是否仍有 `story/3.3-*` 分支或恢复引用也需远端查询。评审者按协议不运行测试；构建者在最终修改后重新执行全部本地验证。

### Follow-up medium review (baseline 0378613)

- **Executed level:** `medium`（1 个全新只读 reviewer 执行两遍协议）。
- **Reviewer target/model/fallback:** `collaboration.spawn_agent(fork_turns="none")` 两次未投递任务正文（仅返回要求补充任务的空响应），改用独立只读 `codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories` 会话，继承 `deepseek-flash`（high reasoning）；reviewer 未修改工作树。
- **Checked:** `scripts/opencode-v2-regression.mjs`、`tests/fixtures/fake-opencode.mjs`、`tests/bmad-gh/opencode-v2-host.test.mjs`、`docs/development/testing.md`、`docs/architecture.md`、`docs/development/development.md`、`AGENTS.md`、`CONTRIBUTING.md`、`docs/development/review.md`、本 spec/result、`.opencode/plugins/bmad-gh.js`、`tests/packaging.test.mjs` 与 `tests/bmad-gh/skills.test.mjs` 的文档契约，以及 `isHostBuiltinSkill -> indexEntries -> validatePositive/validateNegative -> runOpenCodeV2Regression` 与 fake `/api/skill` 提供方。
- **Findings:** CONFIRMED 1（contract gap，评审时）：两份 result 当时尚未更新 v2.6.7 实测并保留旧“不支持/不在契约内”说明；已由随后的 Follow-up 更新修复。PLAUSIBLE 0，REFUTED 0。
- **Coverage gaps / unverified risks:** 本轮已完成真实 OpenCode v2.0.32 与 v2.6.7 宿主门禁；未执行真实 GitHub Actions/GraphQL/SSH 或真实 Codex 多代理运行。

### Integration rebase review (baseline db48a1f)

- **Executed level:** `high`（4 条独立评审路径 + 风险专项 + 唯一一次 fresh gap sweep）。
- **Reviewer target/model/fallback:** 使用隔离只读 `codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories --effort high`，继承 `deepseek-flash`（high reasoning），未配置单独 review model；`collaboration.spawn_agent(fork_turns=none)` 未投递任务正文（空闲回复要求补充任务），因此按既有 fallback 改用独立 CLI 会话，评审未修改工作树。
- **Cold control-flow (`cold-control`):** Checked `.github/scripts/bmad-gh-autopilot.mjs`、逐字节一致副本、`validatePolicy`、`guardChangedFiles`、`issueRunSummary`、`executePlan`、`completeMergedIssue`、恢复快照/恢复函数、`runCodexPhase`、`recoverConsumeFailure`、`consumeIssue` 与 CLI 路由。CONFIRMED：多代恢复只校验增量 guardrails；恢复分支名过长或含特殊字符时与 marker 不一致，修复为定长 ticket/run 哈希；PLAUSIBLE：review 可能早于 implement 脏改动提交，改为 implement 后先提交检查点并让 review 覆盖完整 worktree。REFUTED：无。
- **Cold cross-file (`cold-cross-file`):** Checked 两份引擎副本、GitHub adapter、workflow/模板/策略副本、ticket tree、`.gitignore`、docs/skills 与测试消费方。CONFIRMED：所有权失败前无 recoveryParent 时误推已有本地分支；继承快照文件绕过当前 guardrails；非 initiative 顶层 result 被暂存。修复为仅在有已校验 recoveryParent 后恢复、快照继承内容 fail-closed、将顶层 result 移出索引但保留本地忽略文件；REFUTED：无。
- **Informed test gaps (`informed-tests`):** Checked `AGENTS.md`、测试/评审指南、两份 spec、Story 5.1/4.1 工单树、全部新增测试与 fake harness。CONFIRMED：链式恢复收紧策略、启动预算耗尽耗时、直接 consume 租约 TTL 截断、CI 失败分支 observe/dry-run、SIGTERM 后代等待与现场恢复；PLAUSIBLE：生产 `workflow_run` 失败 marker 继承恢复元数据。均已补齐为真实行为测试并验证。REFUTED：无。
- **Informed contract/standards (`informed-contract`):** Checked `AGENTS.md`、`CONTRIBUTING.md`、architecture/development/review/testing/reference/glossary、README、getting-started、两份 spec、工单树与安装副本。CONFIRMED：issue 标题/正文未经 JSON 转义/截断进入 prompt；顶层 result 暂存；交付记录基线/测试数过期；`policy_hash` 所有权文案与 main 实现不一致；development.md intake 文案与 README/getting-started 同步缺口。均已修正，且 `tickets.py trace` 保持 clean。REFUTED：无。
- **Risk specialist (`risk-specialist`):** Checked workflow/token/secret 隔离、event 触发、plan/consume concurrency、自动合并/关闭、lease 唯一性、恢复分支与 force-with-lease、路径/规模及独立多代理评审边界。CONFIRMED：累计恢复 guardrails 绕过；过期租约仍被 `latestOpenLease` 当作恢复所有权。均先补失败测试后修复；REFUTED：无。
- **Resolved claims ruling:** 无被驳回的评审发现。`_bmad-output/autopilot-timeout-budget-recovery-result.md` 依用户要求在本地更新，但按仓库治理规则不进入 Git 索引；工单树内 result 保留全部验证与裁决记录。
- **Fresh gap sweep (`gap-sweep`):** 唯一一次独立只读会话检查最终 staged diff，CONFIRMED 4 且全部修复并回归：恢复发布前后使用过期租约时间且发布后未复验；租约受限阶段超时缺少清理余量；失败 marker 写入失败仍强制删除 worktree；启动前预算耗尽报告 0 耗时。修复后再次全量验证通过，未重复执行第二次 sweep。Checked：最终 staged diff（baseline `db48a1f`）、两份引擎副本、workflow/模板/策略、全部测试、文档/spec/工单树及恢复/consume/executePlan 调用链。
- **Coverage gaps / unverified risks:** 仓库 CI 固定的真实 OpenCode v2.0.32 门禁已通过（以临时 `OPENCODE_BIN` 运行）；**后续更新（baseline 0378613）：** 本机全局 `opencode 2.6.7` 在修复 `skill://<id>/SKILL.md` 宿主内置技能识别后也已实测通过，见上方 Follow-up；未执行真实 GitHub Actions/GraphQL/SSH 或真实 Codex 多代理运行，行为由 fake GitHub/Codex 与真实临时 Git 仓库覆盖。

### Pre-rebase implementation review (1312bcd)

- **Executed level:** `high` (four independent review angles + risk specialist + one fresh gap sweep; sweep run once).
- **Reviewer target/model/fallback:** Fresh isolated read-only `codex exec --ephemeral --sandbox read-only --no-subagents --no-read-memories` sessions using the inherited `deepseek-flash` profile with high reasoning; no separate review model was configured. The initial `collaboration.spawn_agent(fork_turns="none")` batch was interrupted after it made unauthorized worktree edits; its five derived read-only review reports were retained as independent inputs only, and every claim was verified and re-tested by the builder. The single final gap sweep was a separate fresh read-only `codex exec` session. No reviewer claim was accepted without code inspection and a behavior regression.
- **Cold control-flow (`cold-control`):** Checked full baseline diff and enclosing functions (`ensureWorktree`, recovery snapshot/publish/merge, `runCodexPhase`, `recoverConsumeFailure`, `consumeIssue`, CLI routing, workflows). CONFIRMED 3 and fixed: recovery metadata lost before a new snapshot; merge-base snapshots caused false conflicts on existing PR branches; history secret scanning failed to inspect intermediate commits. Refuted: none.
- **Cold cross-file (`cold-cross-file`):** Checked engine/copy parity, policy/schema, docs, ticket tree, workflows, tests and callers. CONFIRMED 5 and fixed: Git pathspec expansion in recovery staging; history secret scan; POSIX backslash path sanitization; recovery push used automation PAT and triggered push workflows; later PR/CI failure markers dropped carried recovery metadata.
- **Informed test gaps (`informed-tests`):** Checked spec/story, repository rules, all changed tests and callers. CONFIRMED gaps and added regressions for missing/changed/invalid recovery metadata, existing trusted PR success path, non-model secret sources, path/size guardrails, exact effective-budget calculation, real completion-time bounds, positive legacy short-lease policy, and recovery `--force-with-lease`; retained all prior assertions; tests were not weakened.
- **Informed contract/standards (`informed-contract`):** Checked spec, policy schema, docs distribution, marker/report contracts and contributor docs. CONFIRMED 3 and fixed: implement budget was anchored to consume start instead of stage start; recovery base-conflict file names were dropped; `CONTRIBUTING.md` still described the old shared timeout and `require_labels = ["story"]` contract.
- **Risk specialist (`risk-specialist`):** Checked permission/token routing, secret handling, recovery persistence, path/change-count guardrails, lease uniqueness and idempotency. CONFIRMED 4 and fixed: literal pathspec expansion; symlink/path/unreadable secret scan gaps; historical/net recovery file-set mismatch; recovery push after losing lease ownership. PLAUSIBLE 1 and fixed: recovery metadata with missing/unknown status now fails closed.
- **Fresh gap sweep (`gap-sweep`):** Checked the final diff and resolved locations. CONFIRMED 6 and fixed: carried metadata lost source `run_id`; later excluded-only incremental work discarded a still-valid safe snapshot; reused blobs hid secret-bearing historical paths; redacted display paths could merge and break file-count validation; commit-message scanning could fail open on large output/errors; unused default `execution_timeout_minutes` rejected otherwise-valid short-lease policies. REFUTED: an apparent deleted schedule/store test was confirmed to be relocated, not removed. No second sweep was run.
- **Coverage gaps / unverified risks（历史记录，已关闭）：** 当时 real OpenCode v2 host gate 因未安装 `opencode` 为 `NOT VERIFIED`；**后续更新（baseline 0378613）：** 已使用本机真实 `opencode v2.6.7` 实测 `npm run test:opencode-v2` 通过，旧 OpenCode 未验证缺口已关闭。仍未执行 live GitHub Actions/GraphQL/SSH 与 live Codex multi-agent execution（使用 fake Codex/Git/GitHub + real temporary Git repositories）；prompt 与 Codex 参数不禁止 subagent/multi-agent，实际模型侧可用性仍取决于宿主。

## Rulings

- **Ruling — work item structure:** Added `epic-autopilot-runtime-reliability` (CAP-5 / OKR-5) under `initiative-bmad-gh` and one vertical Story 5.1, because stage budgets, execution timing, WIP recovery and review de-duplication form a distinct runtime-reliability capability rather than extending intake or sync epics.
- **Ruling — backward compatibility:** `execution_timeout_minutes` remains a per-stage fallback for policies that omit `implement_timeout_minutes`/`review_timeout_minutes`; its implicit default is not validated when both new stage budgets are explicitly configured. Repo/template use lease 180, implement 90, review 60.
- **Ruling — recovery format:** Recovery snapshots are incremental commits relative to the worktree's starting HEAD, pushed to immutable-run-scoped `autopilot-recovery/` branches with workflow token and `--force-with-lease`, only after confirming the current lease remains uniquely owned. Restore validates source run, branch/head, direct parent, raw file count and current guardrails.
- **Ruling — review de-duplication:** implement phase plans, implements, verifies and commits only; the dedicated review phase owns the single high/thorough `bmad-code-review` independent multi-agent review. If implement cannot commit inside the sandbox, Autopilot commits a checkpoint before review so the single review covers the complete implementation. No subagent/multi-agent capability is disabled.
- **Ruling — lease cleanup and recovery:** Effective stage budgets reserve a bounded cleanup margin (10% of the lease budget, clamped to 2 seconds–2 minutes); after a recovery push, the engine refreshes the issue again and requires the current run to remain the sole active lease. If lease ownership is lost or the failure marker cannot be persisted, the engine skips issue mutation and keeps the worktree.
- **Ruling — ticket store:** The configured ticket store is GitHub, and no GitHub Issue/PR was created per user instruction; the local ticket tree carries the new epic/story and `tickets.toml`, while the local result frontmatter records `status: built`.

## Delivery Notes

- Branch: `fix/autopilot-timeout-budget-recovery`; rebased upstream baseline: `db48a1f2875d5d30dfb4e1b8145635d48f269e68`; pre-rebase deliverable: `9dceed26863d9509295d8c03a4946648a0899fe9`.
- Ticket tree: main 的 Epic 4 / Story 4.1 保持原编号与状态；本分支新增能力顺延为 Epic 5 / Story 5.1 / CAP-5 / OKR-5 / E05-REQ-*。
- 合并前工单树清理（2026-12-27，任务基线 `1a9d1bf2b51ae5d027d28d4850c19558aa7ce028`）：合并 `origin/main` `ec921a910140e2f22405cf467ba5ade92811a18a`；移除误建的 Epic 3 / Story 3.3 并以 `next_id = 4` 保留其编号；将 issue #31 唯一映射到 Story 5.1 并设置 `tracker_status: review`；保留上游 PR #26/#29/#30 与 Epic 3/4 的 `status: done`。
- Local commit only; no push, GitHub Issue/PR, tag, release, repository setting, ruleset, deploy key or secret change.
- Skill source and `.github/scripts/bmad-gh-autopilot.mjs` remain byte-identical; workflow template and installed workflow remain byte-identical; repo policy and install policy template keep the same non-comment structure with only allowed mode/auto_merge/comment differences.
