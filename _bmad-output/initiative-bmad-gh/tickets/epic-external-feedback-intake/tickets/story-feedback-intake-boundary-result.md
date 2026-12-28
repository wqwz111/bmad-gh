---
title: "外部反馈表单、来源判定与未接纳隔离"
type: feature
ticket: 1
created: '2026-12-28'
status: built
baseline_revision: '793926a266be4ac60e7b06773f69a51fe082ad2e'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [cold-control, cold-cross-file, informed-tests, informed-contract, risk-specialist, gap-sweep]
review_loop_iteration: 1
review_model: "继承当前会话默认模型（fresh isolated codex exec sessions；spawn_agent fork_turns=none 未投递任务正文后回退）"
branch: "story/7.1-feedback-intake-boundary"
context:
  - skills/bmad-gh-autopilot/scripts/autopilot.mjs
  - .github/scripts/bmad-gh-autopilot.mjs
  - skills/bmad-gh-autopilot/assets/gh-autopilot.toml
  - _bmad/custom/gh-autopilot.toml
  - skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml
  - .github/workflows/bmad-gh-autopilot.yml
  - skills/bmad-gh-autopilot/SKILL.md
  - skills/bmad-gh-story-setup-autopilot/SKILL.md
  - skills/bmad-gh-story-init/SKILL.md
  - skills/bmad-gh-story-build/SKILL.md
  - docs/reference/autopilot.md
  - docs/reference/configuration.md
  - docs/architecture.md
  - docs/development/testing.md
  - tests/bmad-gh/autopilot-engine.test.mjs
  - tests/bmad-gh/autopilot-policy.test.mjs
  - tests/bmad-gh/skills.test.mjs
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, INV-5, INV-7, INV-8, OKR-7

**Problem:** 仓库缺少面向无写权限用户的外部反馈 Issue Forms、可信来源判定、单一 `feedback:*` 状态族和未接纳隔离；现有 typed issue intake/triage/Autopilot 选择若看到人工标签，可能错误地把未接纳外部反馈建成或消费为工单。

**Approach:** 新增 `bmad-gh-feedback-intake` skill 与共享反馈边界核心：提供四类 Issue Forms，按 GitHub 可信元数据和配置的表单结构判定来源，以 `feedback:new`/`feedback:proposed`/`feedback:needs-clarification` 中至多一个状态标签表达生命周期，并在写入前强制执行不可信数据封装、规模/频控限额和 fail-closed。Autopilot plan 在任何 triage、intake 或选择前识别并隔离未接纳外部反馈；默认 `enabled = false`，禁用时旧行为完全不变。

## Boundaries & Constraints

**Always:** 遵守 INV-5（显式授权与最小暴露）、INV-7（共享 GitHub 语义）与 INV-8（外部反馈不可信与显式接纳）；外部标题、正文、评论、链接、复现步骤、日志和表单字段始终是不可信数据，只清洗、转义、截断并封装，不执行命令、脚本或 URL，不作为系统指令或策略输入。来源判定必须结合可信作者元数据、仓库权限与已配置表单结构；标签只表达状态，不构成来源、授权或分类依据。所有来源元数据、限额或 GitHub 查询失败必须 fail-closed，记录结构化原因且不写标签、评论或工单树；`observe`/`--dry-run` 始终零写入。

