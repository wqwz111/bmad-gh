---
title: "Story 10.1: 统一 Intake 领域模型、库存与不变量"
ticket: 5
status: built
created: '2027-01-01'
interactive: false
review: medium
baseline_revision: '89527e6a9552dcaac5795fd976e73eba60f69e11'
---

# Story 10.1: 统一 Intake 领域模型、库存与不变量 — 交付记录

## Intent

统一 issue-first Intake 的共享领域模型：以仓库限定 Issue 身份、来源与接纳证据、生命周期状态和入口盘点为单一事实源，并让 ready、consume 与 PR 路径对缺少 live GitHub Issue 身份的正式工单 fail-closed，同时把纯本地 scratch/planning 草稿排除在正式工单之外。

## Acceptance Proof

| AC | 实现位置 | 行为测试 / 证据 | 结果 |
|---|---|---|---|
| 提供共享身份/来源/不变量模块与行为测试 | `skills/bmad-gh-autopilot/scripts/intake-core.mjs`、`.github/scripts/intake-core.mjs`（逐字节安装副本） | `tests/bmad-gh/intake-domain.test.mjs` 覆盖仓库身份规范化、issue URL 解析、live Issue 校验、来源/接纳证据、`admit` 元数据、`Ticket => live Issue` 失败码、重复 `tracker_id`、scratch/正式边界、生命周期/证据表、入口盘点与源/安装副本一致性 | `npx vitest run tests/bmad-gh/intake-domain.test.mjs`：8 passed；`cmp` 源与安装副本一致 |
| 正式工单缺少 live Issue 身份时从 ready/consume/PR 路径 fail-closed | `_bmad/method/scripts/tickets.py` 的 `filter_issue_first_view` / `cmd_next`；`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs`（安装副本 `.github/scripts/bmad-story-sync.mjs`）；`skills/bmad-gh-github-ops/scripts/github-ops.mjs` 的 `resolveBranchIssueReference` | `intake-domain.test.mjs` 真实运行 `tickets.py next --synced` 验证 `ready_to_start` 仅保留有效身份工单并报告 `missing_issues`（`issue_first_required`、`remote_repo_mismatch`）；`github-ops.test.mjs` 断言 `ticket_not_published`/`remote_missing`；`sync-github-status.test.mjs` 断言 `issue_first_required` 写前失败 | ready 路径：`npx vitest run tests/bmad-gh/intake-domain.test.mjs` 通过；Story Sync 既有 `planSync` 单测 23 passed；PR/CLI 新用例已加入，但受沙箱 Node 子进程 `EPERM` 限制未在本机执行，详见“环境限制” |
| 纯本地 scratch/planning 草稿不被视为正式工单 | `intake-core.mjs` 的 `isScratchDraft` / `isFormalTicket` 与审计排除；`tickets.py` 的 `_is_scratch_row`；Story Sync 的 scratch 跳过；`github-ops.mjs` 的 scratch 允许分支 | `intake-domain.test.mjs` 覆盖 `scratch`/`origin`/`status:draft`/`formal:false` 与带身份草稿；真实 `tickets.py next --synced` 验证 scratch 不进入 `ready_to_start` 且不出现在 `missing_issues`；新 PR 与 sync 用例覆盖 scratch 成功路径 | 领域模型与 ready 路径已实际执行通过；PR/sync CLI 用例受同一沙箱限制未执行，已保留断言等待 CI/评审阶段运行 |

## Changes

- 新增共享 Intake 领域模块 `skills/bmad-gh-autopilot/scripts/intake-core.mjs` 及逐字节安装副本 `.github/scripts/intake-core.mjs`：仓库限定身份（`normalizeRepoIdentity`、`parseIssueUrlIdentity`、`issueIdentity`）、live Issue 校验（`validateLiveIssue`）、来源/接纳元数据（`admissionMetadata`、`ADMISSION_ORIGINS`、`ADMISSION_EVIDENCE_TABLE`）、生命周期（`TICKET_LIFECYCLE_STATES`）、入口盘点（`ENTRY_POINT_INVENTORY`）、结构不变量（`evaluateAdmittedTicket`、`assertAdmittedTicket`、`auditIssueFirstTickets`）与 scratch 判定（`isScratchDraft`、`isFormalTicket`）。
- `_bmad/method/scripts/tickets.py`：从叶子 frontmatter 水合 `remote`、`origin`、`admitted_at`、`admitted_from_hash`、`scratch`/`draft`/`planning`/`formal`，公开身份相关字段；GitHub store 下 `next --synced` 过滤 `ready_to_start`/`in_progress` 中缺少 live Issue 身份的正式工单并在 `missing_issues` 说明原因，scratch 静默隐藏；`ready_to_refine` 与 `blocked` 保持既有规划视图行为。
- `skills/bmad-gh-github-ops/scripts/github-ops.mjs`：PR 检查分支解析读取工单叶子文件，正式工单缺少 `tracker_id`/`remote`、仓库或编号不匹配时 fail-closed；`repo` store 行为保持不变；scratch 草稿允许通过且不产生 `issue_ref`。
- `skills/bmad-gh-story-sync/scripts/sync-github-status.mjs` 与安装副本 `.github/scripts/bmad-story-sync.mjs`：正式工单缺少 live Issue `tracker_id` 时在任何写回前以 `issue_first_required` 失败；scratch 草稿跳过；`--adopt-v2` 历史接管路径保持兼容。
- `skills/bmad-gh-story-sync/SKILL.md`、`skills/bmad-gh-story-setup-ci/SKILL.md`：Story Sync CI 安装说明同步复制 `.github/scripts/intake-core.mjs`。
- 文档：`docs/guides/ticket-tree.md` 增加 Issue-first 领域模型、证据表、scratch 边界、入口盘点与失败关闭路径；`docs/architecture.md` 记录共享模块与不变量；`docs/development/testing.md` 增加 `intake-domain.test.mjs` 与运行入口。
- 测试：新增 `tests/bmad-gh/intake-domain.test.mjs`，扩展现有 `tests/bmad-gh/github-ops.test.mjs` 与 `tests/bmad-gh/sync-github-status.test.mjs` 的 fail-closed/scratch 验收断言，未削弱既有断言。

