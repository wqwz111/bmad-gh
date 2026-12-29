---
title: "跨仓 Autopilot 生命周期与授权隔离"
type: feature
ticket: 3
created: '2026-12-29'
status: built
baseline_revision: e057b8ccb73da468ef4d27fe8a2928c0b7495135
route: full
route_source: pinned
risk: high
review: medium
review_source: pinned
review_model: "fresh-context codex exec (review_core, review_contracts, review_tests)"
lenses_ran: [review_core, review_contracts, review_tests]
review_loop_iteration: 0
context:
  - skills/bmad-gh-autopilot/scripts/autopilot.mjs
  - .github/scripts/bmad-gh-autopilot.mjs
  - skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml
  - .github/workflows/bmad-gh-autopilot.yml
  - skills/bmad-gh-autopilot/assets/gh-autopilot.toml
  - skills/bmad-gh-autopilot/SKILL.md
  - skills/bmad-gh-story-setup-autopilot/SKILL.md
  - skills/bmad-gh-story-context/SKILL.md
  - skills/bmad-gh-github-ops/scripts/github-core.mjs
  - .github/scripts/github-core.mjs
  - docs/architecture.md
  - docs/reference/configuration.md
  - docs/reference/autopilot.md
  - docs/guides/getting-started.md
  - tests/bmad-gh/autopilot-engine.test.mjs
  - tests/bmad-gh/autopilot-policy.test.mjs
  - tests/bmad-gh/skills.test.mjs
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E09-REQ-11, E09-REQ-12, E09-REQ-13, OKR-9

**Problem:** Autopilot 仍把 issue 查询、命令权限、事件触发与关闭写回默认绑定到代码仓库；当 issue 位于独立仓库时，既可能路由到错误仓库或误用 token，也缺少对执行者代码仓库写权限的 fail-closed 校验。

**Approach:** 复用共享仓库解析器，为 Autopilot 建立显式 `issueRepo`/`codeRepo` 边界：issue 生命周期操作全部走 `issueRepo`，代码工作与 PR 合并走 `codeRepo`；事件来源、工单 `remote` 与双 token 身份任何不匹配均零写入并记录结构化原因。

## Boundaries & Constraints

**Always:** INV-2（无静默漂移）、INV-5（显式授权与最小暴露）、INV-7（共享 GitHub 语义）、INV-10（仓库职责分离）、INV-11（仓库身份无歧义）、INV-12（跨仓最小权限）；保持同仓默认行为、租约上限、TEA 门禁、PR head/ownership/guardrails 与 fail-closed 语义。

**Never:** 不在策略文件重复配置仓库；不支持跨仓库 PR、fork PR 或跨主机自动关闭；不得把代码仓库 token 用于跨仓 issue 操作，不得把 issue/bridge/model/Deploy 密钥传给 Codex、uv、git、artifact、评论或报告；不修改 Story 9.4 的外部反馈全生命周期。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E09-REQ-11 | 外部 issue 仓库正常 plan | issue 在 `issueRepo`，PR/CI 在 `codeRepo` | issue/标签/评论/租约读 `issueRepo`，PR/CI/所有权读 `codeRepo`；报告记录双仓与 `same_repo` | 无错误 |
| E09-REQ-11 | 事件、配置或 token 失配 | 错误 `--event-repo`、错误 `remote`、缺失/错误 token 身份 | 零写入，输出结构化 `skip_reason` 与仓库证据 | 返回非写入报告；不租约、不改 issue |
| E09-REQ-11 | 合法外部事件 | 经校验的 `repository_dispatch` 或 schedule | 重新读取 live issue 后处理，不信任 payload 状态/正文 | 畸形、篡改或错仓 dispatch 零写入 |
| E09-REQ-12 | 跨仓 consume 与自动合并 | 跨仓 issue、可信同仓 PR、CI 绿灯 | codeRepo 建 worktree/分支/PR 并合并；issueRepo 写租约/评论/marker/关闭；同 plan 镜像 `done` | 跨仓/fork/外部 PR 不进入所有权、重试、合并或完成 |
| E09-REQ-13 | 双仓权限矩阵 | issue 仓库 OWNER/MEMBER/CONTRIBUTOR × codeRepo write/read/none/unavailable | 高影响 `/bmad` 命令同时满足两仓权限；自动合并复核触发者 codeRepo 权限 | 权限不足或查询失败时零租约、零 Codex、零本地/远端写入 |
| INV-12 | token 隔离 | 设置全部凭据哨兵 | 各 scope 只获所需 token；报告、评论、artifact、Codex/uv 不含哨兵 | 跨仓 Actions 缺少 issue token 时 fail-closed |

