---
title: "跨仓外部反馈与显式接纳闭环"
type: feature
ticket: 4
created: '2026-12-29'
status: built
baseline_revision: 'dc87f35b375269e6bf044b07a5d17ee106cc9df0'
branch: "story/9.4-跨仓外部反馈与显式接纳闭环"
route: full
route_source: pinned
risk: high
review: medium
review_source: pinned
review_model: "fresh-context codex exec (deepseek-flash; spawn_agent fallback)"
lenses_ran: [review_core, review_contracts, review_tests, gap_sweep]
review_loop_iteration: 2
covers: [E09-REQ-15, E09-REQ-17]
okrs: [OKR-9]
invariants: [INV-2, INV-5, INV-7, INV-8, INV-9, INV-10, INV-11, INV-12]
context:
  - skills/bmad-gh-feedback-intake/SKILL.md
  - skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs
  - skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs
  - skills/bmad-gh-feedback-intake/scripts/feedback-analysis.mjs
  - skills/bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs
  - skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs
  - skills/bmad-gh-autopilot/scripts/autopilot.mjs
  - skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml
  - skills/bmad-gh-story-build/scripts/feedback-guard.mjs
  - skills/bmad-gh-story-init/SKILL.md
  - skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs
  - docs/architecture.md
  - docs/reference/configuration.md
  - docs/reference/autopilot.md
  - docs/guides/ticket-tree.md
  - docs/guides/getting-started.md
  - docs/development/testing.md
  - docs/development/review.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E09-REQ-15, E09-REQ-17, OKR-9

**Problem:** 外部反馈的 Issue Forms、来源判定、模型提案、隔离分析、确定性写回与显式接纳仍默认绑定代码仓库；配置独立 `issueRepo` 时，可能把反馈写错仓库、误用代码 token、混淆同号 issue，或让旧数字 marker 在仓库不匹配时继续生效。

**Approach:** 复用现有外部反馈入口与共享仓库解析器，只扩展 `issueRepo`/`codeRepo` 路由、规范来源身份、token 最小权限与跨仓审计兼容；保留模型唯一语义分析、隔离只读 `feedback-analyze`、确定性写回、显式接纳及接纳后来源隔离。

## Boundaries & Constraints

**Always:** INV-2（无静默漂移）、INV-5（显式授权与最小暴露）、INV-7（共享 GitHub 语义）、INV-8（外部反馈不可信边界）、INV-9（接纳后无静默改写）、INV-10（仓库职责分离）、INV-11（仓库身份无歧义）、INV-12（跨仓最小权限）；保持默认 `repo = ""` 与显式同仓行为兼容，所有反馈内容按不可信数据处理。

