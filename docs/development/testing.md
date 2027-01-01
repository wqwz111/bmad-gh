# 测试与验证指南

本指南列出本仓库的自动化测试、BMAD v7 validators、宿主 smoke、Story Sync 与 BMAD Autopilot 本地验证方式。所有命令均从仓库根目录执行。

## 基础检查

```bash
npm ci
npm run check
npm test
```

- `npm run check` 运行 Biome 检查根目录 `host-adapter-contract.mjs`、`.opencode/**/*.js`、`scripts/**/*.mjs`、`skills/**/*.mjs` 与 `tests/**/*.mjs`。
- `npm test` 运行 Vitest 全部测试文件；测试不访问真实 GitHub，也不写入工单树。
- `npm run test:opencode-v2` 在隔离 `HOME`/XDG/npm 缓存中驱动真实 OpenCode v2 宿主门禁；缺少宿主或主版本不是 2 时以 `blocked` 非零退出。
- `npm ci` 按 `package-lock.json` 安装锁定依赖，适用于本地干净复现和 CI。
- 发布前在干净的发布提交上运行 `npm run release:check`（可追加 `-- --version <version>`）或 `node scripts/release-check.mjs --version <version>`；未指定版本时取 `package.json` 版本。四项必跑命令的单项超时默认 `300000ms`，可用 `--timeout-ms <ms>` 或 `RELEASE_CHECK_TIMEOUT_MS` 覆盖（CLI 优先，非法值非零退出）；低算力环境可运行 `npm run release:check -- --version 0.2.0 --timeout-ms 900000`。检查器只读汇总版本、工作树、尚不存在的目标 tag 与四项必跑命令并输出单个 JSON，任一阻断非零退出，不修改版本、提交、push、创建 tag 或 GitHub Release。
- 推送 `v*` tag 后，`.github/workflows/release.yml` 在 CI 中运行 `node scripts/release-check.mjs --verify-tag "$RELEASE_TAG" --timeout-ms 900000`：从已存在的 tag 推导版本，验证 tag 解析到当前 `HEAD`、五处版本声明一致、工作树干净及四项必跑命令通过，并复核远端 tag ref 在运行期间未移动，成功后才自动创建带生成 release notes 的 GitHub Release；该路径不发布到 npm，不依赖额外 secret。

## 测试文件与覆盖范围