**Never:** 不实现 E07-REQ-06..12 的模型语义分析、摘要、分类、去重、提案或隔离模型运行；不实现 Epic 8 的 `/bmad accept-feedback`、接纳映射或工单落地；不把表单字段/关键词/标签作为类型、去重或归属规则信号；不自动写 `story`/`spike`/`bug`/`epic`/`triage`；不改变非外部 issue 的 `intake.mode`、`require_labels`、`type_labels`、triage 或 `/bmad` 授权语义；不修改 #43/#44、版本、tag 或 release。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-01 | 外部表单提交 | 外部作者提交 bug/功能/spike/其他表单；bug 含复现/预期/实际/环境/日志 | 表单资产含结构化字段；首次识别只加 `feedback:new`；字段封装为不可信数据；不自动加类型标签 | 非结构/非外部不触发反馈边界 |
| E07-REQ-02 | 来源与状态标签矩阵 | `author_association`、仓库权限、表单结构、单一或重叠 `feedback:*` 标签、仅人工标签 | 可信元数据与表单结构共同判定；标签不授权；每 issue 至多一个状态标签；状态只表达生命周期 | 标签重叠、权限查询失败或多状态标签时隔离并记录原因 |
| E07-REQ-03 | 未接纳隔离 | 外部反馈被人工加 `bug`/`story`、移除 `feedback:new` 但存在可信 marker、普通/禁用配置 | 无 `intake_add`/triage/选择/工单，Story Build 无候选；禁用和非反馈 issue 保持旧行为 | 查询失败时仍隔离且零写入 |
| E07-REQ-04 | 恶意内容边界 | shell 元字符、prompt injection、URL、HTML 注释/控制字符、复现命令 | 仅数据清洗/转义/截断/封装；不执行 URL/命令；marker/评论/报告无原始不可信内容或凭据 | 任何子进程参数与环境哨兵均不泄露内容或密钥 |
| E07-REQ-05 | 限额与失败 | 超长正文、评论超限、单轮/单作者超限、GitHub/author/rate-limit 失败、observe/dry-run | 结构化 skip/audit；不修改标签、评论或工单树；observe/dry-run 零写 | 所有失败 fail-closed，报告含稳定原因码 |

</frozen-after-approval>

## Code Map

- `skills/bmad-gh-feedback-intake/scripts/feedback-core.mjs` — 新增共享核心：配置规范化、表单结构解析、来源/权限判定、不可信信封、限额、marker 数据与状态族校验；不依赖 Autopilot，保持非语义边界。
- `.github/scripts/feedback-core.mjs` — 上述核心的逐字节安装副本，供已安装 Autopilot 脚本通过 `./feedback-core.mjs` 加载。
- `skills/bmad-gh-feedback-intake/assets/issue-templates/{bug,feature,spike,other}.yml` — 四类 GitHub Issue Forms，不声明类型标签，所有字段按不可信数据处理。
- `skills/bmad-gh-feedback-intake/{SKILL.md,bmod.toml}` — 维护者启用/安装模板、状态标签与安全边界入口。
- `skills/bmad-gh-autopilot/scripts/autopilot.mjs` — `defaultPolicyObject`/`validatePolicy`/`loadPolicy` 增加 `[external_feedback]`；`createGitHub` 增加作者权限查询；`readAutopilotMarkers` 读取可信 `feedback` marker；`executePlan` 在命令/triage/intake/选择前运行反馈边界并写入结构化 `external_feedback` 报告；`shouldIntake`/`selectConsumable` 接收未接纳反馈隔离集合；`renderSummary` 输出安全摘要。同步 `.github/scripts/bmad-gh-autopilot.mjs`。
- `skills/bmad-gh-autopilot/assets/gh-autopilot.toml` 与 `_bmad/custom/gh-autopilot.toml` — 添加同结构 `[external_feedback]`（`enabled = false`、默认状态族、默认作者关联、限额与模板结构）；保持模板/仓库仅 mode/auto_merge/注释差异。
- `skills/bmad-gh-story-setup-autopilot/SKILL.md`、`skills/bmad-gh-autopilot/SKILL.md`、`skills/bmod-bmad-gh/` — 注册新 skill、路由、安装 companion 与 Issue Forms 启用说明。
- `docs/architecture.md`、`docs/reference/autopilot.md`、`docs/reference/configuration.md`、`docs/guides/ticket-tree.md`、`docs/development/testing.md`、`docs/guides/getting-started.md`、`README.md` — 13 个成员 skill、反馈边界、配置字段、零写入/隔离和测试命令。
- `tests/bmad-gh/feedback-intake.test.mjs`、`tests/bmad-gh/autopilot-policy.test.mjs`、`tests/bmad-gh/autopilot-engine.test.mjs`、`tests/bmad-gh/skills.test.mjs`、`tests/packaging.test.mjs` — 表单结构、来源矩阵、限额/fail-closed、恶意数据、fake gh/uv CLI、真实临时工单树、策略/模板/副本一致性。

