---
title: "优化 README 结构与快速开始"
type: chore
ticket: 2
created: '2026-12-26'
status: built
baseline_revision: '95c1867465da74e75a163daa0d9fa12c46155d1d'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** 无（工单未声明 REQ/INV/OKR ID）

**Problem:** 根目录 `README.md` 当前 229 行，把安装细节、GitHub 布局、标签、状态生命周期、并行 worktree 与排障说明集中在一起，快速开始、安装步骤和文档入口分散，并与 `docs/` 下已有说明重复。

**Approach:** 在 `README.md` 增加集中的 `## 快速开始`，明确前置条件、三种宿主安装命令、Codex `codex plugin list` 与首个验证命令 `npm test`；将长篇安装/Autopilot 安装/排障说明迁入 `docs/guides/getting-started.md`，将 GitHub 布局、标签、状态生命周期、并行 worktree 与阶段职责迁入 `docs/guides/ticket-tree.md`，同步更新文档索引、开发指南与测试。

## Boundaries & Constraints

**Always:** 只修改任务相关文档与测试；新增或修改的文档与 BMAD 产物使用简体中文，命令、标识符、路径和分支名保持英文；README 保留项目定位、调用方式、9 个 skill 概览、工作流图、文档导航、许可证与参考工程；所有相对链接和 Markdown 标题锚点可解析；`docs/README.md` 索引每个新增指南；更新 `tests/packaging.test.mjs` 时保留并补充有效断言。

**Never:** 不新增与既有 docs 重复的长篇说明；不删除或弱化现有测试覆盖；不修改运行时脚本、workflow、Autopilot 策略、版本声明或仓库治理配置；不执行 `git push`、创建 PR、合并或创建 tag/release。

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| AC-1 | QUICK_START | 新读者打开根 `README.md` | `## 快速开始` 集中列出前置条件、Codex/OpenCode v2/BMAD 模块安装命令、Codex `codex plugin list` 与首个验证命令 `npm test` | 无 |
| AC-2 | LONG_FORM_MOVE | 读者需要完整安装、Autopilot 或排障说明 | `docs/guides/getting-started.md` 提供单一入口，README 仅保留核心概览与链接 | 无 |
| AC-3 | GITHUB_DETAILS_MOVE | 读者需要 GitHub 布局、标签、状态生命周期或 worktree 细节 | `docs/guides/ticket-tree.md` 提供完整说明，README 不再重复长表 | 无 |
| AC-4 | LINK_AND_INDEX | 修改后的全部仓库文档 | `docs/README.md` 与开发指南结构索引新指南；相对链接与锚点全部可解析；README 行数低于原 229 行基线 | 缺失目标或锚点时 `tests/packaging.test.mjs` 失败 |

</frozen-after-approval>

## Code Map

- `README.md` -- 当前 229 行入口页；保留开头介绍、调用方式、9 个 skill 表、工作流图、文档导航、许可证与参考工程；重写快速开始并移除已迁移的长说明。
- `docs/guides/getting-started.md` -- 新增的安装与快速开始单一事实源；承接前置条件、三种宿主安装细节、可选 Autopilot 安装、首个验证命令与故障排查。
- `docs/guides/ticket-tree.md` -- 本地工单树与 GitHub 镜像指南；当前第 30 行指向 `README.md#github-布局`；承接 GitHub 布局、标签、状态生命周期、阶段职责与并行 worktree 说明并改为内部锚点。
- `docs/README.md` -- 文档索引；新增 `guides/getting-started.md` 链接并更新 README、ticket-tree 的描述。
- `docs/development/development.md` -- 开发指南；项目结构增加 `getting-started.md`；移除与安装指南重复的试用安装命令并改为链接。
- `tests/packaging.test.mjs` -- 文档与打包测试；更新安装/文档位置断言，新增快速开始、迁移边界与 README 行数上限测试，保留链接可解析与索引覆盖检查。
- `_bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/tickets/story-story-readme-result.md` -- 本计划与交付记录。

## Tasks & Acceptance

**Execution:**
- [x] `README.md` -- 重组为快速开始、核心概览、调用方式、skill 一览、工作流、文档导航、许可证与参考工程 -- 明确首个验证命令并只保留入口信息
- [x] `docs/guides/getting-started.md` -- 新建安装与快速开始指南并承接 README 长说明 -- 形成单一入口，避免重复文档
- [x] `docs/guides/ticket-tree.md` -- 承接 GitHub 布局、标签、状态生命周期、阶段职责与并行 worktree -- 保持工单与 GitHub 镜像说明集中
- [x] `docs/README.md` 与 `docs/development/development.md` -- 更新索引、项目结构与重复安装命令 -- 确保导航完整且无重复说明
- [x] `tests/packaging.test.mjs` -- 更新并强化文档结构、快速开始、链接与行数断言 -- 防止 README 再次膨胀或链接失效

