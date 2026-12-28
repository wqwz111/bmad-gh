---
epic: epic-external-feedback-acceptance
date: 2026-12-28
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Epic #44 回顾：外部反馈显式接纳与可执行工单闭环

## 交付成果

Epic #44 通过显式接纳闸门、现有 epic/backlog 归属与协作镜像、接纳后外部变更隔离、策略分发与最小权限验证，形成从外部反馈提案到可执行工单的闭环。四个 story 均已实现并补齐定向行为测试，`tickets.py trace` 对 E08-REQ-01 至 E08-REQ-13、INV-2/5/7/8/9 与 OKR-8 覆盖清洁。

| Story | 主要成果 | 证据 |
| --- | --- | --- |
| 8.1 / #47 | 显式 `/bmad accept-feedback <story\|spike\|bug>` 接纳闸门、非语义硬边界复核、事务锁/幂等、分类型工单材料化与审计 marker | [story result](tickets/story-feedback-acceptance-and-materialization-result.md)、PR #59、Issue #47 |
| 8.2 / #48 | 现有 epic 归属、`parent`/`covers`/`after`/`tracker_id`/`remote`/`tracker_status`/`assignee`、父子 issue/blocked-by/milestone/标签切换、Story Init 去重与消费隔离 | [story result](tickets/story-feedback-epic-placement-and-shared-core-result.md)、Issue #48 |
| 8.3 / #49 | 接纳后外部内容/标签/复现与环境隔离、未接纳关闭/拒绝/去重不建单、重开重分析、Story Sync 与 Autopilot 关闭重开边界 | [story result](tickets/story-accepted-feedback-change-isolation-result.md)、Issue #49 |
| 8.4 / #50 | 策略/模板/Issue Forms/文档/迁移、默认禁用/observe、最小权限与模型/密钥隔离、双路径共享契约与 OKR-8 指标 | [story result](tickets/story-feedback-policy-distribution-and-least-privilege-result.md)、Issue #50 |

## OKR-8 结果

- 人工 BMAD 与 Autopilot 共用 `skills/bmad-gh-feedback-intake/scripts/feedback-acceptance.mjs` 与共享提案契约；`acceptFeedbackProposal` 不调用模型、不重新分类或推断归属。
- 默认 `OWNER`/`MEMBER` 接纳授权，外部作者关联永不接纳；未授权、过期、schema/哈希/版本/目标/重复候选/人工编辑冲突均 fail-closed 且零写入。
- `story`/`spike`/`bug` 分类型材料化来自已校验模型提案；bug 保留复现/预期/实际/环境/日志/严重程度与回归验收，spike 保留问题/时间盒/决策产出，story 保留范围/非目标与 EARS 验收。
- 接纳采用共享物理 store 锁与 `refined:false → true` 两阶段事务；映射、标签或 GitHub 镜像失败不留下可消费工单，重复/并发运行最多一个映射。
- 接纳后原始 issue 保持来源记录，本地工单是事实源；外部编辑、not planned、重开与未通过 merged PR 的关闭不静默改写本地状态，冲突被显式报告或暂停。
- 模型失败不回退规则结果；分析密钥只注入权限 `{}`、无 checkout 的隔离 job，写回/接纳/plan/consume 不接收外部分析密钥，既有 consume 密钥隔离保持不变。
- 安装模板默认 `external_feedback.enabled = false`、全局 `mode = "observe"` 与 `auto_merge = false`；启用需显式配置有效 feedback profile 与独立密钥，Issue Forms/标签按迁移顺序安装。
- Autopilot 报告通过 `metrics.okr8` 输出共享契约、接纳处理/接受/拒绝/试运行、未接纳隔离、未接纳关闭与外部变更冲突计数；不包含规则回退字段。

## 验证证据

- `npm run check` — SUCCESS（42 files，`biome check .`）。
- 相关回归集（8 个测试文件：feedback-acceptance/intake/pipeline/writeback/proposal、sync-github-status、sync-issue-content、autopilot-policy）— SUCCESS，231/231。
- Autopilot 外部反馈/命令/生命周期定向集 — SUCCESS，30 passed / 218 skipped。
- `tests/bmad-gh/skills.test.mjs`、`tests/packaging.test.mjs` 与 `tests/bmad-gh/github-ops.test.mjs` — SUCCESS，202/202。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check` — SUCCESS，`ok=true`、`errors=[]`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check` — SUCCESS，`policy_hash=dbbd724aff0d3270b2d2852960d7307a396e5a7452210a5eaa10400c01afca58`。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace` — SUCCESS，工单树无未声明 after、覆盖漂移或悬空引用；E08-REQ-01 至 E08-REQ-13、OKR-8 与绑定 invariants 均覆盖。
- `git diff --check` — SUCCESS。
- 安装副本：`feedback-acceptance.mjs`、`feedback-proposal.mjs`、`feedback-pipeline.mjs`、`bmad-gh-autopilot.mjs`、`bmad-story-sync.mjs` 与 `skills/` 源逐字节一致；workflow 模板与安装副本一致。

## TEA 与评审状态

- 本次收尾发生在 08:00（Asia/Shanghai）关闭窗口前，维护者/用户显式授权跳过完整 TEA 与独立子代理评审，以正确实现、必要定向测试与及时交付优先。
- 8.2、8.3、8.4 的 `## TEA Gate` 均如实记录 `WAIVED`，未伪造 `PASS`；`bmad-tea-test-design`、`bmad-tea-test-review`、`bmad-tea-trace` 未运行。
- 评审采用 `review=medium` 直接自审与定向回归；未发现 CONFIRMED 缺陷，但独立 cold/informed review 未执行。

## 遗留风险与后续建议

- 未重跑全仓库完整 `npm test`；合并前应在干净 CI runner 上补跑全量测试与仓库校验。
- 未在真实 GitHub Actions 与真实模型 provider 上端到端演练 Epic 子项接纳、blocked-by/milestone 镜像、外部重开重分析与密钥边界；启用 `[external_feedback]` 前需在受控仓库完成一次真实远端演练。
- TEA 与独立子代理评审按维护者显式 waiver 跳过；若组织治理要求留下完整 TEA 证据，应在后续非紧急窗口补跑 test-design/test-review/trace。
- 合并 PR 关闭 #48、#49、#50、#44 后，由 Story Sync 或维护者确认本地 `tracker_status` 与 GitHub 关闭状态一致。

## 结论

**判定：`accepted-with-open-items`。** 本地实现、定向验证、文档/策略分发与 OKR-8 指标已满足 Epic 8 的主要验收目标；剩余事项集中于全量回归补跑、真实 GitHub/模型边界演练与 TEA/独立评审 waiver 的后续补齐。Epic #44 可在本地工单树标记 `status: done`，并由本次合并 PR 关闭 #48、#49、#50、#44。
