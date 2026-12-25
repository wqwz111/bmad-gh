---
title: "重组仓库文档布局结果"
source: "_bmad-output/spec-repo-docs-layout.md"
status: built
interactive: false
review: high
baseline_revision: "15e4cb9589d6d919d90e92f8902ee05569fd88bb"
branch: "docs/repo-docs-layout"
---

# 重组仓库文档布局结果

## Verification & AC Proof

| 检查 | 真实命令 | 结果 |
| --- | --- | --- |
| RED 基线 | `PATH=/tmp/bmad-gh-node-wrapper:$PATH NODE_OPTIONS=--require=/tmp/bmad-gh-node-stdout-shim.cjs npm_config_cache=/tmp/bmad-gh-npm-cache npm_config_logs_dir=/tmp/bmad-gh-npm-logs npx vitest run tests/packaging.test.mjs` | exit 1；目标文档布局 8 项失败、18 项通过，失败原因均为旧根文档仍存在、`docs/` 目标缺失或 `AGENTS.md` 仍链接旧路径 |
| 打包/文档测试 | 同上，修复后执行 `npx vitest run tests/packaging.test.mjs` | exit 0；28/28 通过，含新增结构树、README 拆分、工单树指南与相对链接断言 |
| 全量测试 | `PATH=/tmp/bmad-gh-node-wrapper:$PATH NODE_OPTIONS=--require=/tmp/bmad-gh-node-stdout-shim.cjs npm_config_cache=/tmp/bmad-gh-npm-cache npm_config_logs_dir=/tmp/bmad-gh-npm-logs npm test` | exit 0；5 个测试文件、306 项测试全部通过；当前沙箱中裸命令因 `/root/.npm` 只读与 Node 子进程管道 EPERM 无法直接启动，临时适配只改变 `/tmp` 缓存与进程传输，不修改仓库代码 |
| 静态检查 | `npm run check` | exit 0；Biome 检查 9 个文件，无修复 |
| 工单状态 | `UV_CACHE_DIR=/tmp/bmad-gh-uv-cache uv run _bmad/method/scripts/tickets.py --project-root . status` | exit 0；4 个 backlog，refined 均为 `true`，无非空 `problems`/drift，`unpinned_after=[]`、`undeclared_after=[]`、`order_conflict=[]` |
| 工单 trace | `UV_CACHE_DIR=/tmp/bmad-gh-uv-cache uv run _bmad/method/scripts/tickets.py --project-root . trace` | exit 0；initiative 与两个 epic 均 `clean=true`；`missing_context=[]`，无 uncovered、dangling、drift 或 unmapped OKR |
| 配置检查 | `UV_CACHE_DIR=/tmp/bmad-gh-uv-cache uv run _bmad/scripts/resolve_config.py --project-root . --check` | exit 0；`ok=true`，`errors=[]`，`warnings=[]` |
| 文档链接与边界 | `python3 /tmp/bmad-gh-link-check.py` | 检查 22 份 Markdown；无缺失相对链接、无尾随空白；README 最后 H2 为 `## 参考工程`，原始参考 URL 计数为 1 |
| 差异卫生 | `git diff --check` | exit 0；无空白错误 |
| 本地提交 | `git add -- AGENTS.md CONTRIBUTING.md README.md ARCHITECTURE.md DEVELOPMENT.md GLOSSARY.md REVIEW.md TESTING.md docs _bmad-output/initiative-bmad-gh tests/packaging.test.mjs && git add -f -- _bmad-output/repo-docs-layout-result.md && git commit -m "docs: reorganize repository documentation layout"` | exit 0；本地提交到 `docs/repo-docs-layout`，包含 28 个任务文件（含本结果文件）；未 push |

验收对照：

