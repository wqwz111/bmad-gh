---
name: bmad-gh-story-build
description: 'Build one BMad ticket end-to-end with GitHub: pick the next ready ticket (or use the current story worktree), claim its GitHub issue, create or reuse a git worktree, invoke bmad-build to plan, implement and review it, then push and open a PR that closes the issue. Use when the user asks to build, implement or develop the next story or a specific ticket on GitHub.'
---

# Story Build: GitHub + Worktree around `bmad-build`

`bmad-build` is BMad's implementation flow: it plans one ticket, implements it, reviews it with independent reviewers,
fixes what belongs to the change, marks its plan `built`, and commits locally. It does not claim the ticket on GitHub,
create a worktree, push, or open a PR. This skill adds exactly those parts:

1. Load config and detect the working context (main checkout or existing story worktree)
2. Sync the ticket tree with GitHub
3. Pick the ticket (from the branch name, the user's request, or the next ready ticket)
4. Check it is ready and published
5. Claim its GitHub issue (`in-progress` acts as the cross-agent lock)
6. Create or reuse the ticket's git worktree
7. Invoke `bmad-build` on the ticket
8. Push the branch, open the PR (`Closes #N`), and move the issue to `review`

This skill is safe to run from the main checkout **or** from inside a `story/<ref>-<slug>` worktree, so it composes with
orchestrators that spawn agents in pre-created worktrees.

BMad recommends a **fresh chat** for each `bmad-build` run. Start this skill in a new session when you can.

---

## External Orchestrator Handoff Contract

外部编排器可以在每次调用时显式传 `ownership=bmad-gh|caller` 与 `stop_after=claim|worktree|build`。默认不传参数时，保持原有完整 Story Build 流程（claim → worktree → build → open PR → review）。

| 参数 | 取值与默认 | 语义 |
|---|---|---|
| `ownership` | `bmad-gh`（默认）或 `caller` | `bmad-gh` 拥有后续 bmad-gh 阶段；`caller` 声明在停止点后由外部编排器接管未执行副作用。 |
| `stop_after` | `claim`、`worktree`、`build`；默认无停止点 | `bmad-gh` 在指定阶段完成后停止，不再执行后续副作用。`ownership=caller` 未写 `stop_after` 时默认在 `build` 后交接。 |

- **仅本次调用生效：** 不读取或写入 `.bmad-ci-handled`、状态文件、环境变量等持久化 marker。所有权只能来自本次显式参数；非法枚举、互相矛盾的参数或无法验证的 branch/head 必须 HALT，且不得产生后续 GitHub 副作用。
- **结构化输出：** 在每个停止点或完整流程结束时运行：

  ```bash
  node "{skill-root}/scripts/story-handoff.mjs" --ticket <ref> --issue <n> --ownership <owner> \
    [--stop-after <stage>] --completed <id,id> --branch <branch> \
    --head <sha> --worktree <path>
  ```

  输出 JSON 包含 `ownership`、`stop_after`、`ticket`、`worktree`、`branch`、`head`、`side_effects.executed`、`side_effects.unexecuted`、`caller_actions` 与 `next_owner`。`branch` 与 `head` 由真实 Git 状态校验；不得伪造。
- **停止点：** `stop_after=claim` 在 Phase 5 领取后停止；`stop_after=worktree` 在 Phase 6 准备 worktree 后停止；`stop_after=build` 在 Phase 7 构建并确认 plan `built` 后停止。停止时输出结构化 JSON 并 HALT，不执行 Phase 8 的 push/PR/review 状态写入。
- **默认行为不变：** 未传参数时继续完整流程；结束时仍输出结构化 JSON，其中 `ci-check`、`merge-pr`、`sync-status` 由维护者或 Autopilot 负责。

---

## On Activation

In Codex or OpenCode, invoke this skill by name: `bmad-gh-story-build`.

Invoke the `bmad-gh-story-context` skill. It resolves `{project-root}`, `{worktree_root}`, `{tickets}`, the store's
`{repo-flag}` and status labels (`{status-backlog}`, `{status-in-progress}`, `{status-review}`), `{context}`, and, in a
story worktree, the branch's ticket. It HALTs when BMad v7 or Sofia's GitHub store is missing.

---

## Phase 1: Check the Worktree Context

First read any explicit `ownership` and `stop_after` parameters supplied by the caller. Do not invent them from files, labels, or environment variables. When `ownership=caller`, remember that every side effect after the selected stop point belongs to the caller.

| `{context}` | Branch | Worktree in Phase 6 |
|---|---|---|
| `main` | the repository's main branch | Create or reuse one |
| `worktree` | `story/<…>` | Reuse the current one |
| `other` | any other branch | HALT |

If `{context}` is `other`, print and HALT:
```
Current branch is `<branch>`. Story Build expects the main branch or a story/<ref>-<slug> branch.
Switch to the main checkout (or to the story worktree you want to continue) and re-run.
```

---

## Phase 2: Sync First

- **`{context}` is `main`:** invoke the `bmad-gh-story-sync` skill and let it finish, then continue here. This is
  required, not just fresh: on a tracker store `tickets.py next` refuses to run until GitHub state was mirrored.
- **`{context}` is `worktree`:** run `git fetch origin` and warn once:
  ```
  ⚠ Running from worktree `<branch>`. Ticket files here may lag the main branch.
    If PRs were merged since this worktree was created, run Story Sync (`bmad-gh-story-sync`) from the main checkout first.
  ```
  The GitHub issue is checked live in Phase 5, so cross-agent coordination stays correct.

---

## Phase 3: Pick the Ticket

**`{context}` is `worktree`:** the context skill already resolved the ticket from the branch name: `{ref}`, `{type}`,
`{title}`, `{state}`, `{issue_number}`, `{plan_file}` and `{ticket_key}`. Continue with Phase 4.

**`{context}` is `main`:** determine `{ref}`, first match wins:

1. **The user named a ticket** ("build 1.3", a ticket file, or a title phrase): use it as `{ref}`.
2. **Otherwise, the next ready ticket:**
   ```
   {tickets} next --synced
   ```
   Take the first `ready_to_start` row in build order whose `assignee` is empty. If there is none, HALT and say what
   the tree holds instead:
   - `ready_to_refine` rows → "Ticket <ref> needs refining first: ask Sofia (bmad-agent-po) to refine it."
   - `in_progress` rows → name them: other agents are building them.
   - `blocked` rows → name each with its `waiting_on` or `blocked_reason`.
   - nothing → "No ticket is ready to start."

Then resolve it:
```
{tickets} find <ref>
```
A non-zero exit: show its error and HALT. From the output take:
- `{ref}` — find's `ref`; `{type}` — `story`, `spike` or `bug`; `{title}`; `{state}`; `{plan_file}` — find's `plan`.
- `{issue_number}` — find's `tracker_id`.
- `{ticket_key}` — the branch suffix. `<ref>-<slug>`, where `<slug>` is `{title}` in kebab-case, cut to 40 characters at
  a word boundary: `1.2-remove-from-cart`, or `3-remove-from-cart` in a standalone epic. When `{ref}` is a file name (a
  backlog ticket, for example), `{ticket_key}` is the file's stem instead: `bug-login-crash`.

---

## Phase 4: Check the Ticket Is Ready and Published

1. **Published:** if `{issue_number}` is empty, the ticket is not on GitHub yet. HALT:
   ```
   Ticket {ref} ({title}) has no GitHub issue yet. Ask Sofia (bmad-agent-po) to publish it, then re-run Story Build.
   ```
2. **Not blocked:** for a ticket the user named, check `{tickets} next --synced` (in a worktree, `{tickets} next`
   without `--synced` reads the worktree's copy; skip the check if it refuses). If `{ref}` is in `blocked`, HALT without
   claiming:
   ```
   === Ticket Blocked ===

   Ticket {ref} - {title} waits on: <waiting_on, blocked_reason, or unknown>

   Build those first, or name another ticket: "build <ref>".
   ```
   `tickets.py` counts a prerequisite as met once it reaches review, so parallel work is never held back by numbering
   alone.
3. **Not finished:** if `{state}` is `done` or `dropped`, HALT and say so — unless the user's request carries new
   intent for this ticket (for example "address these review findings"); then continue.
4. **External feedback isolation:** run the shared guard before claiming:
   ```bash
   node "{skill-root}/scripts/feedback-guard.mjs" --issue {issue_number} --project-root "{project-root}"
   ```
   Exit 0 continues; any non-zero exit (including `blocked: true` with `unaccepted_external_feedback`) means the issue
   is not accepted for Story Build. Print the JSON reason and HALT without claiming, labelling, creating a worktree or
   touching the ticket tree. The guard respects disabled `[external_feedback]` and trusted `accepted: true` markers.

---

## Phase 5: Claim the Issue

Check the issue live, then flip its label. The label is the cross-agent lock:

```
gh issue view {issue_number} {repo-flag} --json state,labels,assignees
```

- Closed → HALT: the ticket is finished or dropped on GitHub; run Story Sync (`bmad-gh-story-sync`).
- Labelled `{status-in-progress}` or `{status-review}` and assigned to someone else, with `{context}` `main` → another
  agent holds it. HALT and suggest another ticket.

```
gh issue edit {issue_number} {repo-flag} --remove-label "{status-backlog}" --remove-label "{status-review}" --add-label "{status-in-progress}" --add-assignee "@me"
```

Both other status labels are removed: a ticket claimed again from `review` (to address findings) must not keep two.

Do not write ticket files on the main branch: the next Story Sync mirrors the new state.

**Stop after claim:** if `stop_after=claim`, run `{skill-root}/scripts/story-handoff.mjs` with the current ticket, issue, planned branch (and planned `--worktree` when known), actual Git head and `--completed claim-issue`, then print its JSON and HALT. Without a worktree path, the JSON reports `worktree: null` and `worktree_ready: false`. Do not create a worktree or push anything.

---

## Phase 6: Git Worktree

### `{context}` is `worktree`

Reuse it. Print:
```
Reusing worktree: <git rev-parse --show-toplevel>
Branch:           story/{ticket_key}
Issue:            #{issue_number} — {status-in-progress}
```

### `{context}` is `main`

1. Check for an existing worktree or branch, in current form (`story/{ticket_key}`) and, for a migrated ticket,
   legacy v2 form (`story/<N>-<M>-*`). If a legacy branch exists, use its suffix as `{ticket_key}` from here on:
   ```
   git worktree list
   git branch --list "story/{ticket_key}"
   git ls-remote --heads origin "story/{ticket_key}"
   ```
   - **Worktree exists** → reuse it.
   - **Branch exists (locally or remotely), no worktree** →
     ```
     git fetch origin "story/{ticket_key}" 2>/dev/null || true
     git worktree add "{worktree_root}/story-{ticket_key}" "story/{ticket_key}"
     ```
   - **Neither exists** →
     ```
     git worktree add "{worktree_root}/story-{ticket_key}" -b "story/{ticket_key}"
     ```
   If `git worktree add -b` fails because another agent just created the branch, retry without `-b`. If that also
   fails, the ticket is being worked on elsewhere: tell the user and HALT.
2. Change into the worktree and run every later command from there. Re-resolve `{project-root}` (the nearest folder
   containing `_bmad/`, else the main checkout) and `{plan_file}` (run `{tickets} find {ref}` again) so they point
   inside the worktree.
3. Print:
   ```
   === Worktree Ready ===

   Ticket:    {ref} - {title}
   Branch:    story/{ticket_key}
   Worktree:  {worktree_root}/story-{ticket_key}/
   Issue:     #{issue_number} — {status-in-progress}
   ```

**Stop after worktree:** if `stop_after=worktree`, run `{skill-root}/scripts/story-handoff.mjs` with `--completed claim-issue,prepare-worktree`, the worktree path, actual branch and actual head; print its JSON and HALT. Do not invoke `bmad-build`.

---

## Phase 7: Build the Ticket with `bmad-build`

Invoke the `bmad-build` skill with the ticket ref:

```
Build ticket {ref}.
```

If the user's request carries its own intent for this ticket (for example review findings to address), pass that
intent, followed by `{plan_file}` as context. If `bmad-build` is not installed, HALT and offer to install it the way
`{skill-root}/bmod.toml` says this skill was installed (the BMad Method module).

While `bmad-build` runs:
- Its questions and checkpoints belong to the user. Relay them; never answer them on the user's behalf.
- It checks that the tree is clean and the branch fits the ticket: the `story/{ticket_key}` branch carries the ref.
- It commits locally and does not push. Leave its commits as they are.
- When it finishes, it offers next actions such as creating a pull request. Do not take that offer: Phase 8 opens the PR
  with the issue link.

After `bmad-build` exits, read the frontmatter `status` of `{plan_file}`:

- **`built`** (or `done`) → continue to Phase 8.
- **Anything else** (the user approved the plan and stopped, or `bmad-build` halted for an intent gap or a failure) → do
  not push. Print and stop:
  ```
  === Story Build Paused ===

  Ticket:  {ref} - {title}
  Plan:    {plan_file} (status: <status>)
  Branch:  story/{ticket_key}
  Issue:   #{issue_number} — {status-in-progress}

  Resume with Story Build (`bmad-gh-story-build`) from this worktree; bmad-build picks the plan up where it stopped.
  ```

Then check `git status --porcelain`. If `bmad-build` left files uncommitted, show them and ask the user whether to commit
them, discard them, or leave them out of the PR. HALT and wait for the answer.

**Stop after build:** if `stop_after=build` (including `ownership=caller` with no explicit stop point), confirm the plan is `built`, run `{skill-root}/scripts/story-handoff.mjs` with `--completed claim-issue,prepare-worktree,build`, the actual branch and head, print its JSON and HALT. Do not push, open a PR, or move the issue to review.

---

## Phase 8: Push and Open the PR

Invoke the `bmad-gh-story-open-pr` skill with `{ref}`, `{type}`, `{title}`, `{ticket_key}`, `{issue_number}`, and
`{plan_file}`. It pushes the branch, opens the PR (or comments on the existing one), syncs labels, and moves the issue to
`{status-review}`.

---

## Phase 9: Report

Run `{skill-root}/scripts/story-handoff.mjs` once more for the completed flow (without `--stop-after`) so the final output includes the structured side-effect ownership, actual branch and head. Default `ownership=bmad-gh` keeps `ci-check`, `merge-pr`, and `sync-status` with `maintainer-or-autopilot`.

```
=== Story Built ===

Ticket:  {ref} - {title}
Plan:    {plan_file}
Branch:  story/{ticket_key}
PR:      <pr_url>
Issue:   #{issue_number} — {status-review}
Labels:  <shared label set>

Next steps:
  1. Review the PR on GitHub. bmad-build has already reviewed and fixed the change.
  2. Optional: run Story PR Check (`bmad-gh-story-pr-check`) to inspect the current PR checks and failure summaries.
  3. Optional: run Story Review (`bmad-gh-story-review`) in this worktree for an extra review pass (for example after addressing PR
     comments, or with a different model).
  4. Merge the PR when satisfied. It closes issue #{issue_number}.
  5. Run Story Sync (`bmad-gh-story-sync`) from the main checkout, unless the Story Sync CI workflow is installed.
```
