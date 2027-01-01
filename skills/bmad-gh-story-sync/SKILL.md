---
name: bmad-gh-story-sync
description: 'Mirror GitHub issue state into BMad''s ticket tree on the main checkout: tickets whose issue a merged PR closed become done, status labels and assignees sync back, finished epics are reported, and merged story worktrees and branches are cleaned up. Also installs the CI workflow for same-repository and independent issue repositories, including the optional minimal issue-repository event bridge. Use when the user asks to sync BMad with GitHub, or just merged a story PR, or when Story Build, Story Init or Story Setup CI invokes it.'
---

# Story Sync: GitHub → Ticket Tree (on main) + Worktree Cleanup

Sofia's GitHub store keeps each ticket's state on its issue: a status label (`backlog`, `in-progress`, `review` by default)
while it is open, and closed once it is done or dropped. The ticket tree only learns that state when someone mirrors it.
This skill mirrors it with `tickets.py mirror`, the same writes Sofia's Tracker sync makes, so `tickets.py next --synced`
and Sofia's board see what GitHub shows.

Issue-first 约束：正式工单必须先有 live GitHub Issue，接纳后本地 BMAD 工单树继续作为规划内容工作副本。Story Sync 只同步已接纳映射，绝不从本地工单补建或发布 Issue；缺失 live Issue、`remote` 不匹配、重复 `tracker_id` 或未接纳外部反馈均作为错误/阻断项报告，并保持零写入。统一 Intake 的状态归约以 live Issue、可信评论控制事件、公开标签、assignee 与 PR 证明为准，Story Sync 继续负责把完成/放弃与状态镜像到本地树。

It writes only `tracker_status` and `assignee` in ticket files (and `tracker_id` and `remote` when adopting a legacy v2
issue map). It never writes a plan's `status`, which belongs to `bmad-build`.

状态同步永不修改 Issue 标题或正文。需要把本地工单 refine 后的 title/body 单向同步到 GitHub 时，使用独立的 `bmad-gh-story-sync-content`；它复用 `tickets.py body`，支持 dry-run、check 与远端编辑冲突检测。

**By default, a ticket becomes `done` only when a merged PR closed its issue.** An issue closed any other way waits for
the user; `--accept-closed` records the user's explicit decision to accept it.

The `bmad-story-sync` GitHub Actions workflow runs this skill's script for one closed issue, so it makes the same
writes. Both are idempotent, so running both is fine. Same-repository installs keep the existing `issues.closed`
completed guard. When `{same_repo}` is false, the code-repository workflow also accepts `workflow_dispatch`
(single issue or full sync), an hourly cross-repository `schedule` (same-repository schedules exit without writing),
and a validated `repository_dispatch` from the optional issue-repository bridge. GitHub Actions cross-repository runs
receive `TICKET_ISSUE_TOKEN` only in the issue operation step, use the code-repository token only for `codeRepo` and
PR proof, and fail closed instead of falling back to `GITHUB_TOKEN` for `issueRepo`.

**IMPORTANT:** Run this skill from the main checkout, on the main branch.

---

## On Activation

In Codex or OpenCode, invoke this skill by name: `bmad-gh-story-sync`.

Invoke the `bmad-gh-story-context` skill. It resolves `{project-root}`, `{repo-flag}` and `{same_repo}`, and HALTs
when BMad v7 or Sofia's GitHub store is missing. It also resolves `{code_repo}` and `{issue_repo}`; issue status,
labels and assignees come from `issue_repo`, while PR and CI evidence always comes from `code_repo`.