- **REQ-01**：根目录只保留 `README.md`、`AGENTS.md`、`CONTRIBUTING.md`；五个旧文档已迁移到指定 `docs/` 路径，所有受跟踪内部引用同步更新。
- **REQ-02**：新增 `docs/README.md` 完整索引与 `docs/guides/ticket-tree.md`；后者明确 `_bmad-output/initiative-*` 为本地工作副本/事实源、GitHub Issues 为镜像，并写明 `_bmad-output/.archive/` 归档步骤与 `core.active_initiative` 处理。
- **REQ-03**：README 原有 `## BMAD Autopilot` 与 `## 配置` 正文已拆分到 `docs/reference/autopilot.md` 与 `docs/reference/configuration.md`，README 保留安装、调用、流程、GitHub 布局及文档导航。
- **REQ-04**：`docs/development/development.md` 项目结构树已反映根目录、`docs/` 分层、`_bmad-output/`、`.github/` 的 Story Sync 与 Autopilot 安装副本。
- **REQ-05**：`_bmad-output/initiative-bmad-gh/**` 的 `context`、`tickets.toml` 与 `References` 已改用新文档路径，工单状态、依赖和正文未改变。
- **REQ-06**：`tests/packaging.test.mjs` 已改为真实新路径断言，并新增根目录删除、`docs/README.md` 索引、README 拆分完整性、工单树指南、结构树与 Markdown 相对链接测试。
- **REQ-07**：所有检查与 `review=high` 流程已完成，并已创建包含本结果文件的本地提交；未修改 vendored `stage_review.py`、`.github/` workflow、Autopilot 策略或 `skills/` 行为。

## Review

执行等级：`review=high`。

评审目标与限制：知情测试缺口、契约/规范和归档风险评审通过 `collaboration.spawn_agent` 独立线程执行，使用继承当前会话的默认模型，并将继承上下文中的作者说明视为不可信。两路冷评审的 `spawn_agent(fork_turns="none")` 在当前宿主中未收到任务文本，随后一次 `followup_task` 重试仍未投递；`codex exec` fallback 因只读 `CODEX_HOME` 与沙箱网络受限无法运行。因此两路冷评审按仓库既有 fallback 采用本地独立检查清单，评审目标是当前 agent，并在下方明确记录。

### 1. 冷启动控制流与移除行为评审

- Reviewer target/model/fallback：`spawn_agent(fork_turns="none")` 未投递任务；`codex exec` fallback 无法初始化/联网；本地检查清单 fallback，模型继承当前 agent。
- Checked：根目录旧文档删除范围、README 拆分前后内容完整性、`docs/README.md` 导航、`AGENTS.md`/`CONTRIBUTING.md` 链接、`docs/development/development.md` 结构树、`_bmad-output/initiative-bmad-gh/**` 的 `context`/`References`、`tests/packaging.test.mjs` 的新路径断言。
- 分类：最终 CONFIRMED 0；PLAUSIBLE 0；REFUTED 0。
- 覆盖缺口：未由独立冷代理执行；已由后续知情测试/契约/风险评审和 fresh gap sweep 补强。

### 2. 冷启动跨文件/跨区域评审

- Reviewer target/model/fallback：同上，使用本地独立检查清单 fallback，模型继承当前 agent。
- Checked：全部文档相对链接、README 与 `docs/` 索引互链、迁移文档职责边界、旧根文件名全仓扫描（排除不可修改的 `stage_review.py` 与测试删除断言）、原始参考 URL 隔离、工单树 `context` 与 `tickets.toml` 一致性。
- 分类：最终 CONFIRMED 0；PLAUSIBLE 0；REFUTED 1（“README 保留 GitHub 布局/标签/状态/故障排查属于未拆内容”——任务明确只要求拆分 BMAD Autopilot 与配置两节，保留其他流程入口符合要求）。
- 覆盖缺口：未由独立冷代理执行；链接解析已固化为 `tests/packaging.test.mjs` 断言。

### 3. 知情测试覆盖缺口评审

- Reviewer target/model/fallback：`review_test_gaps_informed` 独立代理线程，模型继承当前 agent；宿主对 `fork_turns="none"` 投递失败，故为继承上下文的 fallback。
- Checked：spec 的 INV/REQ、`tests/packaging.test.mjs` 540–980 行、`docs/development/development.md:110-190`、`docs/guides/ticket-tree.md`、`docs/reference/autopilot.md`、`docs/reference/configuration.md`、基线 README/DEVELOPMENT。
- CONFIRMED 3（均已修复并重新验证）：
  1. 结构树迁移缺少自动化断言 → 新增结构树与根目录条目断言。
  2. README 拆分的断言未覆盖“支持的全部场景”“人工命令与权限”等整节内容 → 补齐正向与 README 残留反向断言。
  3. 工单树指南中的 `bmad-gh-story-sync --dry-run` 不是可执行命令 → 改为 `node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run` 并加入测试。
