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
7. 围绕 `bmad-build` 执行固定 TEA gate（实现前测试设计、实现时 TEA 自动化/TDD、交接/PR 前 test review 与 AC/REQ trace）
8. Push the branch, open the PR (`Closes #N` for same-repo or `Closes owner/repo#N` for a cross-repo issue source), and move the issue to `review`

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
- **停止点：** `stop_after=claim` 在 Phase 5 领取后停止；`stop_after=worktree` 在 Phase 6 准备 worktree 后停止；`stop_after=build` 在 Phase 7 完成构建、固定 TEA gate 并把 plan/story result 记录为 `built` 后停止。停止时输出结构化 JSON 并 HALT，不执行 Phase 8 的 push/PR/review 状态写入；外部调用方接手 PR 前仍必须保留该 TEA gate 证据。
- **默认行为不变：** 未传参数时继续完整流程；结束时仍输出结构化 JSON，其中 `ci-check`、`merge-pr`、`sync-status` 由维护者或 Autopilot 负责。

---

## On Activation

In Codex or OpenCode, invoke this skill by name: `bmad-gh-story-build`.

Invoke the `bmad-gh-story-context` skill. It resolves `{project-root}`, `{worktree_root}`, `{tickets}`, the store's
`{repo-flag}` and status labels (`{status-backlog}`, `{status-in-progress}`, `{status-review}`), `{context}`, and, in a
story worktree, the branch's ticket. It HALTs when BMad v7 or Sofia's GitHub store is missing.

It also supplies `{code_repo}` and `{issue_repo}`. Issue inspection, claim labels, assignees, comments and status
changes target `{issue_repo}`; worktrees, branches, commits, PRs and CI stay in `{code_repo}`. If the ticket's
`remote` does not match `{issue_repo}`, or a cross-repo ticket has no verified `remote`, fail closed before claiming.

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

## Phase 4: Check the Ticket Is Ready and Admitted

1. **Issue-first admission:** if `{issue_number}` is empty, the ticket is a local-only draft and cannot enter Story Build. HALT:
   ```
   Ticket {ref} ({title}) has no live GitHub Issue. All formal epic/story/spike/bug/backlog tickets must be admitted from a live
   GitHub Issue first. Create the Issue, run the unified intake admit/materialize path (or the one-time explicit legacy
   backfill for historical tickets), then re-run Story Build. Do not run local-first Story Init publication.
   ```
2. **Admission assertion:** run the shared guard and HALT unless it exits 0:
   ```bash
   node "{skill-root}/scripts/admission-guard.mjs" --ticket {ref} --project-root "{project-root}"
   ```
   The guard re-reads the live Issue, verifies the configured `issueRepo`, `tracker_id` and `remote`, and rejects
   local-only or cross-repository mappings before any claim, label, assignee or worktree change.