| 文件 | 覆盖范围 |
|---|---|
| `tests/packaging.test.mjs` | Codex 清单与 marketplace、OpenCode v2 插件与包入口、YAML frontmatter 解析、npm 打包文件集合、共享场景与 Autopilot 自主执行参考分发、场景规则模板 TOML 解析、固定 TEA 规则/场景文档契约、版本一致性、宿主边界、禁用标记、上游引用隔离与中文文档约束。 |
| `tests/bmad-gh/skills.test.mjs` | skill 目录与 `bmod.toml`、布局与去重、共享 reference 与 SKILL 指针、两套仓库边界与限定关闭引用契约、固定 TEA 在 Story Build/Open PR/Review/Autopilot 中的命令与产物契约、自主执行/人工闸门语义、模块记录和路由、workflow action 固定 SHA、Release workflow 的 `v*` tag 触发/`contents: write`/无 npm publish 与额外 secret/复用 release-check 后创建自动 notes、Autopilot 固定安装 `bmad-tea@bmad` 4.10.3、`pull_request.opened`/显式 `workflow_run`/无 `check_suite`/触发器真值表、plan job 仓库级 concurrency 与 consume 按 issue concurrency、`ci.yml` push/pull_request 的 `branches: ['**']` 斜杠分支过滤、可选 `TICKET_SYNC_DEPLOY_KEY` 的 SSH/HTTPS 认证选择、Story Sync 同仓 completed 守卫/手动/定时/dispatch 入口与按步骤 token 隔离、最小事件桥模板的权限/payload/fake `gh api` 行为、模板逐字节一致与密钥隔离、Autopilot consume 依赖安装与 preflight 恢复步骤顺序、npm/pnpm/Yarn/Corepack 路径、无锁文件跳过与失败路径、Story Sync 已安装文件字节一致、权限与 completed 守卫、setup-uv pin 一致、版本一致性。 |
| `tests/bmad-gh/sync-github-status.test.mjs` | `sync-github-status.mjs` 的 store 配置解析、状态映射、标签清理、分支匹配、同步计划、旧 issue map 接管、workflow event plan 与 CLI 模式；CLI 测试通过隔离 PATH 上的 fake `uv`/`gh` 驱动真实 `.github/scripts/bmad-story-sync.mjs`，覆盖 issueRepo 状态读取与 codeRepo PR 合并证明、跨仓/GHE 关闭引用、默认分支/同仓 head/错误仓库/手工关闭拒绝、remote 与 `--event-repo` 失配零写入、`--workflow-plan` 同仓/跨仓/定时/事件校验、`--dispatch` 严格四字段 payload 与真实 issue 复核、issue/code token 分流与外部 issue 不使用 `GITHUB_TOKEN`、哨兵不泄漏、跨容器写回失败回滚、标签清理失败回滚、幂等重跑、dry-run 与写回计划等价及 JSON 报告契约，不访问网络。 |
| `tests/bmad-gh/github-ops.test.mjs` | 共享 `github-core.mjs` 的仓库边界、workspace 配置覆盖、remote/URL 解析、关闭引用、合并证明、五态 CI 分类、失败摘要截断/转义、BOM frontmatter 与安全链接；5 个原子 CLI 的 JSON、dry-run 与写回计划一致、跨仓 issueRepo/codeRepo 路由、`--repo` 断言、GHE、严格 PR head/URL/head 仓库校验、真实 missing-PR 文案、GraphQL CheckRun 摘要补全、`no-checks` 非绿灯、短等待超时、手动 `story-pr-check` 入口与 `issue_ref` 源仓库前缀。 |
| `tests/bmad-gh/intake-domain.test.mjs` | issue-first 领域模型与不变量：仓库限定 Issue 身份规范化与 URL 解析、live Issue 校验与标签类型冲突、接纳来源/时间/哈希元数据、`Ticket => live GitHub Issue` 失败码、重复 `tracker_id`、scratch/planning 草稿与正式工单边界、入口盘点、源与安装副本逐字节一致，以及 `tickets.py next --synced` 在 GitHub store 下隐藏身份缺口并报告 `missing_issues`。 |
| `tests/bmad-gh/sync-issue-content.test.mjs` | C1 内容同步的计划状态机与 CLI：使用 `tickets.py body`、记录哈希基线、dry-run/check、外部 issue repo、跨仓 `remote_missing`/`remote_repo_mismatch`、GHE 主机、远端编辑/双改/缺失基线冲突和源码边界；不修改状态标签或正文格式。 |
| `tests/bmad-gh/story-handoff.test.mjs` | C2 Story Build 显式 `ownership`/`stop_after`、默认行为不变、结构化已执行/未执行副作用、真实临时 Git branch/head 校验，以及不创建持久 marker 文件。 |
| `tests/bmad-gh/feedback-intake.test.mjs` | 四类 Issue Forms 资产、`[external_feedback]` 单一状态族与默认关闭、作者关联/collaborator 权限/表单结构来源矩阵、可信 feedback marker 与防伪、不可信内容清洗/脱敏/截断信封、正文字符数/评论数/单轮/单作者限额、元数据与查询失败 fail-closed，以及 `shouldIntake`/`selectConsumable` 隔离与真实临时工单树无 Story Build 候选。 |
| `tests/bmad-gh/feedback-cross-repo.test.mjs` | 跨仓外部反馈端到端：规范 `source_repo`/`source_ref`/`remote` 信封/来源哈希/提案/marker、旧数字 `source_issue` marker 的 remote 匹配兼容、隔离分析拒绝 issue/bridge/GHE/consume 凭据、fake `gh`/`uv` 驱动真实 CLI 的 `issueRepo`/`TICKET_ISSUE_TOKEN`/`GH_ENTERPRISE_TOKEN`/`GH_HOST` 路由、Actions 缺 issue token fail-closed、跨仓写回来源绑定与哨兵扫描，以及 workflow 跨仓 collect/writeback 契约。 |
| `tests/bmad-gh/feedback-proposal.test.mjs` | 模型唯一语义字段与 bug 结构、strict JSON/allowlist/安全控制字段阻断、模型重试/fail-closed/超时/脱敏、只读 issue 与临时工单树引用/去重/归属、中文 marker 与伪造/篡改检测、可信来源哈希过滤与上下文一致性、同键 no-op、来源/策略变化后的 append-only 新提案、人工编辑保护、标签切换与回滚，以及 observe/dry-run 零写入。 |
| `tests/bmad-gh/autopilot-policy.test.mjs` | Autopilot TOML 解析、完整 schema 校验、缺失/非法字段、`intake.type_labels` 与 `intake.triage` 校验、`external_feedback` 标签重叠/作者/模板校验、`story`/`spike`/`bug` 类型映射与 `epic` 容器策略、opt-in 分诊规则与作者关联白名单、`implement_timeout_minutes`/`review_timeout_minutes` 独立预算与旧 `execution_timeout_minutes` 回退的正整数、严格小于租约 TTL 校验、本仓与模板 180/90/60 预算与代码默认 60/45/45、`24:00` 全天窗口、`dates` 日期窗口、跨年、跨午夜、DST、多时区、窗口外 `pause|fallback|run`、DeepSeek 峰谷/节假日规则、本仓 `auto`/`auto_merge = true` 与模板 `observe`/`auto_merge = false` 和 Codex CLI/profile 构造。 |
| `tests/bmad-gh/autopilot-engine.test.mjs` | 队列优先级、blocked/after、hitl、assignee、`story`/`spike`/`bug` 类型映射、`epic` 容器跳过、授权 opt-in 缺标签分诊与幂等、无规则/未授权/类型冲突 fail-closed、外部反馈只写 `feedback:new` 与可信 marker、人工类型标签/移除状态标签后的未接纳隔离、observe/dry-run 零写、限额/元数据失败 fail-closed、恶意内容子进程/报告哨兵、`observe`/`assist`/`auto` 差异、无 scope 标签消费、并发/真实每日尝试上限（排除 `pr-*` 合成失败 marker）、租约 TTL、重试退避、`max_attempts`、自然中文评论与 marker 解析、PR #9 形状及部分/类型推断历史 failed marker 的 `previous_failure` 恢复/转义/截断、worktree 依赖对账与 workspace 重映射、Yarn PnP fail-closed、dependency preflight lease 恢复与 `.gitignore` 边界、固定 TEA 预检（`modules.tea.test_artifacts`/四个必需 skill 缺失、implement 缺测试设计、test-review `Request Changes`、trace `CONCERNS`/`FAIL`/无人值守 `WAIVED`/缺 matrix 时 fail-closed）、TEA 证据进入 PR 正文、meta 静默去重、marker 防伪/字符串 comment ID、命令授权、全部 issue/PR 生命周期、PR opened pending、CI `workflow_run`/schedule 自动合并、合并后显式关闭 issue 与同运行 done 回写、已合并 PR 幂等恢复、重开/活动租约/非默认分支/dropped/重复 ref 边界、策略 hash 变化后的所有权/分支匹配、auto_merge ownership/head pin、路径重命名 guardrails、workspace/schedule tick、独立阶段预算与租约剩余时间上限、直接 consume 创建租约后的阶段上限、阶段超时消息/报告耗时字段、成功 marker 与 `succeeded_at` 真实完成时间、失败现场保存到独立恢复分支并由下一 attempt 继续、禁用路径/已知密钥排除、恢复改动数超限、metadata 缺字段、可信 PR 分支恢复冲突、策略收紧后恢复 guardrail 重验与恢复推送失败 fail-closed、implement 跳过重复完整评审而 review 保留独立多代理评审、fake Codex 超时进程组终止与 fake `gh`/`uv`/`codex` 端到端。 |
| `tests/bmad-gh/opencode-v2-host.test.mjs` | OpenCode v2 隔离宿主门禁：从 npm pack 产物构造临时 Git 仓库并只接受 `git+file://` 安装、真实 `/openapi.json` 与 `/api/session`→`/api/plugin`→`/api/skill` 契约、session 后物化轮询、内置 `/builtin/` 与 v2.6.7 `skill://<id>/SKILL.md` 技能过滤、全部 `skills/*/SKILL.md` 载荷校验、负向坏 skill 隔离、宿主缺失/v1/v3/server 阻断、插件逐条解析/注册失败隔离，以及 workflow/package/Biome 静态契约。fake fixture 只验证门禁分支，不进入发布包，也不作为真实宿主证据。 |
| `tests/bmad-gh/host-adapter.test.mjs` | `host-adapter-contract.mjs` 的统一发现、frontmatter 解析、注册转换与失败隔离，以及参考适配器在隔离 npm 包中注册全部 skill、不复制/修改文件、坏 skill 与宿主拒绝条目隔离、打包边界与生产清单不变。 |
| `tests/bmad-gh/host-compat-gate.test.mjs` | `scripts/host-compat-gate.mjs` 的两宿主结果合并、通过/失败/阻断状态与退出码、报告 schema、错误聚合与 CLI 参数解析。 |
| `tests/bmad-gh/tea-gate-validator.test.mjs` | 手工 Story Build/Open PR/Review 使用的确定性 TEA gate CLI：`targetId`/`story_key`/`runKey` 契约、worktree 规范化边界与 symlink 逃逸、TEA 4.10.3 版本、两处 Recommendation 一致、`source_sha` 与 HEAD、未提交代码检测、结构化人工 waiver 字段与显式 `--allow-manual-waiver` 门禁。 |
| `tests/bmad-gh/release-check.test.mjs` | 只读 `scripts/release-check.mjs` 的临时 Git 仓库真实 CLI 契约：一致/不一致版本、五处声明与 `package-lock.json` 两处字段、默认模式的脏工作树/已存在 tag/四项必跑命令失败聚合、`--verify-tag` 对轻量/附注 tag、tag/package 版本不一致、错误目标提交、缺失 tag 与非提交对象的校验、默认与覆盖超时（CLI/环境变量/非法值）、JSON 参数错误、发布清单与授权边界，以及 fake `npm`/`uv`/`gh` 和 HEAD/refs/tags/工作树快照。 |