**Never:** 不新增第二套反馈入口、规则式分类/去重/摘要回退或手工接纳流程；不修改四类 Issue Forms 字段、`feedback:*` 状态族、默认 `enabled = false`、限额、模型唯一语义分析与 `/bmad accept-feedback` 非语义闸门；不把代码仓库 token 用于跨仓 issue 操作，不把任何 GitHub/Deploy/issue/模型凭据送入 `feedback-analyze`、artifact、报告或评论；不 bump 版本、不打 tag、不创建 Release、不运行真实 workflow；不修改其他 story。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E09-REQ-15 | 跨仓 collect/writeback | `[tickets] repo` 指向独立 `issueRepo`，代码 checkout 为 `codeRepo` | issue 读取、状态标签、marker、评论与写回只发往 `issueRepo`；跨仓 Actions 只使用 `TICKET_ISSUE_TOKEN`，同仓保持代码 token | 缺 token、错误仓库或权限失败在写入前 fail-closed 并输出结构化原因 |
| E09-REQ-15 | 来源身份与旧 marker | envelope、提案与 marker 携带规范仓库；旧 marker 只含数字 `source_issue` | 输入信封、提案、来源哈希与审计 marker 含 `source_repo`/`source_ref`/`remote`；旧 marker 仅在 `remote` 与当前 `issueRepo` 一致时接受 | `remote`、`source_repo` 或 issue 编号不匹配时拒绝写回/接纳 |
| E09-REQ-15 | 隔离模型分析 | collect 产物进入无 checkout 的 analyze job，环境设置全部 token 哨兵 | 只保留专用反馈模型密钥；无工具、无 GitHub/issue/Deploy/consume token；请求与 artifact 无哨兵 | 检测到任何禁止凭据时 `isolation_failed` 且不调用模型 |
| E09-REQ-15 | 跨仓显式接纳 | `/bmad accept-feedback <type>` 从独立 `issueRepo` 接纳到 backlog 或已映射 epic | 本地 `codeRepo` 工单树生成 `tracker_id`/`remote` 指向 `issueRepo`；父子、blocked-by、milestone 与标签只在 `issueRepo` 镜像；Story Init 不重复建 issue | 来源仓库、提案、目标 epic 或关系不匹配时零写入拒绝 |
| E09-REQ-15 | 接纳后来源隔离 | 已接纳 issue 在外部被编辑、关闭或重开 | 本地工单事实源不被静默改写；Autopilot 报告冲突并暂停；内容同步默认隔离 | 未显式授权/确认时保持本地状态不变 |
| E09-REQ-17 | GHE 与安装副本 | `HOST/OWNER/REPO` 配置、GHES runner、workflow 模板与 `.github/` 副本 | 按主机使用 `GH_ENTERPRISE_TOKEN`/`GH_HOST`；workflow permissions/token 注入最小化；安装副本逐字节一致 | 主机、仓库或副本不一致时 fail-closed |
| E09-REQ-17 | 兼容性回归 | 默认或显式同仓、既有 feedback/autopilot/sync 数据 | 同仓反馈与旧 marker 行为不变；全部检查、trace 与安装副本比较通过 | 任一失败阻塞交付 |

</frozen-after-approval>

## Code Map

- `skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs` -- 共享非语义核心；为 envelope、来源哈希与 feedback marker 增加规范仓库/remote 身份，校验旧 marker 的内嵌 remote、source_ref 编号与缺失/非法字段，并提供引用文本凭据脱敏。
- `skills/bmad-gh-feedback-intake/scripts/feedback-proposal.mjs` -- 为提案 schema/allowlist、哈希、去重键、freshness、模型输入与写回计划绑定 `source_repo`/`source_ref`/`remote`，保持旧提案可读。
- `skills/bmad-gh-feedback-intake/scripts/feedback-analysis.mjs` -- 分析输入校验与隔离环境白名单；拒绝 GitHub/issue/bridge/Deploy/consume 及 `GH_PAT`、云凭据、私钥等非模型凭据名作为 `apiKeyEnv`，并把来源仓库传给 proposal wrapper。
- `skills/bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs` -- 复用共享仓库解析与 scope token；collect/writeback 适配器在跨仓只对 `issueRepo` 使用 issue token；校验 plan report 的 issue/code 仓库身份与 `repository_boundary.matched`；对 issue/ticket 引用标题、详情、remote 与 covers 做凭据脱敏；CLI 输出/artifact 不含凭据哨兵。
- `skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs` -- 校验来源 issue/proposal 属于 `issueRepo`；接纳审计、feedback/accept marker 与本地 Notes 写入规范仓库信息；旧数字 `source_issue` 仅在内嵌 remote 与当前仓库/编号一致时兼容；缺失或冲突来源标识 fail-closed；接纳后变化检测按 marker 来源仓库重算哈希。
- `skills/bmad-gh-autopilot/scripts/autopilot.mjs` 与 `.github/scripts/bmad-gh-autopilot.mjs` -- 跨仓不再跳过 feedback 候选；plan 用 `ticketRepo` 标注 marker 与检查 marker 来源；`/bmad accept-feedback` 传入 `issueRepo`；直接 consume 复核接受审计 marker 来源；外部变更隔离复用新来源校验。
- `skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml` 与 `.github/workflows/bmad-gh-autopilot.yml` -- 移除跨仓 `FEEDBACK_COLLECT=false` 限制；为 collect/writeback 注入 `TICKET_ISSUE_TOKEN` 并安装 `setup-uv`；保持 analyze `permissions: {}`、无 checkout、仅模型密钥。
- `skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml` -- 最小 issue 事件桥在 `gh api` 失败时捕获 stderr 并对桥接 token 脱敏，非法输入零派发。
- `skills/bmad-gh-story-build/scripts/feedback-guard.mjs` -- 读取 issue `url` 并校验 feedback/accepted marker 的来源仓库与接受审计 marker；错仓、缺失或矛盾来源 fail-closed；子进程环境清理非模型凭据。
- `skills/bmad-gh-story-init/SKILL.md` -- 明确排除 `feedback_accepted: true` 与 `bmad-gh-feedback:accept` Notes 工单，并在既有 `tracker_id`/`remote` 不属于 `issueRepo` 时 HALT。
- `tests/bmad-gh/feedback-cross-repo.test.mjs`、`feedback-acceptance.test.mjs`、`feedback-pipeline.test.mjs`、`autopilot-engine.test.mjs`、`sync-issue-content.test.mjs`、`skills.test.mjs` -- RED→GREEN 覆盖同仓/跨仓/GHE/token 哨兵/错仓/旧 marker/真实 `tickets.py` 接纳/Story Init 去重/内容同步隔离/事件桥/workflow 契约。
- `docs/architecture.md`、`docs/reference/configuration.md`、`docs/reference/autopilot.md`、`docs/guides/ticket-tree.md`、`docs/guides/getting-started.md`、`docs/development/testing.md`、`docs/development/review.md`、`skills/bmad-gh-feedback-intake/SKILL.md`、`skills/bmad-gh-autopilot/SKILL.md`、`skills/bmad-gh-story-setup-autopilot/SKILL.md` -- 同步简体中文跨仓反馈、token、GHE、兼容、诊断与交付边界。

