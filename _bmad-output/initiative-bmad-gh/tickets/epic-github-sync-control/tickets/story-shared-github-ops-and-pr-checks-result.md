---
title: "共享 GitHub 原子 CLI 与手动 PR CI 检查结果"
ticket: 1
status: built
interactive: false
review: high
review_model: "继承当前会话模型（deepseek-flash；fresh isolated codex exec / collaboration reviewers）"
baseline_revision: "6753c620d51a3789075269561015d18a2bf86978"
branch: "feat/competitor-c1-c4"
---

# 共享 GitHub 原子 CLI 与手动 PR CI 检查结果

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E06-REQ-04 | `skills/bmad-gh-github-ops/scripts/github-ops.mjs:271,303,353,533,628,758`；`skills/bmad-gh-github-ops/scripts/github-core.mjs:737` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；`npm test` | 通过；5 个动作统一单 JSON、稳定退出码；写动作 dry-run 与写回 plan 一致；repo/head/owner/外部 store 断言拒绝越权与错误 host |
| E06-REQ-05 | `skills/bmad-gh-github-ops/scripts/github-core.mjs:60,303,355,429,498,540,660,710,737`；`skills/bmad-gh-autopilot/scripts/autopilot.mjs:50-55,2193`；`skills/bmad-gh-story-sync/scripts/sync-github-status.mjs:52-65`；`.github/scripts/github-core.mjs` | `npx vitest run tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs`；`cmp` 安装副本；`npm test` | 通过；共享模块被 Autopilot、Story Sync、C1/C2/C4 导入；共享 core、Autopilot、Story Sync 安装副本均逐字节一致 |
| E06-REQ-06 | `skills/bmad-gh-github-ops/scripts/github-ops.mjs:493-615`；`skills/bmad-gh-story-pr-check/scripts/pr-check.mjs:55-113`；`github-core.mjs:355-461` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；`npm test`；真实只读 `pr-checks --pr 36 --expected-head cfefeca...` | 通过；默认单次或 `--wait-seconds 0..60`；五态 `green|pending|failed|timeout|no-checks`；`no-checks` 不为 green；merged/closed/head mismatch/跨仓库失败；真实 #36 以 `pr_not_open` 拒绝 |
| E06-REQ-07 | `skills/bmad-gh-github-ops/scripts/github-core.mjs:60,108,303-461`；`github-ops.mjs:163-188,603-613` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；恶意摘要、缺失摘要、GraphQL 补全用例；`npm test` | 通过；失败名称/链接/摘要清理并截断，最多 20 项并标记截断；摘要缺失有安全 fallback；失败摘要在下一轮 Story Build/Review 中作为不可信数据使用 |
| INV-2 | `github-ops.mjs:353-486,628-746`；`github-core.mjs:355-461` | `npx vitest run tests/bmad-gh/github-ops.test.mjs`；`npm test` | 通过；dry-run 与写回复用同一 plan；no-checks/pending/timeout/读取失败均不静默伪装为绿灯 |
| INV-5 | `github-core.mjs:172,206,540,660,710,737`；`github-ops.mjs:200-255,397-486,493-615,628-746` | `npx vitest run tests/bmad-gh/github-ops.test.mjs tests/bmad-gh/autopilot-engine.test.mjs`；`npm test` | 通过；issue 动作只允许 Sofia store repo，PR 动作只允许 checkout repo；显式外域 host 拒绝；完整 head SHA 与 PR 状态校验；GHE `--hostname` 保留 |
| INV-7 | `github-core.mjs`；各消费者导入点 | `npx vitest run tests/bmad-gh/skills.test.mjs`；`npm test` | 通过；仓库解析、CI 评估、失败摘要清洗与命令执行只维护一套语义 |
| OKR-6 | 本 story 归属 `epic-github-sync-control`；S1 覆盖 E06-REQ-04..07 | `uv run _bmad/method/scripts/tickets.py --project-root . trace`；`npm test` | 通过；S1 覆盖关系、OKR-6 与绑定 invariants 在 trace 中 clean |

执行命令摘要：

- `npm run check`：exit 0；28 files checked；无修复或错误。
- `npm test`：exit 0；12 files，641/641 tests passed（588.43s）。
- `npm run test:opencode-v2`：exit 0；OpenCode v2.6.7；13/13 skills 注册/载荷校验与坏 skill 隔离通过。
- `npm run` 相关真实只读检查与安装副本 `cmp`：全部通过；见 epic result 的完整日志。
- RED 回归：新行为测试先在 HEAD 上失败，之后实现并保持全量通过；GHE prFiles/默认 forbid_paths 等 gap 修复也先确认 RED。

## Review

执行等级：`high`。四路独立评审、风险专项与唯一一次 fresh gap sweep 的完整记录、reviewer target/model/fallback、每路 `Checked:` 和 CONFIRMED/PLAUSIBLE/REFUTED 分类见 [epic-github-sync-control-result.md](../epic-github-sync-control-result.md)。

本 story 相关的已修复确认项：

- 冷跨文件：repo host 断言、`@me` host、共享 core 安装元数据、GHE host 保留；`prFiles` 漏传 `--hostname` 由 gap sweep 发现并修复。
- 知情测试：GraphQL CheckRun 摘要补全、缺失 PR 文案、读动作顶层 `dry_run`、短等待、超时错误和恶意摘要边界均补真实行为测试。
- 知情契约：ambient `GH_REPO`/`GH_HOST` 隔离、`--project-root` 解析、hostless remote 校验、文档计数与相对路径命令已修复。
- 本 story 未驳回任何经核实 finding；覆盖缺口同 epic result：未执行真实 GitHub Enterprise/Actions/真实模型 consume。

## Delivery

- 分支：`feat/competitor-c1-c4`；基线：`6753c620d51a3789075269561015d18a2bf86978`。
- 本地提交：`feat(github): 实现 C1–C4 受控同步与编排交接`；未 push、未创建 PR/tag/release。
- GitHub Issue：#38（Story 6.1）；维护者需在评审后移除 `autopilot:paused` 并决定是否解除 `hitl` 后才允许 Autopilot 领取。

## Final Summary

~~~json
{
  "result": "_bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/tickets/story-shared-github-ops-and-pr-checks-result.md",
  "status": "built",
  "blocked_reason": null,
  "unverified_risks": [
    "真实 GitHub Enterprise/Actions/真实多代理 consume 未在本机执行。",
    "pr-checks 的 60 秒短等待与 15 秒单次命令超时不等同于严格总墙钟上限。"
  ]
}
~~~
