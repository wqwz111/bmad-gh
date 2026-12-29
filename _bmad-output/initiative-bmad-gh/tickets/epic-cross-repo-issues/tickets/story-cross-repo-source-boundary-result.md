---
title: "跨仓 Issue 源抽象与手工交付闭环"
type: feature
ticket: 1
created: '2026-12-29'
status: built
baseline_revision: '96a5cb2fcc78665e5afe8f2f1f2833d642eb0774'
branch: "story/9.1-跨仓-issue-源抽象与手工交付闭环"
risk: high
review: medium
review_source: 'bmad-code-review medium (three fresh-context codex exec reviewers; host subagent message delivery unavailable)'
covers: [E09-REQ-01, E09-REQ-02, E09-REQ-03, E09-REQ-04, E09-REQ-05, E09-REQ-06, E09-REQ-07, E09-REQ-08, E09-REQ-09, E09-REQ-16]
okrs: [OKR-9]
invariants: [INV-2, INV-5, INV-7, INV-10, INV-11]
---

# Story 9.1 交付结果：跨仓 Issue 源抽象与手工交付闭环

覆盖需求 E09-REQ-01–09、E09-REQ-16，约束 INV-2、INV-5、INV-7、INV-10、INV-11，推进 OKR-9。

## Summary

建立了统一的 `codeRepo` / `issueRepo` 仓库边界解析（`resolveRepositoryBoundary` 与 `resolve-repo.mjs`），并让 GitHub Ops、Story Open PR、Story Init、Story Build、Story Sync、Content Sync、Story PR Check 与 Autopilot PR 关闭引用共用同一实现。Issue 动作显式使用 `issueRepo`，分支、worktree、PR 与 CI 保持在 `codeRepo`；无效配置、缺失或错误 `remote`、错误 `--event-repo`、跨仓/关闭引用错误与无效合并证明均 fail-closed。

Story Sync 现在从 `issueRepo` 读取关闭事件、状态与标签，从 `codeRepo` 校验已合并 PR、默认分支、同仓 head、PR URL 与关闭引用；手工关闭、错误仓库、fork/跨仓 PR、非默认分支、head 不一致或错误关闭引用只进入 `needs_decision`。GitHub 官方 closing keyword 语法仅支持 `OWNER/REPO#N`；GHE 同主机同样使用该形式（关闭关键字不写 hostname），主机身份保留在 `remote`、`issue_repo` 与展示型 `issue_ref` 中，跨主机 issue/code 配置会在自动关闭路径 fail-closed。

首次运行 Story Init 可在 store 未配置时使用 `resolve-repo.mjs --allow-unconfigured` 进入 Sofia 的 store 初始化阶段；既有 `tracker_id`、`feedback_accepted: true` 与显式同仓配置保持兼容。Story Build 的反馈守卫也改用共享 workspace/项目解析结果，不再绕过 `issueRepo`。

## TEA Gate

- 状态：`PASS`
- 测试设计：`_bmad-output/test-artifacts/test-design/test-design-epic-9.md`
- test-review：`Recommendation: Approve`；报告 `_bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e9-s1.md`（Executive Summary 与 Decision 一致，0 Critical / 0 High / 0 Medium / 0 Low）。
- trace：`gate_status: PASS`；run key `story-bmad-gh--e9-s1`，story `9.1`；矩阵 `_bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e9-s1.md`，摘要 `e2e-trace-summary-story-bmad-gh--e9-s1.json`，决策 `gate-decision-story-bmad-gh--e9-s1.json`。
- AC/REQ 覆盖：E09-REQ-01–09、E09-REQ-16 共 10/10 requirements 为 FULL；P0 100%，P1 100%，总体 100%；无 blockers、无 rejected evidence。
- 修复与重跑：TEA test-review 未发现 CONFIRMED 测试缺口；代码评审 CONFIRMED 项修复后，重新运行 `npx vitest run` 相关 5 文件（341/341）与 `npm test`（18 文件，858/858，591.43s），并生成上述同 run 的 trace 证据。

## Verification & AC Proof

