---
title: 'Story Sync 边界场景回归测试'
type: feature
ticket: '1'
created: '2026-12-26'
status: built
baseline_revision: 'b83b50578b4648461001542f08cf14fa4b601e6b'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick, verification-gap, edge-case-hunter]
review_loop_iteration: 0
context:
  - .github/scripts/bmad-story-sync.mjs
  - skills/bmad-gh-story-sync/scripts/sync-github-status.mjs
  - tests/bmad-gh/sync-github-status.test.mjs
  - .github/workflows/bmad-story-sync.yml
  - docs/development/testing.md
  - docs/architecture.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-07, INV-2, OKR-2

**Problem:** Story Sync 当前逐容器直接写回，后续容器或 GitHub 调用失败会留下前面已写入的工单文件，且运行期失败只输出 stderr；CLI 测试尚未证明回滚、幂等、dry-run 等价与报告契约。

**Approach:** 在 Story Sync 入口为所有工单写入增加写前快照事务，任一同步阶段失败时恢复文件并输出可重试 JSON 报告；扩展隔离 fake `uv`/`gh` 夹具，使其真实写入工单字节、更新标签并注入故障，再通过真实 `.github/scripts/bmad-story-sync.mjs` CLI 覆盖四个边界场景。

## Boundaries & Constraints

**Always:** `INV-2`：dry-run 与写回复用 `planSync` 计划逻辑，不能静默漂移；失败必须非零退出、恢复被改动文件并输出可重试错误报告；成功的 dry-run 与写回 JSON 都必须包含 `synced`、`needs_decision`、`missing_issues`、`changed_files`；保留 merged PR 关闭校验、`--accept-closed` 人工关闭语义与 workflow completed 关闭守卫。

**Never:** 不创建真实 GitHub Issue，不运行真实 workflow，不 push/创建 PR/合并；不使用 `git checkout` 回滚；不改动 `_bmad/custom/gh-autopilot.toml`、workflow guardrails 或 Story 2.2/2.3 范围；不重复已有标签映射、分支匹配或单 issue 同步用例。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-01 | SECOND_CONTAINER_FAILURE | 两个容器均待写回，第二个容器 `tickets.py mirror` 失败 | CLI 退出 1；第一个容器文件字节恢复；JSON 含 `retryable: true` 与回滚文件 | `error.phase = "write_files"`，`rollback.errors = []` |
| E02-REQ-01 | GITHUB_LABEL_FAILURE | 工单文件写回后 `gh issue edit` 失败 | CLI 退出 1；已写工单文件恢复；JSON 可重试 | `error.phase = "labels"`，不留下文件漂移 |
| E02-REQ-02 | IDEMPOTENT_RERUN | 首次同步成功后，以相同远端状态再运行 | 第二次 `synced` 与 `changed_files` 为空，文件字节不变，无 mirror/edit 调用 | 无错误 |
| E02-REQ-03 | DRY_RUN_EQUIVALENCE | 同一待同步差异分别 dry-run 与写回 | `synced`、`needs_decision`、`missing_issues`、`labels_cleaned` 一致；dry-run 无文件/标签/Git 改动 | 无错误 |
| E02-REQ-07 | REPORT_CONTRACT | 分别运行 dry-run 与写回 | 两份 JSON 顶层都含 `synced`、`needs_decision`、`missing_issues`、`changed_files` | 无错误 |

</frozen-after-approval>

## Code Map

- `skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` -- 规范实现；`createFileTransaction()` 在 436-569、`mirrorWithTransaction()` 在 570-581、`adopt()` 在 768-824、`main()` 在 833-985；新增目标行快照/回滚、symlink 拒绝、失败报告与阶段标记。
- `.github/scripts/bmad-story-sync.mjs` -- 安装副本；必须与规范实现逐字节一致，也是 CLI 回归的真实入口。
- `tests/bmad-gh/sync-github-status.test.mjs` -- `SCRIPT` 在 36-39、fake `uv` 在 676-838、fake `gh` 在 840-931、`cliFixture` 在 970-1102、CLI 用例从 1103 起；扩展多容器、真实文件写入、标签状态更新与故障注入，新增失败回滚、幂等、dry-run 等价、报告契约与 adoption/skip 边界用例。
- `docs/development/testing.md` -- Story Sync 本地 dry-run 在 113-124，以及测试文件覆盖表第 24 行；补充边界覆盖和失败报告契约说明。
- `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests-result.md` -- 本任务计划与结果收据，保持 trace ID 完整。
- `_bmad-output/initiative-bmad-gh/deferred-work.md` -- 记录评审发现的基线既有 `--adopt-v2` 重跑去重缺口。

