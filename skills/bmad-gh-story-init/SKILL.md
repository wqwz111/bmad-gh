---
name: bmad-gh-story-init
description: 'Validate and connect BMad''s issue-first ticket tree to GitHub Issues: sets up Sofia''s GitHub store, adopts a legacy v2 issue map without duplicates, installs and enables the default BMAD Autopilot integration, validates existing live Issue mappings, and fails closed on local-only tickets. Never publishes local-first tickets. Idempotent: safe to re-run. Use when the user asks to initialize or validate GitHub for BMad tickets, or to adopt a legacy v2 issue map.'
---

# Story Init: Issue-first GitHub Validation & Store Initialization

BMad v7 keeps the backlog as a ticket tree that Sofia (`bmad-agent-po`) plans and slices. Under the unified Intake
contract, every formal epic container, story, spike, bug and backlog ticket must first have a live GitHub Issue in
`issueRepo`; the accepted local ticket is the planning working copy and records `tracker_id`, `remote`,
`origin`, `admitted_at` and `admitted_from_hash` in frontmatter. Pure local scratch/planning drafts are not
formal tickets.

bmad-gh builds on that store instead of keeping its own issue map. This skill:

1. Checks the ticket tree exists
2. Sets up Sofia's GitHub store, if it is not set up yet
3. Adopts a legacy v2 issue map, so no story gets a second issue
4. Installs and enables the unified BMAD Autopilot workflow, policy, and scripts by default; existing explicit configuration is preserved
5. Validates that every formal ticket already has a matching live Issue in `issueRepo`
6. Fails closed on local-only or cross-repository tickets; it never creates missing Issues

It is **idempotent**: safe to re-run whenever tickets were added.

**IMPORTANT:** Run this skill from the main checkout, on the main branch.

---

## On Activation

In Codex or OpenCode, invoke this skill by name: `bmad-gh-story-init`.

Invoke the `bmad-gh-story-context` skill, and tell it the store may not be set up yet. It resolves
`{project-root}`, `{output_folder}`, `{tickets}`, `{store}`, `{code_repo}`, `{issue_repo}` and
`{repo-flag}`, running `resolve-repo.mjs --allow-unconfigured`. `issueRepo` owns all published issue data;
`codeRepo` owns branches, worktrees, PRs and CI. When `needs_store_setup` is true, continue to Phase 2 and
re-resolve the context without `--allow-unconfigured` after Sofia configures the store.

---

## Pre-flight Checks

