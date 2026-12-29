---
title: "跨仓 Story Sync workflow 与最小事件桥"
type: feature
ticket: 2
created: '2026-12-29'
status: built
interactive: false
review: medium
review_model: "fresh-context codex exec (review_core + review_contracts; host subagent messaging fallback)"
baseline_revision: "ad1de99e84d1e50c3028beac31aa4b0fd20a0eae"
branch: "story/9.2-跨仓-story-sync-workflow-与最小事件桥"
risk: high
covers: [E09-REQ-10, E09-REQ-14]
okrs: [OKR-9]
invariants: [INV-2, INV-5, INV-7, INV-10, INV-11, INV-12]
---

# Story 9.2 交付结果：跨仓 Story Sync workflow 与最小事件桥

## Summary

完成独立 issue 仓库的 Story Sync workflow 与最小事件桥：代码仓库同仓继续使用既有 `issues.closed` completed 路径；跨仓支持 `workflow_dispatch`、跨仓每小时 `schedule` 与经校验的 `repository_dispatch`。事件桥模板只部署在 issue 仓库，使用 `TICKET_BRIDGE_TOKEN` 发送最小 `{kind, event_repo, issue, state_reason}`，无 checkout、无 issue 写权限。跨仓同步按调用分离 issue、code 与事件桥凭据；GitHub Actions 外部 issue 场景缺少 `TICKET_ISSUE_TOKEN` 时 fail-closed，且不使用 `GITHUB_TOKEN` 回退。GitHub Enterprise Server 主机自动使用 `GH_ENTERPRISE_TOKEN`/`GH_HOST`；私有代码仓库的跨仓 PR 证明在 issue token 无法读取 codeRepo PR 字段时回退到 code token 读取合并 PR closing reference。

## TEA Gate

- 状态：`PASS`。
- 测试设计：`_bmad-output/test-artifacts/test-design/test-design-epic-9.md`。
- test-review：`Recommendation: Approve`；报告 `_bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e9-s2.md`；Executive Summary 与 Decision 两处 Recommendation 一致。
- trace：`gate_status: PASS`；run key `story-bmad-gh--e9-s2`，target `story:9.2`；矩阵 `_bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e9-s2.md`，摘要 `_bmad-output/test-artifacts/trace/e2e-trace-summary-story-bmad-gh--e9-s2.json`，决策 `_bmad-output/test-artifacts/trace/gate-decision-story-bmad-gh--e9-s2.json`。
- AC/REQ 覆盖：`E09-REQ-10`、`E09-REQ-14` 共 2/2 requirements 为 FULL；P0 100%（MET），P1 100%（MET），overall 100%（MET）；blockers 为 0。
- 独立评审 CONFIRMED 项的修复与重跑：GHES token 映射、hostless 事件仓库主机校验、mirror `DEFAULT_BRANCH`、`uv` token 环境隔离、私有跨仓 PR 证明回退与测试指南漂移均已修复；修复后运行定向 4 个测试文件 347/347 通过，全量 `npm test` 18 文件 884/884 通过（584.65s）。
- 确定性校验：`node skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs --project-root . --worktree "$(pwd)" --plan-file _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-sync-workflow-result.md --ticket-ref 9.2`：exit 0，`status=pass`，`gate_status=PASS`。

## Verification & AC Proof

