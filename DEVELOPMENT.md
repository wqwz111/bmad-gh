# Development Guide

## Prerequisites

- [Node.js](https://nodejs.org/) v22+ (Vitest 5 requires Node 22.12+; CI runs Node 26)
- [`uv`](https://docs.astral.sh/uv/) to run BMad's validators and to exercise the module in a BMad v7 project

## Setup

```bash
npm install
```

## Scripts

| Command | Description |
|---|---|
| `npm test` | Run all Vitest suites once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run check` | Run the Biome linter and formatter check |

## Testing

Tests live in `tests/`:

```text
tests/
  bmad-gh/
    skills.test.mjs             # Skill layout, self-containment, bmod.toml, routing, versions, workflow pins
    sync-github-status.test.mjs # Sync planning, legacy v2 adoption, and CLI modes with fake uv/gh executables
  packaging.test.mjs            # Codex/OpenCode v2/npm packaging, YAML parsing, host boundaries, docs checks
```

Run a specific file:

```bash
npx vitest run tests/bmad-gh/sync-github-status.test.mjs
npx vitest run tests/packaging.test.mjs
```

The CLI tests put temporary `uv` and `gh` executables first on `PATH`. They cover the real script entrypoint without
network access: full dry runs, single-issue sync, event-repository matching, accepted manual closes, legacy v2 issue-map
adoption, clear non-v7 failure, and non-GitHub store handling.

### BMad v7 validators

BMad v7 ships two deterministic validators. `validate_manifests.py` checks the module record, member lists, help
routing, required skills, and retired metadata. `validate_skills.py --strict` lints each skill's frontmatter, naming,
paths, scripts, and template expressions. CI runs both against BMad v7.2.1. Run them locally from a BMad v7 checkout:

```bash
git clone --depth 1 --branch v7.2.1 https://github.com/bmad-code-org/BMAD-METHOD.git /tmp/bmad-method
uv run /tmp/bmad-method/skills/core-tools/bmad/scripts/validate_manifests.py --project-root .
for skill in skills/*/; do uv run /tmp/bmad-method/tools/validate_skills.py --strict "$skill"; done
```

The installed BMAD cache also includes `validate_manifests.py`; any equivalent BMad v7 checkout can run the same
commands. When moving to a newer BMad v7 release, update the pin and tag comment in `.github/workflows/ci.yml`, the
README's prerequisite version, and the `required_skills` / `recommended_skills` versions in
`skills/bmod-bmad-gh/bmod.toml`.

### Workflow pins

Every action in `.github/workflows/ci.yml` and `skills/bmad-gh-story-sync/assets/bmad-story-sync.yml` is pinned to a
full 40-character commit SHA with its tag in a trailing comment. The two workflows pin the same `astral-sh/setup-uv`
commit, and the BMad checkout is pinned to the v7.2.1 commit. A tag can move; a commit cannot. To resolve a tag:

```bash
gh api repos/<owner>/<repo>/commits/<tag> --jq .sha
```

`tests/bmad-gh/skills.test.mjs` rejects tags, missing tag comments, and mismatched `setup-uv` pins.

## Linting and formatting

This repository uses [Biome](https://biomejs.dev/) for JavaScript. `biome.json` checks `.opencode/**/*.js`,
`skills/**/*.mjs`, and `tests/**/*.mjs` with 2-space indentation, 100-column lines, single quotes, trailing commas,
and semicolons.

```bash
npx biome check --write .
npm run check
```

## Version consistency

One SemVer version must stay aligned across every release surface:

| File | Field |
|---|---|
| `.codex-plugin/plugin.json` | `version` |
| `.agents/plugins/marketplace.json` | `plugins[0].version` |
| `package.json` | `version` |
| `package-lock.json` | root `version` and `packages[""].version` |
| `skills/bmod-bmad-gh/bmod.toml` | `[bmod]` `version` |

The repository name, plugin name, npm package name, and `[bmod] code` are all `bmad-gh`. `tests/packaging.test.mjs` and
`tests/bmad-gh/skills.test.mjs` check these values together. BMad update checks read `bmod.toml` from `main`, so users see
a new version as soon as a release is merged.

## Project structure

```text
bmad-gh/
├── .agents/plugins/marketplace.json       # Codex local marketplace catalog
├── .codex-plugin/plugin.json              # Codex plugin manifest
├── .github/workflows/ci.yml               # npm checks/tests + BMad v7 validators
├── .opencode/plugins/bmad-gh.js            # OpenCode v2 plugin: id + setup(ctx) skill transform
├── index.js                                # OpenCode 2 plugin-directory entrypoint
├── package.json                            # OpenCode/npm package metadata and test scripts
├── package-lock.json                       # Locked development dependencies and package metadata
├── skills/                                 # Canonical BMad v7 skills for every host
│   ├── bmod-bmad-gh/                       # Module record: bmod.toml, SKILL.md, help/routing.toml
│   ├── bmad-gh-story-init/
│   ├── bmad-gh-story-build/
│   ├── bmad-gh-story-open-pr/
│   ├── bmad-gh-story-review/
│   ├── bmad-gh-story-setup-ci/
│   ├── bmad-gh-story-context/
│   └── bmad-gh-story-sync/
│       ├── assets/bmad-story-sync.yml       # GitHub Actions template
│       └── scripts/sync-github-status.mjs   # GitHub -> BMad ticket tree sync
├── tests/
├── README.md
├── DEVELOPMENT.md
└── LICENSE
```

Every skill directory is self-contained. Do not copy files between skills or point one skill at another skill's files.
Shared steps belong in `bmad-gh-story-context`, which the other skills invoke by name.

## Extending to another host

The `skills/` tree is the source of truth. A new host adapter should register that tree without copying it:

1. Add the host's manifest or marketplace files in a host-specific directory, using the same `bmad-gh` name and
   synchronized version.
2. Add a loader that discovers every directory under `skills/` containing `SKILL.md`. For a host with a transform API,
   register `{ id, name, description, path, content }` with frontmatter removed from `content`. For other hosts, use
   the host's own discovery interface without copying skill files.
3. Parse YAML frontmatter with correct single-quoted apostrophe handling (`''` becomes `'`) and double-quoted escapes.
4. Add packaging tests for the new manifest, loader, idempotent registration, and npm/package file inclusion.
5. Update this guide and README installation instructions. Keep Codex and OpenCode installation behavior intact.

## Trying the plugin in a BMad v7 project

Create a disposable git repository, install BMad v7 core tools and method for your Codex or OpenCode v2 host, then
install this plugin with the Codex marketplace, OpenCode v2 plugin command, or the BMAD module command:

```bash
mkdir /tmp/bmad-gh-demo
cd /tmp/bmad-gh-demo
git init
npx bmad-method install -d . -m core-tools,method
npx skills add "$OLDPWD/skills" --skill '*'
```

For OpenCode v2, install the package from Git and restart OpenCode:

```bash
opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"
```

Then ask the `bmad` agent to run `bmad setup bmad-gh`. Story Init needs a GitHub repository for Sofia's GitHub store;
without one, you can still confirm that `bmad` lists the module and routes to its skills. Running the plugin through the
Codex or OpenCode loader also validates skill discovery without touching GitHub.