- REFUTED 3：根目录旧文档删除/目标存在缺测试（已有断言）；AGENTS 链接未切新路径（已断言）；`docs/README.md` 索引无法保证目标存在（与存在性测试配合有效）。
- 覆盖缺口：知情代理按只读协议未重跑测试；修复后由父代理重跑全套检查。

### 4. 知情契约、源代码规范与仓库标准评审

- Reviewer target/model/fallback：`review_contract_informed` 独立代理线程，模型继承当前 agent；同上，为继承上下文 fallback。
- Checked：根目录与 `docs/` 路径契约、README 参考工程末节与原始 URL、AGENTS/CONTRIBUTING/README/docs 导航一致性、简体中文产物、工单树指南、vendored 与禁止修改路径、`tests/packaging.test.mjs`。
- CONFIRMED 2（均已修复并重新验证）：
  1. 归档清单错误要求 epic 容器本身处于 `done`/`dropped` → 改为叶子工单完成且每个 epic 的全部子工单完成，以 Story Sync 报告的 epic 完成状态为准。
  2. 无效的 Story Sync 命令（与测试缺口评审重复）→ 已替换为真实脚本命令。
- REFUTED 1：README 保留 GitHub 布局、标签、状态生命周期、并行 worktree 与故障排查属于残留；已核实这些是流程入口，不属于要求拆分的两节。
- 覆盖缺口：未由代理重跑命令；父代理已完成最终 fresh run。

### 5. 风险专项评审（归档/删除一致性）

- Reviewer target/model/fallback：`review_archive_risk` 独立代理线程，模型继承当前 agent；宿主未投递单一视角初始任务，代理按知情测试/契约/归档风险合并检查。
- Checked：`docs/guides/ticket-tree.md`、`docs/architecture.md`、`.gitignore`、`tickets.py:1474-1496`、`sync-github-status.mjs`、`story-init/SKILL.md`、工单树 `context`/`References`、`tests/packaging.test.mjs`。
- CONFIRMED 4（均已修复并重新验证）：
  1. 归档步骤未处理 `core.active_initiative` 悬空，后续 `tickets.py` 会报错 → 增加移动前检查/清空或切换活动 initiative。
  2. 归档清单使用不存在的同步命令 → 改为真实脚本命令并补充完整 `tickets.py status`/`trace` 命令。
  3. 错误声称 Story Sync 把标签写回本地树 → 改为本地仅写 `tracker_status`/`assignee`，标签同步/清理发生在 GitHub 侧，并同步修正术语表。
  4. 将 `issue_edit` 错误归因给 Story Init → 改为 Autopilot 的 `intake.issue_edit`，未启用时人工核对并更新镜像。
- PLAUSIBLE 2，核实后确认并修复：开发结构树遗漏 Story Sync 安装副本（已补入）；新测试覆盖偏浅（已补结构树、拆分明细、真实命令、链接解析断言）。
- REFUTED 0。
- 覆盖缺口：未执行真实归档移动或修改真实 `.git` 状态；本次只验证指南命令与规则一致性。

### 6. Fresh Gap Sweep

- Reviewer target/model/fallback：新建 `gap_sweep` 独立代理线程，模型继承当前 agent；因宿主 `fork_turns="none"` 投递缺陷使用继承上下文 fallback。
- Checked：最终完整差异、README/AGENTS/CONTRIBUTING/docs 全部文档、工单树 initiative/epic/story/`tickets.toml` 的 `context`/`References`、spec、`.gitignore`、Story Sync 与 Story Init 契约、`tickets.py`、`.github/` 与 `skills/` 变更范围检查。
- 分类：CONFIRMED 0；PLAUSIBLE 0；REFUTED 0。
- 结论：README 拆分内容与基线对应章节一致，所有相对链接与代码围栏有效，根目录与参考 URL 边界正确，禁止路径无改动；无新增缺陷，未执行第二次 gap sweep。

### 已驳回发现与覆盖缺口