When the calling skill asked to **install the CI workflow**, do only [Install the CI Workflow](#install-the-ci-workflow)
at the end of this file, then return to it.

---

## Pre-flight Checks

1. **Main checkout, not a worktree:** if `git rev-parse --git-dir` differs from `git rev-parse --git-common-dir`, STOP and
   tell the user to run this from the main checkout.
2. **Main branch:** if `git branch --show-current` is not the repository's main branch, warn the user and ask whether to
   proceed. HALT and wait for the answer.
3. **Pull latest** (brings in CI-written ticket files): `git pull --rebase`.
4. **`gh` is authenticated:** `gh auth status`.

---

## Phase 1: Mirror GitHub into the Tree

From `{project-root}`, run:

```
node "{skill-root}/scripts/sync-github-status.mjs"
```

The script resolves the same normalized repository boundary as Story Context. It reads issue state and labels from
`issueRepo`, and obtains **合并证明** only from a merged PR in `codeRepo`: the PR must target the code repository's
default branch, remain in the same code repository (not a fork or cross-repository PR), match the closing event's
head branch and commit, and contain a closing reference bound to `issueRepo#<number>`.

For a cross-repo store on the same GitHub host, the PR body must use `Closes owner/repo#N` (GitHub's closing
keywords do not accept a hostname prefix; the host is bound by `issue_repo` and `remote`). Unqualified
`Closes #N` is interpreted in `codeRepo` and does not prove completion of an `issueRepo` ticket. Every published
ticket's `remote` must match `issueRepo`; a mismatched or missing cross-repo `remote` fails the run before any local
or remote write. Dry-run and write-back calculate the same plan and merge proof.

When `--event-repo` is supplied, compare it with `issueRepo` before reading an issue. If it does not match, skip with
an explicit `skipped` reason and no issue reads or writes.

The workflow uses two internal script modes: `--workflow-plan` resolves the repository boundary and validates the
GitHub event without calling GitHub, and `--dispatch` accepts only an exact four-field `repository_dispatch` payload
(`kind: story-sync`, `event_repo`, positive integer `issue`, `state_reason: completed`), re-reads the live issue in
`issueRepo`, and requires `CLOSED` plus `COMPLETED` before any write. Malformed, tampered, non-completed, or
wrong-repository events return a structured skip and perform zero writes. On GitHub Enterprise Server hosts, the
script maps the selected scope token to `GH_ENTERPRISE_TOKEN` and `GH_HOST`; GitHub.com and `*.ghe.com` use
`GH_TOKEN`. Event bridges on non-`github.com` hosts send a host-qualified `event_repo` so same-named repositories on
different hosts cannot be confused.

`{skill-root}` is this skill's own directory. When a calling skill asked to **adopt legacy v2 issues** from a
`github-issue-map.json` file, add `--adopt-v2 "<map path>"`, and run it with `--dry-run` first: show the user the `adopted` section (issues
linked by ref, unmatched refs, invalid keys, label moves) and the `synced` list, and ask for approval. HALT and wait for
the answer. On approval, run it again without `--dry-run`.

The script refuses a store other than `github`: then tell the user to run Story Init (`bmad-gh-story-init`) and stop.

It prints one JSON report:

| Key | Meaning |
|---|---|
| `synced` | Tickets whose `tracker_status` changed: `ref`, `title`, `tracker_id`, `from`, `to`, and `pr` when it became `done` |
| `needs_decision` | Issues closed as completed without a valid merged-PR proof (manual close, wrong repository, non-default base, fork/cross-repo PR, head mismatch, or wrong closing reference)，以及已接纳外部反馈遇到 not planned 关闭、未通过 merged PR 的 completed 关闭或重开冲突；这些项均不写入本地状态 |
| `missing_issues` | Tickets whose `tracker_id` names no issue |
| `labels_cleaned` | Closed issues whose leftover status labels were removed: tickets' issues, and closed issues that are not tickets |
| `epics_complete` | Epics this run finished: every ticket done or dropped |
| `done_tickets` | Every ticket that is `done` now: `container`, `ref`, `title`, and `branches`, the patterns its story branch matches |
| `changed_files` | The ticket files this run wrote, relative to `{project-root}` |
| `adopted` | Only with `--adopt-v2`: `initiative`, `linked`, `unmatched`, `invalid`, `labels_moved` |

When the sync fails after its preflight checks pass, the script exits non-zero and prints the four
plan fields above plus `status: "failed"`, `retryable`, and an `error` object. `retryable` is `false`
when the rollback left any file unrestored (`changed_files` then lists those unrestored paths);
otherwise the tree is back to its pre-run bytes and the run can be retried safely. `error` holds:

| Key | Meaning |
|---|---|
| `phase` | The stage that failed: `read_tickets`, `github`, `write_files`, or `labels` |
| `message` | The error text (also echoed to stderr) |
| `rollback` | The file transaction result: `restored_files`, `removed_files`, `unrestored_files`, `errors` |

Keep the `changed_files` of every run without `--dry-run` for Phase 6.

## Phase 2: Issues Closed Without a Merged PR

For each `needs_decision` entry, ask:

```
⚠ Issue #<tracker_id> (ticket <ref>: <title>) was closed without a merged PR.

  1. Skip — leave it as is (it may have been closed by accident)
  2. Mark as done — the work was finished another way
  3. Re-open — re-open the issue on GitHub
```

HALT and wait for the answers. Then:
- **Mark as done** → run the script again with `--accept-closed <n,n>` listing those issue numbers.
- **Re-open** → `gh issue reopen <n> {repo-flag}`. The next sync mirrors its label.
- **Skip** → nothing.

已接纳外部反馈工单（叶子文件带 `feedback_accepted: true` 或 `bmad-gh-feedback:accept` Notes）默认保持本地状态：外部标签编辑、not planned 关闭与重开不会回流；只有 merged PR 或维护者显式 `--accept-closed` 才会转 `done`，明确放弃则由维护者使用 `/bmad drop`。出现 `external_feedback_not_planned_close`、`external_feedback_unmerged_close` 或 `external_feedback_reopen_conflict` 时必须先向维护者说明原因并等待显式决定。

If the issue was really abandoned, suggest asking Sofia (`bmad-agent-po`) to drop the ticket instead: she records why.

## Phase 3: Report Missing Issues

For each `missing_issues` entry, warn that ticket `<ref>` names issue `#<tracker_id>`, which does not exist (deleted or
transferred), and suggest asking Sofia to republish it.

## Phase 4: Finished Epics

For each `epics_complete` entry, tell the user the epic's tickets are all done, and recommend, in this order:
1. Run `bmad-retrospective` on the epic.
2. Ask Sofia (`bmad-agent-po`) to close the epic: her closure check closes its parent issue.

Never close the epic's issue here.

## Phase 5: Clean Up Worktrees and Branches

Each `done_tickets` entry lists the `branches` patterns its story branch matches: `story/<ref>-*` (for example
`story/1.2-*`, plus `story/1-2-*` for a legacy v2 branch), or `story/<file stem>` for a ticket named by its file,
such as a backlog ticket.

A pattern alone is not proof: two initiatives can each have a ticket `1.2`. **Clean up a branch only when its PR is
merged.**

1. List worktrees and their branches: `git worktree list --porcelain`. Keep those whose branch matches a pattern of a
   `done_tickets` entry.
2. For each, check its PR (in the checkout's repository, so without `{repo-flag}`):
   ```
   gh pr view "<branch>" --json state --jq .state
   ```
   Continue only on `MERGED`. On `OPEN`, `CLOSED`, or no PR, leave the worktree and the branch alone and report:
   ```
   ⚠ Branch <branch> matches done ticket <ref> (<container>), but its PR is <state / missing> — left alone.
   ```
3. Remove the worktree:
   ```
   git worktree remove <path>
   ```
   If the worktree has uncommitted changes, do NOT force-remove. Report and skip:
   ```
   ⚠ Worktree <path> has uncommitted changes — skipped. Inspect and remove it manually if intended.
   ```
4. Delete the remote branch (the PR merge may have done it already; ignore errors):
   `git push origin --delete <branch> 2>/dev/null || true`
5. Delete the local branch (ignore errors): `git branch -d <branch> 2>/dev/null || true`

## Phase 6: Commit and Push Ticket Files

Commit only the `changed_files` the script reported, from every run in this session. The output folder also holds
planning documents the user may be drafting: never stage the folder itself.

No `changed_files` (CI already mirrored everything): skip the commit. Otherwise, from `{project-root}`:

```
git add -- <changed_files>
git commit -m "chore(sync): mirror GitHub ticket status" -- <changed_files>
git push
```

Naming the files on `git commit` too keeps anything else the user had staged out of this commit.

## Phase 7: Report

```
=== Story Sync Complete ===

Tickets synced: <count>
  - <ref> <title>: <from> → <to>   (issue #<n>, PR #<pr or 'manual-close'>)

Finished epics:  <epic ...> — run bmad-retrospective, then ask Sofia to close it
Labels cleaned:  <N closed issues / 0>
Pending:         issue #<n> closed without a merged PR (if any)

Cleanup: <N> worktrees removed, <N> local and <N> remote branches deleted
Skipped (uncommitted changes): <path> (if any)
Left alone (PR not merged):    <branch> (if any)

Commit: <"chore(sync): mirror GitHub ticket status" pushed | nothing to commit>
```

When nothing changed, print:
```
=== Story Sync Complete ===

Everything is up to date: the ticket tree matches GitHub, and no worktree needed cleanup.
```

When a calling skill invoked this one, return to it after the report.

---

## Install the CI Workflow

Only when a calling skill asked for it (Story Setup CI does). Skip the pre-flight checks and the phases above.

The code-repository workflow, `./assets/bmad-story-sync.yml`, keeps the existing completed `issues.closed` path for
same-repository stores. For an independent `issueRepo`, it adds `workflow_dispatch` (optional issue input; empty means
full sync), an hourly `schedule`, and `repository_dispatch` type `bmad-story-sync-closed`. It runs a copy of
`./scripts/sync-github-status.mjs`, so the script and shared module go into the code repository with it.

1. **Issues in another repository:** continue with the same code-repository installation. Configure the following
   credentials outside the repository; never commit tokens or put them in workflow environment files:
   - **Code repository secret `TICKET_ISSUE_TOKEN`:** fine-grained token limited to `issueRepo` with `issues: write`
     and `metadata: read`. It is injected only into the external issue mirror step; the workflow does not fall back to
     `GITHUB_TOKEN` for an external issue repository. Keep a separate code-repository token/Deploy Key for
     `codeRepo`; `TICKET_SYNC_DEPLOY_KEY` remains optional and is used only as the checkout `ssh-key`.
   - **Optional immediate-event bridge:** copy `./assets/bmad-story-sync-bridge.yml` unchanged into the issue repository
     at `.github/workflows/bmad-story-sync-bridge.yml`
     (`cp "{skill-root}/assets/bmad-story-sync-bridge.yml" <issue-repo>/.github/workflows/bmad-story-sync-bridge.yml`).
     In that issue repository, configure secret `TICKET_BRIDGE_TOKEN` (code-repository `contents: write` only, used
     for `repository_dispatch`) and repository variable `TICKET_BRIDGE_TARGET_REPO` (`[host/]owner/repo`). The relay
     has `permissions: {}`, performs no checkout, never writes an issue, and sends only
     `{kind, event_repo, issue, state_reason}` for a completed close. Without the bridge, maintainers can use
     `workflow_dispatch`, the cross-repository `schedule`, or manual Story Sync.
2. **Existing workflow:** if `.github/workflows/bmad-story-sync.yml` exists:
   - It mentions `sprint-status.yaml`: it is a legacy workflow that is not compatible with BMad v7 and fails on every
     closed issue. Tell the user it will be replaced, and continue.
   - Otherwise ask whether to overwrite it with the latest template. HALT and wait for the answer. If the user declines,
     stop here.
3. **Install all three files, unchanged** (copy them, do not retype them):
   ```
   mkdir -p .github/workflows .github/scripts
   cp "{skill-root}/assets/bmad-story-sync.yml" .github/workflows/bmad-story-sync.yml
   cp "{skill-root}/scripts/sync-github-status.mjs" .github/scripts/bmad-story-sync.mjs
   cp "{skill-root}/../bmad-gh-github-ops/scripts/github-core.mjs" .github/scripts/github-core.mjs
   ```
4. **受保护 `main` 的可选 Deploy Key：** 当仓库要求对 `main` 强制 PR、必需检查或对话解决时，添加仅有该仓库写权限的 Deploy Key，把其 SSH 私钥存入 Actions secret `TICKET_SYNC_DEPLOY_KEY`，并将该 Deploy Key 加入 `Protect main` 规则集（ruleset）bypass 列表。workflow 把 secret 作为 `ssh-key` 传给 `actions/checkout`，随后通过 SSH 推送；未配置 secret 时保持现有 `GITHUB_TOKEN`/HTTPS 行为。不要把私钥写入文件、日志、artifact 或提交信息；怀疑泄露时应轮换或撤销密钥，并同步更新 secret 与规则集 bypass。
5. **Check BMad is committed:** `git ls-files _bmad/scripts/resolve_config.py _bmad/method/scripts/tickets.py
   _bmad/custom/ticketing-store-config.toml` must list all three. Name any that is missing: the workflow fails without
   it.
6. Report:
   ```
Installed .github/workflows/bmad-story-sync.yml, .github/scripts/bmad-story-sync.mjs and
.github/scripts/github-core.mjs

   When an issue is closed as completed, the workflow runs Story Sync's script for that issue. It:
     - Marks the ticket whose tracker_id is the issue done, when a merged PR closed it
     - Removes the issue's status label (also on a closed issue that is not a ticket)
     - Commits and pushes the ticket file to main
     - 配置 TICKET_SYNC_DEPLOY_KEY 时使用 SSH Deploy Key；未配置时保持 GITHUB_TOKEN/HTTPS
     - Warns, and writes nothing, when the issue closed without a merged PR

    Cross-repository stores additionally use TICKET_ISSUE_TOKEN only for issue operations, and
    never fall back to GITHUB_TOKEN for the external issue repository. The optional issue-repo
    bridge uses TICKET_BRIDGE_TOKEN and TICKET_BRIDGE_TARGET_REPO without code checkout or issue writes.

   Commit all three files, and BMad's _bmad/ folder with _bmad/custom/ticketing-store-config.toml. Story Sync
   (`bmad-gh-story-sync`) still cleans up local worktrees and branches, and handles issues closed without a merged PR.
   Re-run Story Setup CI (`bmad-gh-story-setup-ci`) after updating bmad-gh, so the script copy stays current.
   ```
