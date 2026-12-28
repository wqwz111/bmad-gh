---
name: bmad-gh-story-review
description: 'Optional extra review of an open story PR: invokes bmad-code-review on the story branch, pushes fixes to the PR, and leaves the ticket in review (merging the PR is what makes it done). Use when the user asks for another code review of the current story or its PR.'
---

# Story Review (optional): `bmad-code-review` + Push

Story Build (`bmad-gh-story-build`) already reviews every ticket: `bmad-build` runs independent reviewers and fixes what belongs to the
change before the PR opens. This skill is the **optional extra pass** BMad describes for `bmad-code-review`: a second
opinion on the open PR, for example after you addressed PR comments, or with a different model.

本轮追加评审产生的任何代码/测试改动仍受仓库固定 TEA gate 约束：push 前必须重跑 `bmad-tea-test-review` 与 `bmad-tea-trace`、修复 CONFIRMED 缺口，并刷新 `{plan_file}` 与 PR 正文中简洁的 `## TEA Gate` 记录。TEA gate 缺失或失败时 fail-closed；只有人工流程中维护者显式 waiver 并同时记录在两处才可绕过。Autopilot 始终拒绝 `WAIVED`。

`bmad-code-review` appends a `## Code Review` block to the ticket's plan and never changes the ticket's status. The ticket
stays in review: **merging the PR makes it `done`**, through Story Sync (`bmad-gh-story-sync`) or the Story Sync CI
workflow. Story Sync records a manual close only when the user explicitly approves it with `--accept-closed`. Review is completed by the agent independently; merge approval is a human or policy gate, and Autopilot may auto-merge when `auto_merge` and its guardrails allow it.

**IMPORTANT:** Run this skill from the ticket's worktree (created by Story Build), not from the main checkout.

---

## On Activation

In Codex or OpenCode, invoke this skill by name: `bmad-gh-story-review`.

Invoke the `bmad-gh-story-context` skill. It resolves `{context}` and, from the branch name, the ticket:
`{ticket_key}`, `{ref}`, `{title}`, `{issue_number}` and `{plan_file}`.

---

## Pre-flight Checks

1. **A story worktree:** if `{context}` is not `worktree`, STOP and tell the user this skill runs from a story worktree
   (branch `story/<ticket_key>`).
2. **An open PR exists for this branch:**
   ```
   gh pr view --json number,url,state
   ```
   If there is none, tell the user to run Story Build (`bmad-gh-story-build`) first. If the PR state is not `OPEN`,
   HALT and explain that a merged or closed PR cannot be reviewed; run Story Sync, or start a new branch when more work
   is needed.
3. **Clean worktree:** if `git status --porcelain` lists changes, show them and ask the user to commit, stash, or remove
   them before review. HALT and wait for the answer.

---

## Phase 1: Review with `bmad-code-review`

PR 检查状态与失败摘要由 `bmad-gh-story-pr-check` 提供；需要确认当前 PR 的 CI 结果时，在该 worktree 中运行它，而不是复制 `gh pr checks` 轮询逻辑。

Invoke the `bmad-code-review` skill. Tell it to review the PR for this branch, against the plan `{plan_file}`.

Use `review=medium` for the review (BMAD v7.3+), including high-risk, security, migration,
shared-contract or governance changes. When running BMAD v7.2.1, use the `thorough` compatibility mapping because that
version does not accept `medium`; never pass `medium`/`high` to the v7.2.1 entry. Keep independent review, subagent
capability, and the fixed TEA gates enabled.

If `bmad-code-review` is not installed, HALT and offer to install it the way `{skill-root}/bmod.toml` says this skill was
installed (the BMad Method module).

Its questions and triage decisions belong to the user: relay them, never answer them on the user's behalf.

---

## Phase 2：固定 TEA gate

`bmad-code-review` 完成修复后、任何 push 之前，在当前 worktree 中重跑两个 gate：

1. 以 story、plan 与测试设计为上下文，对新增/修改测试运行 `bmad-tea-test-review`。
2. 以 story/epic 验收条件与需求为覆盖 oracle，对当前 story 范围运行 `bmad-tea-trace`。