</frozen-after-approval>

## Code Map

- `skills/bmad-gh-autopilot/scripts/autopilot.mjs` -- plan/consume 主引擎；`createGitHub`、`executePlan`、`consumeIssue`、`selectConsumable`、`createBmad` 与报告结构；安装副本 `.github/scripts/bmad-gh-autopilot.mjs` 必须逐字节一致。
- `skills/bmad-gh-github-ops/scripts/github-core.mjs` -- 仓库边界、`parseRepo`、`sameResolvedRepo`、`repoMatchesResolved`、`closingReferencePrefix`、合并证明；不重复实现第二套语义。
- `skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml` 与 `.github/workflows/bmad-gh-autopilot.yml` -- 增加 `repository_dispatch`、双 token 注入范围、跨仓失败回退路由；保持安装副本一致。
- `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` -- 新增只部署在 issue 仓库的最小事件桥；无 checkout、`permissions: {}`、无 issue 写入。
- `tests/bmad-gh/autopilot-engine.test.mjs`、`tests/bmad-gh/autopilot-policy.test.mjs`、`tests/bmad-gh/skills.test.mjs` -- RED→GREEN 行为、权限矩阵、事件桥与 workflow 契约测试。
- `docs/reference/autopilot.md`、`docs/reference/configuration.md`、`docs/architecture.md`、`docs/guides/getting-started.md`、`docs/development/review.md`、`skills/bmad-gh-autopilot/SKILL.md`、`skills/bmad-gh-story-setup-autopilot/SKILL.md` -- 双仓配置、token、事件桥与权限文档。

## Tasks & Acceptance

**Execution:**
- [x] `skills/bmad-gh-autopilot/scripts/autopilot.mjs` -- 引入共享双仓边界与 scope token 路由，补充事件/dispatch/remote/token 身份预检、跨仓命令双权限、PR 隔离与自动合并闭合；同步安装副本。
- [x] `skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml` -- 增加 `repository_dispatch`、issue token 注入与安全失败路由；同步 `.github/workflows/bmad-gh-autopilot.yml`。
- [x] `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` -- 增加最小 issue 仓库事件桥与安装说明。
- [x] `tests/bmad-gh/autopilot-engine.test.mjs`、`tests/bmad-gh/autopilot-policy.test.mjs`、`tests/bmad-gh/skills.test.mjs` -- 先建立失败测试，再补齐跨仓 plan/consume/权限/事件桥/workflow 回归。
- [x] `docs/reference/autopilot.md`、`docs/reference/configuration.md`、`docs/architecture.md`、`docs/guides/getting-started.md`、`docs/development/review.md` -- 同步简体中文契约与安装文档。

**Acceptance Criteria:**
- E09-REQ-11: WHEN Autopilot plan 处理外部 issue 仓库，the system shall 从 `issueRepo` 读取 issue/标签/评论/权限/租约、从 `codeRepo` 评估 PR/CI/合并状态，并在报告中记录双仓与 `same_repo`。
- E09-REQ-11: WHEN 事件仓库、工单 `remote` 或 issue/code token 身份与配置不一致，the system shall 在写入前返回结构化原因并保持零写入。
- E09-REQ-11: WHEN 外部事件经合法 `repository_dispatch` 或 schedule 进入，the system shall 重新读取 live issue 后再处理，并拒绝畸形或篡改 payload。
- E09-REQ-12: WHEN 跨仓 consume 交付，the system shall 仅在 `codeRepo` 建 worktree/分支/PR/合并，在 `issueRepo` 写租约/评论/marker/关闭；自动合并成功后同一 plan 显式关闭匹配 issue 并镜像 `done`。
- E09-REQ-12: WHEN PR 属于其他仓库、fork 或缺失同仓所有权证据，the system shall 不将其纳入所有权、CI 重试、合并或完成判断。
- E09-REQ-13: WHEN issue 位于独立仓库且执行者提交高影响 `/bmad` 命令，the system shall 同时验证 issueRepo 授权与 codeRepo `write`/`maintain`/`admin`，任一不可验证时零租约、零 Codex、零写入。
- E09-REQ-13: WHEN 自动合并前复核跨仓触发者权限，the system shall 在权限缺失或无法查询时跳过合并并记录结构化原因。
- INV-12: WHEN 运行 plan/consume/workflow，the system shall 只向 issue 操作提供 `TICKET_ISSUE_TOKEN`、只向代码操作提供代码 token，且任何子进程、artifact、评论或报告不出现凭据哨兵。