运行单个文件：

```bash
npx vitest run tests/packaging.test.mjs
npx vitest run tests/bmad-gh/skills.test.mjs
npx vitest run tests/bmad-gh/sync-github-status.test.mjs
npx vitest run tests/bmad-gh/github-ops.test.mjs
npx vitest run tests/bmad-gh/intake-domain.test.mjs
npx vitest run tests/bmad-gh/sync-issue-content.test.mjs
npx vitest run tests/bmad-gh/story-handoff.test.mjs
npx vitest run tests/bmad-gh/feedback-intake.test.mjs
npx vitest run tests/bmad-gh/feedback-proposal.test.mjs
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs
npx vitest run tests/bmad-gh/autopilot-engine.test.mjs
npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs
npx vitest run tests/bmad-gh/host-adapter.test.mjs
npx vitest run tests/bmad-gh/host-compat-gate.test.mjs
npx vitest run tests/bmad-gh/tea-gate-validator.test.mjs
npx vitest run tests/bmad-gh/release-check.test.mjs
```

### 固定 TEA 门禁验证

- `tests/bmad-gh/autopilot-engine.test.mjs` 为每个 fixture 创建隔离的 `CODEX_HOME` 和模拟 TEA skill（含 `bmod-tea/bmod.toml` 版本 4.10.3 与 `knowledge/tea-index.csv`），不读取本机 `~/.codex` 私有插件缓存，因此无本地 TEA 插件的 CI runner 也能执行 `npm test`。
- 行为测试覆盖：未配置 `[modules.tea].test_artifacts`、目录通过 symlink 逃逸 worktree、runner 缺必需 TEA skill 或版本不是 4.10.3、plugin-cache-only 安装、临时 `CODEX_HOME` 中缺少/成功复制 TEA skill、implement 仅产出 progress 检查点或未产出官方最终测试设计、review 删除测试设计或未重跑 implement 预写证据、两处 `Recommendation` 不一致、trace `gate_status` 为 `CONCERNS`/`FAIL`/无人值守 `WAIVED`、summary 缺 `gate_status` 或 `collection_status=PARTIAL`、目标不是当前 story、`source_sha` 与 HEAD 不一致、缺少 traceability matrix 或 TEA 产物含已知密钥时均以 `tea_unavailable`/`tea_gate_failed` fail-closed，不调用后续阶段、不推送分支、不创建 PR。
- `tea_unavailable` 验证 `will_retry=false` 且立即添加 `autopilot:failed`；`tea_gate_failed` 按现有退避策略重试，达到 `max_attempts` 后转人工。
- 正常路径验证 implement prompt 固定要求 `bmad-tea-test-design` 与 `bmad-tea-automate` red/expand 或等价 TDD RED→GREEN，review prompt 在 `bmad-code-review` 后固定要求 `headless: true`、明确 `review_files` 的 `bmad-tea-test-review` 与 `bmad-tea-trace`，并验证 PR 正文包含简洁中文 `## TEA Gate`、test-review Recommendation 与 trace `gate-decision-*.json` 证据。
- 真实 consume 仍需项目配置 `[modules.tea].test_artifacts`、运行环境安装 `bmad-tea@bmad` 4.10.3；Autopilot workflow 模板固定安装 TEA marketplace commit，但不会替消费仓库伪造配置或自动接受 waiver。
- 手工 Story Build/Story Review/Story Open PR 在交付前统一调用 `skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs`；该 CLI 按同一契约校验 worktree 边界、TEA 4.10.3、story ID/run key、两处 Recommendation、trace `PASS`/`COLLECTED`/`source_sha`、未提交代码与结构化人工 waiver，避免仅凭 plan 文本自声明通过。

## BMAD v7 validators

CI 固定检出 BMAD v7.2.1，再运行两个确定性校验器。本地复现可使用：

```bash
BMAD_METHOD=/tmp/bmad-method
git clone --depth 1 --branch v7.2.1 https://github.com/bmad-code-org/BMAD-METHOD.git "$BMAD_METHOD"
uv run "$BMAD_METHOD/skills/core-tools/bmad/scripts/validate_manifests.py" --project-root .
for skill in skills/*/; do
  uv run "$BMAD_METHOD/tools/validate_skills.py" --strict "$skill"
done
```

`validate_manifests.py` 校验模块记录、成员列表、帮助路由和 required/recommended skill；`validate_skills.py --strict` 逐目录校验 frontmatter、命名、引用路径、脚本与模板表达式。升级 BMAD v7 pin 时，同步更新 `.github/workflows/ci.yml`、本指南、[README](../../README.md)、[快速开始与安装](../guides/getting-started.md)与 `skills/bmod-bmad-gh/bmod.toml`。

### BMAD 配置校验

项目级配置和跨 skill 规则还应通过：

```bash
uv run _bmad/scripts/resolve_config.py --project-root . --check
for skill in "$HOME"/.codex/plugins/cache/bmad/*/*/skills/*; do
  [ -f "$skill/customize.toml" ] || continue
  uv run _bmad/scripts/resolve_customization.py --skill "$skill" --project-root . --check
done
```

`resolve_customization.py --check` 需对所有已安装且带 `customize.toml` 的 BMAD skill 分别运行；本仓库的 `_bmad/custom/rules.toml` 只匹配实际暴露 `persistent_facts` 的 10 个 agent 与 22 个 workflow surface，因此全部检查应得到零 error、零 warning。如需确认规则实际生效，可对支持该键的 skill 追加 `--key agent.persistent_facts` 或 `--key workflow.persistent_facts`，应得到五条团队持久事实（简体中文产物规则、配置与文档小改、单次小改默认 `review=medium`、共享场景规范 `skills/bmad-gh-story-context/references/bmad-scenarios.md` 与 Autopilot 自主执行参考 `skills/bmad-gh-autopilot/references/autonomy-model.md`）。

## 隔离 `CODEX_HOME` 的 Codex 插件 smoke

该检查不修改本机真实 `~/.codex`，用于确认本地 marketplace、插件安装与列表输出：

