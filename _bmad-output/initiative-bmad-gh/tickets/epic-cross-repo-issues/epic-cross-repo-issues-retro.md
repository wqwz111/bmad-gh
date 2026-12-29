---
epic: epic-cross-repo-issues
date: 2026-12-29
verdict: accepted
criteria: declared
headless: false
---

# Epic #61 回顾：独立仓库 Issue 源支持

## 交付成果

Epic #61 通过统一配置解析、`issueRepo` / `codeRepo` 职责分离、跨仓 PR 关闭与合并证明、Story Sync workflow/事件桥、Autopilot 跨仓生命周期和外部反馈复用，完成了独立 GitHub Issue 源仓库支持。四个 story #62–#65 对应的 PR #68–#71 均已合并，四个 issue 均为 `CLOSED/COMPLETED`，本地工单状态均为 `done`。

| Story | 主要成果 | 证据 |
| --- | --- | --- |
| 9.1 / #62 | 建立共享仓库边界解析；让 GitHub Ops、Story Init/Build/Open PR、手工 Story Sync、Content Sync、Story PR Check 与 Autopilot 共用关闭引用和合并证明；保持同仓默认行为兼容 | [story result](tickets/story-cross-repo-source-boundary-result.md)、[PR #68](https://github.com/wqwz111/bmad-gh/pull/68)、[Issue #62](https://github.com/wqwz111/bmad-gh/issues/62) |
| 9.2 / #63 | 让代码仓库 Story Sync workflow 支持同仓 `issues.closed`、跨仓 `workflow_dispatch`/`schedule` 与经校验的 `repository_dispatch`；提供最小权限事件桥和 issue/code token 隔离 | [story result](tickets/story-cross-repo-sync-workflow-result.md)、[PR #69](https://github.com/wqwz111/bmad-gh/pull/69)、[Issue #63](https://github.com/wqwz111/bmad-gh/issues/63) |
| 9.3 / #64 | 让 Autopilot 在 `issueRepo` 读取和写入 issue、标签、评论、租约与命令，在 `codeRepo` 执行 worktree、Codex、PR、CI 与合并；补齐双仓授权、GHES 鉴权、自动合并后同运行关闭与回写 | [story result](tickets/story-cross-repo-autopilot-lifecycle-result.md)、[PR #70](https://github.com/wqwz111/bmad-gh/pull/70)、[Issue #64](https://github.com/wqwz111/bmad-gh/issues/64) |
| 9.4 / #65 | 将外部反馈表单、`feedback:*` 状态、来源哈希、隔离分析、确定性写回和 `/bmad accept-feedback` 复用到独立 `issueRepo`；补齐来源仓库身份、旧 marker 兼容、Story Init 去重与接纳后隔离 | [story result](tickets/story-cross-repo-external-feedback-result.md)、[PR #71](https://github.com/wqwz111/bmad-gh/pull/71)、[Issue #65](https://github.com/wqwz111/bmad-gh/issues/65) |

## OKR-9 结果

- **配置与边界：** `[tickets] repo` 留空时解析为当前代码仓库；显式配置 `OWNER/REPO` 或 `HOST/OWNER/REPO` 时由共享 `resolveRepositoryBoundary` 规范化，`codeRepo` 始终来自当前 checkout，`issueRepo` 只承载 issue 及其元数据。
- **仓库职责分离：** issue 标签、里程碑、评论、父子/blocked-by 关系、assignee 与关闭动作只写 `issueRepo`；分支、worktree、PR、PR 标签/评论、CI 与合并只写 `codeRepo`。
- **PR 关闭与合并证明：** 同仓继续生成 `Closes #N`；跨仓同主机生成 GitHub 接受的 `Closes owner/repo#N`，主机身份由 `remote` 与 `issue_repo` 校验；跨主机、fork、跨仓 PR、错误默认分支、错误 head 或错误关闭引用均 fail-closed。
- **Story Sync 与事件桥：** 同仓 `issues.closed` completed 行为保持；跨仓支持手动、定时和经严格校验的事件桥；桥只发送 `{kind, event_repo, issue, state_reason}` 四字段，具有 `permissions: {}`、无 checkout、无 issue 写入权限，issue/code/bridge token 按调用拆分。
- **Autopilot 生命周期：** 跨仓 plan 读取 issue 仓库并评估代码仓库 PR/CI；consume 在代码仓库实现和交付，在 issue 仓库维护租约、评论与 marker；自动合并成功后同一 plan 关闭匹配 issue 并回写 `done`；高影响 `/bmad` 命令要求 issue 与 code 双仓权限均通过。
- **外部反馈闭环：** source envelope、提案、来源哈希、feedback/accepted marker 与接纳审计均绑定规范仓库；旧数字 marker 仅在 `remote`、编号与仓库一致时兼容；分析 job 保持无 GitHub token、无 checkout、无工具；接纳后在本地写入指向 `issueRepo` 的 `tracker_id`/`remote`，Story Init 不重复发布。
- **默认兼容：** 同仓配置、旧 `tracker_id`、显式 `github.com`、既有内容同步基线键与旧 v2 接管路径保持兼容；错误 `remote`、错误事件仓库与不可信计划报告 fail-closed。