## Implementation Notes

- `createGitHub` 建立规范化 `issueRepo`/`codeRepo` 双边界：issue 操作使用 `ghIssue` 与跨仓 `TICKET_ISSUE_TOKEN`，代码/PR/合并操作使用 `ghCode` 与代码仓库 token；GitHub Enterprise Server 按主机映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`，并在所有子进程环境中剥离 GitHub、事件桥、Deploy 与模型凭据。
- `executePlan` 增加 `repository_dispatch` 最小四字段校验、`--event-repo`/工单 `remote`/双 token 身份预检、live issue 重读、plan/consume 双仓报告字段、权限未知集合与自动合并批准者双仓复核；`consumeIssue` 在领取前复核计划租约批准者和权限，`selectConsumable` 在权限无法验证时拒绝选择。
- workflow 增加 `repository_dispatch` 与 issue 仓库事件桥、双 token 注入、消费失败/计划失败回退的 scope 路由及 `same_repo` 显式序列化；跨仓外部反馈 collect/analyze/writeback job 留给 Story 9.4，本 story 先 fail-closed 跳过 `feedback_collect` job，避免用代码仓库 token 访问 `issueRepo`。

## Plan Change Log

- 本 story 未触发 plan loopback；独立评审发现均作用于当前实现的边界、权限与测试修复，已按原意图与 INV 约束完成修复。

## Review Triage Log

| 来源 | 发现 / 根因 | 判定 | 处理 |
| --- | --- | --- | --- |
| review_core / review_contracts | `same_repo` 使用 `jq // empty` 时 JSON `false` 被当成缺失，跨仓 consume 失败回退会默认为同仓并可能写代码仓库同号 issue | CONFIRMED | 改为显式 true/false/空值序列化；消费失败回退在 scope 未知且存在 `ISSUE_REPO` 时 fail-closed，并补充无 scope 场景回归 |
| review_core / review_tests | plan 已创建 `approved: true` 租约后 `summary.approved` 因同时间戳为 false，跨仓 consume 跳过 actor 权限复核 | CONFIRMED | consume 复核识别 approval/retry marker 与 approved lease；计划租约后撤权回归已补齐 |
| review_core / review_contracts / review_tests | 持久批准 marker 无法解析 actor 时 auto-merge 跳过权限检查 | CONFIRMED | 增加 `hasPersistedAuthorizationMarkers`，自动合并/assist/hitl 无 actor 时以 `code_permission_unavailable` skip；补充无作者 marker 回归 |
| review_core / review_contracts / review_tests | GHES 首次 `gh repo view` 与同仓 helper 硬编码非 enterprise 环境；另 `GH_ENTERPRISE_TOKEN` 未进入保留变量正则 | CONFIRMED | 从 `GITHUB_SERVER_URL`/origin 推导初始主机，GHES 全 scope 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`，并将 `GH_ENTERPRISE_TOKEN` 纳入清理/扫描/哨兵断言 |
| review_core / review_contracts / review_tests | 计划失败回退在 GHES 同仓比较和带主机 `github.com` dispatch 比较上使用词法比较 | CONFIRMED | 增加 `SERVER_HOST/$GITHUB_REPOSITORY` 同仓判断、`normalize_repo` 与同仓 GHES token 映射；静态契约断言已补 |
| review_contracts / review_tests | 权限查询失败后，未映射 issue 仍可进入 triage/intake 并写评论/标签/本地工单 | CONFIRMED | `permissionUnavailableIssues` 同时阻断 triage loop 与 intake candidates；补充未映射 issue 回归 |
| review_contracts / review_tests | issue 仓库事件桥漏 `edited`，外部 issue 编辑不能即时 dispatch | CONFIRMED | bridge `issues.types` 增加 `edited`，并增加 bridge 契约断言 |
| review_contracts | 跨仓启用外部反馈时 collect/writeback job 仍只持有代码 token | CONFIRMED / S4 边界 | plan 对跨仓不触发 `feedback_collect` job 并记录 warning；完整跨仓反馈闭环按范围留给 Story 9.4 |
| review_core / review_contracts | 文档仍称恢复步骤/issue 操作始终只用 `GH_TOKEN`，且 plan outputs 列表漏新字段 | CONFIRMED | 更新 `autopilot.md`、`configuration.md`、`architecture.md`、`review.md`、`testing.md`、两份 Autopilot skill 文档 |

- **REFUTED：** 无；全部发现均经代码、测试与 workflow 静态契约复核。
- **覆盖缺口：** 真实远程 GitHub Actions、GHE runner 鉴权、私有双仓 GraphQL 权限响应与外部事件桥投递仍需远程环境验证；Story 9.4 的跨仓外部反馈全生命周期不在本 story 范围。

## Design Notes

- 仓库边界由 `[tickets] repo`、共享 `github-core.mjs` 与当前代码 checkout 唯一解析；策略保持无仓库字段。
- 同仓在 GitHub.com 保持既有 code token 行为；GHES 同仓与跨仓均按主机映射 enterprise token/host；跨仓额外启用 `TICKET_ISSUE_TOKEN`、双仓权限矩阵与 token 身份校验。
- 事件桥只发送 `{kind, event_repo, issue, action}` 四字段；代码仓库收到后必须重新读取 live issue，不信任 payload 中的状态、正文或评论。
- 跨仓自动合并后的 issue 显式关闭与本地 `done` 镜像继续复用同一 plan 事务；跨仓外部反馈工作流由 Story 9.4 接入。

## TEA Gate

- 状态：PASS。
- 测试设计：`_bmad-output/test-artifacts/test-design/test-design-epic-9.md`。
- test-review：`Recommendation: Approve`；报告 `_bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e9-s3.md`；Executive Summary 与 `## Decision` 一致。
- trace：`gate_status: PASS`；run key `story-bmad-gh--e9-s3`；目标 `story:9.3`；矩阵 `_bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e9-s3.md`、摘要 `_bmad-output/test-artifacts/trace/e2e-trace-summary-story-bmad-gh--e9-s3.json`、决策 `_bmad-output/test-artifacts/trace/gate-decision-story-bmad-gh--e9-s3.json`。
- 覆盖结论：`E09-REQ-11`、`E09-REQ-12`、`E09-REQ-13`、`INV-12`、`OKR-9` 全部 FULL；P0/P1/overall 100% MET，blockers 0；`source_sha` 为 `478dbaadeafb5695d2d05ecd060e7d41a3a39afc`。
- CONFIRMED 缺口修复与重跑：已修复评审确认的 `same_repo` 序列化、计划租约权限复核、actor 缺失 fail-closed、GHES token/host、`GH_ENTERPRISE_TOKEN` 隔离、权限未知 triage/intake、事件桥 `edited` 与文档契约；定向跨仓/技能套件 64/64 通过，全量 `npm test` 18 文件 903/903 通过。
- 确定性校验：`node skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs --project-root . --worktree "$(pwd)" --plan-file _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-autopilot-lifecycle-result.md --ticket-ref 9.3`：exit 0；`status=pass`，`gate_status=PASS`，run key `story-bmad-gh--e9-s3`，全部 TEA 产物路径校验通过。

