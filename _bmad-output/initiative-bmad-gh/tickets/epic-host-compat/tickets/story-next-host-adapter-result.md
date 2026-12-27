---
title: "下一个宿主适配层方案与骨架"
ticket: 2
status: built
interactive: false
review: none
review_model: "deferred to Autopilot review phase"
baseline_revision: "c14046f30dad5bce5ff0df7fdae6fef68c189b95"
---

# 下一个宿主适配层方案与骨架

## Summary

交付宿主无关的技能适配契约、测试专用参考适配器骨架、隔离 npm 打包契约测试与统一兼容门禁。Codex 与 OpenCode v2 的生产清单、入口导出和启动行为保持不变，参考骨架不进入 npm 发布包，所有 skill 仍只读取 `skills/*/SKILL.md` 单一事实源。

## Verification & AC Proof

| ID | Implementation (file:line) | Executed Test / Command | Observed Result |
|---|---|---|---|
| E01-REQ-04 / INV-1 | `host-adapter-contract.mjs:5,237,254,272,276,286`; `.opencode/plugins/bmad-gh.js:1`; `tests/fixtures/reference-host-adapter.mjs:1` | `node scripts/host-adapter-contract.mjs --report /tmp/host-adapter-report.json`; `npx vitest run tests/bmad-gh/host-adapter.test.mjs --testTimeout=30000` | 契约统一暴露 `discoverSkillIds`、`parseSkill`、`loadSkills`、`toSkillRegistration` 与 `registerSkills`；参考适配器仅调用 `registerSkills`，在隔离打包产物中注册全部 10/10 个 skill，未复制或修改文件；注入坏条目与宿主拒绝条目时隔离 2 项并继续注册其余 9 项 |
| E01-REQ-05 / INV-3 | `package.json:10`; `scripts/host-adapter-contract.mjs:223`; `tests/fixtures/reference-host-adapter.mjs:9`; `tests/packaging.test.mjs:555` | `HOME=/tmp npm_config_cache=/tmp/npm-cache-bmad npm pack --dry-run --json`; `npx vitest run tests/packaging.test.mjs -t 'Codex plugin packaging|repository hygiene and host boundaries|keeps the reference host adapter test-only'` | 打包清单 37 个文件；`host-adapter-contract.mjs` 包含在发布包，`tests/` 与 `tests/fixtures/reference-host-adapter.mjs` 不在发布包；10 个 `skills/*/SKILL.md` 与源文件逐字节一致；Codex 清单、marketplace、OpenCode `main`/`exports` 与 `index.js` 未改动 |
| E01-REQ-06 / OKR-1 | `scripts/host-compat-gate.mjs:87,155,161,169`; `.github/workflows/opencode-v2-regression.yml:32`; `tests/bmad-gh/host-compat-gate.test.mjs:73` | `npx vitest run tests/bmad-gh/host-compat-gate.test.mjs --testTimeout=20000`; `npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs -t 'OpenCode v2 regression helpers|OpenCode v2 real install contract fixture|OpenCode v2 plugin failure isolation|OpenCode v2 CI gate configuration'` | 统一门禁在同一 JSON 报告与 `GITHUB_STEP_SUMMARY` 中写入 `hosts.reference-adapter`、`hosts.opencode-v2`、`hostStatuses` 与 `E01-REQ-04`/`E01-REQ-05`/`E01-REQ-06`；通过、失败、阻断分别退出 `0`/`1`/`2`；OpenCode 非回环回归与 CI 配置 13/13 通过 |
| Verification（验证覆盖） | `tests/bmad-gh/host-adapter.test.mjs:49`; `tests/bmad-gh/host-compat-gate.test.mjs:73`; `tests/packaging.test.mjs:596`; `tests/bmad-gh/opencode-v2-host.test.mjs:983` | `npm run check`; 定向 Vitest 套件；直接打包与插件导入验证 | 18 个文件 Biome 检查通过；新增两个套件 13/13 通过；包装与宿主边界定向检查全部通过；详细沙箱限制见下文 |

Executed verification commands:

```text
npm run check -> exit 0; 18 files checked; no fixes/warnings
HOME=/tmp npm_config_cache=/tmp/npm-cache-bmad npx vitest run tests/bmad-gh/host-adapter.test.mjs tests/bmad-gh/host-compat-gate.test.mjs --testTimeout=30000 -> exit 0; 2 files, 13/13 passed
HOME=/tmp npm_config_cache=/tmp/npm-cache-bmad node scripts/host-adapter-contract.mjs --report /tmp/host-adapter-report.json -> exit 0; registered 10/10, skipped 2, E01-REQ-04 passed, E01-REQ-05 passed
HOME=/tmp npm_config_cache=/tmp/npm-cache-bmad npm pack --dry-run --json -> exit 0; 37 files; reference adapter excluded; host-adapter-contract.mjs included
node --input-type=module -e "import { loadSkills } from './.opencode/plugins/bmad-gh.js'; ..." -> exit 0; 10 absolute skill paths loaded
npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs -t "OpenCode v2 regression helpers|OpenCode v2 real install contract fixture|OpenCode v2 plugin failure isolation|OpenCode v2 CI gate configuration" --testTimeout=20000 -> exit 0; 13 passed, 49 skipped
npx vitest run tests/packaging.test.mjs -t "Codex plugin packaging" -> exit 0; 3/3 passed
npx vitest run tests/packaging.test.mjs -t "repository hygiene and host boundaries" -> exit 0; 9/9 passed
npx vitest run tests/packaging.test.mjs -t "exposes the plugin through package main|registers every bundled skill through the OpenCode 2 setup transform|waits for an asynchronous OpenCode 2 transform|parses single-quoted and double-quoted|parses block scalars|keeps registering other skills|keeps the reference host adapter test-only" -> exit 0; 7/7 passed
npx vitest run tests/packaging.test.mjs -t "keeps relative Markdown links|keeps development guide project structure|contains no stale references|keeps numbered or tier terminology|documents the verified delivery workflow|README.md below" -> exit 0; 5/5 passed
UV_CACHE_DIR=/tmp/uv-cache UV_OFFLINE=1 uv run _bmad/scripts/resolve_config.py --project-root . --check -> exit 0; ok=true
python3 _bmad/method/scripts/tickets.py --project-root . status -> exit 0; ticket 1.2 status=built, tracker_status=backlog
python3 _bmad/method/scripts/tickets.py --project-root . trace _bmad-output/initiative-bmad-gh -> exit 0; clean=true, plan coverage missing_ids=[]
```

## Environment Notes

- 本沙箱阻止回环监听（`127.0.0.1` 返回 `EPERM`），因此无法在本地启动真实 OpenCode server；现有 OpenCode 门禁的非回环回归与统一门禁的 stub 分支已通过，真实宿主证据沿用 Story 1.1 基线并留给正常 CI 运行。
- 本沙箱中 Vitest runner 内的 `spawnSync` 偶发丢失子进程 stdout，且 `spawnSync('python3', ...)` 会挂起；受影响的既有 TOML 解析与两条打包 Vitest 用例未能在 runner 内完成。已通过直接运行等价的 `npm pack --dry-run --json` 与跨目录 Node 导入命令验证真实输出。
- `uv run --no-cache _bmad/scripts/render_skill.py ... --set workflow.review=none` 因网络禁用无法获取 `jinja2`；按已安装的 `bmad-build` 说明记录该限制，并继续遵循仓库规则与工单验证契约。
- `uv run _bmad/method/scripts/tickets.py` 在离线模式下缺少缓存的 `pyyaml`，因此使用已安装同版本依赖的系统 `python3` 直接执行同一验证脚本。

## Review

- 按 Autopilot implement 阶段要求未运行 `bmad-build` 完整评审或独立多代理评审；完整评审延后到紧随其后的 Autopilot review 阶段。

## Delivery Notes