## 验证证据

- Story 9.1：`npm run check` 通过（43 files）；`npm test` 18 个文件 858/858 通过；TEA trace 覆盖 E09-REQ-01–09、E09-REQ-16，P0/P1/overall 均为 100%。
- Story 9.2：`npm run check` 通过（43 files）；`npm test` 18 个文件 884/884 通过；TEA trace 覆盖 E09-REQ-10、E09-REQ-14，P0/P1/overall 均为 100%。
- Story 9.3：`npm run check` 通过（43 files）；`npm test` 18 个文件 903/903 通过；TEA trace 覆盖 E09-REQ-11–13、INV-12 与 OKR-9，P0/P1/overall 均为 100%。
- Story 9.4：`npm run check` 通过（44 files）；`npm test` 19 个文件 933/933 通过；TEA trace 覆盖 E09-REQ-15、E09-REQ-17 与全部绑定 invariants，P0/P1/overall 均为 100%。
- 四个 story 均通过 `validate-tea-gate.mjs`，`tickets.py status` 与 `trace` 清洁，`resolve_config.py --check`、`bmad-gh-autopilot.mjs --check`、workflow YAML/`bash -n`、安装副本逐字节比较和 `git diff --check` 通过。
- Epic 净变更覆盖 62 个实现、契约、文档与测试文件（约 +15,559 / -1,093 行，不含 `_bmad-output` 工单产物），四个 story 的 PR #68–#71 均已合入 `main`。
- 本次 Epic 收尾验证：`npm run check` exit 0（Biome 检查 44 个文件，无修复/警告）；`resolve_config.py --check` exit 0（`ok=true`、`errors=[]`、`warnings=[]`）；`bmad-gh-autopilot.mjs --check` exit 0（`ok=true`、`mode=auto`）；`tickets.py status` exit 0（23 个条目全部 `done`，`epic-cross-repo-issues` 为 `status: done`）；`tickets.py trace` exit 0（`clean=true`）；`git diff --check` exit 0。

## TEA 与评审状态

| Story | TEA Gate | 独立评审与缺口修复 | 覆盖缺口 |
| --- | --- | --- | --- |
| 9.1 | `PASS`；test-review `Approve`；trace 无 blockers | 3 路 fresh-context 评审确认并修复 13 类问题，无 `REFUTED` | 真实双仓 Actions 属于后续 story 范围 |
| 9.2 | `PASS`；test-review `Approve`；trace 无 blockers | 2 路 fresh-context 评审确认并修复 6 类问题，无 `REFUTED` | 真实私有双仓/GHES runner 与 GraphQL 响应未远程执行 |
| 9.3 | `PASS`；test-review `Approve`；trace 无 blockers | 3 路 fresh-context 评审确认并修复 9 类问题，无 `REFUTED` | 真实 GHES/GraphQL/bridge 投递未远程执行；外部反馈留待 9.4 |
| 9.4 | `PASS`；test-review `Approve with Comments`；trace 无 blockers | 3 路独立评审加 2 轮 fresh gap sweep，所有确认项均先 RED 后修复，无 `REFUTED` | 真实双仓/GHES Actions、GraphQL、模型 provider 与 bridge 投递未远程执行 |

