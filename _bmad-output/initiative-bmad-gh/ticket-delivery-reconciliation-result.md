---
title: "统一 Intake 工单交付对账结果"
source: "用户请求：执行 P0「工单交付对账 PR」"
status: built
interactive: false
review: medium
baseline_revision: "59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6"
---

# 统一 Intake 工单交付对账结果

## Intent & Rulings

PR #91（merge commit `59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`）已完成统一 Intake 的实现、文档与测试，但缺少 closing references，导致 Epic #73–#76 与 Story #77、#79–#90 的 GitHub/本地状态停留在未完成。本次维护分支只做工单交付对账，不修改实现代码、测试、workflow、策略或仓库配置。

- **Ruling（完成范围）：** Epics #73–#75 与 Stories #77、#79–#89 由 PR #91 实际交付，本地对账为完成；Epic #76 与 Story #90 保留为 dogfood 迁移、文档/标签收尾与最终交付项；#78 保持已关闭重复项。
- **Ruling（状态字段）：** 按当前 BMAD v7 工单树规则，Story 的 `tracker_status` 在 leaf frontmatter 置为 `done`，结果文档记录 `status: built`，Epic #73–#75 的容器 `status` 置为 `done`；`tickets.toml` 不承载状态字段，保持覆盖/依赖元数据一致。
- **Ruling（#92 回填）：** 保留工作树中已有的 #92 `legacy_backfill` 元数据（`tracker_id`、`remote`、`origin`、`admitted_at`、`admitted_from_hash`、`issue_repo`、`status: done`），随本分支提交并纳入后续干净工作树的 `audit --strict`。
- **Ruling（关闭引用）：** 本 PR 使用逐行 `Closes #NN` 只关闭 #73–#75、#77、#79–#89；不关闭 #76、#90，#78 保持已关闭。PR 不自动合并，也不直接推送 `main`。
- **Ruling（实现边界）：** PR #91 的普通 Intake 使用 `admitMaterialize`；外部反馈接纳与历史回填只共享 `admissionMetadata`/仓库校验，保留各自事务路径。本次对账不修改实现，并按要求在结果文档与风险中如实记录该范围。

## Verification & AC Proof

### 交付对账矩阵

| 范围 | 本地对账 | 结果文档 / 证据 | GitHub 合并后预期 |
| --- | --- | --- | --- |
| Epic #73–#75 | 容器 `status: done`；新增对应 Story 结果映射 | 4 + 3 + 3 个 Story 结果文件与 `tickets.py trace` | 由 PR closing references 关闭 |
| Story #77、#79–#89 | `tracker_status: done`；补齐 12 个 `*-result.md` | `tickets.py trace` 显示 12 个 plan coverage 均无缺失 ID/上下文 | 由 PR closing references 关闭 |
| Epic #76、Story #90 | 保持 `status: in-progress` / `tracker_status: backlog` | Epic 13 保留 dogfood 收尾说明 | 保持 open |
| #78 | 不在本地正式映射中 | 重复项保持 closed | 保持 closed |
| #92 | 本 PR 保留历史回填元数据并置为 done | `audit --strict` 识别为 `legacy_backfill` | 保持 closed |

### 命令实跑