```bash
SMOKE_HOME=$(mktemp -d)
CODEX_HOME="$SMOKE_HOME" codex plugin marketplace add "$PWD" --json
CODEX_HOME="$SMOKE_HOME" codex plugin add bmad-gh@bmad-gh --json
CODEX_HOME="$SMOKE_HOME" codex plugin list --marketplace bmad-gh --json
```

预期输出包含 `bmad-gh@bmad-gh`、与 `package.json` 一致的版本、`installed: true` 和 `enabled: true`。完成 smoke 后可删除临时目录。

## 宿主适配契约与兼容门禁

`host-adapter-contract.mjs` 是宿主无关的技能适配契约：`discoverSkillIds`、`parseSkill`、`loadSkills`、`toSkillRegistration` 与 `registerSkills` 统一技能发现、frontmatter 解析、注册载荷转换和单条失败隔离。OpenCode v2 插件与测试专用参考适配器 `tests/fixtures/reference-host-adapter.mjs` 都只调用该契约，不复制 `SKILL.md` 内容；参考骨架不进入 `package.json` 的 `files` 或 npm 发布包。

```bash
npm run test:host-adapter
npm run test:host-compat
node scripts/host-adapter-contract.mjs --report /tmp/host-adapter-report.json
node scripts/host-compat-gate.mjs --opencode /path/to/opencode --report /tmp/host-compat-report.json
```

- `npm run test:host-adapter` 在隔离 `HOME`/缓存中执行 `npm pack` 并解包真实打包产物，注入测试专用参考骨架后加载打包 `skills/`；报告校验 `E01-REQ-04`（统一发现、解析、注册、无文件复制、坏 skill 与宿主拒绝隔离）和 `E01-REQ-05`（参考骨架未被打包，Codex/OpenCode 生产清单与入口保持不变），JSON 输出到 stdout 与 `--report`，退出码 `0`（passed）/`1`（failed）。
- `npm run test:host-compat`（`scripts/host-compat-gate.mjs`）在同一份报告中运行参考适配器契约与现有 OpenCode v2 宿主回归，输出 `hosts.reference-adapter`、`hosts.opencode-v2` 与 `E01-REQ-04`/`E01-REQ-05`/`E01-REQ-06` 状态，并在设置 `GITHUB_STEP_SUMMARY` 时把两组结果写入同一份中文摘要；任一失败或阻断均以非零退出，退出码 `0`（passed）/`1`（failed）/`2`（blocked）。
- `.github/workflows/opencode-v2-regression.yml` 安装真实 OpenCode v2 后执行统一 `host-compat-gate.mjs`，以 `if: always()` 上传 `host-compat-report.json`；不再分别上传只有单一宿主的结果。`scripts/host-adapter-contract.mjs` 不使用 fake-host 结果替代真实宿主证据。

## OpenCode v2 隔离宿主回归门禁

`scripts/opencode-v2-regression.mjs` 在隔离的临时 `HOME`、XDG 配置/数据/缓存与 npm 缓存中驱动真实 OpenCode v2 宿主。门禁先执行 `opencode --version`，只有主版本严格为 `2` 才继续；可执行文件缺失、版本输出无法解析或主版本为 `1`/`3` 时以 `blocked` 结束（退出码 `2`）。

门禁按以下真实契约验证，不使用不存在的 `skill list --json` 或 `debug skills --json` 子命令：

1. 在排除 `.git` 与 `node_modules` 的临时源快照中执行 `npm pack` 并解包，避免包生命周期脚本修改真实检出或读取检出凭证；动态比较源 `skills/*/SKILL.md` 与打包产物 id 集合（当前 14 个：13 个成员 skill 与 `bmod-bmad-gh` 模块记录），以源 `SKILL.md` 作为 description 与正文预期值。
2. 在解包目录初始化临时 Git 仓库并提交，再执行 `opencode plugin add git+file://<temp-repo>`；门禁不得回退到 `file:`、本地路径或 `bmad-gh@file:`。
3. 启动 `opencode serve --hostname 127.0.0.1 --port 0 --print-logs`，从输出读取 URL 与访问密码，读取 `/openapi.json` 确认 `skill.list`、`plugin.list` 与 `session.create` 操作。
4. 调用 `POST /api/session`；技能与插件要到 session 创建后才会物化，因此先只轮询 `/api/plugin`，等 `bmad-gh` 包插件的 id 为 `bmad-gh`、`source` 指向 `git+file://`、`version` 等于提交 SHA 且 `state.status == "active"` 后，再读取 `/api/skill` 并刷新 `/api/plugin` 确认插件仍为 `active`。不能在 session 之前调用 `/api/skill` 或 `opencode api --standalone get /api/skill` 并把空数组当作宿主结论。
5. 校验 `/api/skill` 中全部打包 skill 的 id 集合、非空且与源一致的 description、位于隔离宿主根目录内且绝对可读的 `SKILL.md` 路径与去除 frontmatter 的正文。真实宿主还会返回宿主内置技能：v2.0.32 在 `/builtin/` 根下返回 `opencode`、`report`，v2.6.7 返回 `skill://opencode/SKILL.md`、`skill://report/SKILL.md`、`skill://browser/SKILL.md`。门禁仅豁免绝对 `/builtin/` 命名空间路径（包括 Windows 盘符路径）及与条目 id 一致、无额外路径或凭据/端口/查询/片段的规范 `skill://<id>/SKILL.md` URI；伪造或不匹配的 `skill://` 路径仍按 unexpected skill 失败。
6. 负向阶段在已解包的打包副本中注入缺少 description 的 `a-broken-opencode-smoke/SKILL.md`，避免再次执行包生命周期脚本，直接构造临时 Git 仓库并 `git+file://` 安装；确认坏条目未注册、其余健康 skill 全部注册，且真实 server stderr 包含 `[bmad-gh] skipped skill a-broken-opencode-smoke:` 与原因。

```bash
npm run test:opencode-v2
node scripts/opencode-v2-regression.mjs --opencode /path/to/opencode --report /tmp/opencode-v2-report.json
node scripts/opencode-v2-regression.mjs --help
```

- JSON 报告输出到 stdout 和 `--report`，并在设置 `GITHUB_STEP_SUMMARY` 时追加中文摘要；报告记录 `E01-REQ-01`、`E01-REQ-02`、`E01-REQ-03`、`E01-REQ-06` 的 `passed`/`failed`/`blocked`，退出码固定为 `0`（passed）、`1`（failed）、`2`（blocked）。
- `.github/workflows/opencode-v2-regression.yml` 在 push 与 pull_request 的 `**` 分支上运行，使用 `contents: read` 最小权限且 checkout 设置 `persist-credentials: false`；默认安装 `@opencode/cli@2.0.32`（可用仓库变量 `OPENCODE_V2_VERSION` 覆盖），执行统一 `host-compat-gate.mjs` 并以 `if: always()` 上传合并报告。安装步骤的 outcome 通过 `OPENCODE_INSTALL_OUTCOME` 传入，安装失败时不回落到预装二进制而直接生成 `blocked` 结果；门禁步骤不设置 `continue-on-error`，任一宿主非 `passed` 都会阻断合并，分支保护仍需把该 workflow 检查设为必需项。
- `tests/fixtures/fake-opencode.mjs` 拒绝 `file:`、本地路径与 `bmad-gh@file:`，只接受带已提交 HEAD 的 `git+file://` 仓库，并模拟真实 HTTP `/api/session`、`/api/plugin`、`/api/skill` 契约。该 fixture 只验证门禁的通过/失败/阻断分支，不进入发布包，也不作为真实宿主通过证据；workflow 不得引用 fake 环境或 fixture。