## Verification & AC Proof

### Commands and Results

- `npm run check`：exit 0；Biome 检查 43 个文件，无修复/警告。
- `npm test`：exit 0；18 个测试文件，903/903 通过，耗时 643.71s。
- `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs tests/bmad-gh/skills.test.mjs tests/bmad-gh/autopilot-policy.test.mjs tests/packaging.test.mjs -t '...'`：exit 0；定向 64/64 通过。
- `node .github/scripts/bmad-gh-autopilot.mjs --check`：exit 0；`ok=true`，`mode=auto`。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check`：exit 0；`ok=true`，无 errors/warnings。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace`：exit 0；`clean=true`，9.3 plan coverage 无缺失。
- `cmp -s .github/scripts/bmad-gh-autopilot.mjs skills/bmad-gh-autopilot/scripts/autopilot.mjs`、`cmp -s .github/workflows/bmad-gh-autopilot.yml skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml`、`cmp -s .github/scripts/github-core.mjs skills/bmad-gh-github-ops/scripts/github-core.mjs`：全部逐字节一致。
- YAML 解析与所有 workflow shell 片段 `bash -n`：通过；`git diff --check`：无输出。
- `validate-tea-gate.mjs`：见下方 TEA Gate 记录（PASS）。

### AC / Requirement Proof