## Tasks & Acceptance

**Execution:**
- [x] `skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs` -- RED→GREEN 实现来源仓库身份、哈希/提案绑定、非法标识拒绝与隔离凭据白名单。
- [x] `skills/bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs` -- 复用共享仓库解析和 scope token，完成 collect/writeback 跨仓与 GHE 路由、plan report 边界校验、全引用脱敏、旧 marker 兼容与零哨兵输出。
- [x] `skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs` -- 校验跨仓来源与目标映射，写入规范来源审计和本地 `tracker_id`/`remote`，保持接纳后来源隔离。
- [x] `skills/bmad-gh-autopilot/scripts/autopilot.mjs`、`skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml`、`skills/bmad-gh-autopilot/assets/bmad-autopilot-bridge.yml`、`skills/bmad-gh-story-build/scripts/feedback-guard.mjs` -- 接入跨仓反馈候选/接纳/marker/source 校验、workflow token 路由与 bridge 失败脱敏，并同步安装副本。
- [x] `tests/bmad-gh/*.test.mjs` -- 补齐同仓、跨仓、GHE、错误仓库/权限、token 哨兵、事件桥、反馈隔离、Story Init 去重与 workflow 契约 RED→GREEN 测试。
- [x] `skills/**` 与 `docs/**` -- 更新简体中文契约与安装说明；运行全量检查、BMAD validators、trace、安装副本比较与 `git diff --check`。

**Acceptance Criteria:**
- E09-REQ-15: WHEN `issueRepo` 与 `codeRepo` 分离，the system shall 只把反馈表单、标签、评论、marker 与写回路由到 `issueRepo`，并在输入信封、提案、来源哈希与审计 marker 中记录规范仓库身份。
- E09-REQ-15: WHEN 旧 feedback/accept marker 只含数字 `source_issue` 或 `issue`，the system shall 仅在内嵌/当前 remote、编号与目标仓库一致时接受；缺失、非法或矛盾标识 fail-closed 且不写回或接纳。
- E09-REQ-15: WHEN `feedback-analyze` 运行，the system shall 无 GitHub/issue/Deploy/consume 等非模型凭据、无 checkout、无工具，并在检测到禁止凭据或非模型 `apiKeyEnv` 时零模型调用。
- E09-REQ-15: WHEN 维护者显式接纳独立 `issueRepo` 的外部反馈，the system shall 在本地 `codeRepo` 工单树写入指向 `issueRepo` 的 `tracker_id`/`remote` 并在 `issueRepo` 镜像关系与标签，且 Story Init 不重复发布。
- E09-REQ-15: WHEN 已接纳的外部 issue 被编辑、关闭或重开，the system shall 保持本地工单事实源不被静默改写，内容同步默认隔离；Story Build 与直接 consume 同时拒绝矛盾接纳审计 marker。
- E09-REQ-17: WHEN 运行同仓、跨仓、GHE、缺权限、token 哨兵、事件桥与反馈隔离测试，the system shall 通过行为测试、workflow 契约、安装副本与全量验证，且不 bump 版本、不打 tag、不创建 Release、不运行真实 workflow。