**Acceptance Criteria:**
- AC-1: WHEN 读者打开 README 的快速开始，THE repository SHALL 清楚列出前置条件、Codex/OpenCode v2/BMAD 模块安装命令、Codex `codex plugin list` 和首个验证命令 `npm test`。
- AC-2: WHEN 读者需要完整安装、Autopilot 或排障说明，THE docs SHALL 在 `docs/guides/getting-started.md` 提供单一入口，而 README SHALL 仅保留核心概览与链接。
- AC-3: WHEN 读者需要 GitHub 布局、标签、状态生命周期或并行 worktree 细节，THE docs SHALL 在 `docs/guides/ticket-tree.md` 提供完整说明，而 README SHALL 不再重复长表。
- AC-4: WHEN 文档或测试变更提交，THE packaging tests SHALL 验证所有相对链接与锚点可解析、新指南被索引，且 README 行数低于原 229 行基线。

## Implementation Notes

- `README.md` 从 229 行收敛为 117 行：新增前置条件、Codex CLI/OpenCode v2/BMAD v7 模块三个独立安装代码块、`codex plugin list` 与 `npm ci`/`npm test` 首个验证命令；保留项目定位、调用方式、9 个 skill、工作流、文档导航、许可证与参考工程。
- 新增 `docs/guides/getting-started.md`，承接完整安装、本地检出安装、可选 Autopilot 安装、首个验证与故障排查；`docs/guides/ticket-tree.md` 承接 GitHub 布局、标签、状态生命周期、阶段职责与并行 worktree，并将旧 README 跨文件锚点改为指南内部锚点。
- 同步更新 `docs/README.md`、`docs/development/development.md`、`docs/development/testing.md`、`docs/architecture.md` 与 `CONTRIBUTING.md` 的索引、链接和维护清单。
- `tests/packaging.test.mjs` 更新安装与文档位置断言，新增快速开始、三宿主独立代码块、长说明迁移、内部锚点、本地检出安装、维护清单入口与 README 行数低于 229 行基线的回归断言，保留相对链接与标题锚点可解析检查。
- 评审修复：按独立 `quick` 评审的 3 条 `patch` 发现，拆分 README 安装代码块、补回本地检出安装说明、把 `docs/guides/getting-started.md` 加入架构与贡献维护清单，并补充对应测试断言。

## Plan Change Log

## Review Triage Log

Verdicts: high=0, medium=3, low=0, false=0, maybe-false=0; lenses_ran=`quick`.

| Finding | Verdict | Route | Evidence |
| --- | --- | --- | --- |
| `README.md:13-25` 快速开始把三种互斥安装命令放在同一个可整体复制执行的 `bash` 代码块 | medium | patch | 已核实：`README.md` 在“同一宿主只需选择一种安装方式”下把 Codex CLI、OpenCode v2 与 BMAD v7 模块命令合并到一个代码块，整体复制会安装多个入口并触发指南已提示的重复 skill 或缺失宿主命令错误。已修复：拆为三个独立代码块，测试断言三个代码块与各自命令。 |
| `docs/development/development.md:206-215` 本地试用指向“从本仓库的 `skills/` 或 Git 仓库安装”，但新指南只给出远程源且未承接原 `npx skills add "$OLDPWD/skills" --skill '*'` 本地命令 | medium | patch | 已核实：基线 `development.md` 明确提供 `$OLDPWD/skills` 的本地模块安装命令，评审时 `docs/guides/getting-started.md` 的三种安装全部指向远程仓库，本地检出试用路径不可照做。已修复：指南新增 `### 从本地检出安装` 与 `$OLDPWD/skills` 命令，开发指南改为指向该章节与测试指南，测试已补断言。 |
| `docs/architecture.md:100` 与 `CONTRIBUTING.md:104-105` 的维护清单仍只指向 `README.md` 等文件，遗漏新安装单一入口 `docs/guides/getting-started.md` | medium | patch | 已核实：`docs/architecture.md` 扩展宿主步骤要求同步更新 `README.md` 等安装文档，`CONTRIBUTING.md` 的文档与 Autopilot 安装步骤清单也未列出 `docs/guides/getting-started.md`；本次迁移后 README 已把完整安装细节委托给该指南，后续安装变更按现清单维护会让指南过期。已修复：两处维护清单均加入 `docs/guides/getting-started.md` 并补充测试断言。 |

## Design Notes

- 新增 `getting-started.md` 而不是继续扩张 `development.md`：前者面向首次安装与验证，后者面向仓库开发和扩展，避免两种受众混杂；安装和试用命令统一在快速开始指南维护。
- 将 GitHub 布局、标签、状态生命周期与 worktree 细节放到 `ticket-tree.md`：该指南已负责本地工单树与 GitHub 镜像关系，集中后可从 README 直接进入，不再在 README 与 guide 之间往返。
- 保留 README 的 `## 参考工程` 作为最后一个二级标题，并继续把上游参考地址限制在该章节，满足既有仓库卫生检查。

## Verification