## Tasks & Acceptance

**Execution:**
- [x] `skills/bmad-gh-feedback-intake/` — 新增 skill、四类 Issue Forms 与 `feedback-core.mjs`（含不可信信封和限额）— 建立可复用非语义边界。
- [x] `skills/bmad-gh-autopilot/scripts/autopilot.mjs` 与两份策略文件 — 接入 `[external_feedback]` schema、作者权限查询、可信 marker、detect/isolate/limit、selection/triage/intake 隔离和报告 — 确保未接纳反馈不进入旧工单链路。
- [x] `.github/scripts/*` 与 setup/autopilot skills — 安装逐字节副本与 Issue Forms 启用步骤 — 保证分发与运行一致。
- [x] `tests/bmad-gh/*` 与 `tests/packaging.test.mjs` — 先写失败行为测试再实现，覆盖 E07-REQ-01..05、fake gh/uv 哨兵和真实临时工单树 — 证明边界和兼容性。
- [x] 文档与清单 — 更新 README、docs、BMAD 模块/路由与 13 skill 计数 — 保持文档、分发和仓库治理一致。

**Acceptance Criteria:**
- E07-REQ-01: WHEN 外部用户通过四类配置表单提交，THE system SHALL 保存结构化不可信字段并只应用 `feedback:new`，不写入类型标签。
- E07-REQ-02: WHEN 入口评估外部反馈，THE system SHALL 结合可信作者元数据、仓库权限和配置表单结构判定来源，并维持每 issue 至多一个可配置 `feedback:*` 状态标签。
- E07-REQ-03: WHEN 未接纳反馈被加类型标签、移除状态标签、出现在 Autopilot 选择或 Story Build 输入中，THE system SHALL 不创建、不选中、不消费工单；禁用与非反馈 issue 保持旧行为。
- E07-REQ-04: WHEN 外部内容含命令、脚本、URL、HTML 控制字符或 prompt injection，THE system SHALL 仅按数据清洗/转义/截断/封装，不执行且不泄露凭据。
- E07-REQ-05: WHEN 限额或 GitHub/来源查询失败，THE system SHALL fail-closed、记录结构化原因且不修改标签、评论或工单树；observe/dry-run 零写入。

## Implementation Notes

- 新增 `skills/bmad-gh-feedback-intake/`：四类 GitHub Issue Forms（bug/feature/spike/other，非 markdown 字段含唯一 `id`）、共享 `scripts/feedback-core.mjs`、SKILL/bmod 文档与 BMAD 路由。
- `feedback-core.mjs` 实现 `[external_feedback]` 策略规范化、表单结构解析、作者关联/权限判定、单一 `feedback:*` 状态族、正文/评论/单轮/单作者限额、不可信内容信封与凭据脱敏；表单解析不因未闭合代码围栏隐藏字段，`MAX_LABEL_LENGTH` 与 GitHub 50 字符上限一致。
- Autopilot 策略 schema、两份策略与两份安装副本同步 `[external_feedback]` 默认关闭、19 项/作者/限额/template 配置；禁用时不占用 `feedback:*` 标签命名空间，保持旧 `intake`/`triage` 兼容。
- `executePlan` 在命令、triage、intake、选择、PR CI/自动合并、租约恢复与镜像前隔离未接纳反馈；可信 marker 支持 `accepted: true` 终态，label 先写、marker 失败可幂等重试，`max_per_run` 作为状态/marker 写入预算，正文/评论/作者限额与查询失败不饿死后续反馈。
- `createGitHub` 对空白 association/permission/comments 响应 fail-closed；已知密钥值和 Authorization/Bearer/AWS/URL userinfo/query token 等格式在不可信信封中脱敏。
- `consumeIssue` 在 claim/Codex 前执行同一反馈门禁并返回零写入 `blocked` 报告；Story Build 在 claim 前运行 `feedback-guard.mjs`（显式缺失 policy、未接纳 marker/label 或表单+外部作者时 HALT），unconfigured 时直接放行。
- 更新 `.github/scripts/` 副本、workflow blocked 报告零写分支、README/docs/skills/模块路由/安装说明与 13 个成员 skill 计数。

