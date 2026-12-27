---
title: "本地工单标题正文安全同步与冲突检测结果"
ticket: 2
status: built
interactive: false
review: high
review_model: "继承当前会话模型（deepseek-flash；fresh isolated codex exec / collaboration reviewers）"
baseline_revision: "6753c620d51a3789075269561015d18a2bf86978"
branch: "feat/competitor-c1-c4"
---

# 本地工单标题正文安全同步与冲突检测结果

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E06-REQ-01 | `skills/bmad-gh-story-sync-content/scripts/sync-issue-content.mjs:50,66,186,210,232,398-444`；`_bmad/method/scripts/tickets.py:2937-3010` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs`；真实只读 `sync-issue-content --ticket 6.1 --dry-run/--check`；`npm test` | 通过；title/body 直接来自 `tickets.py body`；本地相对基线变化且远端未变才生成 update；dry-run/check 不写入，check 遇 drift/冲突退出 1；真实 #38 noop |
| E06-REQ-02 | `sync-issue-content.mjs:66-131,224-229,341-444`；`github-core.mjs:172,206,710` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs tests/bmad-gh/sync-github-status.test.mjs`；真实只读容器 dry-run；`npm test` | 通过；`remote_edited`/`both_changed`/`baseline_missing` 与写前 `remote_changed` 均 fail-closed；外部 store repo 显式 `-R`；远端人工编辑不被覆盖；状态同步的 edit 调用不含 `--title`/`--body`/`--body-file` |
| INV-2 | `sync-issue-content.mjs:66-131,186-199,398-452`；`github-core.mjs:127-135` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs`；`npm test` | 通过；dry-run/check/写回复用同一计划；状态文件只保存 SHA-256 与时间戳，不保存正文；冲突不静默覆盖 |
| INV-5 | `github-core.mjs:172,206,540,710`；`sync-issue-content.mjs:250,350-356,412-425` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs`；`npm test` | 通过；issue 调用只针对配置的 store repo 或 checkout repo；remote 与 store repo/number 不匹配时拒绝；不打印正文或 token |
| INV-7 | `sync-issue-content.mjs:22-38,66-131,341-356`；`github-core.mjs:127,172,206,540` | `npx vitest run tests/bmad-gh/sync-issue-content.test.mjs tests/bmad-gh/skills.test.mjs`；`npm test` | 通过；内容同步复用共享 `github-core.mjs` 的 repo/remote 解析、哈希与 gh 环境清理，不另造格式器或第二套 host 语义 |
| OKR-6 | 本 story 归属 `epic-github-sync-control`；S2 覆盖 E06-REQ-01/02 | `uv run _bmad/method/scripts/tickets.py --project-root . trace`；`npm test` | 通过；S2 覆盖关系、OKR-6 与绑定 invariants 在 trace 中 clean |

执行命令摘要：

- `npm run check`：exit 0；28 files checked；无修复或错误。
- `npm test`：exit 0；12 files，641/641 tests passed（588.43s）。
- 真实只读 GitHub 检查：`sync-issue-content --ticket 6.1 --dry-run` 与 `--check` 均 exit 0、repo `wqwz111/bmad-gh`、#38 noop；容器 dry-run 读取 12 个工单、报告 6 个 `baseline_missing`、无写回；未调用 `gh issue edit`。
- 安装副本校验：`.github/scripts/github-core.mjs` 与 `skills/bmad-gh-github-ops/scripts/github-core.mjs` 逐字节一致。
- `git diff --cached --check`：exit 0。

## Review

执行等级：`high`。完整 reviewer target/model/fallback、每路 `Checked:`、分类与 gap sweep 见 [epic-github-sync-control-result.md](../epic-github-sync-control-result.md)。

本 story 相关的确认修复：

- 冷跨文件：重复 `tracker_id` 会破坏状态基线并允许部分写入，现规划前 fail-closed；hostless remote 不再接受其他 host。
- 已知情测试：批量中首项成功后失败需保留首项基线；BOM/不可读文件/状态文件 symlink；父容器不得伪报干净。
- 知情契约：ambient `GH_REPO`/`GH_HOST` 清理；外部 repo 断言；状态同步永不改 title/body。
- fresh gap sweep：无新增停留在本 story 的未修复确认项；C1 相关边界均已通过最终 641 项全量测试。

## Delivery

- 分支：`feat/competitor-c1-c4`；基线：`6753c620d51a3789075269561015d18a2bf86978`。
- 本地提交：`feat(github): 实现 C1–C4 受控同步与编排交接`；未 push、未创建 PR/tag/release。
- GitHub Issue：#39（Story 6.2）；维护者需在评审后移除 `autopilot:paused` 并决定是否解除 `hitl` 后才允许 Autopilot 领取。

## Final Summary

~~~json
{
  "result": "_bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/tickets/story-safe-issue-content-sync-result.md",
  "status": "built",
  "blocked_reason": null,
  "unverified_risks": [
    "C1 首次同步若本地与远端分歧且无本地基线，会按设计报告 baseline_missing，需人工对齐后重新运行。",
    "真实 GitHub Enterprise 与跨机器基线初始化未在本机执行。"
  ]
}
~~~