## Tasks & Acceptance

**Execution:**
- [x] `skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` 与 `.github/scripts/bmad-story-sync.mjs` -- 增加写前快照事务、回滚、阶段化可重试 JSON 失败报告，并让所有报告保留四个顶层字段；两份文件保持一致 -- 满足失败恢复与报告契约。
- [x] `tests/bmad-gh/sync-github-status.test.mjs` -- 先将 CLI 入口指向 `.github/scripts/bmad-story-sync.mjs`，扩展 fake `uv`/`gh` 与 fixture 支持多容器、真实文件字节、标签变更和故障注入，新增四个边界回归并更新既有传输失败断言；在修改生产脚本前运行 `npx vitest run tests/bmad-gh/sync-github-status.test.mjs` 确认新增用例 RED -- 以真实入口证明行为。
- [x] `docs/development/testing.md` -- 记录 Story Sync CLI 边界回归与失败 JSON 报告字段 -- 保持文档与行为一致。

**Acceptance Criteria:**
- E02-REQ-01: IF 任一同步阶段在写入工单后失败, THEN Story Sync shall 非零退出、恢复所有被改动工单文件并输出含 `retryable: true` 的 JSON 报告。
- E02-REQ-02: WHEN 以相同 GitHub 状态连续运行两次, THEN 第二次运行 shall 报告空 `synced` 与 `changed_files` 且文件字节不变。
- E02-REQ-03: WHEN 对待同步状态运行 `--dry-run`, THEN 计划字段 shall 与写回模式一致且工单文件、Git 工作树与 GitHub labels 均不变化。
- E02-REQ-07: WHEN dry-run 或写回完成, THEN JSON 顶层 shall 包含 `synced`、`needs_decision`、`missing_issues`、`changed_files`。
- INV-2: WHEN dry-run 与写回处理同一输入, THEN 两者 shall 共享同一 `planSync` 结果且不出现静默差异。
- OKR-2: WHEN 边界 CLI 测试套件运行, THEN 它 shall 仅用隔离 fake `uv`/`gh` 证明回滚、幂等、dry-run 等价与机器可比较报告。

## Implementation Notes

- 已实现目标工单写前快照事务、失败回滚（恢复字节/权限、删除 pulled 文件、拒绝 symlink 路径并返回 `unrestored_files`）和阶段化 `retryable` JSON 失败报告；`bmad.mirror` 抛错时通过 `markChanged` 恢复已变化的快照目标；`.github/scripts/bmad-story-sync.mjs` 与 `skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` 逐字节一致。
- 已扩展 fake `uv`/`gh` 与多容器 fixture，新增跨容器 mirror 失败、mirror 写后失败、GitHub label 失败、symlink 回滚拒绝、adoption 标签失败回滚、幂等重跑、dry-run 等价、跳过的报告与顶层报告字段测试；实现子代理确认新增断言在修改生产脚本前为 RED。
- 沙箱限制：直接运行 `npx vitest run tests/bmad-gh/sync-github-status.test.mjs` 时子进程管道被拒绝（`spawnSync uv EPERM`，18 个 CLI 用例失败、65 个通过）；使用仓库外 `/tmp/sandbox-compat.cjs` 仅替换子进程 pipe 传输并设置可写 `HOME=/tmp/home-test` 后，Sync/Skills/Packaging 三套 223 项测试全部通过。全量 `npm test` 为 370 通过、82 项环境失败（仅 `autopilot-engine`、`autopilot-policy`、`opencode-v2-host`：无安全非 `/tmp` 临时目录、OpenCode 本地端口监听 `EPERM`），变更相关测试全部通过；`uv run _bmad/scripts/resolve_config.py --check` 因只读 uv cache 无法获取锁。
- 评审：quick lens 2 项发现已修复；fresh gap sweep（verification-gap + edge-case-hunter）确认并修复 adoption 回滚测试缺口、跳过报告断言缺口、mirror 写后失败快照恢复与 symlink 回滚防护；`--adopt-v2` 重跑去重为基线既有问题，已记入 `deferred-work.md`；其余 2 项经核实驳回。
- 提交状态：沙箱内 `.git` 只读导致无法 `git add`/提交，改动保留在 worktree，交由 Autopilot 校验后提交与发布。