| 命令 | 实际结果 |
| --- | --- |
| 编辑前 RED 对账检查 | exit 1；确认 27 项预期失败（3 个 Epic 状态、12 个 `tracker_status`、12 份结果文档缺失） |
| 编辑后 GREEN 对账检查 | exit 0；`checked=16`、`failures=[]` |
| `uv run _bmad/method/scripts/tickets.py --project-root . trace` | exit 0；`clean=true`；Epic 10–13 共 12 个已完成 Story 的 `plan_coverage` 均无缺失 ID 或上下文 |
| `uv run _bmad/method/scripts/tickets.py --project-root . status` | exit 0；leaf 计数 `total=36`、`done=35`、`backlog=1`（仅 13.3），`drift=[]`，无未声明依赖或顺序冲突 |
| `npm run check` | exit 0；Biome 检查 50 个文件，无修复或错误 |
| `npm test` | exit 0；20 个测试文件、954 项测试全部通过，耗时 663.79s |
| `node .github/scripts/bmad-gh-autopilot.mjs --check --strict` | exit 0；v2、`intake_mode=auto`、`consume_mode=auto`、6 个时间窗、无兼容警告 |
| `uv run _bmad/scripts/resolve_config.py --project-root . --check` | exit 0；`errors=[]`、`warnings=[]` |
| `node skills/bmad-gh-story-build/scripts/admission-guard.mjs --ticket 10.3 --project-root .`（本次对账实跑） | exit 0；`ok=true`，解析到 #80、类型 `story` |
| `node .github/scripts/bmad-gh-autopilot.mjs assert-admitted --ticket 13.3`（本次对账实跑） | exit 0；`ok=true`，保留 #90 为有效已接纳 Story |
| 14 对 `skills/` → `.github/` 安装副本比较 | 14/14 逐字节一致；本对账未改变实现文件 |
| `node .github/scripts/bmad-gh-autopilot.mjs audit --strict`（提交前预检） | exit 0；`checked=49`、`ok=true`、`violations=[]`；#92 被识别为 `legacy_backfill` |
| `audit --strict`（干净工作树，提交 `4223bf22a3ab52b43b09dd8df32aa068b576b3e1` 后） | exit 0；`checked=49`、`ok=true`、`violations=[]`；#92 被识别为 `legacy_backfill` |
| GitHub 状态 / PR closing references 核对（PR #93） | 本地映射与 GitHub 一致：#73–#75、#77、#79–#89 在合并前仍 open 且全部由 PR closing references 覆盖（15/15）；#76、#90 open；#78 closed |

### 需求与验收映射

| ID | 实现 / 变更 | 验证证据 | 结果 |
| --- | --- | --- | --- |
| REQ-1 | 从 `main` 创建 `fix/intake-ticket-delivery-reconciliation`，保留 #92 工作树修改 | `git status`、`audit --strict` 识别 #92 | 已完成 |
| REQ-2 | Epic #73–#75 `status: done`；12 个 Story `tracker_status: done` 与结果文档 | GREEN 检查、`tickets.py status/trace` | 已完成 |
| REQ-3 | Epic #76 与 Story #90 保持未完成；#78 无本地映射 | `tickets.py status`、GitHub issue 列表 | 已完成 |
| REQ-4 | PR 正文包含 15 行独立 `Closes #NN`，只覆盖 #73–#75、#77、#79–#89 | PR #93 正文与 GitHub `closingIssuesReferences` 均为 15/15 匹配 | 已完成 |
| REQ-5 | 全量检查、严格审计与本地/GitHub 核对 | 上表命令实跑、干净工作树 `audit --strict` 与 PR #93 状态核对 | 已完成 |

## TEA Gate

- 本 PR 是工单交付对账，不实现新 Story、不修改产品代码或测试，因此未生成新的 TEA 产物。
- PR #91 既有的固定 TEA 4.10.3 门禁以 Story 13.3 为 run target，在交付提交 `01ca121dc50e2118711a4acebdbd45e75273856f` 上记录 test-review `Approve with Comments`、trace `PASS`/`COLLECTED`；Story 13.3 / #90 仍保持 `backlog`。
- 仓库没有为 12 个已完成 Story 分别保留目标身份匹配的 test-review/trace 产物。本次不伪造逐 Story TEA 记录，在各结果文档中记录现有统一门禁范围，并将逐 Story 门禁产物缺失列入未验证风险。

## Review

