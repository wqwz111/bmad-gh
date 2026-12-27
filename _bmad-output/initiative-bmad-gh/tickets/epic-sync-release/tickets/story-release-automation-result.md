---
title: '0.2.0 发布检查清单与自动化'
type: feature
ticket: '2'
created: '2026-12-27'
status: built
baseline_revision: '7fe8e0c21a1853b2f63cf480ce076f16b31d745c'
route: full
route_source: auto
risk: high
review: none
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - CONTRIBUTING.md
  - docs/development/testing.md
  - package.json
  - package-lock.json
  - .codex-plugin/plugin.json
  - .agents/plugins/marketplace.json
  - skills/bmod-bmad-gh/bmod.toml
  - .github/workflows/ci.yml
  - docs/architecture.md
  - docs/development/development.md
  - scripts/host-compat-gate.mjs
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-08, E02-REQ-09, INV-4, OKR-2

**Problem:** 0.2.0 发布前缺少统一自动化入口，版本声明、工作树、目标 tag、必跑测试与 BMAD 校验只能人工逐项核对，容易遗漏，也可能把“检查通过”误当成自动发布授权。

**Approach:** 新增只读 `scripts/release-check.mjs` 与 `npm run release:check` 入口。检查器接受目标版本（未指定时取 `package.json` 版本），一次汇总五处版本声明、Git 工作树、`v<version>` tag 与四项必跑命令，向 stdout 输出统一 JSON 报告与人工发布清单；任一阻断都以非零退出并一次列全。

## Boundaries & Constraints

**Always:** `INV-4`：检查器只读，禁止自动修改版本、创建提交、push、创建 tag 或 GitHub Release；版本不一致、工作树不干净、目标 tag 已存在或必跑检查失败都必须非零退出并列出全部阻断项；stdout 输出单个 JSON 对象，顶层固定含 `ok` 布尔值与 `blockers` 数组；通过时只提供可审阅清单，push、tag 与 GitHub Release 保留为维护者显式操作。

**Never:** 不修改当前插件版本 `0.1.0`，`0.2.0` 只用于检查逻辑与测试夹具；不修改 `.github/workflows/ci.yml`（受 guardrail 禁止）；不扩展到 Story 2.3 Deploy Key；不调用 `git push/tag`、`gh release` 或任何远端写操作；不把自动检查通过等同于自动发布授权。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-04 | CONSISTENT_VERSIONS | 五处版本声明（`package-lock.json` 含两处）均为目标 `0.2.0` | 版本检查通过，`ok: true`，`blockers: []` | 无错误 |
| E02-REQ-05 | VERSION_MISMATCH | 单个或多个声明偏离目标，或彼此不一致 | 非零退出；`checks.versions.mismatched_files` 与 `blockers` 列出全部不一致文件 | `blockers[].code = "version_mismatch"` |
| E02-REQ-06 | AGGREGATE_GATES | 同时注入脏工作树、已存在 `v0.2.0` 与必跑检查失败 | 非零退出；一次列出 `dirty_worktree`、`tag_exists` 与全部 `required_check_failed` | 不因首个阻断短路 |
| E02-REQ-08 | READ_ONLY_BOUNDARY | 通过场景，核对 refs/tags/HEAD/工作树与 fake `gh` | stdout 仅输出含人工清单的 JSON；Git 历史与工作树不变，未调用 push/tag/release/`gh` | 无副作用 |
| E02-REQ-09 | JSON_REPORT | 通过与阻断场景 | stdout 可解析 JSON，顶层含布尔 `ok` 与数组 `blockers` | 参数错误也输出 JSON 并非零退出 |

</frozen-after-approval>

## Code Map