## Plan Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| 文件事务快照容器内所有工单并在 rollback 时恢复未写但字节/权限变化的快照，可能覆盖并发编辑 | medium | patch | 已在 `.github/scripts/bmad-story-sync.mjs:442-479` 与规范脚本确认：`snapshotContainer` 遍历全部 rows，`rollback` 遍历全部 snapshots；已改为只快照目标行并只恢复 `written` 路径。 |
| 回滚失败时失败报告仍固定 `changed_files: []`，隐藏残留漂移 | medium | patch | 已在 `.github/scripts/bmad-story-sync.mjs:561-565` 与 `:978` 确认：`rollback()` 收集 `errors` 并返回 `unrestored_files`，失败报告写入 `changed_files: rollback.unrestored_files`，并补回滚失败测试。 |
| `--adopt-v2` 在 mirror 成功、后续 `gh issue edit` 失败时没有 CLI 回滚回归测试（E02-REQ-01） | medium | patch | verification-gap 已核实：既有 adoption 用例（`tests/bmad-gh/sync-github-status.test.mjs:1315`、`:1379`）仅覆盖成功路径，失败回滚用例均未使用 `--adopt-v2`；已补 adoption 标签失败回滚测试。 |
| skipped CLI JSON 报告未断言四个顶层计划字段契约 | low | patch | verification-gap 已核实：`skip()` 新增 `emptyPlan` 展开，但 `--event-repo` 与非 GitHub store 跳过用例（`:1269`、`:1534`）未调用 `expectPlanContract`；已补断言锁定报告 schema。 |
| `mirrorWithTransaction` 在 `bmad.mirror` 抛出前已改写文件时不恢复快照文件 | medium | patch | 已核实：`tickets.py mirror` 自身会回滚常见错误，但进程被杀、输出不可解析或内部回滚失败时，`written` 仍为空，`rollback()` 不会恢复已快照的目标文件；已增加 `markChanged` 对比快照并补写后失败测试。 |
| 重复执行 `--adopt-v2` 会重写已链接工单并报告非空 `changed_files` | medium | defer | 已核实为基线既有行为：`b83b505` 的 `adopt()` 已无条件对 `planAdoption` 的全部 items 调用 `bmad.mirror`，不比较当前 `tracker_id`/`remote`；非本次变更引入，已记入 `deferred-work.md`。 |
| 失败 JSON 的 `adopted.linked` / `labels_moved` 仍列出被回滚或未执行的链接与标签 | false | reject | dry-run adoption 测试（`:1340`）已断言无任何写入时 `adopted.linked` 与 `labels_moved: 1`，说明这些字段是 adoption 计划元数据；失败报告同时以 `status: "failed"` 与 `error.rollback` 表达实际结果，不构成虚假完成声明。 |
| rollback 恢复已写工单时可能覆盖 mirror 后发生的并发用户编辑 | false | reject | `rollback()` 仅恢复 `written` 中由本次 mirror 实际改写的文件；按 E02-REQ-01，恢复这些文件到同步前字节正是事务语义，同步 CLI 未承诺对同一文件的并发编辑做合并。 |
| 工单路径在 rollback 前被替换为 symlink 时，`writeFileSync`/`chmodSync` 会跟随并修改树外目标 | medium | patch | 已核实：rollback 直接 `writeFileSync`/`chmodSync`，而 `_bmad/method/scripts/tickets.py:3201-3204` 的 `write_atomic` 明确拒绝 symlink 工单文件；已在 rollback 用 `lstatSync` 拒绝 symlink 并补测试。 |

## Design Notes

- 文件事务在每次 `bmad.mirror` 前按 item 匹配目标行并快照字节与权限；成功 mirror 返回的文件标记为已写，mirror 抛错时用 `markChanged` 把已变化目标纳入回滚。回滚只恢复 `written` 路径，恢复时用 `lstatSync` 拒绝 symlink，恢复原字节/权限或删除 pulled 文件，不调用 git；回滚失败路径进入 `unrestored_files` 与报告 `changed_files`。
- 运行期失败报告保持 JSON 单对象输出到 stdout，并在 stderr 输出人类可读错误：
  `status: "failed"`、`retryable: true`、`error.phase`（`read_tickets`/`github`/`write_files`/`labels`）、`error.message`、`error.rollback.{restored_files,removed_files,unrestored_files,errors}`，以及四个顶层计划字段；回滚成功时 `changed_files` 为空，失败时列出未恢复路径。
- 参数错误、缺少 BMad v7 等预检失败维持 stderr-only 行为；进入同步流程后的工单读取、GitHub 与写回失败输出结构化报告。
- 跳过的单 issue 模式报告也包含四个顶层计划字段；dry-run 与写回共用 `planSync` 与 `adopt` 计划。
- fake `uv` 按 mirror item 修改实际工单 frontmatter 并持久化配置状态，支持 mirror 写前/写后失败、权限变化、pulled 文件与 symlink/directory 替换；fake `gh` 的 `issue edit` 同步更新标签并支持失败注入。

