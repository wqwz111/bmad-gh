---
name: bmad-gh-story-review
description: 'Optional extra review of an open story PR: invokes bmad-code-review on the story branch, pushes fixes to the PR, and leaves the ticket in review (merging the PR is what makes it done). Use when the user asks for another code review of the current story or its PR.'
---

# Story Review (optional): `bmad-code-review` + Push

Story Build (`bmad-gh-story-build`) already reviews every ticket: `bmad-build` runs independent reviewers and fixes what belongs to the
change before the PR opens. This skill is the **optional extra pass** BMad describes for `bmad-code-review`: a second
opinion on the open PR, for example after you addressed PR comments, or with a different model.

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

For high-risk, security, migration or shared-contract changes, use the high review depth when the host supports it (or
the configured thorough equivalent); do not assume the default medium review is sufficient.

If `bmad-code-review` is not installed, HALT and offer to install it the way `{skill-root}/bmod.toml` says this skill was
installed (the BMad Method module).

Its questions and triage decisions belong to the user: relay them, never answer them on the user's behalf.

---

## Phase 2: Commit, Push and Update the PR

`bmad-code-review` may apply fixes and appends a `## Code Review` block to `{plan_file}`. Check `git status --porcelain`
after the review.

### If only the plan changed

If only `{plan_file}` changed, commit it and push so the review block reaches the PR:

```
git add -- "{plan_file}"
git commit -m "docs({ref}): record code review"
git push
```

### If code changes were made

Commit each round separately, including the plan's new `## Code Review` block with the last round. Use `git add -A`
only because the clean-worktree preflight confirmed no unrelated files are present; it now stages only the review's
changes and `{plan_file}`:

```
git add -A
git commit -m "fix({ref}): <specific fix description>"
git push
```

If `git status --porcelain` is empty after the review, skip to Report.

### Update the PR

When commits were pushed, update the PR:

1. Regenerate the change summary from the full branch diff: `git diff --stat origin/main...HEAD`.
2. Read the current PR body: `gh pr view --json body --jq '.body'`.
3. Replace its `## Changes` section with the updated summary, keeping every other section:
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
