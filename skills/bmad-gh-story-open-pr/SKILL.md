---
name: bmad-gh-story-open-pr
description: 'Push a story branch and open (or update) its GitHub PR: closes the ticket''s issue, shares labels between the PR and the issue, and moves the issue to review. Use when Story Build invokes it, or when the user asks to open the PR for the current story worktree.'
---

# Story Open PR: Push + PR + `review`

Opens the pull request for one ticket's branch. Story Build (`bmad-gh-story-build`) invokes this skill once `bmad-build` has built the
ticket. It also runs on its own from a `story/<ref>-<slug>` worktree, for example after finishing a ticket by hand.

## Inputs

A calling skill passes:
- `{ref}` — the ticket ref, e.g. `1.2`
- `{type}` — `story`, `spike` or `bug`
- `{title}`
- `{ticket_key}` — the branch suffix, e.g. `1.2-remove-from-cart`
- `{issue_number}`
- `{plan_file}` — the ticket's `bmad-build` plan

When invoked directly, the ticket comes from the branch name.

---

## On Activation

In Codex or OpenCode, invoke this skill by name: `bmad-gh-story-open-pr`.

Invoke the `bmad-gh-story-context` skill. It resolves `{project-root}`, `{output_folder}`,
`{repo-flag}`, `{issue-prefix}`, `{code_repo}`, `{issue_repo}`, `{same_repo}`,
`{closing_reference_supported}` and status labels, and `{context}`.
If a calling skill passed the ticket (see Inputs),
tell the context skill the ticket is already known; otherwise it resolves the ticket from the branch name.

---

## Phase 1: Check the Inputs

1. When no calling skill passed the ticket: if `{context}` is not `worktree`, HALT:
   ```
   Story Open PR runs from a story worktree (branch story/<ref>-<slug>). Current branch: <branch>.
   ```
   Otherwise use the context skill's `{ticket_key}`, `{ref}`, `{type}`, `{title}`, `{issue_number}` and `{plan_file}`.
2. If `{issue_number}` is empty, HALT: the ticket has no live GitHub Issue. Formal tickets must be admitted issue-first; do not create or publish a local-first ticket through Story Init. Run the unified intake admit/materialize path (or the explicit one-time legacy backfill for historical tickets) before opening a PR.
   Also run `node "{skill-root}/../bmad-gh-story-build/scripts/admission-guard.mjs" --ticket {ref} --project-root "{project-root}"` (or the installed equivalent) and HALT on any non-zero result so the live Issue, `issueRepo`, `tracker_id` and `remote` match before the PR claims a closing reference.
3. If the working tree is not clean (`git status --porcelain`), show the changes and ask the user whether to commit them
   first. HALT and wait for the answer.
4. **固定 TEA gate：** 读取 `{plan_file}`（story result/plan）的 `## TEA Gate` 段落。它必须显示 `PASS` 及 test-design、`bmad-tea-test-review` 和 `bmad-tea-trace` 证据，或人工流程中维护者显式批准的 `WAIVED` 记录（含原因、批准人、日期与范围）。如果该段缺失、仍为 `Blocked`/`Request Changes`/`CONCERNS`/`FAIL`，或声称 `PASS` 却缺少 trace `gate-decision-*.json`，不得 push，必须 HALT：
   ```
   === TEA Gate Blocked ===

   Ticket:  {ref} - {title}
   Plan:    {plan_file}

   请在 Story Build 中运行固定 TEA test-design、bmad-tea-automate/TDD、bmad-tea-test-review 与 bmad-tea-trace 门禁，
   修复 CONFIRMED 缺口并重跑验证。只有人工流程中维护者显式 waiver 并记录在 story result/plan 后才可解除阻塞。
   ```
   TEA 产物必须位于配置的 `{test_artifacts}` 下，绝不能混入源码目录；Autopilot 不会自动接受 `WAIVED`。
5. **确定性校验：** 在 push 前运行：
   ```bash
   node "{skill-root}/../bmad-gh-story-context/scripts/validate-tea-gate.mjs" \
     --project-root "{project-root}" --worktree "$(pwd)" \
     --plan-file "{plan_file}" --ticket-ref "{ref}" \
     [--allow-manual-waiver]
   ```
   仅当维护者在当前人工会话中明确批准 waiver、且 plan 已写入结构化原因/批准人/日期/范围时才传 `--allow-manual-waiver`。命令必须退出 0 且返回 `status=pass` 或 `status=waived`；否则 HALT，不得 push 或创建 PR。
6. **双仓边界：** `codeRepo` 承载分支、PR、PR 标签、PR 评论与 CI；`issueRepo` 承载 issue、issue 标签、状态、
   assignee、评论与关系。所有 `gh pr` 命令和 PR label 命令只使用 `codeRepo`，绝不传 issue 仓库；所有 issue
   命令与 issue label 命令使用 `{repo-flag}`（解析后的 `issueRepo`）。PR 正文的关闭引用必须使用下面的
   `{issue-prefix}` 规则，禁止把同号 issue 解释到另一个仓库。
7. **关闭引用能力：** If `{closing_reference_supported}` is false, HALT before pushing or opening the PR:
   GitHub closing keywords cannot close an issue on another host. Report both repositories and require an explicit
   manual-close decision (`--accept-closed`) after merge.