发布后可用远程源复核实际安装：

```bash
opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"
```

重启 OpenCode 后确认 `/api/plugin` 中插件为 `active`，`/api/skill` 包含全部 `skills/*/SKILL.md`（当前 14 个；其中 13 个成员 skill，`bmod-bmad-gh` 是模块记录，不单独调用）。

## Story Sync 本地 dry-run

在主检出、`main` 分支且 `gh auth status` 正常时，可用只读 dry-run 检查同步计划：

```bash
node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run
node .github/scripts/bmad-story-sync.mjs --dry-run
```

脚本从 `_bmad/custom/ticketing-store-config.toml` 读取 `github` store，向 stdout 输出 JSON 报告。dry-run 与写回复用同一 `planSync` 结果，成功报告顶层包含 `synced`、`needs_decision`、`missing_issues` 与 `changed_files`；dry-run 不写工单、不修改标签、不产生仓内文件变更，因此 `changed_files` 为空。

进入同步流程后的 `read_tickets`、`github`、`write_files` 或 `labels` 阶段失败时，脚本非零退出，stdout 仍输出单个 JSON 对象并在 stderr 输出人类可读错误：顶层包含 `status: "failed"`、`retryable`、`error.phase`、`error.message`、`error.rollback.{restored_files,removed_files,unrestored_files,errors}`，以及 `synced`、`needs_decision`、`missing_issues`、`changed_files` 四个计划字段；写过的工单文件会在回滚中恢复原字节与权限，pulled 文件会删除，回滚完整时 `retryable` 为 `true`，存在未恢复文件时为 `false`；回滚成功时 `changed_files` 为空，回滚失败时未恢复的路径会列入 `error.rollback.unrestored_files` 与顶层 `changed_files`。普通同步模式的参数错误、缺少 BMad v7 等预检失败保持 stderr-only；`--workflow-plan` 为工作流自动化在 stdout 输出单个 JSON 失败对象（`ok: false`、`status: "failed"`、`code` 与 `error.message`）并仍以非零退出。离线或不需要访问 GitHub 时，改用 `npm test` 中的 fake `uv`/`gh` 边界回归测试。不要通过创建测试 Issue 来验证 Story Sync CI。

## C1–C4 本地只读检查

不连接真实仓库时，优先运行 fake `gh`/`uv` 行为测试；连接测试仓库时按以下顺序只读预览：

```bash
node skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs --dry-run
node skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs --check
node skills/bmad-gh-github-ops/scripts/github-ops.mjs find-issue --issue <n>
node skills/bmad-gh-github-ops/scripts/github-ops.mjs pr-checks --pr <n> --expected-head <sha>
node skills/bmad-gh-story-build/scripts/story-handoff.mjs --ticket <ref> --ownership caller --stop-after claim --branch story/<ticket_key>
```

`sync-issue-content` 默认状态文件位于 `_bmad-output/.bmad-gh/issue-content-state.json`，只保存哈希；`--check` 发现待同步或冲突时非零退出。`github-ops` 的 `--repo` 只作断言，issue 动作只能使用 Sofia store repo，PR 动作只能使用当前 checkout repo。`pr-checks` 不把 `no-checks` 视为 `green`，`--wait-seconds` 最大为 60。完整 `stop_after=build`/完成态交付预检应在 `story/<ticket_key>` worktree 中运行。

## BMAD Autopilot 本地验证