## Verification

**Commands:**
- `HOME=/tmp/home-test NODE_OPTIONS="--require /tmp/sandbox-compat.cjs" npx vitest run tests/bmad-gh/sync-github-status.test.mjs tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs --reporter=dot` -- result: 3 files / 223 tests passed.
- `npx vitest run tests/bmad-gh/sync-github-status.test.mjs --reporter=dot` -- result: sandbox blocks child pipes (`spawnSync uv EPERM`), 65 passed / 18 failed; all 18 are CLI fixtures that spawn fake `uv`.
- `npm run check` -- result: Biome checked 12 files, no fixes.
- `cmp -s .github/scripts/bmad-story-sync.mjs skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` -- result: exit 0.
- `HOME=/tmp/home-test NODE_OPTIONS="--require /tmp/sandbox-compat.cjs" npm test -- --reporter=dot` -- result: 370 passed / 82 failed, all in `autopilot-engine`, `autopilot-policy`, `opencode-v2-host` due to no safe non-`/tmp` temp directory and OpenCode localhost listen `EPERM`; no changed-area failures.
- `node .github/scripts/bmad-gh-autopilot.mjs --check` -- result: `ok: true`.
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` -- result: blocked by read-only uv cache (`Could not acquire lock` / `Read-only file system`).



## Code Review

### 2026-12-26

> **Code review complete.** 0 decision-needed, 6 patch, 4 defer, 8 rejected.

High 深度多视角独立评审（enclosing-flow、cross-file-history、verification-gap、intent-alignment、standards-and-context、security-concurrency，以及跨簇 seam 复核与一次 gap sweep）；`workflow.fixes=apply`、`workflow.interactive=false`。

**Patch（已修复并通过验证）**

- [x] [Review][Patch] mirror 写后失败的 pulled 文件不参与回滚 —— `createFileTransaction`/`mirrorWithTransaction` 增加 pulled 行目录快照与失败后新文件清理，补 `removes a pulled file when mirror fails after writing it`。
- [x] [Review][Patch] `read_tickets` 阶段失败报告无回归测试 —— fake `uv` 增加 `failStatus` 注入，补 `reports a retryable read_tickets failure when status cannot be read`。
- [x] [Review][Patch] 失败报告硬编码 `retryable: true` —— 改为按回滚完整性推导（存在 `unrestored_files`/`errors` 时为 `false`），并在 symlink/目录替换两个用例断言 `retryable: false`。
- [x] [Review][Patch] `skills/bmad-gh-story-sync/SKILL.md` 仅记录成功 JSON —— 补充失败报告字段与 `retryable` 语义。
- [x] [Review][Patch] `docs/development/testing.md` 仍写 `retryable: true` —— 改为按回滚完整性说明。
- [x] [Review][Patch] 结果文件 Code Map / Review Triage Log 行号引用陈旧 —— 更新为当前行号。

**Defer（已记录于 deferred-work.md）**

- [x] [Review][Defer] 回滚前已存在的 symlink 工单被 `markChanged` 误报为未恢复 —— 异常前置状态；加固项。
- [x] [Review][Defer] 回滚 symlink 守卫为 check-then-act，可被并发替换绕过 —— 需并发篡改；`O_NOFOLLOW`/`write_atomic` 加固。
- [x] [Review][Defer] 回滚恢复非原子（原地 `writeFileSync`+`chmodSync`） —— 崩溃原子性加固项。
- [x] [Review][Defer] `run()` 对 `uv`/`gh` 子进程无超时 —— 基线既有。

**Rejected（驳回）**

- 标签写入在文件事务外且失败报告不描述标签侧状态 —— E02-REQ-01 只要求文件回滚；标签幂等可重试。
- 原始 `uv`/`gh` stderr 未脱敏 —— 低置信，`gh` 自身脱敏 token。
- fake `uv` mirror 缺少 `after`/未知键校验 —— 当前无 item 使用，低影响。
- 测试内两套 frontmatter 序列化器不一致 —— 无测试可观察，外观问题。
- CLI 测试与单测分别针对两份脚本副本 —— 有意设计，`skills.test.mjs` 强制逐字节一致。
- fake `gh` 的 label add 去重语义与 `withLabelEdit` 不同 —— 低影响。
- `rollback.errors` 未排序 —— 无断言依赖顺序。
- 失败报告不含成功态字段（`labels_cleaned` 等） —— 信息性，workflow/SKILL 仅消费四个计划字段。
