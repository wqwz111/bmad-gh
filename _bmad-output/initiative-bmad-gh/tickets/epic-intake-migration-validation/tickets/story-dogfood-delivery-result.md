---
title: "Story 13.3 交付结果：Dogfood 迁移、文档同步与交付"
type: feature
ticket: 3
source: "https://github.com/wqwz111/bmad-gh/issues/90"
created: '2027-01-01'
status: built
interactive: false
review: medium
baseline_revision: "0e23821017e14e7680aa22b039a2cba285592b83"
covers: ["E13-REQ-03"]
okrs: ["OKR-13"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5", "INV-6", "INV-7", "INV-8", "INV-9", "INV-10", "INV-11", "INV-12"]
---

# Story 13.3 交付结果：Dogfood 迁移、文档同步与交付

## Intent & Rulings

本 Story 完成 Epic 13 的最后交付项：在不新增 secret 值、不放宽策略 schema 与密钥隔离边界的前提下，让隔离 `triage-analyze` job 优先使用独立 `TRIAGE_API_KEY`，仅在所选 triage profile 为官方 DeepSeek 端点且独立 secret 缺失时，才在自身 job 内回退读取已有 `DEEPSEEK_API_KEY`。同时同步 skills、安装副本、模板、文档与测试，并记录本仓 dogfood 迁移、严格审计、TEA 与真实 CI/事件路径证据。

- **Ruling（安全回退）：** 回退不能无条件应用。`triage-collect` 只在策略环境名为 `TRIAGE_API_KEY`、provider 为 `deepseek`、endpoint 为官方 `https://api.deepseek.com/` 或 `/v1/`（无 port/userinfo/query/fragment）时输出非密钥回退开关；`triage-analyze` 只有开关为真且独立 secret 缺失时才读取已有 `DEEPSEEK_API_KEY`。这样避免把 DeepSeek 凭据发往非 DeepSeek provider 或自定义 endpoint。
- **Ruling（策略环境名）：** 模板与本仓策略继续保持 `api_key_env = "TRIAGE_API_KEY"`，严格校验继续要求 triage 环境名与 `plan`/`implement`/`review` 角色密钥分离，不修改策略校验规则。
- **Ruling（实现来源）：** 统一 Intake 的实现与边界矩阵来自 PR #91（merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`），工单对账来自 PR #93（merge commit `b0b1418ab318633acaaeb2a4743d812acb804dfd`）；本 PR 完成 Story 13.3 的密钥回退兼容、文档/测试同步、dogfood 证据收尾与 Epic 13 关闭引用。
- **Ruling（本地状态与 coverage）：** BMAD v7 的 `tickets.toml` 只承载结构、覆盖与依赖，不承载生命周期状态；本次更新 Story leaf 的 `tracker_status: done`、Epic 13 容器 `status: done`、结果文档与 initiative 完成记录，`tickets.py trace` 的 `plan_coverage` 已覆盖 Story 13.3 且无缺失 ID/上下文。
- **Ruling（交付边界）：** 不自动合并 PR，不发布 0.3.0，不创建 tag/release，不创建或修改其它 issue、标签定义或仓库配置，不改写历史评论。

## Verification & AC Proof

| ID | 实现 / 变更 | 实际验证 | 结果 |
| --- | --- | --- | --- |
| E13-REQ-03 | dogfood 迁移、文档/安装副本同步、TEA、独立评审与 PR 交付证据 | 下列命令、live GitHub 核对与两轮独立评审 | 完成 |
| AC-13.3-01 | `triage-collect` 输出官方 DeepSeek 回退开关；`triage-analyze` 优先 `TRIAGE_API_KEY`，缺失且开关为真时回退 `DEEPSEEK_API_KEY` | `tests/bmad-gh/intake-unification.test.mjs` 官方/自定义 profile 门控；`tests/bmad-gh/skills.test.mjs` fake `node` 执行真实 shell 步骤并检查子进程环境 | 通过 |
| AC-13.3-02 | `triage-analyze` 保持 `permissions: {}`、无 checkout、无 GitHub token；`env -i` 只放行 `PATH`/`HOME`/`TMPDIR`/`TRIAGE_API_KEY` | workflow job 隔离断言、子进程 env 全量 key 断言与全量 token/secret 哨兵测试 | 通过 |
| AC-13.3-03 | triage profile 环境名继续与 consume 角色分离；非 DeepSeek provider/endpoint/自定义环境名不启用回退；外部反馈密钥独立 | `tests/bmad-gh/autopilot-policy.test.mjs` 与 `tests/bmad-gh/intake-unification.test.mjs`；仓内与模板 strict policy check | 通过 |
| AC-13.3-04 | skills 规范源、模板、`.github/` 安装副本、SKILL/docs 同步；模板保守，dogfood auto 保留 | 14 对安装副本逐字节比较；`tests/bmad-gh/skills.test.mjs` 的 workflow/script/`triage-pipeline.mjs` 比较；`--check --strict` 仓内为 `auto`、模板为 `observe` | 通过 |
| AC-13.3-05 | 记录迁移、旧标签清零、历史评论未编辑、严格审计、TEA、真实事件/CI 路径与关闭引用 | live GitHub 查询、`audit --strict`、TEA 产物、BMAD Intake/CI 运行与 PR 状态核对 | 完成 |

### 编辑前 RED 基线

| 命令 | 实际结果 |
| --- | --- |
| `npx vitest run tests/bmad-gh/skills.test.mjs -t "prefers the dedicated triage secret|injects model secrets"` | exit 1；2 项失败（当时 workflow 仍只有 `secrets.TRIAGE_API_KEY`，未实现缺失回退），155 项跳过 |
| `npx vitest run tests/bmad-gh/autopilot-policy.test.mjs -t "keeps triage on its dedicated secret name"` | 初次测试构造错误已修正；修正后确认策略分离断言在基线为通过的不变量 |

### 最终命令与证据

| 命令 / 核对 | 实际结果 |
| --- | --- |
| `npm run check` | exit 0；Biome 检查 50 个文件，无修复或错误 |
| `npm test` | exit 0；20 个测试文件、958 项测试全部通过，耗时 669.39s |
| `node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy _bmad/custom/gh-intake.toml` | exit 0；version 2，`mode=auto`、`intake_mode=auto`、`consume_mode=auto`，6 个时间窗，无兼容警告 |
| `node .github/scripts/bmad-gh-autopilot.mjs --check --strict --policy skills/bmad-gh-autopilot/assets/gh-intake.toml` | exit 0；version 2，`mode=observe`、`intake_mode=observe`、`consume_mode=observe`，6 个时间窗，无兼容警告 |
| `node .github/scripts/bmad-gh-autopilot.mjs audit --strict` | exit 0；`checked=49`、`ok=true`、`violations=[]`（提交后干净工作树复核） |
| `uv run _bmad/scripts/resolve_config.py --project-root . --check` | exit 0；`errors=[]`、`warnings=[]` |
| 14 对 skills → `.github/` 安装副本逐字节比较 | 14/14 一致，`mismatches=[]` |
| `git diff --check` | exit 0 |
| `uv run _bmad/method/scripts/tickets.py --project-root . trace` | exit 0；`clean=true`，新增 Story 13.3 `plan_coverage` 无缺失 ID 或上下文 |
| `uv run _bmad/method/scripts/tickets.py --project-root . status` | exit 0；leaf `total=36`、`done=36`（无 backlog），`drift=[]`，无未声明依赖或顺序冲突，Epic 13 为 `done` |
| `node skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs --project-root . --worktree . --plan-file _bmad-output/initiative-bmad-gh/tickets/epic-intake-migration-validation/tickets/story-dogfood-delivery-result.md --ticket-ref 13.3` | exit 0；`status=pass`、`gate_status=PASS`、`run_key=story-bmad-gh--e13-s3` |

### Dogfood 与 live GitHub 证据

- `gh label list` 中不存在任何 `autopilot:*` 标签定义；`gh issue list --state all`：总计 53 个 issue，#76 与 #90 为仅有的 open issue，其余 51 个已关闭。
- `gh api repos/wqwz111/bmad-gh/issues/events`：25 条 `autopilot:failed`/`autopilot:paused` 移除事件，覆盖 22 个 issue，证明旧标签已迁移并移除引用。
- `gh api repos/wqwz111/bmad-gh/issues/comments`：106 条评论中 89 条保留历史旧 marker，全部 106 条 `updated_at == created_at`，`edited_comments=0`；迁移代码与测试只追加受控评论并移除旧标签，不调用评论编辑/删除 API。
- 策略差异：`_bmad/custom/gh-intake.toml` 保留 `intake.mode=auto`、`consume.mode=auto`、`auto_merge=true`；安装模板保留 `observe`/`observe`/`auto_merge=false`，且 observe 下不会运行 triage 收集、分析或写回。
- 真实事件路径：GitHub Actions `BMAD Intake` 的 `issues` 运行 [53114562242](https://github.com/wqwz111/bmad-gh/actions/runs/53114562242) 成功，`plan` job 与 `Commit mirrored ticket files` 均成功；`CI` 的 `push` 运行 [53114621526](https://github.com/wqwz111/bmad-gh/actions/runs/53114621526) 成功，执行了 `npm ci`、`npm run check`、`npm test` 与 BMAD 模块/skill 校验。

## TEA Gate

- **状态：** PASS（无 waiver）
- **固定版本：** `bmad-tea@bmad` 4.10.3
- **测试设计：** `_bmad-output/test-artifacts/test-design/test-design-epic-13.md`
- **test-review：** `Approve with Comments`，报告 `_bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e13-s3.md`；Executive Summary 与 Decision 结论一致。
- **trace：** `PASS`/`COLLECTED`，目标 story `13.3`，run key `story-bmad-gh--e13-s3`；产物为 `_bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e13-s3.md`、`e2e-trace-summary-story-bmad-gh--e13-s3.json` 与 `gate-decision-story-bmad-gh--e13-s3.json`。
- **覆盖：** E13-REQ-03 与 AC-13.3-01..05 共 6/6（P0 5/5、P1 1/1）全覆盖；12 条不变量均有行为测试或 live 证据。
- **代码提交：** `a46f7a24fae8b96b264f1cdc1f894e88b27bc911`（后续仅新增 `_bmad-output/` 结果与工单状态）。
- **CONFIRMED 修复与重跑：** 首轮独立评审发现无门控回退可能跨 provider 泄露、缺少 shell 行为测试、文档矛盾；已改为官方 DeepSeek profile 门控、新增 fake `node` 子进程环境测试与 profile 门控测试、同步文档，并在修复后重跑 `npm run check` 与 20 文件 958 项 `npm test`。
- **确定性校验：** `validate-tea-gate.mjs` 退出 0，返回 `status=pass`、`gate_status=PASS`。

## Review

- **执行等级：** `review=medium`（仓库规则覆盖全局默认等级；高风险、迁移与权限改动仍使用 `medium`）。
- **评审目标 / 模型 / fallback：** 首轮协作子会话两次未收到任务正文（仓库既有投递故障），按 fallback 使用隔离只读 `codex exec` 独立评审，目标为当前会话默认模型 `deepseek-flash`；第二轮启动新的隔离只读 `codex exec` 复核最终修复，未复用作者上下文。
- **Checked（第一轮）：** 所有 18 个 changed-path diff（`0e23821..30f144e`）、workflow 模板/安装副本、`autopilot.mjs` policy validation、`triage-pipeline.mjs`、`feedback-analysis.mjs`、skills/docs/tests、基线及当前 `AGENTS.md`/`CONTRIBUTING.md`/review/autopilot/configuration 文档。
- **Checked（第二轮）：** 所有 21 个 changed-path diff（`0e23821..38cdb60`）、修复后的回退门控、shell 子进程 env 断言、14 对安装副本一致性、策略严格校验与外部反馈隔离、结果与文档同步。
- **CONFIRMED（已修复）：**
  - 回退未限制 endpoint，可能把 DeepSeek 密钥发往自定义 provider；已由 `triage-collect` 非密钥 profile 分类门控和官方 endpoint 校验修复，并新增 custom provider/host/env 测试。
  - 缺少运行时 shell 边界测试；已新增 fake `node` 执行真实 analyze step，覆盖独立 secret 优先、缺失回退与开关阻断，断言子进程仅有 `PATH`/`HOME`/`TMPDIR`/`TRIAGE_API_KEY`。
  - `SKILL.md` 误把密钥解析与 `env -i` 归到 `triage-collect`；已明确 collect 只产出非密钥开关，analyze 负责密钥解析与隔离执行。
  - `development.md` 误称严格校验固定为 `TRIAGE_API_KEY`；已改为“模板与本仓使用该名称，严格校验要求与 consume 角色分离，安装 workflow 固定提供该名称”。
  - 缺少 `triage-pipeline.mjs` 安装副本自动字节断言；已在 `skills.test.mjs` 增加 `Buffer.compare`。
  - `getting-started.md` 仍声称未执行 consume 不注入密钥；已改为说明隔离 triage/feedback job 的密钥条件。
- **REFUTED：** 回退未扩散到 plan/consume/collect/writeback/feedback job；`triage-analyze` 与 `feedback-analyze` 仍为 `permissions: {}`、无 checkout、无 GitHub token；策略密钥分离校验未被削弱；当前 workflow/脚本与 skills 安装副本逐字节一致。
- **PRE-EXISTING / 范围外：** 严格策略校验接受自定义 triage `api_key_env`（只要与 consume 角色名称不重叠），而已安装 workflow 固定向 `env -i` 提供 `TRIAGE_API_KEY`；模板与本仓使用固定名称，本 Story 不改策略 schema/校验规则，已在开发文档准确说明并列为后续风险。
- **覆盖缺口：** GitHub Actions 表达式求值与 runner secret masking 未在本地直接执行；真实无类型 Issue 触发缺失独立 secret 的新回退路径未被创建（遵守不创建/修改其它 issue 的边界），由 workflow 契约、fake `node` shell 测试、门控测试、既有真实 BMAD Intake/CI 运行与 PR CI 互补验证。

## Unverified Risks

- 未在真实 GitHub Actions triage job 中制造一个缺失 `TRIAGE_API_KEY` 的新无类型 Issue 来端到端调用模型；真实 secret 求值/掩码依赖远程 runner，需合并后在受控事件中观察。
- 严格策略校验仍接受自定义 triage 环境名，而已安装 workflow 只提供 `TRIAGE_API_KEY`；这是既有契约限制，本次按用户范围保留策略校验不变并记录文档风险。
- PR 创建后的 GitHub 远端 CI 结果需在交付阶段复核；本地已完成相同检查，且不自动合并。

## Delivery

- 分支：`story/13.3-dogfood-delivery`
- 基线：`0e23821017e14e7680aa22b039a2cba285592b83`
- 实现提交：`30f144e76ce63c78957e5834a1aad4718e317594`、`38cdb602d8086cbbcd69db9b83ec4f4e8201af0b`、`a46f7a24fae8b96b264f1cdc1f894e88b27bc911`
- 本地状态/结果/TEA 记录随本分支交付提交；PR 为 [wqwz111/bmad-gh#94](https://github.com/wqwz111/bmad-gh/pull/94)，面向 `main`，保持 OPEN，不自动合并。
- 交付边界：不自动合并，不发布 0.3.0，不创建 tag/release，不修改其它 issue、标签定义或仓库配置。

## Rulings

- **Ruling：** 以安全门控替代无条件 secret 回退，避免将 DeepSeek 密钥发送到非 DeepSeek provider；官方 DeepSeek profile 的当前本仓与模板配置不受影响。
- **Ruling：** 保留并记录既有自定义 triage env 名契约缺口，不在本 Story 修改严格校验或动态 secret 映射设计。
- **Ruling：** TEA 产物、结果与工单状态只写入配置的 `_bmad-output` 产物/工单树；不伪造逐 Story 历史门禁，不削弱任何既有断言。