- 分支：`story/1.2-下一个宿主适配层方案与骨架`；基线：`c14046f30dad5bce5ff0df7fdae6fef68c189b95`。
- 仅本地提交，未推送、未创建 PR、未合并，未修改 Autopilot 策略或受保护路径。
- 主要实现文件：`host-adapter-contract.mjs`、`.opencode/plugins/bmad-gh.js`、`tests/fixtures/reference-host-adapter.mjs`、`scripts/host-adapter-contract.mjs`、`scripts/host-compat-gate.mjs`、`.github/workflows/opencode-v2-regression.yml`、`package.json`、`biome.json`、新增与更新的测试及中文开发文档。

## Code Review

### 2026-12-27

> **Code review complete.** 3 `decision-needed`, 8 `patch`, 3 `defer`, 2 rejected.

- [ ] [Review][Decision] 共享打包/隔离工具重复 — `scripts/host-adapter-contract.mjs` 与 `scripts/host-compat-gate.mjs` 复制了 `scripts/opencode-v2-regression.mjs` 的打包/隔离/清理工具且已有漂移。Options: (a) 抽取共享模块并三处导入；(b) 保留重复但本次已修复具体漂移。Recommended: (a) 抽取共享模块，避免并行副本继续漂移。
- [ ] [Review][Decision] CI 中 PR 代码执行面 — workflow 对 `push`/`pull_request` 全分支运行，`npm pack` 执行生命周期脚本并动态导入检出中的 `tests/fixtures/reference-host-adapter.mjs`。Options: (a) 保持现状并依赖 fork 无 secrets 与可信作者自动合并；(b) 使用 `--ignore-scripts` 打包并固定 fixture 来源。Recommended: (b) 至少 `--ignore-scripts`，并评估固定 fixture 来源。
- [ ] [Review][Decision] 公开契约的 npm 子路径导出 — `package.json` `exports` 仅 `"."`，但 `host-adapter-contract.mjs` 已随包发布且文档称其为公开契约。Options: (a) 增加 `"./host-adapter-contract": "./host-adapter-contract.mjs"` 子路径导出；(b) 将文档措辞限定为仓库内适配器。Recommended: (b) 先限定文档，保持 `exports` 不变。

- [x] [Review][Patch] 失败隔离受 `onError` 抛错破坏 [host-adapter-contract.mjs:307]
- [x] [Review][Patch] `runCommand` 缺少进程组终止与硬超时 [scripts/host-adapter-contract.mjs:111]
- [x] [Review][Patch] 报告缺少 token/PII 脱敏 [scripts/host-adapter-contract.mjs:150]
- [x] [Review][Patch] 硬编码拒绝 skill id [scripts/host-adapter-contract.mjs:355]
- [x] [Review][Patch] `packagedSkillIds` 报告源目录而非打包目录 [scripts/host-adapter-contract.mjs:422]
- [x] [Review][Patch] 契约版本常量未被报告使用 [scripts/host-adapter-contract.mjs:5]
- [x] [Review][Patch] 测试指南测试文件清单过时 [docs/development/testing.md:13]
- [x] [Review][Patch] 门禁组合测试（参考适配器真实 runner） [tests/bmad-gh/host-compat-gate.test.mjs:75]

- [x] [Review][Defer] 异步 `register` 回调失败隔离 — 当前宿主均为同步 register；结算检查：新增异步宿主用例后验证 promise rejection 被隔离。
- [x] [Review][Defer] OpenCode 侧门禁组合测试 — 参考侧已补测试；结算检查：在可回环 CI 中用 `fake-opencode` 跑真实 `opencodeRunner` 组合。
- [x] [Review][Defer] `discoverSkillIds` 符号链接跟随 — 保留插件兼容语义；结算检查：如契约暴露给不受信目录则增加 root 逃逸防护。

Rejected:
- REFUTED `discoverSkillIds` 两实现不一致导致门禁误判 — 契约版本为失败隔离刻意宽松，OpenCode 版本为健康枚举严格；任一侧失败仍令门禁失败，不会误绿。
- REFUTED CI 10 分钟预算不可从 diff 证明 — 属运行时证据而非代码缺陷；正常 CI 冷缓存运行结算。