| ID | Implementation | Executed Test / Command | Observed Result |
| --- | --- | --- | --- |
| E09-REQ-10 | `skills/bmad-gh-story-sync/assets/bmad-story-sync.yml`、`.github/workflows/bmad-story-sync.yml`、`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs`、`skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml` | `npx vitest run tests/bmad-gh/sync-github-status.test.mjs tests/bmad-gh/skills.test.mjs tests/bmad-gh/github-ops.test.mjs tests/packaging.test.mjs`；`npm test` | 同仓 `issues.closed` completed 守卫与精确提交保持；`workflow_dispatch`、跨仓 `schedule`、严格 `repository_dispatch` 和最小事件桥均通过；18 文件 884/884 通过 |
| E09-REQ-14 | `sync-github-status.mjs` 的 `issueGitHubEnv`/`codeGitHubEnv`、`github-core.mjs` 的 `verifyMergedPrProof`、事件桥模板 | 定向套件、`npm test`、fake `gh`/`uv` token 哨兵断言、`cmp` | issue 调用仅使用 `TICKET_ISSUE_TOKEN`，code 调用仅使用代码令牌，GHES 映射为 `GH_ENTERPRISE_TOKEN`/`GH_HOST`，Actions 缺 issue token 零写入 fail-closed，外部 issue 不回退 `GITHUB_TOKEN`，bridge 仅使用 `TICKET_BRIDGE_TOKEN`，报告/日志无哨兵 |
| E09-REQ-10 验证用例 1（同仓关闭） | workflow completed 守卫与同仓 mirror 步骤 | `skills.test.mjs` workflow 契约、`sync-github-status.test.mjs` 同仓 CLI 回归 | 同仓 `issueRepo == codeRepo` 的关闭事件、`--issue`/`--event-repo`、标签清理、`changed_files` 精确提交和 Deploy Key SSH/HTTPS 选择通过 |
| E09-REQ-10 验证用例 2（外部手动/定时） | `--workflow-plan`、跨仓 mirror 步骤、`workflow_dispatch`/`schedule` 触发 | `--workflow-plan` 的 workflow_dispatch 全量/单 issue、schedule 外部全量/同仓跳过测试 | 手动可按 issue 或全量同步；跨仓 schedule 全量同步；同仓 schedule 返回 `same_repo_schedule_disabled` 且零写入 |
| E09-REQ-10 验证用例 3（事件桥） | `bmad-story-sync-bridge.yml` 与 `--dispatch` 严格 payload/真实 issue 复核 | bridge fake `gh api` 测试、`--dispatch` 成功/无效/错配/非工单测试、hostless 跨主机不匹配测试 | relay 只发送四字段 completed 关闭事件；无 checkout、无 issue 写入；畸形/篡改/非 completed/错误仓库/非工单均零写入 |
| E09-REQ-14 验证用例 1（token 哨兵） | step env token 隔离、bridge env 清洗、`uv` 无 token 环境 | `skills.test.mjs` step/ bridge 断言、`sync-github-status.test.mjs` token 路由与 report/stdout/stderr 哨兵扫描 | 每个 job/step 只收到所需 token；外部 issue 场景无 `GITHUB_TOKEN` 回退；所有执行输出不含哨兵 |
| OKR-9 | 跨仓 Story Sync workflow、最小事件桥、最小权限 token 与回归测试 | `npm run check`、`npm test`、安装副本比较、BMAD validators | 独立 issue 仓库的关闭同步可手动/定时/桥接触发，同仓默认行为保持，权限和泄漏边界符合 OKR-9 |
| INV-2 | `--workflow-plan`/`--dispatch` 同计划与 payload/仓库校验 | `sync-github-status.test.mjs` 事件计划与 `--dispatch` 回归 | dry-run 与写回仍复用 `planSync`；不匹配/无效事件零写入并输出结构化原因 |
| INV-5 | token 最小注入、`environmentWithoutSecrets`、bridge `permissions: {}` | token 哨兵、bridge static/execute 测试、`npm run check` | 敏感值只进入必要步骤/调用，不进入报告、日志、artifact、Codex 或模型；事件桥无额外授权 |
| INV-7 | 复用 `github-core.mjs` 的仓库边界、关闭引用与合并证明；安装副本逐字节一致 | `cmp`、`github-ops.test.mjs`、定向/全量 Vitest | Story Sync workflow、脚本与共享模块安装副本逐字节一致；仓库语义共享 |
| INV-10 | `issueRepo` 读 issue/标签、`codeRepo` 取 PR 证据并提交；git/PR/CI 不写 issue 仓库 | 跨仓/同仓 CLI、GHE、合并证明测试 | 仓库职责分离；issue 操作只使用 `-R issueRepo`，PR 与提交留在 `codeRepo` |
| INV-11 | `eventRepoMatchesResolved`、`remote`、payload `event_repo`、PR URL/head 与关闭引用校验 | `--workflow-plan`、`--dispatch`、GHE、错误仓库、host 不匹配测试 | 不把同号 issue 解释到错误仓库；事件/remote/关闭引用不一致 fail-closed |
| INV-12 | `TICKET_ISSUE_TOKEN`/`TICKET_BRIDGE_TOKEN`/代码令牌/`TICKET_SYNC_DEPLOY_KEY` 分离，外部 Actions fail-closed | 定向/全量测试、bridge GHE/GitHub 测试、代码审查 | 跨仓最小权限落实；缺 `TICKET_ISSUE_TOKEN` 在首次 GitHub 调用前失败；Deploy Key 仅进入 checkout `ssh-key` |

