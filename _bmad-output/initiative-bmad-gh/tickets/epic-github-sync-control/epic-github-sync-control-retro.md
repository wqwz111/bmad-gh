---
epic: epic-github-sync-control
date: 2026-12-27
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Epic #37 回顾：受控 GitHub 同步与编排交接

## 交付成果

Epic #37 通过 PR #41 合入的 `0b0fedd` 交付 C1–C4，三个子故事 #38、#39、#40 均已完成并为 `tracker_status: done`。

| Story | 主要成果 | 证据 |
| --- | --- | --- |
| 6.1 / #38 | 抽出共享 `github-core.mjs`，开放 5 个 JSON 原子动作，并新增 `bmad-gh-story-pr-check` 的五态 PR CI 入口与安全失败摘要 | [story-shared-github-ops-and-pr-checks-result.md](tickets/story-shared-github-ops-and-pr-checks-result.md) |
| 6.2 / #39 | 基于 `tickets.py body` 实现 title/body 单向同步、SHA-256 基线、`--dry-run`/`--check` 和 fail-closed 冲突检测；状态同步不修改正文 | [story-safe-issue-content-sync-result.md](tickets/story-safe-issue-content-sync-result.md) |
| 6.3 / #40 | 为 Story Build 增加显式 `ownership`/`stop_after` 交接，输出结构化副作用、真实 branch/head；默认行为不变且不使用持久 marker | [story-story-build-handoff-contract-result.md](tickets/story-story-build-handoff-contract-result.md) |

同时完成 skills、docs、安装副本和真实行为测试的集成；未实现 C5–C8，未修改版本号，未自动执行发布动作。

## 验证证据

- 全量回归：`npm run check` 通过（28 个文件）；`npm test` 通过（12 个文件、641/641 项，588.43 秒）；`npm run test:opencode-v2` 通过（OpenCode v2.6.7，13/13 skills）。
- BMAD 与仓库门禁：`resolve_config.py --check`、`bmad-gh-autopilot.mjs --check`、manifest 与 skill 校验、`git diff --cached --check` 均通过；`.github/scripts/` 安装副本与 `skills/` 来源逐字节一致。
- 真实只读 GitHub 边界：`sync-issue-content --ticket 6.1 --dry-run/--check` 为 no-op；容器 dry-run 报告 6 个 `baseline_missing` 且无写回；`pr-checks` 对已合并 PR #36 返回 `pr_not_open`。
- 评审：按 `review=high` 完成四路独立评审、风险专项和唯一一次 fresh gap sweep；确认问题按 RED → 修复 → 全量回归关闭。冷控制流一路未形成严格只读独立会话的覆盖缺口已记录在 [epic-github-sync-control-result.md](epic-github-sync-control-result.md)。
- 工单树：PR #41 合并后，`0988bd7` 与 `fbbcbcf` 回写了子故事状态；本次收尾复跑 `tickets.py status` 与 `trace`，无 `problems`、未覆盖需求、dangling covers/invariants 或缺失 context。

## 过程中发现并修复的问题

- CI 与仓库边界：畸形/未完成检查节点曾被误判为 green；checkout host、外部 store repo、PR head、`--project-root` 与环境中的 `GH_REPO`/`GH_HOST` 需要更严格的绑定。现已采用共享的 host-aware 仓库校验、完整 head/状态检查、GraphQL 摘要补全和 15 秒单次命令超时。
- 同步基线安全：重复 `tracker_id` 可能导致部分写入或基线错配，批量写回首项成功后失败会丢失已写回基线，BOM、不可读文件、symlink 和写前远端变化也存在边界。现均在计划或写入前 fail-closed，并保留已成功写入的基线。
- Story Build 交接：非根目录曾被当作 worktree，缺 ticket 或 branch/ticket 不匹配未被拒绝，`stop_after=claim` 且未传 worktree 时会把主检出误报为就绪。现按真实 Git 根与 ticket/branch 校验，并返回 `worktree: null`/`worktree_ready: false`。
- 共享控制面与分发：Autopilot 默认策略曾漏保护 `github-core.mjs`，GHE 的 `prFiles` 曾漏传 `--hostname`，安装元数据与 docs 也有过期项。现已补齐默认 guardrails、host 传递、安装副本一致性与文档。
- 发布期竞态：远端 `main` 上的 Autopilot 曾误建 Epic 3 intake 映射并尝试领取 #38；已取消 consume、恢复 #38 backlog、添加 `autopilot:paused` 并在交付分支清理误映射。

## 值得保留的做法

- 单一 `github-core.mjs` 作为 GitHub/CI 语义事实源，安装副本逐字节同步；语义变更通过真实行为测试约束，避免多套实现漂移。
- 正文同步复用 `tickets.py body` 与 Sofia store 的 repo 解析，不另造格式器；冲突、缺基线和远端并发变化一律显式失败。
- 外部编排交接只认每次调用显式传入的 `ownership`/`stop_after`，以结构化 JSON 报告真实 Git 状态，不用持久 marker 隐式切换行为。
- 高风险变更先写失败测试，再进行多路评审、风险专项和一次 fresh gap sweep，最后重跑定向与全量验证。
- 除 fake `gh` 和真实临时 Git 测试外，保留真实只读 GitHub 探测、安装副本比较与 `tickets.py` 校验，形成可复核的证据链。

## 遗留风险与后续建议

- 真实 GitHub Actions 触发（含 `workflow_run`/`schedule`）、GitHub Enterprise 认证/写入和真实 Codex 多代理 consume 未在本机执行。合并后在受控仓库完成一次端到端演练，核对 plan/consume 报告、标签、密钥隔离与 artifact。
- C1 首次同步若本地与远端分歧且无基线，会按设计报告 `baseline_missing`。建议在运行手册中约定首次基线对齐与跨机器初始化流程，避免维护者误判为同步失败。
- C2 的 `--completed` 由调用方声明，脚本只能校验前缀和本地 Git 状态，不能独立证明 GitHub 上的全部副作用。外部编排器应幂等复核远端结果并留存审计证据；若需要更强保证，再评估回读验证。
- `pr-checks` 的 60 秒短等待与 15 秒单次命令超时没有独立的总墙钟上限。若后续需要严格 SLA，应增加总 deadline 并补充对应测试。
- 交付收尾由 Hermes 创建带 `Closes #37` 的 PR；合并后清理 #38–#40 的 `autopilot:paused` 标签。本次收尾不修改远端 Issue、标签、PR 或发布状态。

## 结论

**判定：`accepted-with-open-items`。** Sofia 完成检查确认：Epic 声明的 E06-REQ-01 至 E06-REQ-08、INV-2、INV-5、INV-7、OKR-6 与 `Done when` 均有实现和本地验证证据，无待完成子工单，本地工单树一致。剩余事项为真实远端边界验证与运维补齐，不阻塞 Epic #37 在本地工单树标记为 `done`。