## Implementation Notes

- 计划由用户明确授权的 Story 9.4 端到端交付指令批准；按仓库固定 TEA 门禁与 `review=medium`（`bmad-build` 兼容 `thorough`）执行。
- 固定 TEA 测试设计：`_bmad-output/test-artifacts/test-design/test-design-epic-9.md`。实现前按 `bmad-tea-automate` red 模式/等价 TDD 先写失败测试并确认 RED，再实现至 GREEN；未跳过、禁用或弱化断言。
- `collect` 在写出 artifact 前统一清洗 issue 与 ticket 引用（标题、详情、remote、covers），并校验 plan report 的 `issue_repo`/`code_repo`/`repository_boundary.matched`；错误或缺失仓库身份时零 issue 调用 fail-closed。
- 隔离分析门禁拒绝 `GH_PAT`、`AWS_SECRET_ACCESS_KEY`、`OPENSSH_PRIVATE_KEY` 等非模型凭据名作为 `apiKeyEnv`；pipeline/guard 子进程环境清理同样覆盖私有密钥、访问密钥、凭据与 PAT 命名。
- Story Build guard 与直接 consume 均解析 `bmad-gh-feedback:accept` 审计 marker，来源缺失/冲突或非法标识 fail-closed；Autopilot 事件桥捕获 `gh api` stderr 并脱敏桥接 token。

## Plan Change Log

- 未触发 plan loopback；冻结意图与验收范围保持不变。
- 两轮 fresh-context gap sweep 的 8 项 CONFIRMED 发现均在当前 story 范围内按“先失败测试、后修复、再全量回归”处理；未修改其他 story。

## Review Triage Log

| 来源 | 发现 / 根因 | 判定 | 处理 |
| --- | --- | --- | --- |
| review_core / review_contracts | 已接纳反馈的来源哈希未绑定仓库，导致每次 plan 误报 changed | CONFIRMED | accepted/audit marker 写入规范来源与仓库限定哈希；接纳后变化检测按 marker 仓库重算；补回归 |
| review_core / review_contracts | 旧 source-less 提案在 writeback 被 adapter 注入的 `source_repo` 误拒，或接纳后误报变化 | CONFIRMED | writeback 区分 legacy/qualified 哈希；旧提案接纳时记录新来源哈希；补 CLI 与真实接纳测试 |
| review_core / review_contracts | store 配置读取失败曾静默回退代码仓库；子进程继承 `GH_HOST`/`GH_REPO` | CONFIRMED | 缺少可信 store 配置时 fail-closed；清理所有 scope 子进程环境并剥离继承值；补测试 |
| review_core / review_contracts | 显式 `github.com` issueRepo 在 GHE checkout 下被映射到 GHE；GHE token/host 路由与缺 token 场景不完整 | CONFIRMED | 保留显式 host 语义；按 scope 映射 `GH_ENTERPRISE_TOKEN`/`GH_HOST`；补 collect/writeback GHE 与缺 token 回归 |
| review_core / review_contracts | 锁内 tracker_id 映射、依赖工单、epic 目标或接受 marker 未校验 `remote`，可能复用错仓映射 | CONFIRMED | 锁内与预检统一按 `remote` 校验；错仓目标/依赖/marker 零写入拒绝；补测试 |
| review_gaps | 跨仓显式接纳缺少真实 `tickets.py` 持久化证据，Story Init 去重仅文档断言 | CONFIRMED | 增加真实临时工单树 `add/mirror/status/trace` 测试，断言 `tracker_id`/`remote`/`feedback_accepted` 与审计 Notes，并加强 Story Init 契约 |
| review_gaps | Autopilot 事件桥失败路径可能把 token 原样写入 stderr | CONFIRMED | bridge 捕获 `gh` stderr 并脱敏；补非法输入、缺 token、GHE 与失败路径回归 |
| review_gaps | token 哨兵、写回 remote、同仓 token 优先级、权限 API 路由覆盖不完整 | CONFIRMED | 扩展 sentinel 扫描、写回 remote 冲突、同仓 token 优先级与权限 API 路由断言 |
| gap_sweep 1 | collect artifact 的 issue 引用标题未做凭据脱敏；plan report 未校验仓库边界 | CONFIRMED | 引用统一走凭据/已知密钥脱敏；collect 校验 `issue_repo`/`code_repo`/`repository_boundary`；补 CLI 回归 |
| gap_sweep 1 / 2 | 旧 marker 忽略内嵌 `remote`、`source_ref` 编号、缺失/非法标识；矛盾接受审计 marker 未阻断 Story Build/直接 consume | CONFIRMED | 统一校验来源标识；缺失/冲突 fail-closed；acceptance 来源冲突归为 `source_repo_mismatch`；guard/consume 复核接受审计 marker；补测试 |
| gap_sweep 2 | 分析 `apiKeyEnv` 可被设置为 `GH_PAT`/云凭据/私钥名并发送给 provider | CONFIRMED | 增加非模型凭据名拒绝；pipeline/guard 同步清理；补分析密钥与 artifact 哨兵测试 |
| gap_sweep 2 | collect artifact 的 ticket 引用标题、remote、covers 与 plan report 缺失 codeRepo/matched 仍可通过 | CONFIRMED | 全引用字段统一脱敏；有候选时强制 `code_repo` 与 `repository_boundary.matched: true`；补 RED→GREEN 回归 |