- `scripts/release-check.mjs` -- 新增仓库级只读 CLI；实现版本读取、Git 状态/tag 检查、必跑命令执行、阻断聚合与 JSON 报告；导出纯函数供单测直接调用。
- `tests/bmad-gh/release-check.test.mjs` -- 新增 Vitest 套件；在临时 Git 仓库通过真实 CLI 验证一致/不一致版本、多阻断聚合、JSON 契约、只读副作用；fake `npm`/`uv`/`gh` 与临时 `bmad-gh-autopilot.mjs` 提供故障注入，真实 `git` 校验 refs/tags/HEAD。
- `package.json` -- 新增 `"release:check": "node scripts/release-check.mjs"` 入口；保持 `version: "0.1.0"`。
- `CONTRIBUTING.md` -- 在版本一致性与发布流程说明目标版本检查、JSON 阻断契约和人工 push/tag/Release 边界。
- `docs/development/testing.md` -- 基础检查改为 9 个测试文件，补充发布前检查命令与测试覆盖行。
- `docs/development/development.md` -- 脚本表、测试树、单测命令与版本一致性章节补充 `release:check`。
- `docs/architecture.md` -- 脚本与测试清单补充发布检查器及本地/CI 复用同一 JSON 的说明。
- `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-release-automation-result.md` -- 本任务计划与结果收据，保存 trace 与验证证据。

## Tasks & Acceptance

**Execution:**
- [x] `_bmad-output/spec-0-2-0-release-check.md` -- 先写本地 spec 与失败测试清单 -- 满足非平凡改动的 RED 前置要求（文件被 `.gitignore` 忽略，不提交）。
- [x] `tests/bmad-gh/release-check.test.mjs` -- 先建立临时 Git 仓库与 fake 命令夹具并确认 RED -- 证明版本、阻断、JSON 与只读边界。
- [x] `scripts/release-check.mjs` -- 实现只读检查、完整阻断聚合与 JSON 报告 -- 满足 E02-REQ-04/05/06/08/09。
- [x] `package.json`、`CONTRIBUTING.md`、`docs/development/testing.md`、`docs/development/development.md`、`docs/architecture.md` -- 接入命令入口并同步中文文档 -- 让本地与 CI 可复用同一结果并保持授权边界清晰。
- [x] 本 result 文件 -- 填入实现记录、验证输出与最终状态 -- 保留可审计收据。

**Acceptance Criteria:**
- E02-REQ-04: WHEN 维护者以目标版本运行发布前检查，检查器 shall 核对五处版本声明并报告每处的实际值、期望值与状态。
- E02-REQ-05: IF 任一版本声明与目标或共同版本不一致，THEN 检查器 shall 非零退出并在报告中列出全部不一致文件。
- E02-REQ-06: IF 工作树不干净、目标 tag 已存在或任一必跑测试/BMAD 校验失败，THEN 检查器 shall 非零退出并一次列出全部阻断项。
- E02-REQ-08: WHEN 发布前检查通过，检查器 shall 只输出可审阅 JSON 清单，不修改版本、不创建提交/tag、不 push、不创建 GitHub Release。
- E02-REQ-09: WHEN 发布前检查完成，stdout shall 输出机器可读 JSON，顶层含布尔 `ok` 与 `blockers` 数组，供本地和 CI 共用。

## Implementation Notes