Autopilot 的一仓一策固定为 `_bmad/custom/gh-autopilot.toml`。本仓库当前为 `mode = "auto"` 且 `auto_merge = true`；安装模板仍默认 `mode = "observe"` 且 `auto_merge = false`。真实 consume 前需配置 `DEEPSEEK_API_KEY`。合法性与固定时间的只读计划分别验证：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z
```

- `--check` 校验 schema、`implement_timeout_minutes`/`review_timeout_minutes`（及旧 `execution_timeout_minutes` 回退）与租约 TTL 的关系、IANA 时区、cron、`24:00` 全天窗口、真实 `YYYY-MM-DD` 日期、跨年/跨午夜/多窗口、profile 引用与路径 guardrails；失败时非零退出并输出字段路径。
- `plan --dry-run` 输出 `policy_hash`、当前时间/窗口判定、`queue`、`selected`、动作、同步、租约、生命周期、PR 与清理建议，不写 GitHub、不写工单、不调用 Codex。上面两个固定时间中，`2026-12-28T04:30:00Z` 是北京时间周一 `12:30`（空闲，允许选择），`2026-12-28T02:00:00Z` 是北京时间周一 `10:00`（高峰，`on_outside_window = "pause"` 下不选择）。
- `plan` JSON 的 `sync.changed_files` 包含现有镜像、新 intake 工单文件与 `tickets.toml` 路径，workflow 只提交这些路径；发送给 `tickets.py mirror` 的载荷只含 BMAD 接受的字段且不含内部 `container`；`schedule` 事件会按策略时区校验 `schedule.tick`。
- workflow 契约测试校验 `pull_request` 包含 `opened`/`synchronize`/`reopened`/`ready_for_review`/`closed`、显式 `workflow_run` 监听 `CI` 与 `OpenCode v2 Host Regression` 且不含 `BMAD Autopilot`、无 `check_suite`、触发器真值表拒绝 cancelled/自身/默认分支 push、plan job 级 per-repo concurrency 与 consume/外部反馈按 `matrix.issue` concurrency、既有 `issue_comment`/PR 过滤、action 完整 SHA pin、setup-uv pin 与安装副本逐字节一致（包括共享 `github-core.mjs`、`feedback-core.mjs`、`feedback-proposal.mjs`、`feedback-analysis.mjs` 与 `feedback-pipeline.mjs`）；`ci.yml` 的 push 与 pull_request 均使用 `branches: ['**']`，确保 `story/*` 等带 `/` 分支会触发主 CI `check`。
- 跨仓 Autopilot 回归用 fake `gh`/`uv`/`codex` 与真实临时 Git/工单树验证：`issueRepo` 读取/租约/评论/marker/关闭与 `codeRepo` worktree/分支/PR/CI/合并分离、plan/consume 报告记录 `issue_repo`/`code_repo`/`same_repo`、事件仓库/`remote`/token 身份失配零写入并输出 `skip_reason`、`repository_dispatch` 只接受 `{kind, event_repo, issue, action}` 并重新读取 live issue、跨仓高影响 `/bmad` 命令与自动合并的双仓权限矩阵（无法查询时不租约、不跑 Codex、不改 issue）、跨仓/fork PR 不进入重试/合并/完成路径，以及 `TICKET_ISSUE_TOKEN`/`TICKET_BRIDGE_TOKEN`/`AUTOPILOT_GITHUB_TOKEN`/`TICKET_SYNC_DEPLOY_KEY`/`GITHUB_TOKEN` sentinel 不会进入 Codex、`uv`、artifact、评论或报告；workflow 契约还校验 issue token 只进入 plan/consume 的 issue 作用域，新增最小 bridge 只有 `permissions: {}`、无 checkout、无 issue 写入且只持有 `TICKET_BRIDGE_TOKEN`，并在输入非法或 `gh api` 失败时零派发且对 stderr 脱敏。
- 外部反馈 workflow 契约测试校验 `plan` 不接收模型密钥且跨仓也可触发 `feedback_collect`；`feedback-collect` 只有 `contents: read`/`issues: read`，跨仓 issue 调用接收 `TICKET_ISSUE_TOKEN`（GHE 映射为 `GH_ENTERPRISE_TOKEN`/`GH_HOST`）且不接收模型密钥；`feedback-analyze` 权限为 `{}`、无 checkout、无 GitHub/Issue/Deploy/consume 密钥，只注入 `EXTERNAL_FEEDBACK_API_KEY`；`feedback-writeback` 只有 `contents: read`/`issues: write`，跨仓 issue 写回接收 `TICKET_ISSUE_TOKEN`，无 `contents: write` 且无模型密钥；action 继续固定完整 SHA。
- Deploy Key 契约测试严格提取 checkout 步骤，静态确认 `ssh-key: ${{ secrets.TICKET_SYNC_DEPLOY_KEY }}` 只出现在 plan/sync checkout；可执行 fake `git` 仅验证 post-checkout 选择步骤对 remote URL 的分流（`git@...`/`ssh://...` 选 SSH，`https://...` 选 `GITHUB_TOKEN`/HTTPS），并保持 consume 与 feedback-writeback checkout 的 `persist-credentials: false`。真实 `actions/checkout` 在 secret 空/非空时的 runner 行为、secret masking 与受保护 `main` 规则集 bypass 仍需远程 Actions 验证，本地不将其标记为已验证。安全断言确认 `TICKET_SYNC_DEPLOY_KEY` 不进入 consume、Codex、外部反馈模型环境或 artifact，`AUTOPILOT_GITHUB_TOKEN` 不进入 plan，consume 模型密钥只注入 consume，外部反馈密钥只注入隔离 analyze job。
- 类型映射与分诊回归用 fake `gh`/`uv` 驱动真实 `plan`：验证 `story`/`spike`/`bug` 标签别名、显式 `type_labels` 下多类型冲突跳过与旧策略兼容顺序、`epic` 永不建叶子、缺标签 issue 必须同时满足显式 opt-in、仓库所有者（owner）/成员（member）作者关联、唯一规则命中；验证无规则、未授权、类型冲突不默认补 `story`，`observe` 不改 issue/工单，`assist` 仍等待 `/bmad run`，`auto` 可消费，重复运行保持幂等且不覆盖人工标题、正文或类型标签。
- consume workflow 契约测试断言 `Install repository dependencies`（`id: dependencies`）位于工具安装之后、`Recover dependency installation failure` 与 `Consume selected issue` 之前且不接收 secrets；恢复步骤仅在依赖步骤失败时运行，只注入 `GH_TOKEN` 与跨仓 `TICKET_ISSUE_TOKEN`，调用 `--preflight-failure dependency_install_failed` 且不含 model secrets。可执行脚本测试在隔离 PATH 上用 fake `npm`/`pnpm`/`yarn`/`corepack` 与真实 Node 覆盖：无锁文件明确跳过、npm ci、pnpm 经 Corepack（含缺失 Corepack 时安装固定 `corepack@0.37.0` 及安装失败）、Yarn Classic、Yarn Berry 的 `packageManager`/`yarnPath` 路径、拒绝把 Yarn 1 当作 immutable Berry，以及安装失败返回非零并进入既有消费失败兜底。
- 依赖准备回归在真实临时 git worktree 中验证根检出 `node_modules` 仅在 worktree 的 `.gitignore` 覆盖 `node_modules/` 时对账到 worktree：workspace symlink 会重映射到 worktree 内包路径，复用 worktree 会补齐新链接并清理失效链接，fake Codex 可在其中实际运行 `npm test` 与 `npm run check`，且 `node_modules` 不进入改动集；未忽略时不暴露依赖。Yarn PnP 产物在无 `node_modules` 时 fail-closed；plan lease 在 preflight 依赖失败后经现有恢复路径释放，未调用 Codex。
- CI 事件测试用缺少 `issues` 字段的真实事件 JSON 驱动 `plan`，确认 CI 失败进入 `retry`、失败/超时检查名称/结论/安全链接进入 marker/report/自然中文评论、Markdown 注入文本以 inline code 渲染，跨仓库 PR 被跳过且不改 issue，CI 绿灯且满足条件时进入自动合并评估；`workflow_run` 绿灯/失败、schedule 与已合并 PR 恢复测试确认受信任 PR 合入默认分支后同一 plan 显式关闭关联 issue、移除状态标签、镜像 `done` 并记录 `closed_issues`/`completed_close`/`changed_files`，重复 plan、重开/活动租约、backlog/paused、非默认分支、dropped、不可信 PR、重复 ref、标题 closing keyword 与旧合并 PR（含重开后人工 completed 关闭）均保持幂等或 fail-closed。
- `mode = "observe"`、`auto_merge = false`（安装模板默认值）的正常 `plan` 不会修改 GitHub issue，也不会触发 consume；本仓库策略的 `mode = "auto"`、`auto_merge = true` 仍受时间窗、并发、每日真实尝试上限与 guardrails 约束，且自动合并仅在 CI 绿灯、同仓库/分支匹配/可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、路径 guardrails 均通过及合并前重新确认 head commit 未变化时执行（`--match-head-commit`）。
- 受控无人值守的自动执行前提、人工闸门、HITL 属性与 review/人工参与分工见 `skills/bmad-gh-autopilot/references/autonomy-model.md`。模板保持 `mode = "observe"`、`auto_merge = false`、`require_ci_green = true`，维护者显式配置后才进入受控无人值守交付。
- 本仓策略和模板按 2026-12-25 核实的 DeepSeek 规则覆盖工作日三个空闲窗口、周末全天及国务院办公厅 2026/2027 年放假日；后续年份需维护者按年度通知更新 `dates`。周末的调休上班日仍按 DeepSeek 规则全天空闲。
- 测试中的 fake `gh`/`uv`/`codex` 与真实临时 git 仓库驱动真实 CLI 入口，验证 Codex 参数、临时 `CODEX_HOME/config.toml`、模型密钥隔离、路径 guardrails、租约回收、重试退避与失败恢复，不需要真实模型调用。fake `gh` 可模拟真实 `author.login = "github-actions"`、`authorAssociation = "CONTRIBUTOR"` 的跨进程 plan/consume 评论结构，以及不同 token 对应的 viewer/comment/PR 身份；fake `codex` 可推进失败时间、模拟远端并发推送、启动子进程、忽略 `SIGTERM` 并向 stdout/stderr 输出测试文本；超时用例覆盖 SIGTERM 后 SIGKILL 升级、父进程收到 `SIGTERM` 时清理 detached 进程组、租约剩余时间上限、不稳定子进程不再写文件、report 为 `failed`/`will_retry` 且标签、租约和评论已恢复；fake `uv mirror` 按真实 `tickets.py` 键集合拒绝未知字段。
- 阶段预算与恢复回归使用真实临时 git 仓库、fake Codex/GitHub 与独立 token/密钥 sentinel：验证 implement 与 review 各自重新取得阶段预算、无预建租约的直接 consume 仍以新建租约 TTL 约束两阶段、租约剩余时间截断 review 时错误消息报告实际耗时/有效预算而非完整总预算、成功 marker/`succeeded_at` 使用真实完成时间、超时/退出后允许路径内的已提交与脏改动以增量快照保存到独立 `autopilot-recovery/` 分支且下一 attempt 实际读到并继续这些文件、后续普通失败 marker 保留恢复元数据、禁用路径与当前文件/历史 blob/路径/符号链接/提交消息中的已知密钥不进入恢复分支或 PR、恢复改动超过 `max_changed_files` 或恢复分支 head/base/文件数/status metadata 不匹配时 fail-closed、lease 丢失时不远端推送、恢复 push 使用 workflow token 并以 `--force-with-lease` 拒绝并发覆盖、恢复与可信 PR 分支冲突时不运行 Codex、策略收紧后按累积恢复树与当前 guardrails 拒绝恢复、恢复推送后租约丢失时跳过 issue 修改与 worktree 清理、marker 写入失败时保留脏 worktree、启动前清理余量耗尽报告正耗时、review 前提交 implement 检查点、SIGTERM 中断后保留恢复现场、恢复分支 push 失败时保留脏 worktree 并停止自动重试；同时断言 Codex 参数不禁用 subagent，implement prompt 明确跳过完整评审，review prompt 仍要求 `bmad-code-review` 的 `medium`（BMAD v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审。分支刷新回归使用真实临时 git 仓库与远端 `origin/main`：本地 main 过期时新分支仍从最新 `origin/main` 切出；复用分支无冲突时合并最新 base 后普通推送；冲突时 abort merge、重置到 `origin/main` 并以绑定旧远端 SHA 的 `--force-with-lease` 推送同一 PR 分支；并发远端更新会被 force-with-lease 拒绝并回滚干净本地分支；push 前会重验 PR 仍 open 且 base/head/信任未变化；远端无 PR、缺少 base/同仓库字段、人工或跨仓库 PR 均 fail-closed、不 force push 且释放租约；冲突重建后 guardrails 拒绝时不 force push；重试 prompt 的失败检查与错误摘要经过不可信数据转义/截断并在成功后不再携带旧历史；PR #9 形状的旧 marker（仅 `run_id`/`status`/`attempt`/`pr`/`revision`）加 `<details><pre>` 评论会恢复 `failure_type: ci_failed` 与清理后的 `error_summary` 并进入 implement/review prompt；`ci_timeout`、`pr_closed_unmerged`、`unknown` 与带 `failure_kind` 但缺 `error_summary` 的部分 marker 也有覆盖；仅 `<pre>` 内容被提取，不可信评论与缺失技术摘要保持空，无法恢复的 `failed_checks` 保持空数组。
- 安全回归覆盖：未授权评论、普通 contributor、`command_users = "any"` 与缺失作者伪造 marker 不生效、GitHub Actions 真实评论作者可识别、HTML 状态 marker 只解析前导块并允许 `-->`/花括号转义数据、历史或部分 marker 技术摘要只从可信前导评论的 `<details>/<pre>` 解码并清理/截断且不伪造检查详情、依赖安装失败由 preflight 恢复步骤释放 plan lease 且安装/恢复步骤不注入 model secrets、评论可见正文为自然中文且不裸露 `run_id`/`policy_hash`/`retry_after`、同一 `source_hash` 不重复评论且 marker 仍可解析、`AUTOPILOT_GITHUB_TOKEN` 只用于父进程 git fetch/push 与 PR 创建而 issue marker 保持 Actions/本地 `gh` 身份、`GH_TOKEN`/`GITHUB_TOKEN`/未选中模型密钥不会进入 Codex 子进程且不会出现在 report/评论、输出先脱敏再截断（覆盖无固定前缀的不透明密钥与 64 KiB 边界）、HTML/comment 注入被转义、Child stderr 中的 `execution timeout`/`CI failed` 不能伪造结构化失败原因、超时与子进程崩溃终止进程组并恢复租约、失败租约回滚与恢复、refresh 失败或出现任意其他（更新或更旧）活跃租约时 fail-closed、复测失败完成时刻计算退避、终态 `run_id` 重跑被拒绝、部分恢复不误报 `will_retry`、人工 assignee 保留、内部标签大小写检查不重建且不使用 `--force`、策略 hash 变化后维护者 PR 凭可信 succeeded run marker 仍可信、缺证据/缺作者/跨仓库/分支不匹配 PR 不自动合并或触发 CI 修改、非 Autopilot PR 不自动合并、合并前校验 head commit 与重命名前路径；workflow 消费失败步骤用可执行 fake `gh`/`jq` 验证损坏报告回退、`audit` marker 与跨运行去重。
- 新增安全边界回归向 plan/consume 注入不同的 `AUTOPILOT_GITHUB_TOKEN`、`TICKET_SYNC_DEPLOY_KEY`、模型密钥 sentinel，验证 `gh`/`uv` 子进程环境清理后不继承这些值，Codex 仅接收当前选中模型密钥，全部 stdout/stderr、JSON 报告与 artifact 内容不含任何 sentinel；同时验证 `AUTOPILOT_GITHUB_TOKEN`/`TICKET_ISSUE_TOKEN`/`TICKET_BRIDGE_TOKEN`/`TICKET_SYNC_DEPLOY_KEY`/`BMAD_GH_GIT_TOKEN` 不能被配置为 `api_key_env`。
- 外部反馈隔离回归（`tests/bmad-gh/feedback-pipeline.test.mjs`）用 fake HTTP provider、fake GitHub adapter 与真实临时工单树覆盖：有效 `model_profile` 优先与 `models.roles.feedback_analysis` 回退、缺失/无效/与非 feedback 角色密钥重叠时的 fail-closed、隔离环境哨兵（GitHub/Deploy/consume/其他 API key）、无 `tools` HTTP 请求、不可信信封、模型重试/schema 拒绝/超时脱敏、人工 BMAD 与 Autopilot 共用 schema/校验器/渲染器、三阶段 CLI `collect → analyze → writeback` 端到端、标签切换与评论回滚、人工编辑保护、observe/dry-run/disabled 零写入与 OKR-7 指标；真实 GitHub Actions runner 与真实 provider 调用仍需远程验证，不在本地标记为通过。
- 跨仓反馈回归（`tests/bmad-gh/feedback-cross-repo.test.mjs`、`feedback-acceptance.test.mjs` 与 `autopilot-engine.test.mjs`）以 fake `gh`/`uv`、真实临时工单树和 token sentinel 覆盖：`collect → analyze → writeback` 只访问 `issueRepo`、新来源身份与来源哈希绑定规范仓库、旧数字 marker 仅在 `remote` 匹配时接受、隔离分析拒绝 `TICKET_ISSUE_TOKEN`/`TICKET_BRIDGE_TOKEN`/`GH_ENTERPRISE_TOKEN` 等凭据、GHE 主机映射、跨仓显式接纳的 `tracker_id`/`remote` 与关系镜像、Story Init 不重复发布、已接纳来源编辑/关闭/重开隔离与内容同步默认保护；真实私有双仓 Actions/GHE runner 与 provider 仍由维护者远程验证。
- 本地真实 consume 需要 Codex CLI、所选 profile 的 `api_key_env` 以及 GitHub 权限；不要用真实密钥做测试，也不要在 issue 正文写入密钥。

排障顺序：先运行 `--check`；再核对 `tickets.py next --synced` 的 `ready_to_start`/`blocked`、`after`、`hitl`、assignee、`exclude_labels` 与默认空 `scope_labels`；最后检查 `schedule` 窗口、`lease_ttl_minutes`、`implement_timeout_minutes`、`review_timeout_minutes`（或旧 `execution_timeout_minutes`）、`max_parallel`、`max_daily_runs`、`max_attempts`、consume report 的 `execution`/`execution.stages`、`recovery`/`recovery_restore`、`branch_refresh` 和 changed files guardrails。

- 跨仓反馈额外回归覆盖 collect artifact 引用标题脱敏、plan report 仓库边界 fail-closed、旧 marker 内嵌 `remote`/`source_ref` 编号冲突，以及 Story Build/直接 consume 对矛盾接纳审计 marker 的 fail-closed。

## 已知外部前提

- **真实发布后的远程安装验证**：`codex plugin marketplace add wqwz111/bmad-gh`、`opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"`、`npx skills add wqwz111/bmad-gh/skills --skill '*'` 指向远程源；在提交推送并发布前只能验证本地路径和打包内容，不能声称远程安装已通过。
- **OpenCode v2 宿主**：`.github/workflows/opencode-v2-regression.yml` 安装真实 `@opencode/cli@2.0.32` 并运行隔离门禁；本地可用 `--opencode` 指向真实二进制（例如 v2.0.32 或本机 v2.6.7，两者分别覆盖 `/builtin/` 与 `skill://<id>/SKILL.md` 内置技能形态）。宿主包或可执行文件不可用时脚本明确返回 `blocked` 与退出码 `2`，不得以 fake-host 结果替代；需在分支保护中将该工作流检查设为必需项以阻断合并。
- **GitHub Actions 运行时**：主 CI 在 push 与 pull_request 上使用 `branches: ['**']`，所有带 `/` 的 story/功能分支与 `main` 都会触发 `check`。Release workflow 只在推送 `v*` 的 tag 时触发，只申请 `contents: write`，复用 `release-check --verify-tag --timeout-ms 900000` 并复核远端 tag ref 后创建自动 notes 的 GitHub Release；Story Sync workflow 同仓在 `issues.closed` completed 时触发，跨仓支持 `workflow_dispatch`、跨仓 `schedule` 与经校验的 `repository_dispatch`（同仓 schedule 跳过）；Autopilot workflow 覆盖 `issues`、`issue_comment`、`pull_request`（含 `opened`）、显式 PR CI 的 `workflow_run`、`schedule`、`workflow_dispatch` 与 issue 仓库最小桥接发来的 `repository_dispatch`（`bmad-autopilot-issue-event`），短暂 `plan` job 使用 per-repo concurrency，`consume` 使用按 `matrix.issue` 的 concurrency。本地测试校验静态契约和脚本行为，不触发远程 workflow；Release workflow 的真实 Actions 运行、tag 推送与 GitHub Release API 写入需要远程验证。Story Sync 至少需要 `contents: write`、`issues: write` 与 `pull-requests: read`；Autopilot 需要 `contents: write`、`issues: write` 与 `pull-requests: write`。
- **GitHub Actions 机器人推送**：Story Sync CI 与 Autopilot plan 默认使用 `GITHUB_TOKEN`/HTTPS 推送工单到 `main`；当 `main` 启用完整分支保护时，配置可选 secret `TICKET_SYNC_DEPLOY_KEY`（仅该仓库写权限 Deploy Key 的 SSH 私钥）并通过 `ssh-key` 认证，同时把 Deploy Key 加入规则集 bypass。GitHub 不会自动为该推送触发 `ci.yml`，runner 也不会清理开发机 worktree；需要额外验证或本机清理时由维护者执行对应检查与手工 Story Sync。
- **`gh` 网络与权限**：dry-run 未使用 fake `gh` 时会读取 GitHub Issues，需要有效 `GH_TOKEN`/`gh auth login` 和仓库只读权限。
- **Autopilot 模型密钥**：GitHub Actions secrets 只在 consume job 与外部反馈隔离 analyze job 各自注入；consume 默认 DeepSeek profile 使用 `DEEPSEEK_API_KEY`，OpenAI profile 使用 `OPENAI_API_KEY`，其他 profile 需按 `api_key_env` 名称添加并注入。外部反馈分析必须使用独立 `EXTERNAL_FEEDBACK_API_KEY` 或与所有非 feedback 角色分离的 `api_key_env`；该密钥不得进入 plan、写回、接纳或 consume。密钥为空时 consume 在调用 Codex 前失败并释放租约，外部反馈分析 fail-closed/skip；不要把真实密钥写入策略、工作流或测试。
- **Autopilot PR 触发 CI**：由 `GITHUB_TOKEN` 创建的 PR/push 可能不会触发后续 workflow，或需要人工审批；需要无人值守 CI 绿灯与 auto_merge 时，配置可选的 `AUTOPILOT_GITHUB_TOKEN`（PAT 或 GitHub App token）secret，并保持 model `api_key_env` 不使用 GitHub/Actions 凭据变量名。