- **REFUTED：** 无；全部评审报告项均经代码、行为测试或静态契约核实后处理。
- **PLAUSIBLE 未修复风险：** 无未处理的 PLAUSIBLE 结论。
- **覆盖缺口：** 真实私有双仓/GHE GitHub Actions runner、GraphQL 权限响应、真实模型 provider 与真实 bridge 投递仍未远程执行；列于 Unverified Risks。

## Design Notes

- 仓库边界统一由共享 `github-core.mjs` 解析，不新增第二套仓库配置；反馈适配器只对 `issueRepo` 使用 issue scope，代码 checkout/PR 仍归属 `codeRepo`。
- 新来源身份采用 `source_repo` + `source_ref = <source_repo>#<issue>` + `remote`；旧数值 `source_issue`/`issue` 仅作为兼容读取路径，且必须通过 remote、编号、仓库与内嵌字段一致性校验。
- `plan report` 是跨仓 collect 的输入边界；有分析候选时必须带匹配的 issue/code 仓库与 `repository_boundary.matched: true`，防止旧报告或跨代码仓库重放。
- `feedback-analyze` 继续只接收经过清洗的不可信输入与专用模型密钥；来源仓库是确定性元数据，不作为原始外部内容进入模型语义判定。
- Story Build、直接 consume 与 Autopilot plan 对接受审计 marker 采用一致的来源身份 fail-closed 语义，避免仅靠 feedback marker 绕过审计 marker 冲突。

## TEA Gate

- 状态：PASS。
- 测试设计：`_bmad-output/test-artifacts/test-design/test-design-epic-9.md`（`test-design-progress-epic-9.md` 同步记录）。
- test-review：`Recommendation: Approve with Comments`；报告 `_bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e9-s4.md`；Executive Summary 与 `## Decision` 两处一致。
- trace：`gate_status: PASS`；run key `story-bmad-gh--e9-s4`；目标 `story:9.4`；矩阵 `_bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e9-s4.md`、摘要 `e2e-trace-summary-story-bmad-gh--e9-s4.json`、决策 `gate-decision-story-bmad-gh--e9-s4.json`。
- 覆盖结论：`E09-REQ-15`、`E09-REQ-17`、`INV-2/5/7/8/9/10/11/12`、`OKR-9` 覆盖为 FULL；P0/P1/overall 100% MET，blockers 0。
- CONFIRMED 缺口修复与重跑：已将两轮 gap sweep 的 8 项确认缺陷全部修复并补失败测试；定向反馈套件 6 文件 114/114、Skills/Sync/Packaging 3 文件 215/215、Autopilot 反馈相关 32/32、全量测试 19 文件 933/933 通过。
- 确定性校验：`node skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs --project-root . --worktree "$(pwd)" --plan-file _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/tickets/story-cross-repo-external-feedback-result.md --ticket-ref 9.4` 必须返回 `status=pass`、`gate_status=PASS`；`source_sha` 与最终代码/测试提交 HEAD 一致并记录在 gate-decision JSON。