## TEA Gate

- **Test design（bmad-tea-test-design）**：配置 `[modules.tea].test_artifacts = "{project-root}/_bmad-output/test-artifacts"`。已产出 `_bmad-output/test-artifacts/test-design/test-design-epic-3.md`（Autopilot 门禁对 ticket ref `3.5` 要求的官方最终测试设计）、`test-design/test-design-epic-autopilot-intake.md` 与 `test-design/test-design-progress-epic-autopilot-intake.md`，覆盖 epic/story 验收、风险 R-001..R-005、覆盖矩阵与测试范围。
- **Automation（bmad-tea-automate red/expand 等价 TDD）**：
  - RED：实现前运行 `npx vitest run tests/bmad-gh/intake-domain.test.mjs`，套件因 `skills/bmad-gh-autopilot/scripts/intake-core.mjs` 尚不存在而失败（`Cannot find module ... intake-core.mjs`）；同时先加入 ready/consume/PR 验收测试。
  - GREEN/expand：实现共享模块与三条入口集成后运行 `npx vitest run tests/bmad-gh/intake-domain.test.mjs`，8 passed；保留新增的 `github-ops.test.mjs` PR fail-closed 用例与 `sync-github-status.test.mjs` consume 用例等待正常 CI 运行。
- **NFR / framework / evaluate**：本测试设计将行为与边界测试落在仓库既有 Vitest + 真实 Python `tickets.py` 夹具中，未触发独立 NFR、浏览器或测试框架重构路径；风险与覆盖记录已写入 test design。
- **未运行项（按本次指令保留）**：未运行 `bmad-tea-test-review`、`bmad-tea-trace`、`bmad-build` review 步骤或独立多代理评审；这些属于后续专用 Autopilot review 阶段。

## Verification

**Executed successfully:**
- `npx vitest run tests/bmad-gh/intake-domain.test.mjs` — 8 passed。
- `npx vitest run tests/bmad-gh/skills.test.mjs -t 'installs the Story Sync workflow and runner byte-for-byte'`（与 intake 测试合跑）— 17 passed；Story Sync 与安装副本逐字节一致。
- `npx vitest run tests/bmad-gh/sync-github-status.test.mjs -t 'planSync'` — 23 passed。
- `npm run check` — 46 files checked，无错误/警告。
- `node .github/scripts/bmad-gh-autopilot.mjs --check` — `ok: true`、`mode: auto`。
- `python3 _bmad/scripts/resolve_config.py --project-root . --check` — `ok: true`、`errors: []`、`warnings: []`。
- `python3 _bmad/method/scripts/tickets.py --project-root . status` — 退出 0，GitHub store 配置解析正常。
- `python3 -m py_compile _bmad/method/scripts/tickets.py` — 退出 0。
- `cmp -s skills/bmad-gh-autopilot/scripts/intake-core.mjs .github/scripts/intake-core.mjs`、`cmp -s skills/bmad-gh-story-sync/scripts/sync-github-status.mjs .github/scripts/bmad-story-sync.mjs` — 均一致；`autopilot.mjs`、`github-core.mjs` 既有安装副本未改动。
- 真实 Python 临时工单树 smoke：`tickets.py next --synced <epic>` 在 GitHub store 下仍将未细化/阻塞工单保留在 `ready_to_refine`/`blocked`，未破坏既有规划视图。

**Environment limitations (not counted as passed):**
- 当前沙箱中 Node 进程嵌套 `spawnSync`/`execFileSync` 返回 `EPERM`（Node 26 sandbox 限制），因此 `tests/bmad-gh/github-ops.test.mjs` 的原子 CLI 子进程用例与 `tests/bmad-gh/sync-github-status.test.mjs` 的真实 CLI 用例无法在本机运行；这些文件中原有断言与本次新增断言均保留，需在 CI/评审阶段执行。
- `uv run` 在当前环境不可用（只读缓存/受限网络），Python 侧改用 `python3` 直接验证；未将未执行的检查记为通过。

## Delivery Notes

- 分支：`story/3.5-story-10-1-统一-intake-领域模型-库存与不变量`，基线 `89527e6a9552dcaac5795fd976e73eba60f69e11`。
- 仅本地提交，不推送、不创建 PR、不合并；所有本任务代码、测试、文档与记录一并提交。
