---
title: "Issue 自动分诊与类型标签映射"
ticket: 1
status: built
interactive: false
review: high
review_model: "继承当前会话模型（fresh isolated codex exec sessions；spawn_agent fork_turns=none 未交付任务正文后回退）"
baseline_revision: "f1523b803de747f9e25d3e3b72eb5420137ef112"
---

# Issue 自动分诊与类型标签映射

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E03-REQ-01 | `skills/bmad-gh-autopilot/scripts/autopilot.mjs:668,715,1891,1912`；`skills/bmad-gh-autopilot/assets/gh-autopilot.toml:22-32`；`_bmad/custom/gh-autopilot.toml:20-30` | `npx vitest run tests/bmad-gh/autopilot-policy.test.mjs`；`npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'intakes mapped|treats more than one matching|matches body-only'`；`npm test` | 通过；`story`/`spike`/`bug`/`epic` 映射与别名解析正确；显式 `type_labels` 下多叶子类型及同类型多规则按冲突跳过，旧策略保留兼容行为；策略校验拒绝重复别名和内部/状态标签冲突 |
| E03-REQ-02 | `autopilot.mjs:3004,4755-4919`（`issueAuthorAssociation`、triage 阶段、`issueOverrides`）；`autopilot.mjs:668` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'applies triage gates|triages opt-in|recovers from triage audit|handles author-association|keeps observe read-only'`；`npm test`（`autopilot-engine.test.mjs:2665,2877,3049,3111,3265`） | 通过；只有 `intake.mode = "labeled"`、显式 `type_labels`、显式 opt-in、作者关联允许且恰好命中一条规则时才补标签；`require_labels` 失败或无 opt-in 不产生副作用；作者查询/评论失败 fail-closed，评论失败不落标签并在下一轮重试 |
| E03-REQ-03 | `autopilot.mjs:1891-1958,4763-4776,4916-4924`；`autopilot-engine.test.mjs:2622,2760` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'intakes mapped|labels rule-inferred epic'`；`npm test` | 通过；显式、冲突或规则分诊得到 `epic` 时不创建叶子工单；规则分诊 epic 在非 observe 模式补标签并发表自然中文容器说明；未默认回退为 `story` |
| E03-REQ-04 | `autopilot.mjs:668-1335`；`autopilot-policy.test.mjs`；两份策略与模板；`docs/reference/autopilot.md:62-76,122` | `npx vitest run tests/bmad-gh/autopilot-policy.test.mjs`；`npm run check`；`node .github/scripts/bmad-gh-autopilot.mjs --check` | 通过；旧 `require_labels`/`intake.mode` 语义保留，`enforce_type_labels` 仅由规范化推导且不可由 TOML 覆盖；模板为 `mode = "observe"` + 显式 opt-in/作者白名单/唯一规则，本仓策略以 `mode = "auto"` 显式启用同一结构 |
| E03-REQ-05 | `autopilot.mjs:1928-1960,4760-4924`；`autopilot-engine.test.mjs:2809,2938,3049,3111` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'keeps observe read-only|preserves an existing human|recovers from triage audit|handles author-association'`；`npm test` | 通过；已有人工类型标签时不覆盖；重复运行不重复写标签/评论；marker 恢复不会重复评论；issue 标题/正文保持不变 |
| E03-REQ-06 (OKR-3) | `autopilot.mjs:97-98,2639-2669,2759,4311,6014,7085`；`autopilot-engine.test.mjs:2809,2968,3233,3265,3332` | `npx vitest run tests/bmad-gh/autopilot-engine.test.mjs -t 'keeps observe read-only|keeps triage read-only|rejects configured status-label|isolates automation|keeps custom model-key'`；`npm test` | 通过；observe/dry-run 不改 issue/工单，assist 等待 `/bmad run`，auto 在窗口内可选择消费；状态标签冲突在任何副作用前拒绝；模型/自动化/Deploy Key/自定义 `MODEL_AUTH` 不泄漏到 plan、gh、uv、普通 git 或 artifact，Codex 仅接收选中模型密钥 |
| OKR-3 | Story 3.1 归属 `epic-autopilot-intake`，并绑定 E03-REQ-01..06 | `tickets.py trace`；`npm test` | trace 显示 OKR-3 的 `stories`/`claimed_by_stories` 为 3.1，无未覆盖需求、无 dangling covers/invariants |
| INV-5 | `initiative-bmad-gh.md:46`；`epic-autopilot-intake.md:34`；`skills/bmad-gh-autopilot/scripts/autopilot.mjs:97-98,668-1335,2639-2669` | `node .github/scripts/bmad-gh-autopilot.mjs --check`；隔离 sentinel 与策略负向测试；`tickets.py trace` | 通过；仅在显式 opt-in、作者权限与唯一规则满足时分诊/建工单；模型密钥不进 plan/不可信 issue 路径；参数化 `api_key_env` 保留名与子进程环境清理已覆盖 |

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
uv run _bmad/method/scripts/tickets.py trace -> exit 0; clean=true
git diff --check -> exit 0
```

RED baseline: before production edits, policy tests rejected `intake.type_labels`/`intake.triage`, engine tests failed on unknown policy fields, and `skills.test.mjs` failed on missing Deploy Key/triage documentation. During review-fix RED, new tests reproduced duplicate same-type rule acceptance, failed-match fallback to story, comment-failure partial state, configured status-label collision, and leaked automation/custom model env values.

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

- Triage stays deterministic in plan and never calls `models.roles.triage`; the model role remains schema-compatible, and no model key enters plan or untrusted issue paths.
- `require_labels` keeps legacy AND semantics; explicit `type_labels` enables strict type conflict handling, and `enforce_type_labels` is an internal normalized flag that raw TOML cannot override.
- `intake.triage.mode = "opt_in"` requires `intake.mode = "labeled"` and explicit `type_labels`; comment is written before label, and a comment failure leaves no partial label/ticket and retries next plan.
- Keep policy template/repository non-comment structure identical per repository governance; template conservatism is expressed by `mode = "observe"` plus per-issue opt-in, author whitelist and unique rule, while the repository policy uses `mode = "auto"` with the same constraints.
- Local tests prove child-environment/report isolation and the post-checkout selector; actual GitHub Actions runner and live GraphQL behavior are recorded as `NOT VERIFIED`.
- The ticket store is GitHub, so `tickets.py mark` exits 2 by contract; this result file records `status: built` while tracker status remains owned by the external store.

## Delivery Notes

- Branch: `feat/autopilot-triage-deploy-key`; baseline: `f1523b803de747f9e25d3e3b72eb5420137ef112`.
- Local commit only; no push, no GitHub Issue/PR/tag/release, no Deploy Key creation, and no ruleset changes.
- Template/install copies and policy files remain byte/structurally aligned; README.md remains 229 lines and unchanged.