| ID | Implementation | Executed Verification | Observed Result |
| --- | --- | --- | --- |
| E09-REQ-11 | `executePlan`/`createGitHub` 双仓边界、plan/consume 报告字段、事件与 token 预检 | `npm test`、跨仓 plan/remote/token/dispatch/GHE 定向测试 | 外部 issue 仓库读取与代码 PR/CI 评估分离；事件/配置/token 失配零写入并输出结构化 `skip_reason`；合法 dispatch 重新读取 live issue；报告含 `issue_repo`/`code_repo`/`same_repo` |
| E09-REQ-12 | `consumeIssue`、PR body 关闭前缀、automerge 后 `completeMergedIssue`、外来 PR 守卫 | 跨仓 consume 与 auto-merge/foreign PR 定向测试、全量套件 | worktree/分支/Codex/PR/合并留 `codeRepo`，租约/评论/marker/关闭留 `issueRepo`；自动合并同 plan 关闭并镜像 `done`；跨仓/fork PR 不进入重试/合并/完成 |
| E09-REQ-13 | 双仓 collaborator 权限、高影响命令集合、lease/auto-merge actor 复核、权限未知跳过集合 | 权限矩阵、计划租约后 consume、缺失 actor auto-merge、未映射 issue triage 回归 | `/bmad run/retry/drop/accept/resume/accept-feedback` 仅双仓权限均通过时接受；权限不足/无法验证零租约、零 Codex、零 issue 写入 |
| INV-12 | scope token 环境、`RESERVED_GITHUB_ENV_RE`、GHES 映射、bridge 最小权限 | 跨仓 token sentinel、GHES token 路由、workflow/bridge 契约与全量测试 | issue/code/bridge/deploy/automation/model 凭据按 scope 注入；哨兵未进入 Codex/uv/artifact/评论/报告；bridge 仅持有桥接 token |
| OKR-9 | 跨仓 Autopilot 生命周期、事件桥、双仓授权与同仓兼容 | `npm run check`、`npm test` 903/903、BMAD validators、安装副本比较 | 默认同仓回归通过；外部 issue 仓库可在保持代码仓库交付的同时完成 plan/consume/授权/关闭闭环 |

## Review

### 执行等级与评审方式

- 等级：`review=medium`（BMAD v7.3+；独立两遍评审）。
- 宿主 `spawn_agent` 消息投递不可用（子会话只返回模板回复），按仓库既有 fallback 使用 3 路 fresh-context 只读 `codex exec --ephemeral --no-subagents -s read-only` 会话：`review_core`、`review_contracts`、`review_tests`；三路均未读取作者总结后独立审查，最终逐项对照代码与测试修复。
- 覆盖清单：
  - `review_core` Checked：`skills/bmad-gh-autopilot/scripts/autopilot.mjs`、安装脚本副本、`skills/bmad-gh-github-ops/scripts/github-core.mjs`、Autopilot 策略/模板注释，以及 `executePlan`/`consumeIssue`/`selectConsumable`/GitHub adapter 调用方与 DAG。
  - `review_contracts` Checked：`.github/workflows/bmad-gh-autopilot.yml`、workflow 模板、`bmad-autopilot-bridge.yml`、Autopilot/setup skill 文档、`docs/` 相关契约与安装副本一致性。
  - `review_tests` Checked：`tests/bmad-gh/autopilot-engine.test.mjs`、`autopilot-policy.test.mjs`、`skills.test.mjs`，以及 issueRepo/codeRepo 状态转换、自动合并闭合与同仓回归接缝。

