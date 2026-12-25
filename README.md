# bmad-gh

BMad v7 GitHub story workflows for **Codex CLI** and **OpenCode**: one git worktree per ticket, a pull request that
closes the ticket's issue, shared labels, and status sync back into BMad's ticket tree.

> **BMad v7 only.** bmad-gh requires BMad v7.2.1 or later with the Method module. It is not compatible with BMad v6.

This package is simultaneously a BMAD v7 module, a Codex CLI plugin, and an OpenCode npm plugin. The same self-contained
skills under `skills/` serve all three installation paths.

## Why a host plugin?

BMAD modules are conversational guides: they tell the agent what to do step by step. This plugin operates at the
runtime and delivery layer. It orchestrates those workflows while managing `gh`, `git worktree`, branches, labels,
issues, and pull requests, and mirrors GitHub state back into BMad's ticket tree.

## Prerequisites

- [Codex CLI](https://developers.openai.com/codex/) or [OpenCode](https://opencode.ai/), depending on the host you use
- [`gh` CLI](https://cli.github.com/) **2.94+**, authenticated with `gh auth login`. Sofia's GitHub store needs
  sub-issues and blocked-by relations.
- [Node.js](https://nodejs.org/) v22+ for the OpenCode package and the Story Sync script
- [`uv`](https://docs.astral.sh/uv/) because BMad runs `resolve_config.py` and `tickets.py` through `uv run`
- **BMad v7.2.1+** with the BMad Method module and BMad's ticket tree. Story Init sets up Sofia's GitHub Issues
  ticketing store for you.
- A GitHub repository with remote `origin` (or a separate issue repository configured in Sofia's store)

## Installation

Choose **one** installation path per host. Installing both the host plugin and the BMAD module registers the same
skills twice.

`OWNER` is the repository-owner placeholder in this repository; replace it with the owner that publishes the plugin.

### Codex CLI

Add the repository marketplace and install the root plugin:

```bash
codex plugin marketplace add OWNER/bmad-gh
codex plugin add bmad-gh@bmad-gh
```

Verify the installation with `codex plugin list`. The output should show `bmad-gh@bmad-gh` as installed and enabled.
Codex reads the manifest at `.codex-plugin/plugin.json` and discovers every skill under `skills/`.

### OpenCode

OpenCode 2 installs the npm/git package and runs the plugin's `setup(ctx)` transform:

```bash
opencode plugin add "bmad-gh@git+https://github.com/OWNER/bmad-gh.git"
```

OpenCode 1 installs the plugin globally and uses the `server()` config hook:

```bash
opencode plugin --global "bmad-gh@git+https://github.com/OWNER/bmad-gh.git"
```

Restart OpenCode after installation. On OpenCode 2, the root `index.js` entrypoint exposes the plugin, which registers
every skill under `skills/` through the skill transform. On OpenCode 1, the plugin adds the package's absolute `skills/`
directory to `config.skills.paths`.

### As a BMAD v7 module

Install the module record and all member skills into a BMad v7 project, then run BMad setup:

```bash
npx skills add OWNER/bmad-gh/skills --skill '*'
```

Then ask the `bmad` agent to run `bmad setup bmad-gh`. Setup checks that the Method module is installed and asks where
Story Build should create worktrees (`worktree_root`). `--skill '*'` matters: it installs the module record
`bmod-bmad-gh` beside the skills so `bmad` can find the module and its routing.

## Invoking skills in Codex and OpenCode

Codex and OpenCode both expose installed skills by name. In a prompt, name the skill you want and state the ticket or
intent, for example:

```text
Use bmad-gh-story-build to build ticket 1.2.
```

```text
Use bmad-gh-story-sync to sync merged GitHub issues into the ticket tree.
```

The same names appear in each host's skill picker or mention interface. Through the `bmad` agent, ask for a skill by
name or describe the outcome ("build the next story on GitHub"); `bmad` routes to the matching `bmad-gh-story-*` skill.

## Skills

The plugin invokes BMad's own skills (`bmad-build`, `bmad-code-review`, `bmad-agent-po`) under the hood, so updating
BMad updates the behavior the plugin relies on. Each skill directory is self-contained and has its own `SKILL.md` and
`bmod.toml`.

| Skill | Short name | Branch | Description |
|---|---|---|---|
| `bmad-gh-story-init` | SI | `main` | Connect the ticket tree to GitHub: set up Sofia's GitHub store, adopt a legacy v2 issue map, and have Sofia publish the rest |
| `bmad-gh-story-build` | SB | `main` or a `story/<ref>-<slug>` worktree | Sync, pick the next ready ticket or use the current worktree's ticket, claim its issue, create or reuse a worktree, invoke `bmad-build`, then push and open a PR that closes the issue |
| `bmad-gh-story-open-pr` | SPR | `story/<ref>-<slug>` worktree | Push the branch and open or update its PR with `Closes #N`, shared labels, and the `review` label; Story Build runs it for you |
| `bmad-gh-story-review` | SR | `story/<ref>-<slug>` worktree | Optional extra review of the open PR with `bmad-code-review`, then push fixes |
| `bmad-gh-story-sync` | SY | `main` | Mirror GitHub into the ticket tree: merged PR closes become `done`, finished epics are reported, and merged story worktrees and branches are cleaned up |
| `bmad-gh-story-setup-ci` | SCI | `main` | Install the BMad Story Sync GitHub Actions workflow and the script it runs |
| `bmad-gh-story-context` | — | any | Internal resolver for BMad paths, the worktree root, Sofia's store settings, and the ticket on a story branch; you do not call it directly |

## Workflow

```text
Sofia (bmad-agent-po): plan, slice, publish ──► bmad-gh-story-init (once)
                                                      │
          ┌───────────────────────────────────────────┘
          ▼
 bmad-gh-story-build ──► (optional) bmad-gh-story-review ──► you merge the PR
          │                                                        │
          │                                                        ▼
          └────────────── next ticket ◄──── bmad-gh-story-sync (or CI)
```

| | Sofia (`bmad-agent-po`) | `bmad-build` | bmad-gh |
|---|---|---|---|
| Plan and slice tickets | ✓ | | |
| Publish issues, milestones, sub-issues | ✓ | | Story Init asks her |
| Pick the next ready ticket | | ✓ (`tickets.py next`) | Story Build, after a sync |
| Claim the issue (`in-progress`, assignee) | | | ✓ |
| Worktree and branch per ticket | | | ✓ |
| Plan, implement, review, commit | | ✓ | |
| Push, PR with `Closes #N`, `review` label | | | ✓ |
| Mark `done` after the PR merges | | | ✓ (Story Sync or CI) |
| Close an epic after its retrospective | ✓ | | Story Sync reports it |

- `bmad-gh-story-build` already reviews the change: `bmad-build` runs independent reviewers and fixes what belongs to
  the ticket before the PR opens. `bmad-gh-story-review` is the optional extra pass BMad describes for `bmad-code-review`.
- BMad recommends a fresh session for each `bmad-build` run, so start `bmad-gh-story-build` in a new session when you can.
- `bmad-build` may stop before implementing when you approve its plan and stop, or when it needs an answer only you can
  give. Re-run `bmad-gh-story-build` in the ticket's worktree to resume.
- Re-run `bmad-gh-story-init`, or ask Sofia to publish, whenever you add tickets. `bmad-gh-story-setup-ci` is optional
  but recommended.

The user is always the quality gate. Story Sync marks a ticket `done` automatically only when a human-merged PR closed
its issue; if an issue closes without a merged PR, it asks what to do, and `--accept-closed` records your explicit
approval of a manual close.

## Legacy v2 issue map adoption

Older releases could keep one issue per story in a `github-issue-map.json` file. bmad-gh can adopt that data into BMad
v7 tickets without creating a second issue:

1. Run `bmad-gh-story-init` from the main checkout. It finds tracked `github-issue-map.json` files and invokes Story
   Sync with `--adopt-v2`.
2. Review the dry-run report: linked refs, unmatched refs, invalid keys, and label moves.
3. Approve the adoption. Story Sync mirrors `tracker_id` and `remote` into each BMad v7 ticket, swaps legacy `status:*`
   labels for Sofia's labels, and mirrors status and assignees.
4. Retire the old map, labels, or epic milestones only when you approve each change.

`--adopt-v2` is a data-import compatibility mode for the legacy issue-map format. It does not add BMAD v6 runtime
support; bmad-gh still runs only on BMad v7.

## Configuration

### Worktree root

`worktree_root` is a BMad module setting asked by `bmad setup bmad-gh` and stored in `_bmad/config.toml` under
`[modules.bmad-gh]`. Override it with BMad's normal custom layers; do not edit the setup-owned `_bmad/config.toml`:

```toml
# _bmad/custom/config.toml       (team, committed)
# _bmad/custom/config.user.toml  (personal, gitignored)
[modules.bmad-gh]
worktree_root = "../my-project-worktrees"
```

| Key | Default | Description |
|---|---|---|
| `worktree_root` | `{project-root}/../{directory_name}-worktrees` | Directory where Story Build creates git worktrees. Relative paths resolve against the main checkout |

The resolved configuration key is `modules.bmad-gh.worktree_root`.

If you install only the Codex or OpenCode plugin, the key is absent and the default applies.

### Ticketing store

The plugin reads Sofia's store configuration from `_bmad/custom/ticketing-store-config.toml`. In a workspace, it reads
the workspace file first and overlays the project's file key by key:

| Key | Used for |
|---|---|
| `[tickets] store` | Must be `github` |
| `[tickets] repo` | Repository that holds the issues when it is not the checkout's `origin`; passed to `gh issue` as `-R` |
| `[tickets.status]` `backlog`, `in-progress`, `review` | Status label names when you rename them |
| `[tickets.types]` `story` | Story type label added when adopting legacy v2 issues |

The Story Sync CI workflow reads the same file, so renamed labels need no workflow changes.

When `[tickets] repo` names another repository, branches and PRs remain in the checkout's repository and each PR closes
its issue with `Closes OWNER/REPO#N`. The CI workflow cannot observe issue closures in another repository; Story Setup CI
detects this and tells you to run Story Sync manually after merging.

### BMad paths and sync flags

bmad-gh reads `core.output_folder` through `uv run _bmad/scripts/resolve_config.py` and reads or writes tickets only
through `_bmad/method/scripts/tickets.py`. It writes a ticket's `tracker_status` and `assignee` (plus `tracker_id` and
`remote` when adopting legacy v2 issues), never a plan's `status`.

`sync-github-status.mjs` supports these modes:

| Flag | Behavior |
|---|---|
| `--dry-run` | Print the planned ticket writes, label removals, and adoption actions without writing |
| `--issue <n>` | Sync one issue only, as the GitHub Actions workflow does |
| `--event-repo <owner/repo>` | Skip an event whose repository differs from the configured issues repository |
| `--accept-closed <n,n>` | Mark completed closes with no merged PR as done after user approval |
| `--adopt-v2 <path>` | Preview or apply adoption of a legacy `github-issue-map.json` |

The Story Sync CI workflow runs a copy of the script for the single closed issue, which calls the same BMad scripts.
Commit `_bmad/` to the repository for CI. Re-run `bmad-gh-story-setup-ci` after updating bmad-gh to refresh the copy.

`bmad-gh-story-sync` commits only the ticket files it wrote; other files in the output folder are never staged.

## GitHub Layout

Sofia's GitHub store owns the layout; bmad-gh follows it:

| BMad v7 | GitHub |
|---|---|
| Initiative | Milestone |
| Epic | Issue labelled `epic`, parent of its tickets |
| Story, spike, bug | Sub-issue labelled `story`, `spike`, or `bug` |
| `after` prerequisites | Blocked-by relations |
| Ticket state | Status label while open; closed when done (completed) or dropped (not planned) |

### Labels

Status and type labels follow Sofia's GitHub Issues store:

| Label | Kind | Purpose |
|---|---|---|
| `backlog` | Status | Open and waiting to start |
| `in-progress` | Status | Claimed by an agent; issue label acts as the cross-agent lock |
| `review` | Status | PR is open and the ticket is in review |
| `epic`, `story`, `spike`, `bug` | Type | The BMad ticket type |

Done and dropped tickets are closed issues without a status label: completed for done, not planned for dropped.

At PR time, Story Build inspects the diff and adds file-based labels to both the PR and the issue, creating any label
the repository lacks:

| File pattern | Label |
|---|---|
| `*.ts`, `*.tsx` | `typescript` |
| `*.js`, `*.mjs`, `*.cjs` | `javascript` |
| `*.css`, `*.scss` | `css` |
| `*.html` | `html` |
| `.github/**` | `github_actions` |
| `*.md` outside BMad's output folder | `documentation` |
| `package.json`, `pnpm-lock.yaml` | `dependencies` |
| `*.test.ts`, `*.test.js`, `__tests__/**` | `qa` |

## Status Lifecycle

An open issue carries exactly one status label at a time. As a ticket progresses, the previous status label is removed
and the next one is added:

| Ticket state | GitHub | Set by | Notes |
|---|---|---|---|
| backlog | `backlog` label | Sofia, when she publishes | Ready to refine or start |
| in-progress | `in-progress` label and assignee | `bmad-gh-story-build` | Issue claimed; worktree created or reused |
| review | `review` label | `bmad-gh-story-build` via `bmad-gh-story-open-pr` | PR open; `bmad-gh-story-review` keeps it |
| done | closed (completed), no status label | Merging the PR; `bmad-gh-story-sync` or CI mirrors it | Automatic done requires a merged PR; `--accept-closed` applies only after explicit user approval |
| dropped | closed (not planned) | Sofia | Records why the ticket was dropped |

`bmad-gh-story-sync` and the CI workflow also remove stale status labels from closed issues that are not tickets. The
ticket tree learns GitHub's state when it is mirrored by Story Sync, the CI workflow, or Sofia's own board sync.
`bmad-build` separately marks its plan `built`; bmad-gh leaves the plan's `status` to `bmad-build`.

## Parallel Development

Each ticket runs in its own git worktree on its own branch, so multiple agents can work in parallel without colliding.
`bmad-gh-story-build` creates a worktree from `main`, or reuses one when you run it inside a `story/<ref>-<slug>
worktree`. That makes it compose cleanly with orchestrators that create one worktree per agent. BMad v7 reads `_bmad/`
from the main checkout when a worktree does not contain its own copy.

## Only BMad v7

bmad-gh is designed for **BMad v7.2.1 or later** and the BMad Method ticket tree. It requires `tickets.py`,
`resolve_config.py`, and Sofia's GitHub Issues store. Non-v7 projects receive a HALT/error stating that BMad v7 is
required. The upstream v6 runtime is not supported, and this repository ships no v6 migration metadata or upgrade guide.

## License

MIT. See [LICENSE](LICENSE) for the license text and upstream attribution.