**Commands:**
- `npx vitest run tests/packaging.test.mjs` -- expected: packaging、文档链接、索引与 README 结构断言全部通过
- `npm run check` -- expected: Biome 检查通过
- `npm test` -- expected: 全部 Vitest 测试通过
- `python3 _bmad/method/scripts/tickets.py --project-root . status` -- expected: 退出 0，工单 3.2 无 problems
- `python3 _bmad/method/scripts/tickets.py --project-root . trace` -- expected: 退出 0，`clean=true`
- `node .github/scripts/bmad-gh-autopilot.mjs --check` -- expected: 策略校验通过

**Observed Results:**
- `npx vitest run tests/packaging.test.mjs -t '<14 个文档/快速开始/链接/锚点/README 行数测试>'` -- 退出 0；14 passed，24 skipped。
- `npx vitest run tests/packaging.test.mjs -t 'repository hygiene and host boundaries'` -- 退出 0；9 passed，29 skipped。
- `npm run check` -- 退出 0；12 files checked，无修复或警告。
- `node .github/scripts/bmad-gh-autopilot.mjs --check` -- 退出 0；`ok=true`、`mode=auto`。
- `python3 _bmad/method/scripts/tickets.py --project-root . status` -- 退出 0；工单 3.2 无 problems（评审阶段为 `in-review`，完成后置为 `built`）。
- `python3 _bmad/method/scripts/tickets.py --project-root . trace` -- 退出 0；`clean=true`。
- `python3 _bmad/scripts/resolve_config.py --project-root . --check` -- 退出 0；`ok=true`、`errors=[]`、`warnings=[]`。
- `git diff --check` -- 退出 0。
- `npx vitest run tests/packaging.test.mjs`（未过滤）与 `npm test` -- 当前沙箱未能完成：未过滤 packaging 运行 180s 超时，`npm test` 90s 超时；原因是测试内嵌套子进程（`npm pack --dry-run --json`、临时目录 Node import、Python `tomllib`）在沙箱中失败或阻塞（`$HOME/.npm` 不可写、嵌套 `spawnSync` 受限），三个子进程用例单独复现均为环境错误，未记为通过。

**Environment / fallback notes:**
- `uv run` 因只读 uv 缓存和受限 DNS 无法执行（`uv run --offline` 退出 2），BMAD 脚本改用 `python3` 运行。
- 受影响的文档、链接、锚点、索引、README 结构、维护清单与仓库卫生断言均已实际执行并通过；仅上述与本变更无关的沙箱子进程用例未获得运行证据。

**AC Proof:**
- AC-1: `README.md:7-38` 的快速开始列明前置条件、三个独立宿主安装块、`codex plugin list`、`npm ci` 与首个验证命令 `npm test`；对应 packaging 测试通过。
- AC-2: `docs/guides/getting-started.md` 提供完整安装、本地安装、Autopilot 安装、首个验证与排障；README 仅保留入口与链接；索引与链接测试通过。
- AC-3: `docs/guides/ticket-tree.md:23-128` 承接 GitHub 布局、标签、状态生命周期、阶段职责与并行 worktree；README 不再包含长表；对应结构断言通过。
- AC-4: `README.md` 为 117 行（低于 229 行基线）；`docs/README.md` 与开发指南结构索引新指南；全部相对链接和标题锚点测试通过。

## Delivery Notes

- 分支：`story/3.2-story-优化-readme-结构与快速开始`；基线：`95c1867465da74e75a163daa0d9fa12c46155d1d`。
- 计划内仅做本地提交；沙箱对 `.git` 只读，`git commit` 因 `index.lock: Read-only file system` 被阻止，改动保留在工作树中，交由 Autopilot 校验 guardrails 后提交/发布。
- 未执行 `git push`、未创建 PR、未合并，也未修改版本、workflow、策略或禁止路径。


## Code Review

### 2026-12-26

**Code review complete.** 0 decision-needed, 3 patch, 0 defer, 5 rejected.

- [x] [Review][Patch] README 表格缺失守卫补齐 `| BMAD v7 概念 | GitHub 表示 |` 与 `| 标签 | 类别 | 含义 |` [tests/packaging.test.mjs:865]
- [x] [Review][Patch] README 迁移标题缺失守卫补齐四个 `###` 安装小节 [tests/packaging.test.mjs:735]
- [x] [Review][Patch] 快速开始指南自动合并策略段落收敛为引用权威参考 [docs/guides/getting-started.md:76]

**Rejected**
- `README.md:9` 版本门槛重复 — REFUTED：AC-1 有意保留，测试断言同步。
- `README.md:17-31` 安装命令重复 — REFUTED：AC-1 要求，测试断言逐命令一致。
- `tests/packaging.test.mjs:1318-1321` 行数断言放宽 — REFUTED：AC-4 规定 `<229`。
- `README.md:7-38` 前置条件压缩 — REFUTED：批准意图选择 R1 压缩概览 + R3 指南详情。
- `README.md:34` `codex plugin list` 说明位置 — REFUTED：事实正确，无具体读者损害。