## Verification & AC Proof

### Commands and Results

- `npm run check`：exit 0；Biome 检查 44 个文件，无错误/修复。
- `npm test`：exit 0；19 个测试文件，933/933 通过，耗时 639.58s。
- 定向反馈回归：`npx vitest run tests/bmad-gh/feedback-cross-repo.test.mjs tests/bmad-gh/feedback-pipeline.test.mjs tests/bmad-gh/feedback-acceptance.test.mjs tests/bmad-gh/feedback-intake.test.mjs tests/bmad-gh/feedback-proposal.test.mjs tests/bmad-gh/feedback-pipeline-writeback.test.mjs`：exit 0；114/114 通过。
- 技能与同步回归：`npx vitest run tests/bmad-gh/skills.test.mjs tests/bmad-gh/sync-issue-content.test.mjs tests/packaging.test.mjs`：exit 0；3 个文件 215/215 通过。
- Autopilot 反馈回归：`npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'feedback|Feedback|external|External|accept|Accept|Story Build direct claim|direct consume'`：exit 0；32/32 通过。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check`：exit 0；`ok=true`，无 errors/warnings。
- `node .github/scripts/bmad-gh-autopilot.mjs --check`：exit 0；`ok=true`，`mode=auto`。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace`：exit 0；9.4 在合并前为 `in-review`，trace `clean=true`，epic-cross-repo-issues 无 uncovered/dangling/covers drift，9.4 plan 无缺失。
- `node skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs --check`：exit 1；只读扫描 23 个工单，16 个 noop、6 个既有 `baseline_missing`（工作树未携带被忽略的 `.bmad-gh/issue-content-state.json` 基线）、1 个 `external_feedback_source_isolated`（既有已接纳反馈 8.1 的预期保护）；零写入，不将既有基线缺失伪装为通过。
- `cmp -s` 核对 feedback/autopilot/workflow/github-core/story-sync 源文件与安装副本：全部逐字节一致。
- YAML 解析与所有 workflow shell 片段 `bash -n`：通过；`git diff --check`：无输出。
- `validate-tea-gate.mjs`：退出 0，`status=pass`，`gate_status=PASS`（见上方 TEA Gate）。

### AC / Requirement Proof

| ID | Implementation | Executed Verification | Observed Result |
| --- | --- | --- | --- |
| E09-REQ-15 跨仓路由 | `feedback-pipeline` 适配器、共享仓库解析、scope token、plan report 边界校验 | collect/writeback CLI、GHE、缺 token、错仓、同仓优先级与 stale plan 测试 | issue 操作只向 `issueRepo` 使用 issue token；错仓/缺 token/旧 plan 零写入或失败退出；同仓保持代码 token |
| E09-REQ-15 来源身份 | envelope/哈希/提案/feedback marker/accept 审计包含 `source_repo`/`source_ref`/`remote` | 来源哈希、旧 marker 兼容、错仓 remote/source_ref/issue 编号、锁内映射与依赖回归 | 一致来源通过；缺失/非法/矛盾标识与错仓零写入 fail-closed |
| E09-REQ-15 隔离分析 | `feedback-analysis` 环境白名单、无 tools HTTP、artifact 引用脱敏 | 隔离环境哨兵、apiKeyEnv 非模型凭据、provider 请求体、collect artifact 引用扫描 | 无 GitHub/issue/Deploy/consume/云/PAT/私钥泄漏；非模型 `apiKeyEnv` 零模型调用；artifact 引用脱敏 |
| E09-REQ-15 显式接纳与去重 | `feedback-acceptance` 锁、来源/目标/关系校验、两阶段落地与 Story Init 排除 | 真实 `tickets.py add/mirror/status/trace`、epic 子项镜像、Story Init 契约、重复映射/依赖错仓回归 | 本地工单 `tracker_id`/`remote` 指向 `issueRepo`，relations/milestone/labels 镜像，重复运行 noop，Story Init 不重复建 issue |
| E09-REQ-15 接纳后隔离 | `evaluateAcceptedFeedbackChange`、Autopilot 生命周期、内容同步隔离、guard/consume 接受审计复核 | 跨仓来源变化、重开、矛盾审计 marker、Story Build guard、直接 consume、Notes-only 内容同步 | 本地状态不被静默改写；矛盾 marker 在 plan/guard/consume 均 fail-closed；内容同步默认拒绝覆盖来源 issue |
| E09-REQ-17 测试/文档/交付 | workflow 契约、事件桥失败脱敏、GHE、安装副本、简体中文文档与版本边界 | 全量 `npm test`、定向套件、YAML/`bash -n`、`cmp`、版本核对 | 933/933 通过；安装副本逐字节一致；文档同步；未 bump 版本、未打 tag、未创建 Release、未运行真实 workflow |