- 四个 story 的 TEA 原始运行产物位于被 Git 忽略的 `_bmad-output/test-artifacts/**`，合并后 worktree 清理不会把它们带入 `main`；可追溯信息保留在各 story result 的 TEA Gate、Verification 与 Unverified Risks 章节。
- 评审发现覆盖面广但全部在合入前关闭，说明高风险改动采用 `review=medium`、fresh-context 多视角与 gap sweep 是必要的。

## 过程中发现并修复的问题

- **GHE 与关闭引用语义反复出现同类缺陷。** 9.1 发现带 hostname 的 closing keyword 不被 GitHub 接受、`sameRepo` 严格化破坏既有 GHE 路径以及默认分支回退到 `main`；9.2 继续发现 GHES token 映射、hostless `event_repo` 歧义与 mirror 步骤漏传 `DEFAULT_BRANCH`；9.3/9.4 又发现首次 `gh repo view`、`GH_ENTERPRISE_TOKEN` 清理、显式 `github.com` 被 GHE checkout 覆盖等问题。相关修复均已补行为或静态契约测试，见 [9.1](tickets/story-cross-repo-source-boundary-result.md)、[9.2](tickets/story-cross-repo-sync-workflow-result.md)、[9.3](tickets/story-cross-repo-autopilot-lifecycle-result.md) 与 [9.4](tickets/story-cross-repo-external-feedback-result.md) 的 Review 章节。
- **凭据隔离的每个子进程边界都需要显式约束。** 评审发现过 `uv` 继承 `GH_TOKEN`/`TICKET_ISSUE_TOKEN`、子进程继承 `GH_HOST`/`GH_REPO`、事件桥失败 stderr 可回显桥接 token、collect artifact 的 issue/ticket 引用未脱敏、`apiKeyEnv` 可被指定为非模型凭据等问题。修复后统一采用最小环境、凭据名拒绝列表、输出脱敏和哨兵测试。
- **仓库身份必须在预检、锁内和消费时重复验证。** 9.1 的 `--adopt-v2` 曾在 remote 校验前写入；9.3 的计划租约和 auto-merge 曾跳过 actor 权限复核；9.4 的锁内映射、依赖、epic 目标、旧 marker 与接受审计 marker 曾漏校验仓库或编号。最终实现改为在每一道边界都按规范仓库与 `remote` fail-closed。
- **自动化脚本的数据类型不能依赖隐式转换。** 9.3 发现 `same_repo` 经 `jq // empty` 后把 JSON `false` 变成空值，可能导致跨仓失败回退到同仓判断；后续改为显式 `true`/`false`/空值序列化并增加 workflow 契约断言。
- **真实临时工单树比静态断言更早暴露持久化问题。** 9.4 增加真实 `tickets.py add/mirror/status/trace` 测试后，确认了 `tracker_id`/`remote`/`feedback_accepted` 与本地的实际落地行为，而不是仅依赖文档契约。
- **内容同步基线检查在干净 worktree 中会给出环境性失败。** 9.4 运行 `sync-issue-content.mjs --check` 时出现 6 个既有 `baseline_missing` 和 1 个已接纳反馈的预期 `external_feedback_source_isolated`，全程零写入；该失败不被记为通过，也说明本地产物被忽略时，`--check` 在干净 checkout 中缺少可操作基线。

## 值得保留的做法

- **先建共享边界，再逐层接入。** S1 先完成 `github-core.mjs` / `resolve-repo.mjs` 的仓库边界，S2–S4 再分别接 Story Sync、Autopilot 与外部反馈，使后续实现复用同一解析器、关闭引用和合并证明语义，减少了平行实现。
- **以真实边界而非仅以 mock 证明契约。** 使用 fake `gh`/`uv`/Codex、真实临时 Git 仓库与 `tickets.py` 工单树、token/密钥哨兵、workflow YAML 与 shell 语法检查、安装副本逐字节比较，覆盖了“命令看起来正确但环境或仓库路由错误”的缺陷。
- **高风险改动坚持独立评审与 gap sweep。** 四个 story 均把确认缺陷先转成失败测试再修复，并在修复后重跑定向与全量套件；这直接拦截了跨仓身份、GHE 鉴权、权限复核和凭据泄漏问题。
- **失败即停止，不静默降级。** 缺 token、错仓、错误 remote、错误事件仓库、无权限、跨主机 closing、过期或冲突 marker 均输出结构化原因并零写入；默认同仓路径则通过兼容回归保持稳定。
- **每个 story 留存可审计的 result。** Verification、TEA Gate、Review Triage、Rulings、Unverified Risks 与 Delivery 记录了真实命令和未验证范围，使 Epic 收尾可以基于证据判断，而不是只依赖提交说明。