3. **Not blocked:** for a ticket the user named, check `{tickets} next --synced` (in a worktree, `{tickets} next`
   without `--synced` reads the worktree's copy; skip the check if it refuses). If `{ref}` is in `blocked`, HALT without
   claiming:
   ```
   === Ticket Blocked ===

   Ticket {ref} - {title} waits on: <waiting_on, blocked_reason, or unknown>

   Build those first, or name another ticket: "build <ref>".
   ```
   `tickets.py` counts a prerequisite as met once it reaches review, so parallel work is never held back by numbering
   alone.
4. **Not finished:** if `{state}` is `done` or `dropped`, HALT and say so — unless the user's request carries new
   intent for this ticket (for example "address these review findings"); then continue.
5. **External feedback isolation:** run the shared guard before claiming:
   ```bash
   node "{skill-root}/scripts/feedback-guard.mjs" --issue {issue_number} --project-root "{project-root}"
   ```
   Exit 0 continues; any non-zero exit (including `blocked: true` with `unaccepted_external_feedback`) means the issue
   is not accepted for Story Build. Print the JSON reason and HALT without claiming, labelling, creating a worktree or
   touching the ticket tree. The guard respects disabled `[intake.external_feedback]` and trusted `accepted: true` markers.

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

Never omit the issue source: `{repo-flag}` is the normalized `{issue_repo}`. Do not pass `issue_repo` to `git`,
`gh pr`, worktree or CI commands; those always use `{code_repo}`.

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
   The worktree and branch belong to `code_repo`; only issue operations switch to `issue_repo`.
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

## Phase 7：固定 TEA 门禁与 `bmad-build`

### 7.1 TEA 预检（fail-closed）

在任何实现改动前，使用 Story Context 返回的 `{tea_status}` 与 `{test_artifacts}`：

- `{tea_status}` 必须为 `configured`，且 `{test_artifacts}` 的规范化真实路径必须严格位于当前 worktree 内；TEA 产物只能写入配置的 `{test_artifacts}`（例如 `test-design/`、`atdd/`、`automate/`、`test-review/`、`trace/`），不得混入源码目录。
- 确认本 story 需要的 TEA skill 已安装：`bmad-tea-test-design`、`bmad-tea-automate`、`bmad-tea-test-review`、`bmad-tea-trace`；需要时还包括 `bmad-tea-nfr`、`bmad-tea-framework` 与 `bmad-tea-evaluate`，并确认模块版本为 4.10.3。
- 如果 TEA 缺失、未配置或必需 skill 无法运行，必须在修改生产代码前 HALT：
  ```
  === TEA Gate Blocked ===

  Ticket:  {ref} - {title}
  原因：  <缺少 modules.tea / 缺少必需 skill / 版本不符 / skill 执行失败>

  请安装或修复 bmad-tea@bmad 4.10.3 并配置 [modules.tea]，或向维护者申请人工流程显式 waiver。
  ```
  不得静默跳过 TEA。只有维护者在当前人工会话中明确 waiver，才可在 `{plan_file}`（story result/plan）记录 `## TEA Gate` 的 `WAIVED` 状态、原因、批准人、日期、范围与受影响证据，并在 PR 正文保留同样的简洁记录；不得自行编造 waiver。

### 7.2 实现前测试设计

在调用 `bmad-build` 之前调用 `bmad-tea-test-design`，以 story/所属 epic 的验收条件、需求、约束、风险与测试范围为输入，创建或更新官方测试设计。产物必须放在 `{test_artifacts}/test-design/`：编号 epic 中的 story 更新 `test-design-epic-{epic_num}.md`；standalone story 按 TEA 路由使用系统级官方产物。如果 skill 缺失、执行失败或没有产出/更新最终设计，按上面的 `TEA Gate Blocked` 记录 HALT。

### 7.3 按 TEA 自动化/TDD 构建工单

调用 `bmad-build` 并传入工单 ref：

```
Build ticket {ref}.

固定 TEA 测试设计：{test_artifacts}/test-design/<official-design-file>
按该测试设计执行 bmad-tea-automate 的 red 模式（实现前）或 expand 模式（实现后），
或执行等价的 TDD RED→GREEN 流程补齐验收测试；不得跳过、禁用或弱化断言。
需要 NFR 证据、测试框架/CI 或行为评估时，按测试设计与风险调用 bmad-tea-nfr、
bmad-tea-framework 或 bmad-tea-evaluate。保持 subagent/多代理评审启用。
```

- **评审映射：** 本仓统一要求 `review=medium`（BMAD v7.3+）；`bmad-build` 兼容入口不接受 `medium`/`high`，完整评审使用 `thorough` 兼容映射，并保持独立评审与 subagent 能力。

如果用户请求自带本工单的意图（例如要处理 review findings），先传该意图，再传 `{plan_file}` 上下文。如果 `bmad-build` 未安装，按 `{skill-root}/bmod.toml` 记录的安装方式提示安装（BMad Method 模块），并 HALT。

`bmad-build` 运行期间：
- 它的问题与 checkpoint 属于用户，必须转达，不能代替用户回答。
- 它检查工作树干净且分支匹配工单：`story/{ticket_key}` 分支携带该 ref。
- 它本地提交且不 push；保留其提交。
- 它结束后可能建议创建 PR；不要接受该建议，PR 由 Phase 8 打开并关联 issue。

`bmad-build` 退出后，读取 `{plan_file}` 的 frontmatter `status`：

- **`built`**（或 `done`）→ 继续 7.4 的 PR 前 TEA gate。
- **其他值**（用户批准计划后停止，或 `bmad-build` 因意图缺口/失败 HALT）→ 不 push，打印并停止：
  ```
  === Story Build Paused ===

  Ticket:  {ref} - {title}
  Plan:    {plan_file} (status: <status>)
  Branch:  story/{ticket_key}
  Issue:   #{issue_number} — {status-in-progress}

  Resume with Story Build (`bmad-gh-story-build`) from this worktree; bmad-build picks the plan up where it stopped.
  ```

随后检查 `git status --porcelain`。如果 `bmad-build` 留下未提交文件，展示它们并询问用户提交、丢弃还是排除在 PR 外；HALT 等待回答。

### 7.4 PR 前的测试评审与追踪门禁

在 Phase 8 之前，以及在 `stop_after=build` 交接之前，必须在工单 worktree 中运行两个最终 TEA gate：

1. `bmad-tea-test-review`：以 story、plan 与测试设计为上下文，评审新增/修改的测试。
2. `bmad-tea-trace`：以 story/epic 验收条件与需求为覆盖 oracle，对当前 story 范围执行追踪。

确认 test-review 报告中的 `Recommendation` 为 `Approve` 或 `Approve with Comments`，且 trace 的 `gate-decision-*.json` 为 `PASS`，同时 `{test_artifacts}/trace/` 下存在同一 run 的非空矩阵与 `e2e-trace-summary-*.json`。如果 test-review 返回 `Request Changes`/`Block`，或 trace 报告 `CONCERNS`/`FAIL`/缺少证据，必须修复所有 `CONFIRMED` 缺口，重跑相关测试，并重跑两个 gate 直到通过。不得伪造 `PASS`、跳过 gate、跳过/弱化断言，或把未运行当作通过。

如果 TEA 仍然不可用、执行失败或无法通过 gate，打印 `=== TEA Gate Blocked ===` 并 HALT，不得 push 或打开 PR。只有当前人工会话中的维护者显式 waiver 才可解除阻塞；在 `{plan_file}` 与 PR 正文记录 `TEA Gate: WAIVED`，包含原因、批准人、日期、范围与证据。Autopilot 无人值守路径始终拒绝 waiver。

在 `{plan_file}`（story result/plan）中记录简洁的简体中文 `## TEA Gate` 段落，包含：

- 状态（`PASS`，或人工流程中维护者显式 `WAIVED` 及其批准人/日期/原因/范围）；
- 配置的 `{test_artifacts}` 下测试设计路径；
- test-review 的 Recommendation、报告路径与两处一致结果；
- trace gate 状态、`gate-decision-*.json` 路径、当前 story/run 与 AC/REQ 覆盖结论；
- 已修复的 `CONFIRMED` 缺口及修复后重跑的验证命令与 gate 结果。

把 gate 驱动的测试/代码修复与更新后的 `{plan_file}` 提交到 story 分支，保持工作树干净后进入 Phase 8。不得在 result 或 PR 正文写入密钥或原始环境值。

在 `stop_after=build` 交接或 Phase 8 之前，运行确定性 TEA gate 校验：

```bash
node "{skill-root}/../bmad-gh-story-context/scripts/validate-tea-gate.mjs" \
  --project-root "{project-root}" \
  --worktree "$(pwd)" \
  --plan-file "{plan_file}" \
  --ticket-ref "{ref}" \
  [--allow-manual-waiver]
```

仅当维护者在当前人工会话中明确批准 waiver、且 `{plan_file}` 已写入结构化原因/批准人/日期/范围时才传 `--allow-manual-waiver`。脚本必须以 0 退出并返回 `status=pass` 或 `status=waived`；否则 HALT，不得 push 或打开 PR。

**`stop_after=build`：**（包括未显式设置停止点的 `ownership=caller`）确认 plan 为 `built` 且存在 TEA gate 记录（`PASS` 或人工流程显式 waiver）后，运行 `{skill-root}/scripts/story-handoff.mjs`，传入 `--completed claim-issue,prepare-worktree,build`、真实 branch 与 head，打印 JSON 并 HALT。不得 push、打开 PR 或把 issue 移到 review。


---

## Phase 8: Push and Open the PR

Invoke the `bmad-gh-story-open-pr` skill with `{ref}`, `{type}`, `{title}`, `{ticket_key}`, `{issue_number}`, and
`{plan_file}`。它会校验已记录的 TEA gate、把 `## TEA Gate` 写入 PR 正文、push 分支、打开 PR（或在已有 PR 上评论）、同步标签，并把 issue 移到 `{status-review}`。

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