## Review

### 执行等级、评审目标与降级

- 等级：`review=medium`（仓库规则优先；`bmad-build` 使用 `thorough` 兼容映射，独立评审与修复完整保留）。
- 评审目标：fresh-context 只读 `codex exec --ephemeral --no-subagents -s read-only`；宿主配置模型 `deepseek-flash`。
- 降级原因：宿主 `spawn_agent` 子会话消息投递多次只返回模板回复，未产生实际评审；按仓库既有 fallback 改为隔离只读 `codex exec` 会话，不读取作者总结/验证日志。
- 评审轮次：3 路独立评审（`review_core`、`review_contracts`、`review_tests`）加 2 轮 fresh gap sweep；所有确认发现均在当前 story 范围内先写失败测试再修复。
- 覆盖清单：
  - `review_core` Checked：`feedback-core/proposal/analysis/pipeline/acceptance`、`autopilot.mjs` plan/consume/feedback 生命周期、`feedback-guard.mjs`、共享 `github-core.mjs` 调用、来源身份/哈希/marker/接纳/令牌路径与跨文件调用方。
  - `review_contracts` Checked：`bmad-gh-autopilot.yml`、安装副本、`bmad-autopilot-bridge.yml`、相关 skill/architecture/configuration/autopilot/ticket-tree/getting-started/testing/review 文档、权限/最小暴露/仓库职责/安装副本契约。
  - `review_tests` Checked：feedback/autopilot/sync/skills/packaging 测试变更、TEA test design P0–P3 场景、跨仓/GHE/错误仓库权限/token 哨兵/事件桥/反馈隔离/Story Init/内容同步覆盖。
  - `gap_sweep 1` Checked：第一轮修复后的最终 diff；确认 4 项（artifact issue 引用脱敏、plan report 边界、旧 marker 内嵌字段、guard/consume 接受审计 marker）。
  - `gap_sweep 2` Checked：第二轮修复后的最终 diff；确认 4 项（apiKeyEnv 非模型凭据提升、ticket 引用脱敏、plan report 缺 codeRepo/matched、marker 缺失/非法/矛盾标识）。

### 发现、分类与修复