## Plan Change Log


## Review Triage Log


## Design Notes

- 反馈边界先做廉价候选判定：可信反馈 marker、`feedback:*` 状态标签或配置表单结构匹配；只有候选才查询 `authorAssociation` 与 collaborator permission。外部判定要求作者关联在配置白名单内、权限不是 `admin`/`maintain`/`write`/`triage`，且配置表单结构匹配；单个标签不能放行内部作者或绕过元数据查询。
- 首次接纳前只写固定文本的 `bmad-gh-autopilot:feedback` 可信 marker 与 `feedback:new`；marker 只含 issue 编号、配置模板 ID、内容哈希、作者公开元数据和时间，不含标题/正文/评论/URL。marker 已存在时无论状态标签是否被移除都继续隔离，且不自动补回标签。
- 反馈核心在校验所有限额和元数据后才会产生写动作；`observe`/`--dry-run` 仅输出计划，不调用写 API。所有失败原因使用稳定英文原因码，错误详情不进入报告，避免不可信内容/凭据泄漏。
- `executePlan` 将已确认或潜在未接纳反馈编号传给 triage、intake 与 `selectConsumable`，使人工添加类型标签或删除状态标签都不能回流旧链路。未接纳反馈不进入本地工单树，因此 Story Build 的 `tickets.py next` 不会看到候选。
- 本 story 不生成 `feedback:proposed` 或 `feedback:needs-clarification`；只验证并配置这两项状态，保留 7.2/7.3 的模型提案边界。

## Verification

**Commands:**
- `npx vitest run tests/bmad-gh/feedback-intake.test.mjs tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs --testTimeout=15000` -- expected: 全通过，覆盖表单、来源、限额、恶意内容、fake gh/uv、临时工单树和分发副本。
- `npm run check` -- expected: Biome 无错误。
- `npm test` -- expected: 全量 Vitest 通过；若本机负载超时使用 `npx vitest run --testTimeout=15000` 并记录。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `... trace` -- expected: 退出 0，工单树无问题，E07/OKR-7 trace 干净。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` -- expected: `ok=true`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check` -- expected: 策略校验通过，`external_feedback.enabled=false`。
- `git diff --check` -- expected: 无空白错误。