### 发现、分类与修复

| 分类 | 发现（已核实） | 处理与回归 |
| --- | --- | --- |
| CONFIRMED | `same_repo` 的 jq 序列化会把 JSON `false` 变为空，跨仓失败回退可能误走同仓 | 显式 true/false 序列化；scope 缺失且存在 `ISSUE_REPO` 时 fail-closed；补消费失败回退与 workflow 契约断言 |
| CONFIRMED | plan 租约已批准后 consume 跳过 actor 权限复核 | 识别 approval/retry marker 与 approved lease；补计划到 consume 阶段撤权回归 |
| CONFIRMED | auto-merge 在持久批准无法解析 actor 时仍可能继续 | 以 `hasPersistedAuthorizationMarkers` 判断，缺少 actor 时 `code_permission_unavailable` fail-closed；补无作者 marker 回归 |
| CONFIRMED | GHES 首次 `repo view` 与同仓 scope 未映射 enterprise token/host；`GH_ENTERPRISE_TOKEN` 未加入清理正则 | 从服务端 URL/远推导初始主机，GHES 全 scope 映射；加入保留变量、扫描与哨兵断言 |
| CONFIRMED | 计划失败回退的 GHES 同仓比较与 `github.com/` dispatch 归一化错误 | 增加 `SERVER_HOST/$GITHUB_REPOSITORY` 同仓判断和 `normalize_repo`，并补契约断言 |
| CONFIRMED | 权限查询失败后未映射 issue 仍可能被 triage/intake 写入 | `permissionUnavailableIssues` 阻断 triage 与 intake；补未映射 issue 回归 |
| CONFIRMED | issue 仓库事件桥缺少 `edited`，外部 issue 编辑不能即时触发 | bridge `issues.types` 加入 `edited` 并补契约断言 |
| CONFIRMED（S4 边界） | 跨仓启用外部反馈时 collect/writeback job 仍使用 code token | 跨仓 plan 不触发 `feedback_collect` job并记录 warning；完整跨仓反馈闭环留待 Story 9.4，不伪造通过 |
| CONFIRMED | 文档保留旧 token/恢复步骤/plan outputs 描述 | 更新 `docs/reference/autopilot.md`、`configuration.md`、`architecture.md`、`review.md`、`testing.md` 与 Autopilot skill 文档 |

- **REFUTED：** 无；所有独立评审发现均经代码与测试复核。
- **覆盖缺口：** 真实远程 GitHub Actions、GHES runner 鉴权、私有双仓 GraphQL 响应、真实 bridge 投递未在本地执行；Story 9.4 的跨仓外部反馈全流程不在本 story 范围。

## Unverified Risks

- 未在真实私有双仓/GHES GitHub Actions runner 上运行 `repository_dispatch` relay、`TICKET_ISSUE_TOKEN` masking、GitHub GraphQL collaborator 权限响应与分支保护合并；本地以 fake `gh`/`uv`/`codex`、真实临时 Git/工单树、YAML/shell 检查与三路独立评审覆盖。
- 跨仓外部反馈 collect/analyze/writeback job 仍由 Story 9.4 负责；本 story 在跨仓条件下 fail-closed 跳过该 job，不把“跳过”描述为跨仓外部反馈已实现。

## Delivery

- Branch：`story/9.3-跨仓-autopilot-生命周期与授权隔离`。
- 实现提交：`478dbaadeafb5695d2d05ecd060e7d41a3a39afc`。
- PR：[wqwz111/bmad-gh#70](https://github.com/wqwz111/bmad-gh/pull/70)。
- 交付流程：完成 TEA test-review 与 trace 后由 `bmad-gh-story-open-pr` 推送并创建指向 `main` 的 PR；等待必需检查通过并在无冲突时合并；随后从主检出运行 Story Sync 回写 9.3 与 issue #64 为 `done` 并关闭 issue。
- 未 bump 版本、未打 tag、未创建 Release。
