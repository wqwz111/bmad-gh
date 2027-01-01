# BMAD 场景使用指南

本页是仓库人员阅读 BMAD 场景的入口，只保留场景总览与导航。可随 `bmad-gh` 分发到使用仓库的规范正文位于 [共享 BMAD 场景规范](../../skills/bmad-gh-story-context/references/bmad-scenarios.md)；Autopilot 的受控自主执行与人工闸门边界位于 [自主执行与人工闸门参考](../../skills/bmad-gh-autopilot/references/autonomy-model.md)。

## 场景总览

| 场景 | 最小起点 | 跟踪与 review |
|---|---|---|
| 配置与文档小改 | 直接编辑并运行相关检查；不改变行为、契约、权限、调度或自动化策略时不走 BMAD | 不建 ticket/Issue；以相关检查与普通评审为准 |
| 单次小改 | 直接使用 `bmad-agent-dev` 的 `BUILD`（BMAD v7.3+；v7.2.1 走兼容路径） | 默认 `review=medium`；不建 ticket/Issue，仅本地分支提交 |
| 独立 ticket 闭环 | Sofia 创建 standalone backlog ticket 并发布 GitHub Issue；使用 `bmad-gh-story-build`、`bmad-gh-story-review`、`bmad-gh-story-pr-check`、`bmad-gh-story-sync-content` 与 `bmad-gh-story-sync` | 默认 `review=medium`；`_bmad-output/backlog/` 工单 ↔ GitHub Issue ↔ PR ↔ Story Sync |
| Epic/Initiative | Sofia 规划与拆分，逐 story 构建，完成后运行 `bmad-retrospective` | 统一 `review=medium`（BMAD v7.2.1 兼容入口映射到 `thorough`） |
| 固定 TEA 门禁 | 实现前 `bmad-tea-test-design`；实现时 `bmad-tea-automate` red/expand 或等价 TDD；PR 前 `bmad-tea-test-review` + `bmad-tea-trace` | 产物只写入 `{test_artifacts}`；修复 CONFIRMED 并重跑；缺失/失败 fail-closed，只有维护者显式 waiver 且记录后才可继续 |
| 受控无人值守与 Autopilot | 就绪工单在策略与 guardrails 内使用 `bmad-agent-dev` auto、`ORCHESTRATE`、`bmad-loop` 或 `bmad-gh-autopilot` | `hitl` 与 guardrails 决定人工闸门；Story Init 默认集成启用，安装模板 `auto`/`auto` 且 `auto_merge = false` |
| 现有代码库 | `bmad-project-context` / `bmad-walkthrough` / `bmad-deep-recon` | 先补上下文与事实，再进入单次小改或 Epic/Initiative |
| 澄清、对话与原型 | `bmad-distill`、John（`bmad-agent-pm`）、Sally（`bmad-agent-ux-designer`）、Winston（`bmad-agent-architect`）、Sofia（`bmad-agent-po`） | 先澄清目标与决定，再进入最小够用路径 |
| PR 与代码评审 | `bmad-code-review`、`bmad-walkthrough`、`bmad-review` 的 lenses | 开放 PR 可用 `bmad-gh-story-pr-check` 查看 CI，并追加 `bmad-gh-story-review`；统一 `review=medium`（v7.2.1 使用 `thorough` 兼容映射） |
| 团队治理与定制 | `bmad-customize`、`bmad-retrospective`、`bmad-toolsmith` | 规则、权限、自动化策略与共享契约变更统一使用 `review=medium`（v7.2.1 使用 `thorough` 兼容映射） |

## 统一默认

- BMAD v7.3+ 的 `bmad-agent-dev`（`BUILD`/auto/`ORCHESTRATE`）与 `bmad-code-review`（`low|medium|high`）统一要求 `review=medium`，包括高风险、安全、迁移、共享契约与治理改动；本仓库最低支持 BMAD v7.2.1。
- `bmad-gh-story-build` 与 Autopilot 当前调用 `bmad-build`，只接受 `none|quick|thorough|auto`，即 `quick`/`thorough`/`auto`，不要直接传 `medium`/`high`；需要等价完整评审时使用合法兼容映射 `thorough`。BMAD v7.2.1 的 `bmad-code-review` 只接受 `quick|thorough` 并使用 `thorough` 映射。
- v2 `gh-intake.toml` 不设置 review depth；Autopilot 的 implement 阶段只负责计划、实现、验证与提交，review 阶段执行 `bmad-code-review` 的 `medium`（v7.3+）或 `thorough`（v7.2.1 兼容）独立多代理评审，并保留 subagent 能力。`bmad-agent-dev auto` 正常停在 `built`，端到端无人交付需要 Autopilot 显式启用 `auto_merge`，并在合入默认分支后由同一 plan 关闭关联 issue、回写 `done`；人工或外部关闭仍由 Story Sync 同步。
- **TEA 4.10.3 是固定门禁。** Story Build、Story Review/Open PR 与 Autopilot consume 都必须执行测试设计、TEA 自动化/TDD、`bmad-tea-test-review` 与 `bmad-tea-trace`；产物写入配置的 `{test_artifacts}`，PR 前修复 CONFIRMED 缺口并记录 `## TEA Gate`，手工交付前运行 `validate-tea-gate.mjs`。TEA 未安装/未配置/失败时 fail-closed；人工流程中只有维护者显式 waiver 并记录在 story result/PR 后才可继续，Autopilot 不会自动 waiver。
- `hitl` 是工单属性，不是 `mode = "auto"` 的全局人工门槛。Story Init 默认安装并启用 Autopilot（`auto`/`auto`、`auto_merge = false`）；自动合并与外部反馈仍需显式配置，显式 opt-out 使用 `enabled = false` 或模式 `off`。
- 配置分层、版本映射、跟踪链、官方来源与各场景细则统一维护在共享场景规范和 Autopilot 自主执行参考中；修改这些规则时先改共享 reference。

## 相关入口

- [共享 BMAD 场景规范](../../skills/bmad-gh-story-context/references/bmad-scenarios.md)
- [团队场景规则模板](../../skills/bmad-gh-story-context/references/rules-template.toml)
- [自主执行与人工闸门参考](../../skills/bmad-gh-autopilot/references/autonomy-model.md)
- [BMAD Autopilot 参考](../reference/autopilot.md)
- [本地工单树与 GitHub Issues](ticket-tree.md)
- [文档索引](../README.md)