### 命令与结果

- `npm run check`：exit 0；`biome check .` 检查 43 个文件，无修复/警告。
- `npm test`：exit 0；18 个测试文件，884/884 通过，584.65s。
- `npx vitest run tests/bmad-gh/sync-github-status.test.mjs tests/bmad-gh/skills.test.mjs tests/bmad-gh/github-ops.test.mjs tests/packaging.test.mjs`：exit 0；347/347 通过，33.86s。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check`：exit 0；`ok=true`，无 errors/warnings。
- `uv run _bmad/method/scripts/tickets.py --project-root . status`：exit 0；`clean=true`，`problems=null`，`ready=[9.2]`。
- `uv run _bmad/method/scripts/tickets.py --project-root . trace`：exit 0；`clean=true`，epic 9 `clean=true`，9.2 plan coverage 的 `missing_ids=[]`、`missing_context=[]`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check`：exit 0；`ok=true`。
- `cmp -s .github/workflows/bmad-story-sync.yml skills/bmad-gh-story-sync/assets/bmad-story-sync.yml`、`cmp -s .github/scripts/bmad-story-sync.mjs skills/bmad-gh-story-sync/scripts/sync-github-status.mjs`、`cmp -s .github/scripts/github-core.mjs skills/bmad-gh-github-ops/scripts/github-core.mjs`：全部逐字节一致。
- PyYAML 解析两份 workflow，提取所有 `run` 块执行 `bash -n`：全部通过；`git diff --check`：无输出。
- `validate-tea-gate.mjs`（参数见 TEA Gate）：exit 0；`status=pass`，`gate_status=PASS`。

## Review

### 执行等级与评审方式

- 等级：`review=medium`（BMAD v7.3；独立两遍评审协议）。
- 评审方式：宿主 `spawn_agent` 消息投递不可用（子会话只返回模板回复），按 fallback 使用两路 fresh-context 只读 `codex exec --ephemeral --no-subagents -s read-only` 会话：`review_core` 检查核心控制流/安全/跨文件调用方，`review_contracts` 检查测试/文档/打包与跨区域契约；两路均未读取作者总结。
- 评审覆盖清单：
  - `review_core` Checked：`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs`、`skills/bmad-gh-story-sync/assets/bmad-story-sync.yml`、`skills/bmad-gh-story-sync/assets/bmad-story-sync-bridge.yml`、`.github/scripts/bmad-story-sync.mjs`、`.github/workflows/bmad-story-sync.yml`、`skills/bmad-gh-github-ops/scripts/github-core.mjs`、`.github/scripts/github-core.mjs`、`skills/bmad-gh-story-sync/SKILL.md`、`skills/bmad-gh-story-setup-ci/SKILL.md`，以及 workflow → `--workflow-plan`/`--dispatch`/`--issue`/全量同步调用方、`resolveRepositoryBoundary`/`repoMatchesResolved`/`verifyMergedPrProof` 与 issue 仓库 relay。
  - `review_contracts` Checked：`tests/bmad-gh/sync-github-status.test.mjs`、`tests/bmad-gh/skills.test.mjs`、`tests/bmad-gh/packaging.test.mjs`、`docs/architecture.md`、`docs/reference/configuration.md`、`docs/guides/getting-started.md`、`docs/guides/ticket-tree.md`、`docs/development/testing.md`、`docs/development/review.md`，并交叉检查 workflow/script/bridge 与安装副本。

### 发现、分类与修复

