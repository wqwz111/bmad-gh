---
name: bmad-gh-story-setup-ci
description: 'Install the BMAD Story Sync GitHub Actions workflow into the current project: same-repository issue closes, manual and scheduled cross-repository sync, and the optional minimal issue-repository event bridge. Use when the user asks to set up CI for BMad story sync, or to install the BMAD story-sync GitHub Action.'
---

# Story Setup CI: Install the BMAD Story Sync Workflow

The workflow marks a ticket `done` in BMad's ticket tree as soon as a merged PR closes its issue. It runs the script
Story Sync (`bmad-gh-story-sync`) runs, for the one issue that closed, so the two never disagree. Story Sync owns both
the script and the workflow and installs them. In Codex or OpenCode, invoke this skill by name:
`bmad-gh-story-setup-ci`.

## What the Workflow Does

- **Same-repo trigger:** a GitHub issue in the code repository is closed as completed. Issues closed as not planned are
  skipped: dropping a ticket is Sofia's call. The existing `issues.closed` completed guard, label cleanup, file-scoped
  commit, and optional Deploy Key path remain unchanged.
- **Cross-repo triggers:** when `[tickets] repo` names an independent issue repository, the code-repository workflow
  also supports `workflow_dispatch` (optional single issue, otherwise full sync), a cross-repository hourly `schedule`
  (same-repository schedules exit without writing), and `repository_dispatch` type `bmad-story-sync-closed`. The
  workflow reads issues from `issueRepo` and checks merged PRs and pushes ticket mirrors in `codeRepo`.
- **Behavior:** finds the ticket that carries the issue as its `tracker_id`, checks that a merged PR closed the issue,
  mirrors `tracker_status: done` into the ticket with BMad's `tickets.py mirror`, removes the issue's status label, and
  commits that ticket file to `main`. A closed issue that is not a ticket only loses its status label. An issue closed
  without a merged PR gets a warning and waits for Story Sync.
- **Token isolation:** in cross-repository runs, `TICKET_ISSUE_TOKEN` is injected only into the step that reads or
  labels `issueRepo`; the code-repository `github.token`/code token and optional `TICKET_SYNC_DEPLOY_KEY` are used only
  for `codeRepo` checkout, PR proof, and push. A GitHub Actions cross-repository run without `TICKET_ISSUE_TOKEN` fails
  closed and never falls back to `GITHUB_TOKEN` for the external issue repository. No token enters reports, logs,
  comments, artifacts, Codex, or model contexts.
- **Minimal event bridge:** for immediate cross-repository notification, copy `assets/bmad-story-sync-bridge.yml` to
  the issue repository as `.github/workflows/bmad-story-sync-bridge.yml`. The relay has `permissions: {}`, performs no
  checkout, never writes issues, and sends only `{kind, event_repo, issue, state_reason}` with `TICKET_BRIDGE_TOKEN`
  to the code repository named by `TICKET_BRIDGE_TARGET_REPO` when a ticket closes as completed. The code workflow
  validates the payload and re-reads the live issue before writing. Without the bridge, use `workflow_dispatch`,
  `schedule`, or manual Story Sync.
- **受保护 `main` / Deploy Key：** 当 `main` 要求 PR、必需检查或对话解决时，配置可选 Actions secret `TICKET_SYNC_DEPLOY_KEY`，值为仅有该仓库写权限 Deploy Key 的 SSH 私钥，并把该 Deploy Key 加入 `Protect main` 规则集（ruleset）bypass 列表。配置 secret 时 workflow 使用 SSH 认证；未配置时保持现有 `GITHUB_TOKEN`/HTTPS 行为。不得把私钥写入仓库、日志或 artifact，也不要复用个人密钥；怀疑泄露时应立即轮换或撤销。
- **Config:** read from the committed BMad files: `core.output_folder` through BMad's resolver, and the store's
  repository and label names from `_bmad/custom/ticketing-store-config.toml`. Personal `*.user.toml` layers are
  gitignored and not visible to CI, so the workflow searches every initiative rather than the active one.
- **Requirements:** BMad v7.2.1+ with the Method module and Sofia's GitHub store, and BMad's `_bmad/` folder committed.
  Repository-level issues work without extra secrets. For an independent issue repository, configure code-repository
  secret `TICKET_ISSUE_TOKEN` (only `issueRepo` issue and metadata access). When using the bridge, configure the issue
  repository with secret `TICKET_BRIDGE_TOKEN` (only `codeRepo` `contents: write`) and variable
  `TICKET_BRIDGE_TARGET_REPO` (`[host/]owner/repo`). For protected `main`, configure optional code-repository secret
  `TICKET_SYNC_DEPLOY_KEY`, its code-repository write Deploy Key, and the matching ruleset bypass; without it the
  existing `GITHUB_TOKEN`/HTTPS path remains.

## Steps

**IMPORTANT:** Run this skill from the main checkout.

Invoke the `bmad-gh-story-sync` skill and ask it to **install the CI workflow**. It checks the requirements, asks
before overwriting an existing workflow, installs `.github/workflows/bmad-story-sync.yml` and
`.github/scripts/bmad-story-sync.mjs`，并安装同字节的共享模块 `.github/scripts/github-core.mjs`（来自 `bmad-gh-github-ops`）与 `.github/scripts/intake-core.mjs`（来自 `bmad-gh-autopilot`），然后报告结果。Relay its questions to the user; never answer them on the user's behalf.