## 未验证风险

- 未在真实私有 GitHub 双仓、GHES runner、GitHub Actions secret masking、GraphQL collaborator/sub-issues 响应、分支保护或真实 `repository_dispatch` 投递上执行端到端演练；本地验证主要依赖 fake `gh`/`uv`/Codex、真实临时 Git/工单树、静态 workflow 契约和独立评审。
- 未用真实模型 provider 验证外部反馈分析的质量、配额、延迟、限流与响应格式差异；隔离边界与无 tools 请求仅由 fake provider 行为测试覆盖。
- 跨主机 `issueRepo`/`codeRepo` 仍不支持自动关闭；需要维护者在合并后显式使用 `--accept-closed` 决策，这一限制是设计边界而非已实现能力。
- 本仓库 `[tickets] repo` 仍为空，Epic 9 的跨仓能力尚未在本仓真实启用；在正式启用独立 issue 仓库前，需要按目标仓库权限与密钥配置重新验证路由和事件桥。
- `sync-issue-content --check` 依赖被忽略的本地基线状态文件；在干净 checkout 中出现 `baseline_missing` 时无法独立证明零内容漂移。

## 后续建议

1. **收敛 GitHub 鉴权、环境清洗与脱敏实现（优先）。** 当前 `sync-github-status.mjs`、`autopilot.mjs`、`feedback-analysis.mjs` 与 `feedback-core.mjs` 分别维护 token 环境、保留变量名和脱敏规则；建议将 `ghAuthEnvironment`、最小环境构造与凭据脱敏下沉到共享模块，并用表驱动用例覆盖 GitHub.com、GHEC、GHES、显式 host 与缺 token 场景，降低同类缺陷再次漂移的概率。
2. **在受控仓库完成一次真实双仓演练。** 建议新建受控验证环境，配置 `TICKET_ISSUE_TOKEN`、`TICKET_BRIDGE_TOKEN`、`TICKET_SYNC_DEPLOY_KEY` 与外部反馈密钥，先以 observe/check 模式验证，再执行一次真实 issue 创建、PR 关联、手动/定时/桥接同步、授权命令与接纳反馈，记录 secret masking、权限响应和关闭证据。
3. **把跨仓凭据与仓库身份哨兵整理成共享回归矩阵。** 将现有分散的 token sentinel、错仓、错 remote、错事件仓库、跨主机与子进程环境断言集中成可扩展矩阵；以后新增命令或 workflow step 时先复用该矩阵，避免每个脚本各自补测试。
4. **改善内容同步基线的可诊断性。** 为干净 checkout 的 `sync-issue-content --check` 提供明确基线来源或修复指引，避免把 `baseline_missing` 与真实冲突混在一起，便于发布前检查直接采用。
5. **为 TEA 证据增加轻量持久索引。** 如果组织要求合并后仍能复核原始 trace/gate 文件，可在 result 文档中固定记录 run key、source SHA、关键检查计数与产物校验摘要，或增加一个不含敏感信息的轻量证据索引，避免 worktree 清理后原始产物不可追溯。

## 结论

**判定：`accepted`。** Epic 9 的声明要求、OKR-9 Passable 边界、四个 story 的 TEA Gate、独立评审、定向/全量测试、文档与安装副本验证均已满足；Epic 本地工单可标记为 `done`，并随本次收尾 PR 关闭 GitHub issue #61。未验证风险集中在真实远程双仓/GHES Actions 与真实模型 provider 环境，已在后续演练与共享回归建议中留存，不阻塞本次 Epic 收尾。

本次收尾不修改实现代码、不 bump 版本、不打 tag、不创建 Release。