| 分类 | 发现 | 处理与回归 |
| --- | --- | --- |
| CONFIRMED（跨仓私有 PR 证明） | 跨仓 PR 证明原先只由 issue token 读取 codeRepo PR 字段；私有代码仓库可能被 GitHub 限制字段，导致有效合并 PR 无法写 `done` | 保留 issue timeline 的关闭定位；issue token 无法读取 PR 字段时回退到 code token 的 `gh pr list` closing reference 与 `gh pr view` 校验；`verifyMergedPrProof` 支持最小 issueClose 并校验 codeRepo PR 状态/默认分支/同仓 head/关闭引用；新增回退测试与 `github-ops` 单元测试 |
| CONFIRMED（GHES 鉴权） | `gh` 在 GHES 主机使用 `GH_TOKEN` 而非 `GH_ENTERPRISE_TOKEN`/`GH_HOST`，真实 runner 会鉴权失败 | `sync-github-status.mjs` 与事件桥按主机选择 `GH_ENTERPRISE_TOKEN`/`GH_HOST` 或 `GH_TOKEN`；新增 GHES workflow 与 bridge 行为测试，并更新文档 |
| CONFIRMED（跨主机事件仓库） | hostless `event_repo` 会被误判为匹配同名的外部 GHE issue 仓库，可能把 code repo issue 事件写入错误仓库 | 新增带 `defaultHost` 的严格 `eventRepoMatchesResolved`，同步步骤与 plan 模式复用；新增 hostless 跨主机不匹配测试；事件桥在非 `github.com` 主机发送带主机 `event_repo` |
| CONFIRMED（默认分支传递） | 只有 `Resolve Story Sync event` 步骤收到 `DEFAULT_BRANCH`，实际 mirror 步骤回退 `main`，默认分支非 `main` 的仓库合并 PR 被误拒 | 在 same-repo 与 external mirror 步骤传递 `DEFAULT_BRANCH: ${{ github.event.repository.default_branch }}`；新增静态 wiring 测试与 `DEFAULT_BRANCH=develop` 合并证明测试 |
| CONFIRMED（`uv` token 暴露） | `readStoreConfig` 调用 `uv` 时未传入清洗环境，跨仓 mirror 步骤会把 `GH_TOKEN` 与 `TICKET_ISSUE_TOKEN` 继承给 Python 子进程 | `createBmad.storeConfig()` 传入 `environmentWithoutSecrets()`；fake `uv` 记录 store-config 环境，测试断言为空 |
| CONFIRMED（文档漂移） | `docs/development/testing.md` 仍称 Story Sync 只在 issue completed 关闭时触发，且称所有预检失败 stderr-only；未反映跨仓触发与 `--workflow-plan` JSON 失败 | 更新 testing 指南，区分同仓/跨仓触发、外部 token/桥接、GHES 映射与 `--workflow-plan` 失败契约 |

- **REFUTED：** 无；两路评审的代码/契约发现均经代码与新增行为测试核实。
- **覆盖缺口：** 本 story 范围内无未处理门禁缺口；真实私有双仓 Actions/GraphQL 响应仍需远程环境验证，列于 Unverified Risks。

### Rulings

- 事件桥 payload 固定为 `{kind, event_repo, issue, state_reason}` 四字段（不增加时间戳），与 story 验证表的精确最小事件契约一致；非 `github.com` 主机发送带主机限定的 `event_repo` 以消除同号仓库歧义。
- GHES（非 `github.com` 且非 `*.ghe.com`）由脚本把所选 scope token 映射为 `GH_ENTERPRISE_TOKEN` 与 `GH_HOST`；GitHub.com/GHEC 使用 `GH_TOKEN`。
- 同仓 `issues.closed` 行为保持不变；跨主机 issue/code 仓库仍不支持自动关闭，保留 fail-closed 语义。

## Unverified Risks

- 未在真实私有 issue 仓库/代码仓库上运行 GitHub Actions、真实 `repository_dispatch` 投递、secret masking 与 GHES runner 鉴权；这些远程边界由本地 fake `gh`/`uv`、真实临时 Git/工单树、YAML/shell 语法检查和两路独立评审覆盖，仍需远程运行确认。
- GitHub 私有跨仓 GraphQL `ClosedEvent.closer` 的具体字段限制响应取决于仓库权限与 GitHub 版本；实现已提供 codeRepo closing reference 回退，但未在私有双仓 fixture 实测。

## Delivery

- Branch：`story/9.2-跨仓-story-sync-workflow-与最小事件桥`。
- 实现提交：`f827921978f2a980694475dd7d66ef0c1cd53ce8`。
- PR：https://github.com/wqwz111/bmad-gh/pull/69（指向 `main`）。
- 交付流程：通过 `bmad-gh-story-open-pr` 推送并创建 PR；合并后从主检出使用 Story Sync 回写工单树与 GitHub issue #63（`done`）。
- 未 bump 版本、未打 tag、未创建 Release。
