---
title: "OpenCode v2 技能注册真实宿主回归门禁"
ticket: 1
status: built
interactive: false
review: high
review_model: "deepseek-flash (high reasoning; fresh isolated codex exec sessions fallback)"
baseline_revision: "6734930da3d70a9d756f85a8a97c72c38a258e3a"
---

# OpenCode v2 技能注册真实宿主回归门禁

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E01-REQ-01 / OKR-1 / INV-1,INV-3 | `.opencode/plugins/bmad-gh.js:241`, `scripts/opencode-v2-regression.mjs:635,650,897,1036` | `node scripts/opencode-v2-regression.mjs --opencode /tmp/opencode2-cli/node_modules/@opencode/cli/bin/opencode.exe --report /tmp/opencode-v2-real-report.json`; `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000` | 退出 0（9.83s）；真实 OpenCode v2.0.32 注册 10/10 个打包 skill；`/api/plugin` 报告 `bmad-gh` 包插件 `active`，`git+file://` target 与提交 SHA 一致；宿主仅额外返回 `/builtin/` 的 `opencode`、`report`；58/58 定向测试通过 |
| E01-REQ-02 | `.opencode/plugins/bmad-gh.js:223`, `scripts/opencode-v2-regression.mjs:1036` | 真实门禁 positive payload 校验；定向测试覆盖 description 漂移、相对/错误后缀/不可读/隔离根目录外路径、frontmatter 残留、空正文与文件字节漂移 | 真实门禁校验 10 个 payload 全部通过；每个条目包含稳定 id、非空且与源 `SKILL.md` 一致的 description、隔离宿主根内绝对可读路径与去 frontmatter 正文 |
| E01-REQ-03 | `.opencode/plugins/bmad-gh.js:268,278`, `scripts/opencode-v2-regression.mjs:1137` | 真实门禁负向阶段；定向测试覆盖坏条目注册、健康条目缺失、诊断缺失、额外条目与不可读/符号链接循环条目 | 真实门禁隔离 `a-broken-opencode-smoke` 并注册其余 10 个健康 skill；真实 server stderr 包含 `[bmad-gh] skipped skill a-broken-opencode-smoke: Missing description`；插件日志中的控制字符已清理 |
| E01-REQ-06 / OKR-1 | `scripts/opencode-v2-regression.mjs:1555,1603`, `.github/workflows/opencode-v2-regression.yml:1` | 定向测试覆盖通过/失败/阻断、partial blocked、install outcome、summary 追加、token/C1 脱敏与 workflow 静态契约；`npm run check` | 报告与退出码 `0/1/2` 按契约工作；workflow 固定 action SHA、`contents: read`、checkout `persist-credentials: false`、`branches: ['**']`、真实 `@opencode/cli@2.0.32` 安装、`OPENCODE_INSTALL_OUTCOME` 阻断回落、`if: always()` 上传报告；12 个文件 Biome 通过 |
| INV-1 | `.opencode/plugins/bmad-gh.js:241,278`, `scripts/opencode-v2-regression.mjs:520,1253` | 真实门禁动态发现 `skills/*/SKILL.md`；ticket 1.1 验证表与 Verify 已改为动态描述（当前 10 个） | 源、打包产物、宿主注册集合均为同一 10 个 skill id；未写死数量；工单 trace clean |
| INV-3 | `scripts/opencode-v2-regression.mjs:276,650,1253` | 真实门禁与隔离测试；报告记录 `positive.isolation`/`negative.isolation` | HOME、XDG config/data/cache/state、npm cache 位于独立临时阶段目录；正负阶段安装 spec 与 commit 不同；未触碰真实用户配置 |
| REQ-01（真实 `git+file` 安装） | `scripts/opencode-v2-regression.mjs:486,635` | 真实 OpenCode v2.0.32 门禁；fake fixture 拒绝 `file:`、本地路径与 `bmad-gh@file:` 的定向测试 | 真实 `npm pack` 解包目录初始化 Git 仓库并提交后执行 `opencode plugin add git+file://<temp-repo>` 成功；fake 仅接受带已提交 HEAD 的 `git+file://` |
| REQ-02（真实宿主 API） | `scripts/opencode-v2-regression.mjs:650,856,897` | 真实 server `/openapi.json`、`POST /api/session`、`/api/plugin`、`/api/skill` 调用与定向测试 | 先校验 `skill.list`/`plugin.list`/`session.create`，等 `/api/plugin` 为 active 后读取 `/api/skill` 并刷新确认；不再使用不存在的 `skill list --json`/`debug skills --json` 子命令 |
| REQ-03（Biome） | `biome.json:4`, `package.json:29` | `npm run check` | 退出 0；检查 12 个文件，无修复、无警告 |
| REQ-04（工单与文档） | `docs/development/testing.md:82`, `docs/architecture.md:25`, `docs/development/development.md:23`, `_bmad-output/initiative-bmad-gh/tickets/epic-host-compat/tickets/story-opencode-v2-regression.md:43,48` | `uv run _bmad/method/scripts/tickets.py --project-root . status`; `... trace`; `wc -l README.md` | `status` 显示 ticket 1.1 `status=built`、`tracker_status=backlog` 且无 problems；`trace` 退出 0、`clean=true`、`covers_drift=[]`、`dangling_covers=[]`；README 保持 229 行且无 diff；文档无控制层级编号残留 |

Executed verification commands:

```text
npm run check -> exit 0; 12 files checked; no fixes/warnings
npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs --testTimeout=15000 -> exit 0; 58/58 passed; 100.41s
npm test -> exit 0; 6 files, 422/422 passed; 300.79s
node .github/scripts/bmad-gh-autopilot.mjs --check -> exit 0; ok=true, mode=auto
uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; ok=true, errors=[], warnings=[]
uv run _bmad/method/scripts/tickets.py --project-root . status -> exit 0; ticket 1.1 status=built, tracker_status=backlog; no problems
uv run _bmad/method/scripts/tickets.py --project-root . trace -> exit 0; clean=true
node scripts/opencode-v2-regression.mjs --opencode /tmp/opencode2-cli/node_modules/@opencode/cli/bin/opencode.exe --report /tmp/opencode-v2-real-report.json -> exit 0; status=passed; 10/10 positive and 10/10 negative
git diff --check -> exit 0
wc -l README.md -> 229; git diff -- README.md empty
```

RED baselines observed before production edits:

- `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs` on baseline `6734930` -> 40 tests, 34 failed / 6 passed (missing script/workflow and plugin isolation failures).
- Review-fix RED pass -> 57 tests, 14 failed / 43 passed (process cleanup, snapshot pack, plugin ID, path escape, builtin segment, API/session gaps, install outcome, summary/token/C1 assertions).

## Review

- **Executed level:** `high` (4 independent passes + 1 risk specialist + 1 fresh gap sweep).
- **Reviewer target/model/fallback:** `collaboration.spawn_agent(fork_turns="none")` was attempted first, but the harness dropped the task prompt for `fork_turns="none"` (a probe with `fork_turns="all"` returned the codeword while `none` asked for a task). Fallback used fresh isolated `codex exec --ephemeral --sandbox read-only --no-subagents` sessions from clean temporary review bundles (diff, current/baseline files, and key callers; cold bundles withheld spec, repository rules and verification logs). Reviewer model was the inherited `deepseek-flash` profile with high reasoning; no separate configured reviewer target was available. All reviewer sessions ran read-only and returned explicit `Checked:` coverage.
- **Cold control-flow (`cold-control`):** findings F1-F7 (startup timeout child leak; fixed 50ms materialization refresh; unreadable skill entry abort; descendant process timeout; signal cleanup; host-root path containment; fake materialization rejection path). All checked against the code and fixed; coverage included plugin, script, fixture, tests and workflow.
- **Cold cross-file (`cold-cross-file`):** findings R1-R6 (startup child cleanup; plugin ID validation; stale active snapshot fallback; fake package `exports` resolution; exact `session.create`; docs fake injection wording). All confirmed and fixed; coverage included exports/callers, report shapes, workflow/package/biome and docs consistency.
- **Informed tests (`informed-tests`):** findings TEST-1-TEST-6 (partial blocked aggregation, phase isolation, active-before-skill order, install outcome, OpenAPI/session failure paths, failure summary append). Test gaps confirmed and covered in `tests/bmad-gh/opencode-v2-host.test.mjs` with fixture modes.
- **Informed contract/standards (`informed-contract`):** findings CONTRACT-1, CONTRACT-2, DOC-1 (poll plugin before trust skill; restrict builtin exemption to `/builtin/` root; correct PATH wording). All confirmed and fixed; scope/README/forbidden-path checks confirmed clean.
- **Risk specialist (`risk-host-ci`):** findings RISK-01-RISK-07 (readiness child leak; lifecycle hooks/credentials in real checkout; process-group/server shutdown and signals; install `continue-on-error` fallthrough; unreadable skill stat; control-character log/summary injection; pack filename path escape). All confirmed against the diff and fixed with tests or containment guards.
- **Fresh gap sweep (`gap-sweep`):** findings GAP-01-GAP-04 (SIGKILL escalation after leader exit; stderr drain before diagnostics; repeated signal during async cleanup; report metadata control-character sanitization). All confirmed and fixed; POSIX process-group and signal tests were strengthened, and the sweep was not repeated per protocol.
- **Classification:** every retained finding above was `CONFIRMED` against the code and fixed. F2's exact 50ms failure was not reproduced on real OpenCode v2.0.32 because observed skills materialized before plugin `active`; the arbitrary delay and pre-active skill read were still confirmed against the documented contract and removed. Rejected claims: none.
- **Coverage gaps / unverified risks:** remote GitHub Actions execution was not run (no push); Windows `taskkill /T /F` was not executed on Linux; remote GitHub `opencode plugin add bmad-gh@git+https://...` was not run before push/publish. All local real-host, static, unit, RED, npm test and reviewer checks completed as recorded above.

## Rulings

- Negative-phase failure injection runs on the unpacked package copy and creates the temporary Git repository directly instead of running `npm pack` a second time. This prevents package lifecycle hooks from executing again while preserving the packaged file set plus the injected bad skill.
- Keep `continue-on-error: true` on the CI host-install step so the gate always writes a structured `blocked` report; pass `OPENCODE_INSTALL_OUTCOME` into the gate and abort before using any preinstalled binary.
- The ticket store is GitHub (`tickets.py mark` exits 2 by contract); the local result file records `status: built` while `tracker_status: backlog` remains owned by GitHub until completion/Story Sync.

## Delivery Notes

- Branch: `fix/story-1.1-opencode-v2-regression`; baseline: `6734930da3d70a9d756f85a8a97c72c38a258e3a`.
- Local commit only; no push, no PR/issue edits, no Autopilot policy/engine or `ci.yml`/`stage_review.py` changes.
- `README.md` remains 229 lines and unchanged.
- Main implementation files: `.opencode/plugins/bmad-gh.js`, `scripts/opencode-v2-regression.mjs`, `tests/fixtures/fake-opencode.mjs`, `tests/bmad-gh/opencode-v2-host.test.mjs`, `.github/workflows/opencode-v2-regression.yml`, `package.json`, `biome.json`, ticket 1.1 and the three development/architecture/testing docs.