1. **`gh` is authenticated, version 2.94 or later** (Sofia's store needs sub-issues and blocked-by): `gh auth status` and
   `gh --version`. If not authenticated, STOP and tell the user to run `gh auth login`. If older, STOP and tell the user
   to update `gh`.
2. **Main checkout, not a worktree:** if `git rev-parse --git-dir` differs from `git rev-parse --git-common-dir`, STOP
   and tell the user to run this from the main checkout.
3. **Main branch:** if `git branch --show-current` is not the main branch, warn the user and ask whether to proceed.
   HALT and wait for the answer.
4. **Pull latest:** `git pull --rebase`.
5. **跨仓访问：** Run `gh repo view {code_repo} --json nameWithOwner,url`. If it fails or resolves a different
   repository, HALT before publishing. When the store is configured, also run
   `gh repo view {issue_repo} --json nameWithOwner,url`; if `needs_store_setup` is true, continue to Phase 2
   first and validate both repositories after Sofia configures the store. Do not write issue data to `codeRepo`,
   and do not create branches or PRs in `issueRepo`.

---

## Phase 1: The Ticket Tree

Run `{tickets} status`.

- **It fails with "no active initiative"**: several containers exist and none is active. Ask the user which one to use,
  and tell them to set it in `_bmad/custom/config.user.toml`:
  ```toml
  [core]
  active_initiative = "initiative-<slug>"
  ```
  HALT.
- **It fails another way, or lists no tickets:**
  - If legacy planning files are still in place (an `epics.md` or `sprint-status.yaml` under `{output_folder}`, outside
    an archive folder), HALT: "bmad-gh requires BMad v7 (v7.2.1 or later) with a v7 ticket tree. This project still
    contains legacy planning files; bmad-gh is not compatible with BMad v6. Upgrade BMad and create the v7 ticket tree
    first, then re-run Story Init."
  - Otherwise HALT: "There are no tickets yet. Plan them with Sofia (`bmad-agent-po`), then re-run Story Init."

---

## Phase 2: Sofia's GitHub Store

- **`{store}` is `github`**: the store is set up. Continue.
- **Anything else**: invoke the `bmad-agent-po` skill and ask it to **set up the ticket store: GitHub Issues for this
  repository`, targeting `issueRepo` with `repoFlag`, and to run the store's `setup` verb, which creates the type and
  status labels in `issueRepo`. Relay Sofia's questions
  to the user; never answer them on the user's behalf. When she is done, invoke the `bmad-gh-story-context` skill
  again, without the exception this time: it HALTs if the store is still not `github`, and otherwise gives the store's
  `{repo-flag}`.

If another store held published tickets (Jira, Linear, ...), tell the user that switching stores does not move them, and
ask whether to continue. HALT and wait for the answer.

---

## Phase 3: Adopt Legacy v2 Issues

A legacy v2 issue map (`github-issue-map.json`) recorded one issue per story. Those issues must be linked to their
BMad v7 tickets **before** Sofia publishes, or she would file every story a second time.

1. Find the map: `git ls-files "*github-issue-map.json"`. It may be in an archive folder or in the old implementation
   artifacts folder.
2. **None found**: skip to Phase 4.
3. **Several found**: ask the user which one belongs to the active initiative. HALT and wait for the answer.
4. Invoke the `bmad-gh-story-sync` skill and ask it to **adopt the legacy v2 issues from `<map path>`**. It previews
   the adoption, waits for the user's approval, then links each legacy story `<N>-<M>` to ticket `<N>.<M>`, swaps the
   legacy `status:*` labels for the store's, mirrors status and assignees, and commits the ticket files.
5. If it reports `unmatched` entries, show each `ref` with its issue (`tracker_id`): those stories have no ticket with
   that ref in the active initiative (renumbered or removed). Their issues were left untouched. Ask the user to match
   each by hand: `{tickets} find "<title words>"`, then set `tracker_id` and `remote` on it by asking Sofia. Never
   create a new issue for them.
6. **Retire legacy v2 leftovers.** Ask the user, one question for all three, which to do:
   - Delete the map: `git rm "<map path>"`, then `git commit -m "chore(bmad-gh): retire the legacy issue map"` and
     `git push`.
   - Delete the legacy status labels: `gh label delete <name> {repo-flag} --yes` for `status:backlog`,
     `status:ready`, `status:in-progress`, `status:review`, `status:done`. Check first that no open issue still uses
     them: `gh issue list {repo-flag} --state open --label <name> --json number`.
   - Close the legacy epic milestones (`Epic <N>: <title>`) whose issues are all closed. `<issues-repo>` is the store's
     `OWNER/REPO` when it sets one, else the checkout's (`gh repo view --json nameWithOwner --jq .nameWithOwner`):
     `gh api "repos/<issues-repo>/milestones" --jq '.[] | select(.title | startswith("Epic ")) | {number, title, open_issues}'`,
     then `gh api -X PATCH "repos/<issues-repo>/milestones/<number>" -f state=closed`. Sofia puts initiatives on
     milestones; epics are now parent issues.

   HALT and wait for the answer, then do only what the user approved.

---

## Phase 4: Default BMAD Autopilot Integration

BMAD Autopilot is part of the default bmad-gh initialization path. Run its idempotent installer from the main checkout:

```bash
node "{skill-root}/../bmad-gh-story-setup-autopilot/scripts/install-autopilot.mjs" --project-root "{project-root}"
```

- On a fresh repository, the installer writes `.github/workflows/bmad-gh-autopilot.yml`, all runtime copies under
  `.github/scripts/`, and `_bmad/custom/gh-intake.toml`. The generated policy defaults to `enabled = true`,
  `intake.mode = "auto"`, `consume.mode = "auto"`, `auto_merge = false`, `require_ci_green = true`, and external
  feedback disabled. No separate optional-extension setup call is required.
- Existing policy files are preserved byte-for-byte. A legacy `_bmad/custom/gh-autopilot.toml` keeps working through
  the compatibility loader and is not silently migrated. Existing workflow or script files that differ from the
  canonical copies are reported as `kept` conflicts; never overwrite them unless the user explicitly asks to refresh
  through `bmad-gh-story-setup-autopilot` with `--force`.
- For an explicit opt-out, run the installer with `--disabled` when the user requests it. This sets top-level
  `enabled = false` or creates a disabled policy without adding the workflow. Later Story Init runs preserve that
  disabled policy. Run with `--enable` only when the user explicitly asks to re-enable Autopilot.
- Report the installer JSON (`policy.action`, file actions, and `conflicts`). The installer never creates Issues,
  pushes, or runs workflows. If files were kept because of drift, tell the user to review them with
  `bmad-gh-story-setup-autopilot` before relying on automatic intake.

---

## Phase 5: Validate Issue-first Admission (No Local-first Publication)

Story Init is **validation and store initialization only**. It must never create a GitHub Issue from a local ticket and
must never offer “publish the rest” as a normal path.

1. Run the shared issue-first audit:
   ```bash
   node "{skill-root}/../bmad-gh-autopilot/scripts/autopilot.mjs" audit --strict --project-root "{project-root}"
   ```
   (or `node .github/scripts/bmad-gh-autopilot.mjs audit --strict` when the workflow copy is installed). The audit
   checks epic containers and leaf tickets, live Issue existence, `issueRepo`, `tracker_id`, `remote`, duplicate
   mappings and source metadata.
2. If any formal ticket lacks `tracker_id`/`remote` or its live Issue is missing, HALT and report the exact refs.
   - For a newly planned ticket, create the GitHub Issue first and use the unified intake `admit/materialize` path.
   - Only for historical local-only tickets, the maintainer may explicitly run
     `backfill-legacy-issues --dry-run`, review the plan, then run it with explicit confirmation. That capability is
     one-time, is never called by Story Init, and must be closed after migration.
3. If a ticket's `remote` points to another repository, HALT; likewise HALT if its Issue is absent/closed
   unexpectedly or `tracker_id` is duplicated. Never migrate, recreate or re-map it silently.
4. **Explicitly exclude accepted external-feedback tickets** (`feedback_accepted: true` or `bmad-gh-feedback:accept` Notes). Accepted external-feedback tickets may carry `feedback_accepted: true` or split Notes containing
   `bmad-gh-feedback:accept`; they already carry live Issue mappings and `tracker_id`/`remote` from the shared
   acceptance core, so never create a second Issue or reset their labels/relations; must never create a second issue.

---

## Phase 6: CI Workflow

If `.github/workflows/bmad-story-sync.yml` exists and still mentions `sprint-status.yaml`, it is a legacy workflow that
is not compatible with BMad v7 and fails on every closed issue. Recommend Story Setup CI (`bmad-gh-story-setup-ci`) to
replace it.

---

## Phase 7: Report

```
=== Story Init Complete ===

Store:       GitHub Issues (<repo>)
Tickets:     <N> validated, <N> missing live Issue
Legacy v2:   <N adopted / none found>   <unmatched: N, if any>
Retired:     <issue map, status:* labels, epic milestones — what the user approved / nothing>
Autopilot:   <installed / unchanged / disabled / kept conflicts: N>

Next steps:
  1. Review `_bmad/custom/gh-intake.toml`, configure the model secrets named by its profiles, and run the strict check
  2. Optional: run Story Setup CI (`bmad-gh-story-setup-ci`) to mark tickets done automatically when their PR merges
  3. Run Story Build (`bmad-gh-story-build`) to build the next ready ticket
```