确认 test-review 的 `Recommendation` 为 `Approve` 或 `Approve with Comments`，且 trace 的 `gate-decision-*.json` 为 `PASS`，并在配置的 `{test_artifacts}/trace/` 下存在同一 run 的矩阵与 `e2e-trace-summary-*.json`。修复所有 `CONFIRMED` 缺口，重跑验证，并重跑两个 gate 直到通过。如果 TEA 缺失、未配置、执行失败或无法达到 `PASS`，必须 HALT 且不得 push；不得跳过 gate、弱化断言或伪造 `PASS`。只有人工流程中维护者在 `{plan_file}` 与 PR 正文同时记录显式 waiver 才可解除阻塞；Autopilot 不会自动接受 `WAIVED`。

刷新 `{plan_file}` 中简洁的简体中文 `## TEA Gate` 段，记录测试设计路径、test-review Recommendation、trace gate 状态、产物路径、CONFIRMED 修复与重跑证据；不得写入密钥。

---

## Phase 3: Commit, Push and Update the PR

`bmad-code-review` may apply fixes and appends a `## Code Review` block to `{plan_file}`. Check `git status --porcelain`
after the review.

### 如果只有 plan 改动

如果只有 `{plan_file}` 改变，先提交评审记录（不要在此处 push）：

```
git add -- "{plan_file}"
git commit -m "docs({ref}): record code review"
```

### 如果产生了代码/测试改动

按轮次分别提交，并把 plan 的 `## Code Review` 与 `## TEA Gate` 段随最后一轮提交。只有在干净工作树预检确认没有无关文件时才使用 `git add -A`：

```
git add -A
git commit -m "fix({ref}): <specific fix description>"
```

如果 review 后 `git status --porcelain` 为空，跳过提交，但仍必须运行下面的确定性校验。

### 校验 TEA gate 后 push

push 前运行：

```bash
node "{skill-root}/../bmad-gh-story-context/scripts/validate-tea-gate.mjs" \
  --project-root "{project-root}" --worktree "$(pwd)" \
  --plan-file "{plan_file}" --ticket-ref "{ref}" \
  [--allow-manual-waiver]
```

仅当维护者在当前人工会话中明确批准 waiver、且 plan 已写入结构化原因/批准人/日期/范围时才传 `--allow-manual-waiver`。脚本必须退出 0 并返回 `status=pass` 或 `status=waived`；否则 HALT，不得 push。校验通过且存在本地提交时再执行 `git push`。

### Update the PR

When commits were pushed, update the PR:

1. Regenerate the change summary from the full branch diff: `git diff --stat origin/main...HEAD`.
2. Read the current PR body: `gh pr view --json body --jq '.body'`.
3. 用更新后的摘要替换 `## Changes`，并从 plan 刷新简洁的 `## TEA Gate` 段，保留其他所有段落：
   `gh pr edit <number> --body "<updated body>"`.
4. Add a PR comment that summarizes what the review found and what was pushed (code fixes, a plan-only review block,
   or remaining action items):
   ```
   gh pr comment <number> --body "## Code Review Fixes

   Results from bmad-code-review:
   <brief list of what changed>

   ---
   _Reviewed via BMad workflow_"
   ```

### Report

**All findings resolved:**
```
=== Code Review Complete ===

Ticket:  {ref} - {title}
Branch:  story/<ticket_key>
PR:      <pr_url>
Result:  PASSED - ready for merge

The ticket stays in review until the PR is merged by a maintainer or by Autopilot when `auto_merge` and guardrails allow it.

Next steps:
  1. Review the PR on GitHub when a human gate applies: <pr_url>
  2. Merge when satisfied, or let Autopilot evaluate `auto_merge` (this closes issue #{issue_number})
  3. Run Story Sync (`bmad-gh-story-sync`) from the main checkout, unless the Story Sync CI workflow is installed
```

**Action items remain:**
```
=== Code Review Incomplete ===

Ticket:  {ref} - {title}
Branch:  story/<ticket_key>
Result:  ACTION ITEMS REMAIN

Fixes applied so far have been pushed. Remaining findings are in the plan's Code Review block.

Next steps:
  1. Run Story Build (`bmad-gh-story-build`) in this worktree with the remaining findings as the intent, or fix them directly
  2. Run Story Review (`bmad-gh-story-review`) again if you want another pass
```
