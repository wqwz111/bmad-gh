---
title: "Story Build 显式交接所有权与交付集成结果"
ticket: 3
status: built
interactive: false
review: high
review_model: "继承当前会话模型（deepseek-flash；fresh isolated codex exec / collaboration reviewers）"
baseline_revision: "6753c620d51a3789075269561015d18a2bf86978"
branch: "feat/competitor-c1-c4"
---

# Story Build 显式交接所有权与交付集成结果

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E06-REQ-03 | `skills/bmad-gh-story-build/scripts/story-handoff.mjs:81,131,166-180,240-276`；`skills/bmad-gh-story-build/SKILL.md:28-48,168,217,259,273` | `npx vitest run tests/bmad-gh/story-handoff.test.mjs`；`npm test` | 通过；显式 `ownership`/`stop_after` 与默认完整流程；输出已执行/未执行副作用、真实 Git branch/head、分支 ticket 匹配与 legacy v2 分支支持；claim 停止未传 `--worktree` 时为 `worktree: null`/`worktree_ready: false`；不创建 marker |
| E06-REQ-08 (OKR-6) | skills、docs、安装副本、`_bmad-output/initiative-bmad-gh` 工单树、全部新增行为测试 | `npm run check`；`npm test`；`npm run test:opencode-v2`；`resolve_config.py --check`；`autopilot --check`；`tickets.py status/trace`；BMAD validators；`git diff --cached --check` | 通过；版本保持 0.2.0、未实现 C5–C8、未创建 tag/release、未 push/PR/合并 |
| INV-2 | `story-handoff.mjs:99-165,240-276`；`github-core.mjs:172` | `npx vitest run tests/bmad-gh/story-handoff.test.mjs tests/bmad-gh/sync-issue-content.test.mjs`；`npm test` | 通过；局部 complete 前缀、非法枚举与无法验证 branch/head 均结构化失败；不把未执行副作用伪报为已执行；状态/内容同步与交接均无静默覆盖 |
| INV-5 | `story-handoff.mjs:81,131-220`；`github-core.mjs:660,737,172`；`sync-github-status.mjs:803-820` | `npx vitest run tests/bmad-gh/story-handoff.test.mjs tests/bmad-gh/sync-github-status.test.mjs`；`npm test` | 通过；交接只基于显式参数与真实 Git 状态，输出不含 token/密钥；branch/ticket 与 worktree 根目录 fail-closed；事件仓库 host 显式外域拒绝 |
| INV-7 | `story-handoff.mjs:13`；`github-core.mjs`；Autopilot/Story Sync/C1/C4 导入点 | `npx vitest run tests/bmad-gh/skills.test.mjs tests/bmad-gh/github-ops.test.mjs`；`npm test` | 通过；C2 使用共享 Git/CLI 错误语义，C1/C3/C4 与 Autopilot/Story Sync 共用共享 `github-core.mjs`，安装副本逐字节一致 |
| OKR-6 | 本 story 归属 `epic-github-sync-control`；S3 覆盖 E06-REQ-03/08 | `uv run _bmad/method/scripts/tickets.py --project-root . trace`；`npm test` | 通过；S3 覆盖关系、OKR-6 与绑定 invariants 在 trace 中 clean |

执行命令摘要：

- `npm run check`：exit 0；28 files checked；无修复或错误。
- `npm test`：exit 0；12 files，641/641 tests passed（588.43s）。
- `npm run test:opencode-v2`：exit 0；OpenCode v2.6.7；13/13 skills 注册/载荷校验与坏 skill 隔离通过。
- `uv run _bmad/scripts/resolve_config.py --project-root . --check`：exit 0；`ok=true`、`errors=[]`、`warnings=[]`。
- `node .github/scripts/bmad-gh-autopilot.mjs --check`：exit 0；`ok=true`、`mode=auto`。
- `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `trace`：exit 0；新工单树 `problems` 为空、`trace` `clean=true`。
- BMAD validators、安装副本 `cmp` 与 `git diff --cached --check`：均通过。

## Review

执行等级：`high`。完整 reviewer target/model/fallback、每路 `Checked:`、分类与 gap sweep 见 [epic-github-sync-control-result.md](../epic-github-sync-control-result.md)。

本 story 相关的确认修复：

- 冷跨文件与风险专项：handoff 曾接受主检出子目录为 worktree、缺 ticket 或 branch/ticket 不匹配；现均 fail-closed。
- 额外自检：新增 legacy v2 分支（`story/<N>-<M>-*`）兼容回归，避免默认 Story Build 行为回退。
- fresh gap sweep：`stop_after=claim` 未传 `--worktree` 时误把主检出报告为 ready worktree；已改成 `worktree: null`/`worktree_ready: false` 并同步 SKILL Phase 5。
- 未驳回任何经代码核实且属于本 story 的 finding；覆盖缺口见 epic result。

## Delivery

- 分支：`feat/competitor-c1-c4`；基线：`6753c620d51a3789075269561015d18a2bf86978`。
- 本地提交：`feat(github): 实现 C1–C4 受控同步与编排交接`；未 push、未创建 PR/tag/release。
- GitHub Issue：#40（Story 6.3）；维护者需在评审后移除 `autopilot:paused` 并决定是否解除 `hitl` 后才允许 Autopilot 领取。

## Final Summary

~~~json
{
  "result": "_bmad-output/initiative-bmad-gh/tickets/epic-github-sync-control/tickets/story-story-build-handoff-contract-result.md",
  "status": "built",
  "blocked_reason": null,
  "unverified_risks": [
    "C2 的 --completed 由调用方声明，脚本只能验证前缀与真实 Git 状态，不能独立证明所有 GitHub 副作用。",
    "真实外部编排器与真实 Codex consume 未在本机执行。"
  ]
}
~~~