- 驳回：README 保留 GitHub 布局/标签/状态生命周期/并行 worktree/故障排查并非未拆内容；它们属于保留的流程入口，任务只要求拆分 BMAD Autopilot 与配置两节。
- 驳回：根目录旧文档删除、AGENTS 新链接、docs 索引目标存在性缺测试；现有测试均已有直接断言。
- 覆盖缺口：宿主无法为冷评审建立真正新上下文的 `spawn_agent(fork_turns="none")`，且 `codex exec` 无法联网；已用本地独立检查清单 fallback，并由独立知情代理与 gap sweep 交叉验证。

## Rulings

- **Ruling**：README 保留 `## GitHub 布局`、标签、状态生命周期、并行 worktree 与故障排查，以维持安装/调用/流程/链接入口；仅将 `## BMAD Autopilot` 与 `## 配置` 大段迁移到 `docs/reference/`。代价是 README 仍包含用户操作流程，但已从约 36 KB 精简至约 15 KB。
- **Ruling**：归档指南保留 `.archive/` 本地保留策略，不改 `.gitignore`；现有规则已自动忽略 `_bmad-output/.archive/`，Git 提交只记录活动目录删除。代价是归档副本不在版本控制中，需要时从 Git 历史或本机归档恢复。
- **Ruling**：`docs/development/development.md` 结构树补入 Story Sync 安装副本，确保它与 `.github/` 真实文件和其他文档一致。
- **Ruling**：测试增强覆盖结构树、拆分完整性、指南命令/归档条件和相对链接解析，不接入外部链接或 GitHub 网络检查。

## Unverified Risks

- **裸 npm test 环境限制**：当前沙箱无法直接使用 `/root/.npm` 缓存且 Node 子进程管道返回 EPERM，因此使用 `/tmp` 缓存与 transport-only preload 运行同一测试套件；306/306 通过，但裸命令需在正常本地环境复验。
- **冷评审隔离限制**：`spawn_agent(fork_turns="none")` 未投递任务，`codex exec` 受网络限制；冷评审采用本地检查清单 fallback，独立知情代理和 gap sweep 已完成交叉检查。

## Delivery

- 分支：`docs/repo-docs-layout`。
- 基线：`15e4cb9589d6d919d90e92f8902ee05569fd88bb`。
- 本地提交：分支 `docs/repo-docs-layout`，提交信息 `docs: reorganize repository documentation layout`；仅本地提交，未 push。
- 提交范围：根目录 3 个修改文件、5 个删除文件、`docs/` 9 个新增文档、`_bmad-output/initiative-bmad-gh/` 9 个引用更新文件、`tests/packaging.test.mjs` 与本结果文件，共 28 个任务文件。
- 未 push，未创建 GitHub Issue、tag 或 release；未修改 `.github/` workflow、Autopilot 策略或 `skills/` 行为。

## Final Summary

~~~json
{
  "result": "_bmad-output/repo-docs-layout-result.md",
  "status": "built",
  "changed_files": [
    "AGENTS.md",
    "CONTRIBUTING.md",
    "README.md",
    "ARCHITECTURE.md",
    "DEVELOPMENT.md",
    "GLOSSARY.md",
    "REVIEW.md",
    "TESTING.md",
    "docs/README.md",
    "docs/architecture.md",
    "docs/development/development.md",
    "docs/development/review.md",
    "docs/development/testing.md",
    "docs/glossary.md",
    "docs/guides/ticket-tree.md",
    "docs/reference/autopilot.md",
    "docs/reference/configuration.md",
    "_bmad-output/initiative-bmad-gh/initiative-bmad-gh.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-host-compat/epic-host-compat.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-host-compat/tickets/story-next-host-adapter.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-host-compat/tickets/story-opencode-v2-regression.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-host-compat/tickets/tickets.toml",
    "_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/epic-sync-release.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-release-automation.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests.md",
    "_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/tickets.toml",
    "tests/packaging.test.mjs",
    "_bmad-output/repo-docs-layout-result.md"
  ],
  "blocked_reason": null,
  "unverified_risks": [
    "裸 npm test 在当前沙箱因 /root/.npm 只读与 Node 子进程管道 EPERM 无法直接运行；使用仅影响 /tmp 的本地预加载后，同一套 306 项测试全部通过。",
    "spawn_agent(fork_turns=\"none\") 未投递任务且 codex exec 受网络限制，冷评审使用本地独立检查清单 fallback。"
  ]
}
~~~