- `scripts/release-check.mjs` 提供 `runReleaseCheck`/`runCli` 与版本判定纯函数；默认读取仓库根（由 `git rev-parse --show-toplevel` 解析），支持 `--version <semver>` 与 `--help`，不提供任何写操作入口。
- 版本声明统一收集 6 处字段（5 个文件，`package-lock.json` 的根 `version` 与 `packages[""].version` 分列）；不一致时按文件去重并在 `checks.versions.mismatched_files` 与 `blockers[]` 中完整列出。
- Git 检查只调用 `git status --porcelain=v1 --untracked-files=all` 与 `git rev-parse --verify --quiet refs/tags/<tag>`；必跑命令固定顺序执行 `npm run check`、`npm test`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`，失败不短路。
- 子进程 runner 收集截断输出用于脱敏错误摘要，并在超时或信号时清理 POSIX 进程组；输出只保留安全摘要，不向 JSON 写入完整 stdout/stderr。`release_checklist` 与 `authorization` 明确 push、tag 与 GitHub Release 由维护者显式执行。
- 新增 10 个用例：7 个临时 Git 仓库 CLI 用例（覆盖一致版本、单个/多个版本不一致、脏工作树、已存在 tag、四项必跑命令全部失败与参数错误 JSON）、1 个 `--help` 用例与 2 个纯函数用例；额外覆盖 `package-lock.json` 两处字段、只读快照与 fake `gh` 未调用。
- 未修改 `.github/workflows/ci.yml`、`_bmad/custom/gh-autopilot.toml`、其他受 guardrail 禁止路径或当前版本号 `0.1.0`。
- 意外情况：构建阶段沙箱的 worktree 公共 `.git` 曾只读；本 story 的代码改动现已在 `40c4dfd` 提交，工作树干净。
- 沙箱限制：完整 `tests/packaging.test.mjs` / `npm test` 在 `npm pack --dry-run --json` 子进程处长时间无进展，已停止；与本次改动相关的打包静态/文档契约测试已单独跑通，未把未完成的全量测试记为通过。

## Plan Change Log

## Review Triage Log

## Design Notes

- 默认 `--version` 取自 `package.json`；显式传入时作为目标版本，所有声明都必须等于该值。`v<version>` 为目标 tag。
- 必跑命令固定为 `npm run check`、`npm test`、`uv run _bmad/scripts/resolve_config.py --project-root . --check`、`node .github/scripts/bmad-gh-autopilot.mjs --check`；检查器顺序执行并收集全部失败。
- 报告最小契约：`{ "ok": false, "status": "blocked", "target": {"version":"0.2.0","tag":"v0.2.0"}, "checks": {...}, "blockers": [{ "code": "...", "message": "..." }], "release_checklist": ["..."], "authorization": {"push":"maintainer","tag":"maintainer","github_release":"maintainer"} }`。
- 不把子进程完整输出写入 JSON；阻断项保留命令、退出码与错误信息，避免报告膨胀或泄露环境变量。
- 检查器仅用 `git status --porcelain=v1`、`git rev-parse --show-toplevel`、`git rev-parse --verify --quiet refs/tags/<tag>` 与只读文件读取；测试用快照断言 HEAD、refs、tags、工作树与 fake `gh` 日志均未变化。

## Verification

**Commands:**
- RED 基线（实现前）: `npx vitest run tests/bmad-gh/release-check.test.mjs --reporter=dot` -- 因 `scripts/release-check.mjs` 尚不存在而失败；随后补齐实现。
- `npx vitest run tests/bmad-gh/release-check.test.mjs --reporter=dot` -- result: 1 file / 15 tests passed.
- `npm run check` -- result: checked 20 files, no fixes applied.
- `npx vitest run tests/bmad-gh/skills.test.mjs --reporter=dot` -- result: 1 file / 103 tests passed.
- `npx vitest run tests/packaging.test.mjs --reporter=dot -t "declares the Codex compatibility manifest|registers the root plugin|keeps names and versions aligned|documents installation|keeps the development guide project structure aligned|keeps relative Markdown links|keeps AGENTS.md concise|keeps numbered or tier terminology|documents the verified delivery workflow|ships every Chinese repository guide|contains no stale references|indexes every repository guide"` -- result: 12 passed / 27 skipped.
- `node scripts/release-check.mjs --help` -- result: exit 0; 用法包含 `--version <version>` 与 `Exit codes: 0 passed, 1 blocked`.
- `node scripts/release-check.mjs --unknown` -- result: exit 1; stdout 可解析 JSON，`ok: false`、`blockers[0].code = "invalid_arguments"`.
- `UV_CACHE_DIR=/tmp/uv-cache UV_OFFLINE=1 uv run _bmad/scripts/resolve_config.py --project-root . --check` -- result: `ok: true`.
- `node .github/scripts/bmad-gh-autopilot.mjs --check` -- result: `ok: true`，`mode: auto`。
- `git diff --check` -- result: exit 0；新文件另行检查无尾随空白。
- `tests/packaging.test.mjs` 全量与 `npm test` 全量 -- 未完成：当前沙箱中 `spawnSync` 启动子 Node 时返回 `EPERM` 并丢失 stdout（`resolves every bundled skill when imported from another working directory` 因此失败），`npm pack --dry-run --json` 子进程随后挂起；已中止，未把未完成的全量测试记为通过。直接 shell 执行 `HOME=/tmp/bmad-gh-home npm_config_cache=/tmp/npm-cache npm pack --dry-run --json` 可 exit 0；变更相关测试与静态契约均通过。

## Delivery Notes

- 当前分支：`story/2.2-0-2-0-发布检查清单与自动化`；基线：`7fe8e0c21a1853b2f63cf480ce076f16b31d745c`。
- 已 commit：改动位于 `40c4dfd`。未 push、未创建 PR、未创建 tag 或 GitHub Release。

## Code Review

### 2026-12-27

> **Code review complete.** 3 `decision-needed`, 13 `patch`, 2 `defer`, 4 rejected.

Executed review level: high（sharded）; target mode: change; base `7fe8e0c`..HEAD `40c4dfd`。

**Decision**

- [ ] [Review][Decision] F8 `blockers[].actual` 形状在单字段为字符串、多字段为对象 — Options: 统一为按字段的对象（推荐）或文档同时说明两种形状。 Recommended: 统一对象。 — 为本地/CI 消费者提供单一机器可读结构。
- [ ] [Review][Decision] F9 [Spec conflict] 未实现“彼此不一致”对称检测；`package.json` 为孤立值时不会列出该文件 — Options: 实现众数/对称检测（推荐）或保持 package.json 为目标并改写 I/O 矩阵。 Recommended: 实现对称检测。 — 冻结意图需人工重新协商。
- [ ] [Review][Decision] F10 子进程/脱敏/TOML 工具与既有脚本重复且已分叉 — Options: 提取共享模块并补齐 win32 `taskkill`（推荐）或保留副本并记录漂移。 Recommended: 提取共享模块。 — 共享助手泛化会改变契约面。

**Patch**

- [x] [Review][Patch] F1 恢复发布流程中的 `npm ci` 前置 [CONTRIBUTING.md:90]
- [x] [Review][Patch] F2 修正 result 文档过期/夸大声明 [story-release-automation-result.md]
- [x] [Review][Patch] F3 工作树变更行脱敏并给读取错误传入 env [scripts/release-check.mjs]
- [x] [Review][Patch] F4 拓宽脱敏并新增 PAT/Bearer 测试 [scripts/release-check.mjs]
- [x] [Review][Patch] F5 `writeText` 对 EAGAIN 限次、EPIPE 优雅停止 [scripts/release-check.mjs:102]
- [x] [Review][Patch] F6 `runCli` 转发 `gitTimeoutMs` [scripts/release-check.mjs:750]
- [x] [Review][Patch] F7 `--version` 拒绝吞并后续 flag [scripts/release-check.mjs:299]
- [x] [Review][Patch] F11 必跑命令后重查工作树/tag [scripts/release-check.mjs]
- [x] [Review][Patch] F15 新增 `release:check` npm 入口断言 [tests/bmad-gh/release-check.test.mjs]
- [x] [Review][Patch] F16 新增默认目标来自 `package.json` 的判别用例 [tests/bmad-gh/release-check.test.mjs]
- [x] [Review][Patch] F17 新增必跑命令超时路径用例 [tests/bmad-gh/release-check.test.mjs]
- [x] [Review][Patch] F18 新增 PAT/Bearer 脱敏用例 [tests/bmad-gh/release-check.test.mjs]
- [x] [Review][Patch] F19 新增非仓库目录失败用例 [tests/bmad-gh/release-check.test.mjs]

**Defer**

- [x] [Review][Defer] F12 正常完成路径可能遗留孙进程 — deferred: 运行时用双 fork 子进程验证可达性。
- [x] [Review][Defer] F13 信号处理立即退出未升级 SIGKILL — deferred: 运行时信号测试验证。

**Rejected**

- R10 版本清单三处重复（当前无分叉）。
- R12 第三个 TOML 解析器（BOM/点号键，低影响 PLAUSIBLE）。
- R23 `release_checklist` 始终附带 / `--help` 纯文本（低影响）。
- R30 模块级 `activeChildren` 共享并发 API 运行（低影响 PLAUSIBLE）。
