---
title: "Deploy Key 推送认证支持"
ticket: 3
status: built
interactive: false
review: high
review_model: "继承当前会话模型（fresh isolated codex exec sessions；spawn_agent fork_turns=none 未交付任务正文后回退）"
baseline_revision: "f1523b803de747f9e25d3e3b72eb5420137ef112"
---

# Deploy Key 推送认证支持

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E02-REQ-10 (OKR-2) | `.github/workflows/bmad-gh-autopilot.yml:45,47`；`.github/workflows/bmad-story-sync.yml:31,33`；`skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml:45,47`；`skills/bmad-gh-story-sync/assets/bmad-story-sync.yml:31,33` | `npx vitest run tests/bmad-gh/skills.test.mjs`（`skills.test.mjs:560,838`）；`npm test` | 静态断言确认 secret 仅在 plan/sync checkout 的 `ssh-key` 输入；可执行 fake `git` 验证 post-checkout 选择步骤把 `git@`/`ssh://` 判为 SSH、`https://` 判为 `GITHUB_TOKEN`/HTTPS；真实 Actions runner 行为见 unverified risks |
| E02-REQ-11 | 两对 workflow 模板与安装副本 | `cmp -s skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml .github/workflows/bmad-gh-autopilot.yml`；`cmp -s skills/bmad-gh-story-sync/assets/bmad-story-sync.yml .github/workflows/bmad-story-sync.yml`；`skills.test.mjs:815` | 退出 0；两对文件逐字节一致 |
| E02-REQ-12 | `skills/bmad-gh-autopilot/scripts/autopilot.mjs:97-98,2639,2846,2918,6014`；`.github/scripts/bmad-gh-autopilot.mjs` 同步副本 | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'isolates automation, deploy, and model secrets'`；`npm test`（`tests/bmad-gh/autopilot-engine.test.mjs:3265,3332`） | 退出 0；`TICKET_SYNC_DEPLOY_KEY` 不出现于 consume/Codex/artifact；`AUTOPILOT_GITHUB_TOKEN` 与自定义 `MODEL_AUTH` 不进入 plan/gh/uv/普通 git 子进程；模型密钥仅注入 consume 的 Codex 环境，输出/报告不含 sentinel |
| E02-REQ-13 | `docs/reference/autopilot.md:174-190`；`skills/bmad-gh-autopilot/SKILL.md:148`；`skills/bmad-gh-story-sync/SKILL.md:203-221`；`skills/bmad-gh-story-setup-ci/SKILL.md:17-33`；`skills/bmad-gh-story-setup-autopilot/SKILL.md:25-28` | `npx vitest run tests/bmad-gh/skills.test.mjs`（`skills.test.mjs:860`）；`wc -l README.md` | skills 文档断言通过；参考文档记录 secret 名称、仓库外 `mktemp`/`umask 077` 创建、`Allow write access`、规则集 bypass、未配置兼容、轮换/泄露处置；README 保持 229 行且无 diff |
| INV-2 | 两份策略与两对安装副本；`_bmad-output/initiative-bmad-gh` 工单树 | `uv run _bmad/method/scripts/tickets.py --project-root . trace`；`git diff --check` | trace `clean=true`、无 covers drift；策略非注释结构一致；diff 无空白错误，未创建真实 Deploy Key/未改规则集 |
| INV-5 | `_bmad-output/initiative-bmad-gh/initiative-bmad-gh.md:46`；`epic-sync-release.md:37,50-53,61`；`story-deploy-key-push.md:8,34,44`；`tickets.toml` entry 3 | `tickets.py trace`；`node .github/scripts/bmad-gh-autopilot.mjs --check`；workflow/引擎隔离测试 | 推送密钥只允许进入 plan/sync checkout 认证，不进入 plan/consume 引擎环境、Codex 或 artifact；策略 `api_key_env` 拒绝 `AUTOPILOT_GITHUB_TOKEN`/`TICKET_SYNC_DEPLOY_KEY`/`BMAD_GH_GIT_TOKEN`；`--check` 通过（policy_hash `907cba4f...`） |
| OKR-2 | Story 2.3 已纳入 `epic-sync-release` 与 initiative 的 OKR-2 覆盖 | `tickets.py trace`；`npm test` | trace 显示 OKR-2 `requirements` 含 E02-REQ-10，`stories` 与 `claimed_by_stories` 为 2.1、2.2、2.3；全量 443/443 通过 |

Executed verification commands:

```text
npm run check -> exit 0; 12 files checked; no fixes/warnings
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/skills.test.mjs tests/packaging.test.mjs -> exit 0; 3 files, 174/174 passed
npm test -> exit 0; 6 files, 443/443 passed; 335.27s
uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; ok=true, errors=[], warnings=[]
node .github/scripts/bmad-gh-autopilot.mjs --check -> exit 0; ok=true, mode=auto
uv run /tmp/bmad-method/skills/core-tools/bmad/scripts/validate_manifests.py --project-root . -> exit 0; bmod files valid
env -u VIRTUAL_ENV -u PYTHONPATH uv run --with pydantic /tmp/bmad-method/tools/validate_skills.py --strict skills/* -> exit 0; all 10 skills pass
uv run _bmad/scripts/resolve_customization.py --skill <skill> --project-root . --check -> 36 skills pass
cmp parity checks -> exit 0; workflow/script copies byte-identical
uv run _bmad/method/scripts/tickets.py trace -> exit 0; clean=true
git diff --check -> exit 0
wc -l README.md -> 229; git diff -- README.md empty
```

RED baseline: before production edits, policy tests rejected unknown `type_labels`/`triage`, `skills.test.mjs` failed on missing `ssh-key`/Deploy Key documentation, and engine tests failed on missing triage behavior. Review-fix RED runs then reproduced failures for ambiguous duplicate same-type rules, comment-failure partial mutation, unvalidated status-label collisions, and secret environment leaks before the fixes.

## Review

- **Executed level:** `high` (four independent passes + one risk specialist + one fresh gap sweep; sweep run once).
- **Reviewer target/model/fallback:** `collaboration.spawn_agent(fork_turns="none")` was attempted for the three cold/informed reviewers, but the harness returned only repository-loading confirmations and did not deliver task bodies. Fallback used fresh isolated `codex exec --ephemeral --no-read-memories --no-subagents --sandbox read-only -C /tmp` sessions with the inherited session model; no separate `review_model` was configured. All reviewers ran read-only and returned explicit `Checked:` coverage.
- **Cold control-flow (`cold-control`):** Checked `review-high-protocol.md`, both engine copies, policy validation, `executePlan`, `resolveIssueType`, `matchTriageRules`, `shouldIntake`, GitHub/BMAD adapters, workflow/template copies, tests and docs. CONFIRMED and fixed: opt-in triage accepted outside `labeled` mode; triage comment failure left a permanent missing audit after label write; failed triage match could fall back to story without explicit `type_labels`. REFUTED: rule-inferred epic leaf creation; Deploy Key reaching consume/Codex/artifact.
- **Cold cross-file (`cold-cross-file`):** Checked full baseline diff, `tickets.py` type contract, workflow/install copies, policy files, skills/docs, ticket tree and tests. CONFIRMED and fixed: correction comment did not explain updating an existing ticket type; observe/dry-run epic preview could disagree with actual intake; docs promised `triage_skip` for missing opt-in; checkout test extraction was too broad and docs overclaimed checkout proof. PLAUSIBLE and deferred: concurrent human type-label change between triage snapshot and intake. REFUTED: engine/script/template/policy byte or shape drift; direct Deploy Key injection into consume.
- **Informed tests (`informed-tests`):** Checked specs, tickets, AGENTS.md, verification log, engine/tests/workflows/docs. CONFIRMED test gaps and added regressions for pre-triage `require_labels`, human type-label protection, `auto --dry-run`, marker-backed recovery, body-only/custom alias matching, sentinel report/child isolation, author lookup failure, and audit-comment retry. All retained findings fixed; no weakened assertions.
- **Informed contract/standards (`informed-contract`):** Checked schema, policy/template/install parity, ticket trace, security boundaries and docs. CONFIRMED and fixed: same-type multiple matching rules were treated as one; public `enforce_type_labels=false` could disable explicit type mapping; opt-in allowed non-labeled modes; status-label alias collisions; INV-5/initiative wording allowed push key in plan engine; OKR/S3/INV trace gap. RESOLVED by Ruling: template/repo parity vs conservative default. PLAUSIBLE status-label collision fixed in validation and store-config runtime check.
- **Risk specialist (`risk-isolation`):** Checked authorization, ruleset/deploy-key path, model/automation/deploy secret routing, child environments and artifacts. CONFIRMED and fixed: `AUTOPILOT_GITHUB_TOKEN` was accepted as `api_key_env`; consume child `gh`/`uv`/git inherited automation token; docs generated Deploy Key inside checkout. Added reserved-name checks and sanitized child environments; docs now generate keys outside the checkout with `umask 077` and cleanup. REFUTED: unauthorized/implicit triage bypass, epic leaf creation, normal Deploy Key exposure, and normal model-key routing.
- **Fresh gap sweep (`gap-sweep`):** Checked final diff, all reviewers' fixed locations, engine copy, workflows/templates, policies, docs, tests and ticket trace. CONFIRMED and fixed: a custom `api_key_env` name without `_API_KEY` suffix could reach Git subprocesses; propagated `sensitiveEnvNames` through store discovery and every Git helper, with a custom `MODEL_AUTH` recording-Git regression. Prior concerns were REFUTED; deferred concurrent label race remains `PLAUSIBLE` and remote Actions/live GraphQL remain `NOT VERIFIED`. Sweep was not repeated.
- **Coverage gaps / unverified risks:** actual GitHub Actions checkout with empty/populated secret, SSH push against protected `main`, secret masking and ruleset bypass were not executed; live GitHub GraphQL `authorAssociation` response was not executed; concurrent type-label edit race remains plausible.

## Rulings

- Keep `_bmad/custom/gh-autopilot.toml` and the install template structurally identical except `mode`, `consume.auto_merge` and comments, per repository governance. The template is conservative through `mode = "observe"` plus per-issue opt-in labels, author whitelist and unique rule matching; the repository policy explicitly uses `mode = "auto"` with the same opt-in constraints.
- Triage is deterministic in plan and does not call `models.roles.triage`; the role remains schema-compatible, and model keys stay out of plan/untrusted issue paths.
- `require_labels` keeps its legacy AND semantics; strict type-label enforcement and conflict handling are active only for explicit `type_labels`, with `enforce_type_labels` treated as a normalized internal flag rather than a user override.
- Local tests prove the post-checkout remote selector and static secret placement; real GitHub Actions runner/SSH bypass proof is recorded as `NOT VERIFIED` rather than simulated.
- The ticket store is GitHub, so `tickets.py mark` exits 2 by contract; this result file records `status: built` while tracker status remains untouched.

## Delivery Notes

- Branch: `feat/autopilot-triage-deploy-key`; baseline: `f1523b803de747f9e25d3e3b72eb5420137ef112`.
- Local commit only; no push, no GitHub Issue/PR/tag/release, no Deploy Key creation, and no ruleset changes.
- README.md remains 229 lines and unchanged.