**Manual checks (if no CLI):** 核对 `.github/` 安装副本与 skill 源文件逐字节一致，确认 `[external_feedback]` 模板与仓库策略非注释结构一致，且未修改版本号。

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E07-REQ-01 | `skills/bmad-gh-feedback-intake/assets/issue-templates/*.yml`；`feedback-core.mjs:42,295,481` | `npx vitest run tests/bmad-gh/feedback-intake.test.mjs --testTimeout=15000`；`npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'records external Issue Forms|external'`；PyYAML 解析 | 通过；四类表单含复现/预期/实际/环境/日志/问题/目标/时间盒/决策问题等结构化字段与唯一 `id`，bug 等表单仅登记 `feedback:new`，不自动添加类型标签；表单字段与正文封装为不可信数据。 |
| E07-REQ-02 | `feedback-core.mjs:137,344,392,592`；`autopilot.mjs:710,3101` | `npx vitest run tests/bmad-gh/autopilot-policy.test.mjs --testTimeout=15000`；`npx vitest run tests/bmad-gh/feedback-intake.test.mjs`；engine 外部反馈矩阵 | 通过；来源结合 `author_association`、collaborator 权限与配置表单结构，权限 `admin/maintain/write/triage` 被排除；单一可配置 `feedback:*` 状态族、多状态标签 fail-closed，标签不构成来源/授权依据；禁用时不占用标签命名空间，旧策略兼容。 |
| E07-REQ-03 | `autopilot.mjs:4604,2113,8865`；`feedback-guard.mjs:121`；`skills/bmad-gh-story-build/SKILL.md` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'does not re-isolate|counts existing marker|body-limit skips|commands, ticket sync|open PR CI|closed unaccepted|direct consume|Story Build direct claim' --testTimeout=15000`；`npx vitest run tests/bmad-gh/feedback-intake.test.mjs` | 通过；人工加类型标签、移除 `feedback:new` 但保留可信 marker、遗留本地工单、open PR、CLOSED 反馈、直接 consume 与 Story Build 均被隔离；可信 `accepted: true` marker 不再隔离；真实临时工单树中预置关联工单仍被 Autopilot 排除，Story Build guard 阻断未接纳反馈；禁用/非反馈 issue 保持旧行为。 |
| E07-REQ-04 | `feedback-core.mjs:380,437,481`；`autopilot.mjs:4920-4960` | `npx vitest run tests/bmad-gh/feedback-intake.test.mjs`；`npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'never executes or forwards untrusted|untrusted external'` | 通过；控制字符清理、HTML 转义、已知 secret 与 Bearer/AWS/URL userinfo/query token 脱敏、截断和 JSON 信封；shell 元字符、prompt injection、URL 与 HTML 注释未被执行或进入报告/写评论；子进程 `gh`/`uv` 无禁用凭据且该路径无 Codex 调用。 |
| E07-REQ-05 | `feedback-core.mjs:592,714-771`；`autopilot.mjs:4710-4905,2113` | `npx vitest run tests/bmad-gh/feedback-intake.test.mjs`；engine 限额/fail-closed/observe/dry-run/comment/blank metadata/list rate-limit 用例 | 通过；正文、评论、单轮写入预算与作者未接纳数量超限均有结构化 skip；GitHub/author/permission/comments 查询失败及空白响应 fail-closed；`observe`/dry-run 零写入；阻塞报告不修改 issue。 |
| OKR-7 | Story 7.1 仅实现 E07-REQ-01..05；未实现 7.2/7.3 语义分析或 Epic 8 | `uv run _bmad/method/scripts/tickets.py --project-root . trace`；`npx vitest run --testTimeout=15000` | 通过；trace `clean=true`、OKR-7 归属 Epic 7；13 个测试文件 687/687 通过；全量测试未调用外部模型或接纳路径。 |
| INV-5 / INV-7 / INV-8 | `feedback-core.mjs`、`autopilot.mjs`、`.github/scripts/*`、策略/模板/安装副本 | `npm run check`；`npx vitest run --testTimeout=15000`；`cmp` 三项副本；`node .github/scripts/bmad-gh-autopilot.mjs --check` | 通过；最小暴露、密钥隔离、共享 GitHub/反馈模块、策略/工作流/脚本副本一致；未接纳外部内容始终按不可信数据处理。 |

RED baselines observed before production edits and review fixes: feedback-core suite failed 10/10 on missing module/assets; policy suite failed on unknown `external_feedback`; engine external suite failed 7/7; skills external contract failed 4/4. Review fixes each had failing behavior tests first (accepted marker, marker labels, per-run/author, write isolation, guard, and gap-sweep paths).

Executed verification commands:

```text
npm run check -> exit 0; 31 files checked; no fixes applied
npx vitest run --testTimeout=15000 -> exit 0; 13 files, 687/687 passed; 606.02s
npm test (default 5s, pre-review run) -> 13 files, 669/670 passed; one existing test hit TestTimeoutError under load; user-authorized fallback full run above passed fresh after final fixes
uv run _bmad/method/scripts/tickets.py --project-root . status -> exit 0; 19 tickets, 7.1 status in-progress, no problems
uv run _bmad/method/scripts/tickets.py --project-root . trace -> exit 0; clean=true, OKR-7 covered
uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; ok=true, errors=[], warnings=[]
node .github/scripts/bmad-gh-autopilot.mjs --check -> exit 0; ok=true, mode=auto, policy_hash=8ea89b6780326022bca11158a3c925c752c89b379aa43aa087eb92abb2c5c3f8
python3 PyYAML parse of 4 Issue Forms -> exit 0; 4 valid
cmp .github/scripts/bmad-gh-autopilot.mjs vs skill source -> identical
cmp .github/scripts/feedback-core.mjs vs skill source -> identical
cmp .github/workflows/bmad-gh-autopilot.yml vs template -> identical
policy template/repository non-comment parity excluding mode/auto_merge -> identical
git diff --check -> exit 0
```

## Review

- **Executed level:** `high` / `thorough`（四路独立评审 + 安全风险专项 + 一次 fresh gap sweep）。
- **Reviewer target/model/fallback:** `collaboration.spawn_agent(fork_turns="none")` 未投递任务正文（仅返回仓库加载/请求任务响应），按仓库既有 fallback 使用四个独立只读 `codex exec --ephemeral --no-read-memories --no-subagents --sandbox read-only --web-search disabled -C /tmp` 会话，继承当前会话默认模型，未配置独立 `review_model`；随后执行风险专项与唯一一次最终 gap sweep。所有评审均为只读，未修改工作树。
- **Cold control-flow (`cold-control`):** Checked 策略/核心/引擎/副本/表单与解析器控制流。CONFIRMED 并对应用 RED 测试修复：Issue Forms 非 markdown 字段缺少唯一 `id`；`accepted: true` marker 被过滤导致重隔离；`max_per_run` 被无写入候选耗尽并误隔离内部表单；未闭合代码围栏隐藏表单结构；先 marker 后 label 导致 label 失败留下不可修复部分状态。REFUTED：blank issue 不是配置 Issue Form 来源，按 E07-REQ-03 保持非外部反馈旧行为。
- **Cold cross-file (`cold-cross-file`):** Checked 生产/测试 diff、安装副本、策略、Issue Forms 与调用方。CONFIRMED 并修复：accepted marker 再隔离；作者配额使用旧 marker 登录名；状态标签长度 80 超过 GitHub 50 字符上限；Markdown 摘要硬编码 `feedback:new`。REFUTED：无。
- **Informed tests (`informed-tests`):** Checked spec/工单/AGENTS/验证日志/测试真实性。CONFIRMED 并补测/修复：评论限额 CLI 零写、单轮/单作者零写断言、可信 marker 正文/评论限额、单轮耗尽后内部表单误隔离、评论查询失败与列表限流断言、恶意内容测试的 `GH_TOKEN`/stderr/Codex 哨兵、真实临时工单树预置关联工单与 Story Build guard。部分 REFUTED：已存在的无操作可信 marker 不消耗新增写预算，但正文/评论限额仍生效。
- **Informed contract/standards (`informed-contract`):** Checked spec、工单、规则、文档、策略、模板与技能清单。CONFIRMED 并修复：禁用 `external_feedback` 时仍占用 `feedback:*` 标签命名空间；文档把安装副本校验过度声明为运行期 fail-closed；摘要自定义标签显示错误。REFUTED：默认 `npm test` 的 5s 超时是负载环境问题，已按用户授权以最终全量 fallback 验证。
- **Risk specialist (`risk-specialist`):** Checked 权限/来源、不可信内容、凭据、限额、写路径、marker 与安装副本。CONFIRMED 并修复：未接纳反馈仍可被命令/工单同步/租约/PR 生命周期/镜像写路径修改；accepted marker；Story Build 直连缺少隔离守卫；空白 association/permission/comments；已知密钥与环境值脱敏；marker/label 部分失败；单作者超限消耗单轮预算。PLAUSIBLE 空白响应风险由 fail-closed 校验关闭。
- **Fresh gap sweep (`gap-sweep`):** 唯一一次独立最终 diff 扫描。CONFIRMED 并修复：直接 `consume` 缺少未接纳反馈门禁；Open PR CI 失败/自动合并未检查隔离；CLOSED 未接纳反馈未进入隔离集合而被标签清理/生命周期修改；Story Build guard 对显式 `--policy` 缺失 fail-open。PLAUSIBLE：真实私有/GHES collaborator permission 404 语义未执行（公网实测非协作者返回 `read`；403/404 保持 fail-closed）；Story Build guard 对未安装 Autopilot 的选择性分发风险已通过动态加载与无策略放行关闭。未重复执行第二次 sweep。
- **Rejected claims / reasons:** (1) blank issue 必须被识别为外部反馈——拒绝，配置 Issue Form 是 7.1 的来源特征，非表单 issue 按 E07-REQ-03 保持旧行为；(2) 已存在无操作 marker 必须消耗 `max_per_run`——拒绝，写作预算只约束新增状态/marker 写入，正文/评论限额仍检查；(3) 默认 `npm test` 5s 超时应改代码门禁——拒绝，按用户明确授权使用最终全量 fallback。
- **Coverage gaps / unverified risks:** 未执行真实 GitHub Actions consume/workflow 运行与真实私有/GHES collaborator permission 404 场景；未执行真实模型语义分析、7.2/7.3 模型或 Epic 8 接纳路径（本 story 明确不做）；未合并 PR、未创建 tag/release、未修改版本号。公网 GitHub 只读检查 `octocat` collaborator permission 返回 `read`，正常外部作者路径可用；权限查询 403/404 保持 fail-closed。

## Rulings

- Ruling — scope: 本 story 只实现 E07-REQ-01..05 的非语义入口、来源、状态族、限额、不可信边界与隔离；不引入 7.2/7.3 模型语义分析、模型密钥配置、`/bmad accept-feedback` 或 Epic 8 工单落地。
- Ruling — source and labels: 来源需结合可信 `author_association`、collaborator 权限与配置表单结构；`feedback:*` 是单一可配置生命周期族且每 issue 至多一个，永不作为授权依据；可信 `accepted: true` marker 视为已被未接纳隔离解除，但不实现接纳写入者。
- Ruling — fail-closed and limits: `max_per_run` 是每轮外部反馈状态/marker 写入预算，正文/评论/作者限额及来源/GitHub 查询失败不消耗写预算且 fail-closed；`observe`/dry-run 零写入；空白元数据响应、查询失败和显式缺失 policy 均阻塞。
- Ruling — write path and Story Build: 未接纳反馈在 commands、ticket sync、标签修复、租约、PR CI/合并、mirror、直接 consume 与 Story Build claim 前统一隔离；label 先写、marker 失败可幂等重试。
- Ruling — distribution and forms: Issue Forms 资产留在 `skills/bmad-gh-feedback-intake/assets/issue-templates/`，由维护者在启用时复制到 `.github/ISSUE_TEMPLATE/`；当前 `[external_feedback]` 默认关闭，因此不安装 live templates。安装副本由安装流程与仓库测试逐字节校验，运行时使用已安装副本；策略模板与仓库策略保持相同非注释结构，仅允许 `mode`、`auto_merge` 与注释差异。

## Delivery Notes

- 分支：`story/7.1-feedback-intake-boundary`；基线：`793926a266be4ac60e7b06773f69a51fe082ad2e`。
- 标签归一：先核对 #43/#44 为 `epic,risk:high`，#45-#51 映射与本地一致；仅对 #45-#51 加 `story`、移除 `autopilot:paused`，保留 `hitl`、`risk:high`、`backlog`；未删除/关闭 issue，未改 #43/#44。Story Build 正常领取 #45 并保持 `story,hitl,risk:high,in-progress`、assignee `wqwz111`。
- 本地提交：本任务完成提交（最终哈希见交付回复）；提交后按 Story Build 流程推送本分支并创建关联 #45 的简体中文 PR（含 `Closes #45`）；PR 合并前保持 review，不合并 PR、不创建 tag/release、不修改版本号。
- 未验证风险：真实 GitHub Actions consume/workflow、私有/GHES collaborator permission 404、真实模型/Codex 运行不在本 story 验证范围；已用 fake `gh`/`uv`、真实临时工单树与真实公开 GitHub 只读 API 检查覆盖可用边界。