---

## Phase 2: Push the Branch

```
git push -u origin "story/{ticket_key}"
```

## Phase 3: Check for an Existing PR

```
gh pr view "story/{ticket_key}" --json number,url,state
```

- **已有 open PR**（同一工单重跑）：添加 PR 评论总结新提交（`git log --oneline origin/main..HEAD`），在不覆盖无关人工段落的前提下从 `{plan_file}` 刷新简洁的 `## TEA Gate` 段，然后继续 Phase 4 刷新共享标签集合。
- **No PR, or only a closed one**: continue with Phase 4.

## Phase 4: Build the Label Set

The PR and the issue get the **same labels**, except status labels, which live only on the issue.

1. The issue's labels, without status labels:
   ```
   gh issue view {issue_number} {repo-flag} --json labels --jq '.labels[].name'
   ```
2. File-based labels from the branch diff:
   ```
   git diff --name-only origin/main...HEAD
   ```
   - `*.ts`, `*.tsx` → `typescript`
   - `*.js`, `*.mjs`, `*.cjs` → `javascript`
   - `*.css`, `*.scss` → `css`
   - `*.html` → `html`
   - `.github/**` → `github_actions`
   - `*.md` outside `{output_folder}` → `documentation`
   - `package.json`, `pnpm-lock.yaml` → `dependencies`
   - `*.test.ts`, `*.test.js`, `__tests__/**` → `qa`
3. Merge both into one unique set: the **shared label set**.
4. Create any label of the set the repository lacks (`gh label list --limit 1000 --json name`, compared ignoring case):
   `gh label create <name>`. Never `--force`: it recolours a label the repository already has. When `{same_repo}`
   is false, the PR and the issue are in two repositories: do this once for `{code_repo}` (PR labels, without
   `{repo-flag}`) and once with `{repo-flag}` for `{issue_repo}` (issue labels). Never copy issue status labels
   onto the PR.

## Phase 5: Create or Update the PR

If an open PR already exists from Phase 3, do not create another one. Refresh its shared labels when the set is
non-empty, then apply the shared labels to the issue below:

```
gh pr edit <number> --add-label "<comma-separated shared label set>"
```

Otherwise, read `{plan_file}` for the body: its `## Intent`, `## Tasks & Acceptance`, `## Review Triage Log` and
`## Verification` sections. Title the PR after the ticket type, e.g. `Story 1.2: Remove from cart` or `Bug 3.1: …`.

```
gh pr create \
  --head "story/{ticket_key}" \
  --title "<Type> {ref}: {title}" \
  --label "<comma-separated shared label set>" \
  --body "Closes {issue-prefix}#{issue_number}

## Intent
<the plan's Intent>

## Changes
<the plan's completed tasks, plus git diff --stat>

## Verification
<the plan's Verification, and review findings that were fixed, from its Review Triage Log>

## TEA Gate
<从 plan 取出的简洁简体中文 TEA gate 结论与证据：PASS 或人工流程中维护者显式 WAIVED、测试设计、test-review Recommendation、trace gate 状态、gate-decision 路径、CONFIRMED 修复与重跑结果；不得含密钥>

---
_Built with BMad via bmad-gh_"
```

`Closes {issue-prefix}#{issue_number}` (`Closes #12`, or `Closes acme/planning#12` when the issues are in another
repository) makes the merge close the issue, which lets Story Sync (`bmad-gh-story-sync`), or the `bmad-story-sync` CI workflow if
installed, mark the ticket `done`.

When `{same_repo}` is true, `{issue-prefix}` stays empty and the body uses `Closes #{issue_number}`. When
`{same_repo}` is false, `{issue-prefix}` is `OWNER/REPO` (no hostname) because GitHub's closing-keyword syntax
uses `Owner/Repository#N` within one GitHub host; the host identity remains in `{issue_repo}`, `{remote}` and
source-qualified display output. PR 与 issue 的共享标签按名称分别应用到两个仓库，状态标签只留在 issue 上。

### Apply the shared labels to the issue

For both a newly created PR and an existing PR, add the shared label set to the issue when non-empty:
```
gh issue edit {issue_number} {repo-flag} --add-label "<comma-separated shared label set>"
```

When `{same_repo}` is false, run the PR label command without `{repo-flag}` and the issue label command with it;
do not use one ambiguous `repo` argument for both.

## Phase 6: Move the Issue to Review

```
gh issue edit {issue_number} {repo-flag} --remove-label "{status-backlog}" --remove-label "{status-in-progress}" --add-label "{status-review}"
```

## Phase 7: Report

PR 打开后，可运行 `bmad-gh-story-pr-check` 或 `node "{skill-root}/../bmad-gh-github-ops/scripts/github-ops.mjs" pr-checks --branch ... --expected-head ...` 查看当前 PR 检查状态；它默认只查一次，不执行长阻塞等待。

PR 正文必须保留 `## TEA Gate` 结论与执行证据；后续 Story Build 或 Story Review 更新代码/测试时，先重跑 TEA gate 再刷新该段。

Return to the calling skill, or when invoked directly print:

```
=== Story PR Ready ===

Ticket:  {ref} - {title}
Branch:  story/{ticket_key}
PR:      <pr_url>
Issue:   #{issue_number} — {status-review}
Labels:  <shared label set>
```