| Requirement | Implementation | Executed Verification | Observed Result |
| --- | --- | --- | --- |
| E09-REQ-01, E09-REQ-02 | `github-core.mjs` 的 `mergeStoreConfigLayers` / `resolveRepositoryBoundary` / `resolve-repo.mjs`；`ticketing-store-config.toml` | `npx vitest run tests/bmad-gh/github-ops.test.mjs tests/bmad-gh/sync-github-status.test.mjs tests/bmad-gh/sync-issue-content.test.mjs tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs` | 配置分层、显式源、非法配置零写入、GHE 与单源边界通过（341/341） |
| E09-REQ-03, E09-REQ-04 | `github-ops.mjs`、`sync-github-status.mjs`、`sync-issue-content.mjs`、`feedback-guard.mjs` 的共享边界解析与 `remote` 校验 | 上述定向套件 + `npm test` | issue 只写 `issueRepo`、PR/CI 只查 `codeRepo`；错误 `--repo` / `remote` 被拒绝且零写入 |
| E09-REQ-05, E09-REQ-06 | `closingReferencePrefix` / `formatClosingReference` / `parseClosingReferences` / `verifyMergedPrProof`；Story Sync 合并证明与默认分支探测；Story Open PR / Autopilot 共用关闭前缀 | `github-ops.test.mjs`、`sync-github-status.test.mjs`、`autopilot-engine.test.mjs` 定向与全量套件 | 同仓 `Closes #N`、跨仓同主机 `Closes owner/repo#N`；手工关闭、错误仓库、fork/跨仓 PR、错误 base/head 与错误关闭引用不写 `done` |
| E09-REQ-07, E09-REQ-08 | `resolve-repo.mjs`、`sync-github-status.mjs` 的 `--adopt-v2` 顺序与 `--event-repo` 校验、Content Sync、Story Init/GitHub Ops 契约 | 定向套件 + `npm test` | dry-run 与写回同计划；`--event-repo` 不匹配跳过；`--adopt-v2` 在任何远程写入前校验；Story Init 已有 tracker/已接纳反馈不重复发布 |
| E09-REQ-09 | `github-ops.mjs` 的 `pr-checks` / `comment --pr`、`pr-check.mjs`、`resolveBranchIssueReference` | `github-ops.test.mjs` 的 PR Check/GHE/错误 URL 测试 | 只查询 `codeRepo`，校验完整 head 与同仓 PR，保留五态 CI，输出带源仓库前缀的 `issue_ref` |
| E09-REQ-16 | 兼容解析、显式 `github.com` 基线键、同仓 PR 关闭前缀、旧 v2 接管路径 | `sync-github-status.test.mjs`、`sync-issue-content.test.mjs`、`autopilot-engine.test.mjs` | 同仓 `Closes #N`、既有基线与旧接管行为保持；错误 `remote` fail-closed |

执行命令摘要：