- **执行等级：** `review=medium`（仓库规则覆盖全局默认等级）。
- **评审目标 / fallback：** fresh isolated read-only `codex exec`（会话默认模型）；协作 `spawn_agent` 子会话未收到任务正文，按仓库既有 fallback 使用隔离只读进程完成两遍式评审。
- **Checked：** 全部 31 个任务文件（18 个已修改文件、13 个新增文件）；initiative 与 Epic 10–13 的 `tickets.toml`、leaf/result 的 ID/依赖/covers/OKR/invariants/状态；`tickets.py` 的 load/plan/status/trace/add/mark/mirror 路径；`autopilot.mjs` 的 `collectFormalTreeTickets`/`admitMaterialize`/`runBackfillCommand`/`runAuditCommand`/`runAssertAdmittedCommand`；`admission-guard.mjs`、`intake-core.mjs`、`intake-migrate.mjs`、`intake-reducer.mjs`、`feedback-acceptance.mjs`；workflow、v2 策略/template、现有 TEA 产物与 PR #91 结果记录。
- **CONFIRMED（已修复）：**
  - 12 份 Story 结果文档缺少 `## TEA Gate`：已补齐，明确现有统一门禁以 Story 13.3 为目标且无逐 Story 产物；逐 Story 门禁缺失不能通过伪造修补，保留为风险。
  - Story 10.2 结果文档错误声称外部反馈与历史回填共用 `admitMaterialize` 本体：已改为共享 `admissionMetadata`/仓库校验但保留独立事务路径，并列入风险。
  - 总体结果将 RED 基线写成 26 项：已更正为 27 项（3 个 Epic + 12 个 `tracker_status` + 12 份结果文档）。
- **PLAUSIBLE（处理结果）：**
  - 12 份 Story 结果文档的 `## Review` 字段不完整：已补充执行等级、目标/fallback、`Checked`、发现分类、覆盖缺口与结论，并链接本总体结果。
  - 两条 live GitHub 命令未在评审输入中列出：经核实为本对账实际执行的 `admission-guard --ticket 10.3` 与 `assert-admitted --ticket 13.3`，均返回 exit 0 / `ok=true`；该疑点 REFUTED。
- **REFUTED：** #76/#90 被误标完成、#78 被重新映射或纳入关闭范围、#92 元数据遗漏、closing reference 范围错误、`tickets.toml`/leaf/result/plan_coverage 不一致、引用路径错误均不成立。
- **覆盖缺口：** 评审者未独立访问 live GitHub 或已创建 PR；本会话已在提交后干净工作树复核 `audit --strict`（49/0），并核对 PR #93 的 15 个 closing references 与期望范围一致；远端 issue 在合并前仍保持 open，合并后由 GitHub 关闭。

## Unverified Risks

- 本 PR 只对账工单状态与证据；没有重新运行真实 GitHub Actions runner、真实私有双仓/GHE 或真实模型供应商调用。相关风险沿用 PR #91 记录。
- PR #91 的固定 TEA 门禁仅以 Story 13.3 为 run target，仓库没有 12 个已完成 Story 的独立 TEA test-review/trace 产物；本次未伪造逐 Story 门禁记录，Story 13.3 也未被标记完成。
- PR #91 的普通 Intake 使用 `admitMaterialize`；外部反馈接纳与历史回填仅共享准入元数据/仓库校验，保留各自事务路径，未进入同一 `admitMaterialize` 事务函数。本次按用户范围完成状态对账，不修改实现。
- 历史上已关闭 issue 的旧 `autopilot:*` 标签与标签定义尚未在远端执行迁移；本 PR 不执行远端评论或标签写操作，保持 `autopilot:*` 停写与显式迁移能力。
- Story #90（dogfood 迁移、文档/标签收尾与最终交付）和 Epic #76 仍未完成；本 PR 不把它们伪装为完成。
- 15 个应完成 issue 在 PR 合并前仍为 open；合并后由 closing references 关闭，需依赖 GitHub closing keyword 语义与合入后的状态同步。

## Delivery

- 分支：`fix/intake-ticket-delivery-reconciliation`。
- 基线：`59abb0b8f97c2affc5379bd4d9ece7f5b597f0f6`（`main` / PR #91 merge commit）。
- 内容提交：`4223bf22a3ab52b43b09dd8df32aa068b576b3e1`。
- PR：[wqwz111/bmad-gh#93](https://github.com/wqwz111/bmad-gh/pull/93)，面向 `main`，保持 open，不自动合并。
- 交付边界：不直接推送 `main`，不自动合并 PR。

## Rulings

- 本对账不修改 PR #91 已交付实现；仅在工单树补充状态、结果文档与少量交付说明。
- `tickets.toml` 已包含正确条目、覆盖与依赖；由于当前 BMAD v7 规则不由 `tickets.toml` 承载生命周期状态，本次不添加无效状态字段。
