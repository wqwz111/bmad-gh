---
title: "Autopilot 自动合并闭环可靠性"
ticket: 1
status: built
interactive: false
review: high
review_model: "Codex CLI 0.180.0 / deepseek-flash（fresh isolated ephemeral codex exec sessions；spawn_agent fork_turns=none 未投递任务正文后回退）"
baseline_revision: "1312bcd012ace329243b66c08097173b258d9d3a"
---

# Autopilot 自动合并闭环可靠性

## Summary

修复 PR 打开与 CI 完成后不触发 `plan`、`check_suite` 对 GitHub Actions 检查套件不生效、长 consume 占用 concurrency 导致 PR/schedule plan 被取消，以及自动合并后 `Closes #N` issue 未关闭、工单停留在 `review` 的问题。修复使用既有 `GITHUB_TOKEN` 权限，在 plan 内显式关闭关联 issue 并同运行回写 `done`，不向 plan 引擎环境引入 `AUTOPILOT_GITHUB_TOKEN`、模型密钥或 Deploy Key。

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E04-REQ-01 | `.github/workflows/bmad-gh-autopilot.yml:8-16,30`；`skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml:8-16,30` | `npx vitest run tests/bmad-gh/skills.test.mjs -t 'triggers issue, comment'`；`npm test` | `pull_request` 包含 `opened/synchronize/reopened/ready_for_review/closed`；`workflow_run` 仅监听 `CI` 与 `OpenCode v2 Host Regression`，过滤 cancelled、自身、默认分支 push；触发器真值表与 workflow 契约通过；不再监听 `check_suite`。 |
| E04-REQ-02 | `.github/workflows/bmad-gh-autopilot.yml:32-35,153-156`；`skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml`（同样行） | `npx vitest run tests/bmad-gh/skills.test.mjs -t 'triggers issue, comment'`；`npm test` | plan job 使用仓库级 concurrency，consume job 使用按 `matrix.issue` 的独立 concurrency；不再把长 consume 锁在 plan 组中，且同一 issue 的恢复任务与旧 job 不重叠。 |
| E04-REQ-03 | `skills/bmad-gh-autopilot/scripts/autopilot.mjs:5226-5285,6150-6230`；`tests/bmad-gh/autopilot-engine.test.mjs:8402,8500,9038,9076` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'CI workflow_run 绿灯\|schedule 触发的 plan\|创建 PR 时标题与正文都中和'`；`npm test` | 受信任默认分支 PR 自动合并后，同一 plan 调用 `gh issue close --reason completed`；issue 变为 CLOSED/COMPLETED、移除 review 标签、工单落盘为 `done`；非默认分支、backlog/paused/dropped、不可信 PR 与重复 ref 不合并/不关闭。 |
| E04-REQ-04 (OKR-4) | `skills/bmad-gh-autopilot/scripts/autopilot.mjs:5135-5285,8142-8175`；`tests/bmad-gh/autopilot-engine.test.mjs:8402,8500,8520` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'CI workflow_run 绿灯\|schedule 触发的 plan\|发现 open 工单 issue'`；`npm test` | 同一运行写入 `prs[].closed_issues`、`completed_close`、`sync.mirrors` 与 `sync.changed_files`；新测试配置真实 `ticketFiles` 并断言工单文件 `tracker_status: done`；schedule 与已合并 PR 恢复路径通过。 |
| E04-REQ-05 | `skills/bmad-gh-autopilot/scripts/autopilot.mjs:1869,3149,4461-4493,5135-5210,5606-5647,5989-6230`；`tests/bmad-gh/autopilot-engine.test.mjs:8695,8772,8841,8871,8926,8996,9076,9125` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t '重开并再次进入 review\|自动合并恢复不会覆盖\|初始目标为非默认分支\|恢复扫描覆盖\|workflow_run 失败事件\|重复 ref 但不同标题\|回落 backlog、暂停或重开后的 PR\|重开后人工 completed 关闭'`；`npm test` | 重开/活动租约/最近运行与 `REOPENED_EVENT` timeline 截止、过期租约不覆盖 `done`、closed 非 review 恢复、dropped/paused/backlog、非默认分支、重复 ref 歧义与标题 closing keyword 均幂等或 fail-closed；旧合并 PR 不会重新关闭重开后人工 completed 关闭的 issue。 |
| E04-REQ-06 | `.github/workflows/bmad-gh-autopilot.yml:24-27,68,282-285`；`skills/bmad-gh-autopilot/scripts/autopilot.mjs:3377-3388`；`AGENTS.md:66`；`docs/reference/autopilot.md`；`README.md`；`docs/guides/getting-started.md`；`docs/guides/ticket-tree.md` | `npx vitest run tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs tests/bmad-gh/autopilot-policy.test.mjs`；`cmp` 两份镜像；`git diff --check` | plan 引擎环境只传 `GH_TOKEN`，不传模型密钥或 `AUTOPILOT_GITHUB_TOKEN`；`TICKET_SYNC_DEPLOY_KEY` 只用于 checkout `ssh-key`；workflow/script 安装副本逐字节一致；README 保持 117 行并原位补充同运行回写说明；skills/docs/policy 契约全部通过。 |
| OKR-4 | Story 4.1 归属 `epic-autopilot-lifecycle`，覆盖 E04-REQ-01..06 | `npm test`；`uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh` | 6 个测试文件、472/472 用例通过；全量 fake `gh`/`uv` 边界覆盖 PR opened、CI workflow_run、schedule、关闭与恢复；trace 无未覆盖 OKR/需求/context。 |
| INV-5 | `.github/workflows/bmad-gh-autopilot.yml:68,282-285`；`skills/bmad-gh-autopilot/scripts/autopilot.mjs:2639-2670,3149,3377-3388`；`AGENTS.md:66` | `npm test`；`node .github/scripts/bmad-gh-autopilot.mjs --check`；`uv run _bmad/scripts/resolve_config.py --project-root . --check`；BMAD validators | 模型密钥仍只在 consume；plan 引擎不接收 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥；Deploy Key 不进入 consume/Codex/artifact；策略校验、配置校验、9 skills/1 module/1 knowledge manifest 与 10 个 strict skill 校验均通过。 |

Executed verification commands:

```text
npm test -> exit 0; 6 files, 472/472 passed; 369.65s
npm run check -> exit 0; 12 files checked; no fixes
node .github/scripts/bmad-gh-autopilot.mjs --check -> exit 0; ok=true, mode=auto, windows=6, policy_hash=907cba4f...
uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; errors=[], warnings=[]
uv run /tmp/bmad-method/skills/core-tools/bmad/scripts/validate_manifests.py --project-root . -> exit 0; bmod files valid
env -u VIRTUAL_ENV -u PYTHONPATH uv run --with pydantic /tmp/bmad-method/tools/validate_skills.py --strict <each skill> -> exit 0; all 10 skills pass
cmp -s .github/workflows/bmad-gh-autopilot.yml skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml -> exit 0
cmp -s .github/scripts/bmad-gh-autopilot.mjs skills/bmad-gh-autopilot/scripts/autopilot.mjs -> exit 0
PyYAML parse of both workflow files -> valid
read-only GitHub GraphQL REOPENED_EVENT query against issue #22 -> exit 0; empty reopen history
uv run _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh -> exit 0; clean=true, OKR-4 covered
git diff --check -> exit 0
```

RED baselines (before production edits): initial PR/CI/schedule/close suite failed 4 engine + 1 workflow contract; review-fix pass failed 6 engine + 1 workflow contract; gap-sweep-fix pass failed 4 engine tests. All new fixes were verified against real fake `gh`/`uv`/`git` CLI boundaries.

## Review

- **Executed level:** `review=high`（四路独立评审 + 安全/权限/并发专项 + 一次 fresh gap sweep）。
- **Reviewer target/model/fallback:** `collaboration.spawn_agent(fork_turns="none")` 再次复现任务正文未投递（仅返回环境加载提示）；按仓库既有 fallback，使用 `codex-cli 0.180.0` 的全新只读 `codex exec --ephemeral --no-read-memories --no-subagents --sandbox read-only` 会话，模型 `deepseek-flash`（继承当前会话配置），冷评审从 `/tmp` 启动且不加载仓库 `AGENTS.md`，知情评审提供 spec、工单、规则与验证日志；未提供作者 summary。
- **Cold control-flow (`review-cold-control-4.1.md`):** Checked `.github/workflows/bmad-gh-autopilot.yml`、模板副本、`.github`/skills 引擎副本、`executePlan`、`completeMergedIssue`、`canAutoMerge`、GitHub adapter、`mirrorTicketItems`、`findEpicCompletion`、engine/skills/packaging 测试。CONFIRMED（全部修复）：重开旧 PR 误关闭；过期租约恢复覆盖 `done`；dropped 工单被自动合并。
- **Cold cross-file (`review-cold-cross-file-4.1.md`):** Checked 基线 diff、触发器/删除行为、workflow→engine→GitHub/BMAD→Story Sync、plan/consume concurrency、claim/lease/recovery、template/copy/tests。CONFIRMED（全部修复）：历史 merged PR 关闭重开/活动工单；过期租约覆盖完成状态；非默认分支自动合并；closed 非 review 恢复漏扫；plan-only concurrency 允许同 issue 新旧 consume 重叠（以按 issue consume concurrency 修复）。
- **Informed tests (`review-informed-tests-4.1.md`):** Checked spec、tickets、AGENTS、verification log、engine/workflow/tests/docs。CONFIRMED（修复）：重开后 review 旧 PR；Deploy Key 契约冲突（统一为 checkout `ssh-key` 专用）；恢复扫描需结合 ticket 状态；workflow 条件/consume concurrency 测试缺口；实际工单文件落盘、closed 恢复与 observe/dry-run 用例。REFUTED/保留：不删除事件无关的 `check_suite` 引擎兼容 fixture；生产 workflow 明确不监听 `check_suite`，并新增 `workflow_run` 失败行为测试覆盖真实新入口。
- **Informed contract/standards (`review-informed-contract-4.1.md`):** Checked spec、tickets、AGENTS、review/testing/architecture/reference/glossary、README/getting-started/ticket-tree、skills、policy/template 与副本。CONFIRMED（修复）：旧 merged PR 重开覆盖；Deploy Key 绝对措辞冲突；README、getting-started 与 ticket-tree 的分发说明过时。README 保持 117 行，未扩张结构。
- **Risk specialist (`review-risk-specialist-4.1.md`):** Checked 权限与 token 边界、GitHub 事件语义、自触发、concurrency/lease、自动合并/关闭安全、副本与测试。CONFIRMED（修复）：历史 merged PR 重开/活动租约；重复 ref 通配分支歧义与标题 closing keyword 注入；非默认分支自动合并。PLAUSIBLE（延期）：GitHub 单 pending concurrency 下，`pull_request.closed`（未合并）事件仍可能被后续 plan 替换而延迟处理；本次未引入新的 closed-unmerged 定时对账，列入未验证风险。
- **Fresh gap sweep (`review-gap-sweep-4.1.md`):** 唯一一次独立最终 diff 扫描；未重复执行。Checked 全量最终 diff、workflow/engine copies、policy/template、tests、docs/skills 与相邻 Story Sync。CONFIRMED（全部修复）：PR 实际标题与复用标题未中和 closing keyword；backlog/paused/重开 PR 仍可自动合并；旧 merged PR 对 closed completed 候选未应用重开/运行截止。
- **Rejected/refuted findings:** 拒绝“移除 plan checkout 的 Deploy Key”——既有完整分支保护推送契约要求它在 checkout `ssh-key` 中使用；改为统一精确措辞并保持其不进入 plan 引擎/Codex/artifact。拒绝“删除所有 check_suite 引擎 fixture”——保留事件无关兼容覆盖，生产 workflow 已移除该事件并新增 workflow_run 失败行为测试。
- **Coverage gaps / unverified risks:** 未触发真实 GitHub Actions `workflow_run`/schedule、真实远程自动合并/关闭或远程环境并发队列（任务禁止 push/外部副作用）；真实 Actions runner 的 secret masking、分支保护 bypass 与远程 OpenCode v2 宿主 smoke 仍由 CI 执行。

## Rulings

- Ruling: plan 继续使用现有 `GITHUB_TOKEN` 完成 `gh pr merge` 与 `gh issue close`，不引入 `AUTOPILOT_GITHUB_TOKEN` 或模型密钥——`GITHUB_TOKEN` 已具备所需写权限，且关闭后因 GitHub 自身事件抑制不能依赖第二次 workflow，因此同运行镜像 `done` 是最小权限方案。
- Ruling: `TICKET_SYNC_DEPLOY_KEY` 继续只用于 plan/sync checkout 的 `ssh-key`，不进入 plan 引擎环境、Codex 或 artifact——保持受保护 `main` 推送能力，同时修正规格中过度绝对的措辞。
- Ruling: `workflow_run` 接受 `pull_request` 与非默认分支 `push` 完成，排除默认分支镜像推送与 `BMAD Autopilot` 自身——覆盖本仓 push/PR 双触发时最后完成的检查，同时避免 Deploy Key 镜像推送形成循环。
- Ruling: plan 使用仓库级 concurrency，consume 使用按 `matrix.issue` 的独立 concurrency——避免长 consume 阻塞 PR/schedule plan，并防止 lease 恢复后同一 issue 与旧 job 重叠。
- Ruling: 历史 merged PR 关闭 open/closed 候选均必须通过 live/ticket 状态、活动租约、最近重开/运行与 GitHub reopen timeline 校验；重复 ref 通配分支歧义 fail-closed；PR 标题与正文均中和 closing keyword。
- Ruling: 暂不增加 closed-unmerged 的定时对账；保留为 PLAUSIBLE 未验证风险，避免在本次自动合并闭环中扩大为新的生命周期子系统。

## Delivery

- Branch: `story/4.1-autopilot-merge-lifecycle`（从 `1312bcd012ace329243b66c08097173b258d9d3a` 切出）
- Local commit: 本任务完成提交（不 push；最终哈希见交付回复）
- GitHub side effects: 未创建 Issue/PR/tag/release，未 push，未修改 GitHub 设置/规则集/Deploy Key/secret。
