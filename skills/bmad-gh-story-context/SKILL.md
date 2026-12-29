---
name: bmad-gh-story-context
description: 'Resolve what every bmad-gh skill needs before it starts: BMad''s project root and paths, the worktree root, the settings of Sofia''s GitHub store (repository, status labels), and, on a story branch, the ticket the branch belongs to. Use when another bmad-gh skill invokes it; on its own it changes nothing.'
---

# Story Context: Config, Store and Ticket

The other bmad-gh skills invoke this internal skill by name in Codex and OpenCode, so these steps live in one place.
Users do not call it directly. Resolve each value below, keep it for the calling skill, and return to that skill. Print
nothing unless a step HALTs.

Before selecting a BMAD workflow—especially when deciding whether a config/doc edit or small change uses BMAD, or when
choosing review depth and tracking—read `references/bmad-scenarios.md`. It is the shared scenario guide distributed to
consumer repositories.

---

## Step 1: Project and Paths

1. `{main-checkout}` is the parent of `git rev-parse --path-format=absolute --git-common-dir`.
2. `{project-root}` is the nearest folder containing `_bmad/`, from the working directory upward. In a linked git
   worktree that has no `_bmad/`, it is `{main-checkout}`.
3. Run:
   ```
   uv run "{project-root}/_bmad/scripts/resolve_config.py" --project-root "{project-root}" --key core.output_folder --key modules.bmad-gh.worktree_root --key modules.tea.test_artifacts
   ```
4. From the JSON output:
   - `{output_folder}` — `core.output_folder`, default `{project-root}/_bmad-output`, with `{project-root}` replaced.
   - `{worktree_root}` — `modules.bmad-gh.worktree_root`, default `{project-root}/../{repo-name}-worktrees`. Replace
     `{project-root}` with `{main-checkout}`, and `{repo-name}` (or `{directory_name}`) with the basename of
     `{main-checkout}`. Resolve a relative value against `{main-checkout}`.
   - `{test_artifacts}` — `modules.tea.test_artifacts`，按当前 worktree/project root 解析；该目录专用于 TEA 测试设计、自动化、test-review 与 trace 产物，不得把产物放入源码目录。
   - `{tea_status}` — `modules.tea.test_artifacts` 非空时为 `configured`，否则为 `missing`。此处不 HALT；Story Build、Story Open PR、Story Review 与 Autopilot consume 会在实现或 PR 交付前分别执行 fail-closed/waiver 规则。
5. `{tickets}` stands for `uv run "{project-root}/_bmad/method/scripts/tickets.py" --project-root "{project-root}"`.
6. If the command fails, `uv` is missing, or `{project-root}/_bmad/method/scripts/tickets.py` does not exist, report the
   output and HALT:
   ```
   bmad-gh needs BMad v7 (v7.2.1 or later) with the Method module, and uv. Install uv
   (https://docs.astral.sh/uv/), then run `npx bmad-method` and `bmad setup`. This plugin supports BMad v7
   only and is not compatible with BMad v6.
   ```

---

## Step 2: Sofia's GitHub Store and Code/Issue Repository Boundary

Resolve the issue source and code repository once with the shared helper:

```bash
node "{skill-root}/scripts/resolve-repo.mjs" --project-root "{project-root}"
```

Story Init, before a GitHub store exists, runs with `--allow-unconfigured` so the helper can return
`needs_store_setup: true` instead of halting before Sofia can create the store. Every other skill runs the
command without that flag.

`resolve-repo.mjs` delegates to `github-core.mjs`: a missing store configuration means `repo`; a workspace
configuration is read first and the project layer overrides it; an empty issue repository resolves to the
current checkout, while `OWNER/REPO` and `HOST/OWNER/REPO` are normalized. Invalid or unresolvable values
fail closed before any write.

Take these values from the JSON output:

- `{store}`, `{code_repo}`, `{issue_repo}`, `{issue_repo_qualified}`, `{same_repo}`,
  `{issue_prefix}`, `{closing_reference_supported}`, `{needs_store_setup}`, `{repo_flag}`, and the status labels.
- `{repo-flag}` is `-R {issue_repo}`. Put it on every `gh issue` call and every `gh label` call that manages
  issue labels. Never put it on `gh pr`, `git`, worktree, branch, or CI commands: those always target `{code_repo}`.
- `{issue-prefix}` is empty when `{same_repo}` is true; otherwise it is (`OWNER/REPO`) for GitHub's supported
  closing-keyword syntax and is independent of host. `{issue_repo_qualified}` retains the normalized host
  (and `HOST/OWNER/REPO` for GHE) for identity and display output such as `issue_ref`. GitHub closing keywords
  do not accept a hostname qualifier.
- `{closing_reference_supported}` is false when `issue_repo` and `code_repo` resolve to different hosts.
  Story Open PR must HALT before creating a PR in that case; automatic cross-host issue closing is unsupported,
  and completion requires an explicit manual decision.
- Issue queries, issue labels, milestones, comments, assignees, parent/child and blocked-by relations use
  `{issue_repo}`. Branches, worktrees, PRs, PR labels/comments, CI checks and merges use `{code_repo}`.
- If the helper exits non-zero or returns `ok: false`, HALT with its structured error. Do not guess a repository or
  fall back to an ambient `GH_REPO` / `GH_HOST`.
- If `{needs_store_setup}` is true, only Story Init may continue to its store setup phase. Every other skill HALTs:
  ```
  bmad-gh builds on Sofia's GitHub Issues store. Run Story Init (`bmad-gh-story-init`) first.
  ```
- `{status-backlog}`, `{status-in-progress}`, `{status-review}` come from the same JSON output; defaults are the
  same words.

---

## Step 3: Branch and Ticket

Run `git branch --show-current`:

| Branch | `{context}` |
|---|---|
| the repository's main branch | `main` |
| `story/<ticket_key>` | `worktree` |
| any other branch | `other` |

Stop here unless `{context}` is `worktree` and the calling skill did not pass the ticket itself.

`{ticket_key}` is the branch name without `story/`. It gives the refs to try, in this order:

| `{ticket_key}` | Refs to try |
|---|---|
| starts with `story-`, `spike-` or `bug-`: a ticket named by its file, such as a backlog ticket | `{ticket_key}.md` |
| `<E>.<I>-<slug>`, such as `1.2-remove-from-cart` | `<E>.<I>` |
| `<N>-<M>-<slug>` where `<N>` is a number and `<M>` a number with an optional letter: a legacy v2 branch, or a ticket `<N>` whose title starts with a number | `<N>.<M>`, then `<N>` |
| `<I>-<slug>`: a ticket in a standalone epic, or in an initiative without epics | `<I>` |

For each ref, run:
```
{tickets} find <ref>
```
Accept the first result whose `ref` (or, for a `.md` ref, whose `file`) is exactly the ref you tried. Reject any other
result, and any error: `find` also matches issue numbers and words of a title, and such a match is not this branch's
ticket. If no ref is accepted, HALT:
```
No ticket matches branch story/{ticket_key}, in the active initiative or the backlog.
Check `core.active_initiative`, or name the ticket: "<skill> <ref>".
```

From the accepted result take:
- `{ref}` — its `ref`; `{type}` — `story`, `spike` or `bug`; `{title}`; `{state}`.
- `{issue_number}` — its `tracker_id`.
- `{plan_file}` — its `plan`.