- `npm run check`：exit 0；`biome check .` 检查 43 个文件，无修复/警告。
- `npm test`：exit 0；18 个文件，858/858 通过，耗时 591.43s。
- `npx vitest run` 相关 5 文件：exit 0；341/341 通过。
- `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t ...` 定向回归：9/9 与 2/2 通过（反馈守卫、GHE 兼容、同仓 PR 前缀）。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check`：exit 0，`ok=true`，无 errors/warnings。
- `uv run _bmad/method/scripts/tickets.py --project-root . status`：exit 0；23 个条目，9.1 可构建，无未接纳运行。
- `uv run _bmad/method/scripts/tickets.py --project-root . trace`：exit 0；`clean=true`，无 uncovered/dangling，9.1 plan coverage 无缺失。
- `node .github/scripts/bmad-gh-autopilot.mjs --check`：exit 0；`ok=true`，`mode=auto`。
- `cmp -s` 校验 Story Sync、GitHub Core、Autopilot 安装副本：全部一致；`git diff --check`：无输出。
- `node skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs --project-root . --worktree "$(pwd)" --plan-file _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-source-boundary-result.md --ticket-ref 9.1`：exit 0；`status=pass`，`gate_status=PASS`，run key `story-bmad-gh--e9-s1`，全部 TEA 产物路径校验通过。

## Review

### 执行等级与评审方式

- 等级：`review=medium`（BMAD v7.3；通过 `bmad-code-review` 渲染并按其 medium 两遍评审要求执行，源码只读）。
- 评审方式：宿主 `spawn_agent` 消息投递不可用（子会话只返回“请提供任务”），按 fallback 使用 3 个 fresh-context `codex exec --ephemeral --no-subagents -s read-only` 会话，分别覆盖核心脚本、技能/文档/测试、跨集群威胁与接缝；未向评审者提供作者摘要或验证结论。
- 评审范围：base `96a5cb2fcc78665e5afe8f2f1f2833d642eb0774` 到实现提交的 30 个文件（含安装副本），以及相关调用方 `autopilot.mjs`、`feedback-guard.mjs` 与 Story Init/Context/Open PR/Sync/PR Check 文档。

### 覆盖清单

- **review_core**（fresh codex exec）：`skills/bmad-gh-github-ops/**`、`skills/bmad-gh-story-context/**`、`skills/bmad-gh-story-sync/**`、`skills/bmad-gh-story-sync-content/**`、`.github/scripts/**`、`github-core.mjs` 调用方、`autopilot.mjs`。
- **review_surface**（fresh codex exec）：`skills/bmad-gh-story-build/**`、`story-init/**`、`story-open-pr/**`、`story-pr-check/**`、`docs/**`、`tests/bmad-gh/**`、Story Context 场景文档。
- **review_seam_risk**（fresh codex exec）：跨集群 `codeRepo`/`issueRepo` 身份边界、同号 issue/PR 混淆、`remote`/`--event-repo`、关闭引用、合并证明、GHE、安装副本字节一致性、默认 `repo = ""` 兼容与反馈守卫。

### 发现、分类与修复

| 分类 | 发现 / 证据 | 处理 |
| --- | --- | --- |
| CONFIRMED | 首次 Story Init 在 store 未配置时 `resolve-repo.mjs` 先抛出 `unsupported_store`，导致 Sofia 初始化路径不可达 | 增加 `--allow-unconfigured` 与 `needs_store_setup`；补首次运行测试 |
| CONFIRMED | GHE 使用 `Closes host/owner/repo#N` 与 GitHub 官方 closing keyword 语法冲突；GHE 合法 `owner/repo#N` 被旧解析器拒绝 | 格式化为 GitHub 支持的 `Closes owner/repo#N`；解析器拒绝 hostname 限定；跨主机 fail-closed；同步修正文档与 GHE 测试 |
| CONFIRMED | `--adopt-v2` 在 remote 校验前 mirror/改 label，错误 remote 可留下远端标签写入 | 先读取 issue 并在任何写入前校验/派生 `remote`；补错配与 URL-less map 测试 |
| CONFIRMED | 主机严格化 `sameRepo`/`repoMatchesResolved` 改变 Autopilot GHE 事件与关闭引用行为 | 恢复共享兼容语义，新增 `sameResolvedRepo` 仅供严格边界/证明校验；补 GHE 定向测试 |
| CONFIRMED | `resolveCheckoutRepo` 在 `origin/HEAD` 缺失时假设 `main`，可能把非默认分支 PR 当作合并证明 | 通过 `gh repo view` 探测真实默认分支并保留失败回退；补 `master` 回归 |
| CONFIRMED | `resolveRepositoryBoundary` 将显式 `github.com/...` 归一化为无主机形式，导致 Content Sync 既有基线键失效 | 保留显式主机规范化；补既有 `github.com/...` 基线键测试 |
| CONFIRMED | Story Sync/Open PR 仍引用已删除的 `{repo}`，且 CI 安装步骤可能把显式同仓 GHE 误判为外部仓库 | 全部改为 `issue_repo`/`code_repo`/`same_repo`，并修正标签路由与 CI 安装守卫 |
| CONFIRMED | Story PR Check 文档的 `--repo` 仍只写 `owner/repo`，GHE 主机限定断言会失败 | 文档改为 `[host/]owner/repo` |
| CONFIRMED | 多处仓库文档仍写无条件 `Closes #N`，跨仓配置下会生成无法被 Story Sync 接受的 PR | 更新 README、术语表、工单树、场景规范与 Story Build/Open PR/Sync 文档为同仓/跨仓双形式 |
| CONFIRMED | `github-ops` SKILL 声称 PR Check 会对错误关闭引用返回非零，但实际关闭引用由 Story Sync 合并证明处理 | 修正文档，明确 PR Check 校验 head/URL/仓库归属，Story Sync 负责关闭引用合并证明 |
| CONFIRMED | `feedback-guard.mjs` 自解析本地 store 文件，忽略 workspace 继承与项目覆盖，跨仓时可能查询错误 issue | 改为调用共享 `readStoreConfig`/`resolveRepositoryBoundary`；补 workspace store 定向测试 |
| CONFIRMED | Autopilot 仍用 `storeConfig.repo` 拼接关闭前缀，显式同仓或 GHE 会生成不支持的引用 | 改用共享 `closingReferencePrefix`；同仓输出 `Closes #N`，跨仓同主机输出 `Closes owner/repo#N`；补全相关回归 |
| CONFIRMED | `parseClosingReferences` 对显式 `github.com` 限定符与 GHE 主机组合的匹配在重算时丢失 host 语义 | 改为直接按规范化 host/owner/name 匹配；补跨主机与 GHE 解析测试 |

- **REFUTED：** 无；所有独立报告的根因均经代码和测试核实。
- **重复合并：** 三路评审中重复的 Story Init、GHE closing keyword、adopt 顺序、`sameRepo`、default branch 与 `{repo}` 等根因按根因合并，不重复计入。
- **覆盖缺口：** 无 S1 范围缺口；真实跨仓 GitHub Actions、Autopilot 全生命周期与外部反馈运行证据属于 S2–S4，未在本 story 伪造。

### 修复后验证

- `npm run check`：exit 0；43 files checked。
- `npm test`：exit 0；18 files，858/858 passed，591.43s。
- `npx vitest run` 相关 5 文件：exit 0；341/341 passed。
- `autopilot-engine.test.mjs` 定向回归：反馈守卫、GHE、同仓 PR 前缀与迁移 11 项通过（分两组运行）。
- `resolve_config.py --check`、`tickets.py status`、`tickets.py trace`、`bmad-gh-autopilot.mjs --check`、安装副本 `cmp` 与 `git diff --check`：均通过。

## Rulings

- GHE 同主机关闭引用使用 GitHub 官方 `OWNER/REPO#N` 语法；主机身份不写入 closing keyword，改由 `issue_repo` / `remote` 校验。跨主机 issue/code 配置不支持自动关闭，Story Open PR 与 Story Sync fail-closed，合并后由维护者显式使用 `--accept-closed` 决策。
- 默认 `repo = ""` 与显式同仓继续使用 `Closes #N` 并保持既有基线、状态与接管兼容。
- 本 story 只交付 S1 的仓库边界、手工交付闭环、Story Sync 合并证明、Content Sync 与 PR Check；不实现 S2 workflow、S3 Autopilot 生命周期与 S4 外部反馈专属契约。

## Unverified Risks

- 未在真实独立 GitHub issue 仓库上执行跨仓写操作或 GitHub Actions；本次使用 fake `gh`/`uv`、真实临时 Git/工单树，并以只读真实 `gh` 响应核对 GraphQL/PR 字段结构。
- 跨主机 issue/code 仓库不能由代码仓库 PR 自动关闭，需维护者按文档使用手动关闭决策。
- S2–S4 的 workflow、Autopilot 全生命周期和外部反馈跨仓行为不在本 story 验证范围，留给后续 story。

## Delivery

- Branch：`story/9.1-跨仓-issue-源抽象与手工交付闭环`
- 实现提交：`9f46909bb163c9a48f5f4d72703bae3d961c1332`；本结果文档随后提交并推送同一 story 分支。
- 目标：指向 `main` 的 PR，代码合并后在主检出执行 Story Sync 回写并不关闭其他 story。
- GitHub Issue：#62（Story 9.1）；未 bump 版本、未打 tag、未创建 Release。