| 分类 | 发现（已核实） | 处理与回归 |
| --- | --- | --- |
| CONFIRMED（评审 1） | 已接纳反馈哈希未绑定来源仓库导致误报 changed；旧 source-less 提案 writeback 兼容失败；store 配置失败回退代码仓库；`GH_HOST`/`GH_REPO` 继承；显式 `github.com` 被 GHE 覆盖；锁内映射/依赖/epic/marker 未校验 remote | 统一仓库限定哈希与 legacy 分支；store 配置 fail-closed；清理子进程环境；保留显式 host；锁内按 remote 校验；补相关 RED→GREEN 测试 |
| CONFIRMED（评审 2） | 跨仓显式接纳缺真实 `tickets.py` 持久化与 Story Init 去重行为；桥失败路径可泄漏 token；写回 remote、GHE、权限 API、同仓 token 优先级与哨兵扫描不足 | 增加真实临时工单树 `add/mirror/status/trace`；桥捕获 stderr 脱敏；补写回/权限/GHE/哨兵/优先级测试与 Story Init 契约 |
| CONFIRMED（gap sweep 1） | collect artifact 的 issue 引用未脱敏；plan report 未校验仓库边界；旧 marker 忽略内嵌 `remote`/`source_ref` 编号；guard/直接 consume 忽略矛盾接受审计 marker | 引用统一脱敏；plan 校验 issue/code/matched；source 标识一致性/缺失 fail-closed；guard/consume 解析接受 marker；全部先 RED 后 GREEN |
| CONFIRMED（gap sweep 2） | 非模型凭据名被提升为分析 apiKeyEnv；ticket 引用标题/remote/covers 未脱敏；plan report 缺 codeRepo/matched 仍通过；缺失/非法/矛盾 marker 标识 fail-open | 收紧分析密钥白名单；全引用字段脱敏；有候选强制 code_repo 与 matched=true；marker 缺失/非法标识拒绝且来源冲突归为 `source_repo_mismatch`；补回归 |
| REFUTED | 无；所有评审报告项均经代码、行为测试或静态契约核实 | 不适用 |

### 覆盖缺口

- 真实私有 issue 仓库/代码仓库 GitHub Actions、GHE runner 鉴权、GraphQL 权限响应、真实模型 provider 调用与真实 bridge 投递未在本地执行；本地以 fake `gh`/`uv`、真实临时 Git/工单树、YAML/`bash -n` 与独立评审覆盖。
- `sync-issue-content --check` 在 worktree 中因忽略的本地基线文件缺失而有 6 个既有 `baseline_missing`，另有 1 个已接纳反馈的预期 `external_feedback_source_isolated`；零写入，不将其标记为通过，也不修改远端或伪造基线。
- 未修改其他 story，未 bump 版本，未打 tag 或创建 Release。

## Rulings

- 跨仓 `collect` 的 plan report 边界是安全前置条件：有分析候选时必须同时具备匹配的 `issue_repo`、`code_repo` 与 `repository_boundary.matched: true`，否则 fail-closed。
- collect artifact 的所有引用字段（issue/ticket 标题、详情、`remote`、`covers`）在写出前按常用凭据模式与已知环境密钥脱敏；分析过程只允许专用反馈模型密钥，拒绝 GitHub/issue/Deploy/云/PAT/私钥类 `apiKeyEnv`。
- 旧数值 marker 仅在 remote、编号、仓库与内嵌字段一致时兼容；缺失、非法、冲突来源标识一律 fail-closed，并在 plan、Story Build guard 与直接 consume 保持相同判定。
- 接纳后的本地工单事实源不因外部编辑/关闭/重开静默改写；内容同步默认隔离；合并或显式人工操作是唯一状态推进路径。
- 事件桥默认最小权限、无 checkout、无 issue 写入；失败时捕获子进程 stderr 并脱敏桥接 token。

## Unverified Risks

- 真实远程 GitHub/GHE Actions runner 上的 `TICKET_ISSUE_TOKEN` 权限、secret masking、双仓 GraphQL collaborators/sub-issues、分支保护与真实事件桥投递未执行；需维护者在配置 secrets 后以 observe/dry-run 验证。
- `sync-issue-content --check` 依赖被忽略的本地内容同步基线；维护者应在主检出具备完整基线后运行该检查确认无内容漂移。
- 真实模型 provider 的配额、延迟、响应格式差异与网络策略未在本地调用；隔离边界与无 tools 请求已由 fake provider 行为测试覆盖。

## Delivery

- Branch：`story/9.4-跨仓外部反馈与显式接纳闭环`。
- 实现分支基线：`dc87f35b375269e6bf044b07a5d17ee106cc9df0`。
- 实现提交：`d02cef97cd83280bb0ec2840a4fb3093a343fb7e`。
- PR：[wqwz111/bmad-gh#71](https://github.com/wqwz111/bmad-gh/pull/71)（指向 `main`）。
- 交付流程：完成 TEA test-review 与 trace 后提交、推送并创建 PR；等待必需状态检查绿灯且无冲突后合并；随后在主检出运行 Story Sync 将工单树与 issue `#65` 回写为 `done` 并关闭。
- 未 bump 版本、未打 tag、未创建 Release。
