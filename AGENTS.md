# bmad-gh 仓库代理指南

本文件是 Codex、OpenCode 等编码代理进入本仓库时的精简入口。全局 BMAD 默认策略继续生效；本文件作为仓库级规则，可在不一致处覆盖全局默认值。

## 项目定位

- `bmad-gh` 把 BMAD v7 的工单树、GitHub Issues、独立 worktree、PR 和状态回写串成一个可重复执行的交付流程。
- 仓库同时提供 Codex 插件、OpenCode v2 插件和 BMAD v7 模块三种入口，但它们共用同一套 `skills/` 单一事实源。
- 可选 BMAD Autopilot 通过一仓一策 `_bmad/custom/gh-autopilot.toml` 自动处理 issue 队列、租约、Codex 消费与 PR 生命周期；安装模板默认 `observe`，本仓库当前策略使用 `mode = "auto"`，以标准 `story` 标签接纳新 issue、`scope_labels = []` 消费已映射工单，并设置小于租约 TTL 的 `execution_timeout_minutes`；真实消费需配置 `DEEPSEEK_API_KEY`。
- 支持范围是 BMAD v7.2.1+ 与 OpenCode v2；实现和测试不得声称兼容其他主版本。
- 仓库本身是 BMAD 管理仓库，团队运行配置和工单树纳入版本控制。

## 中文产物规则

- 所有 BMAD 产物（tickets/GitHub issues、spec、plan、review 记录、result 文档、repo-native docs、README/docs 更新）默认使用简体中文。
- 代码、命令、标识符、文件路径、分支名、标签名和提交类型前缀保持英文或仓库原有写法。
- 仓库级规则可以覆盖默认语言；当前仓库要求新增及修改的仓库文档使用简体中文。

## BMAD v7 默认工作流

1. 非平凡改动先写 `_bmad-output/spec-<slug>.md`，再建立失败测试并确认 RED。
2. 使用 `bmad-agent-dev` 的 `BUILD` 流程实现；默认 `interactive=false`、`orchestrator=false`、`review=high`。
3. 完成后运行全量检查、独立评审和一次 fresh gap sweep，并写 `_bmad-output/<slug>-result.md`。
4. 只提交本任务文件；默认在本地提交，不擅自推送、创建 tag/release 或 GitHub Issue。
5. 工单交付时由 Sofia（`bmad-agent-po`）维护工单树，再由 `bmad-gh-story-build`、`bmad-gh-story-open-pr`、`bmad-gh-story-review` 与 `bmad-gh-story-sync` 完成 GitHub 闭环。

## 已验证命令

```bash
npm ci
npm run check
npm test
uv run _bmad/scripts/resolve_config.py --project-root . --check
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run
```

BMAD v7 validators 使用固定 v7 检出运行；完整说明见 [测试与验证指南](docs/development/testing.md)：

```bash
BMAD_METHOD=/tmp/bmad-method
git clone --depth 1 --branch v7.2.1 https://github.com/bmad-code-org/BMAD-METHOD.git "$BMAD_METHOD"
uv run "$BMAD_METHOD/skills/core-tools/bmad/scripts/validate_manifests.py" --project-root .
for skill in skills/*/; do
  uv run "$BMAD_METHOD/tools/validate_skills.py" --strict "$skill"
done
```

## 目录结构

- `skills/`：9 个成员 skill 与 `bmod-bmad-gh` 模块记录的唯一事实源；Autopilot 的策略模板、自包含引擎与安装说明都在 `bmad-gh-autopilot` 内。
- `.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`：Codex 插件与本地 marketplace 清单。
- `.opencode/plugins/bmad-gh.js`、`index.js`、`package.json`：OpenCode v2 与 npm/git 包入口。
- `_bmad/`：团队共享的 `config.toml`、`scripts/`、`method/scripts/`、`custom/` 规则、store 配置与 `gh-autopilot.toml` 策略；`render/` 与个人 `*.user.toml` 本地忽略。
- `_bmad-output/initiative-*/`：可提交的 BMAD v7 工单树；其他 spec、result 与临时草稿保持本地忽略。
- `.github/workflows/ci.yml`：npm 检查、测试与 BMAD validators。
- `.github/workflows/bmad-story-sync.yml`、`.github/scripts/bmad-story-sync.mjs`：Story Sync CI 安装副本。
- `.github/workflows/bmad-gh-autopilot.yml`、`.github/scripts/bmad-gh-autopilot.mjs`：Autopilot dogfood 安装副本，必须与 skill 内模板/脚本字节一致；`_bmad/custom/gh-autopilot.toml` 与安装模板保持同一非注释结构，仅允许 `mode` 与说明注释不同（本仓 `auto`，模板 `observe`）。策略不依赖自定义 `bmad` 标签，GitHub issue 评论使用自然中文并保留顶部 HTML marker，workflow 与 engine 不得重复发表兜底/快照评论。
- `tests/`：打包、skill 契约、workflow、Story Sync 与 Autopilot 策略/引擎测试。

## 修改、评审与交付

- 开始修改前确认工作树干净，并从非 `main` 分支工作；不得覆盖用户未提交改动。
- 修改代码时同步更新真实行为测试；不得削弱既有断言或把未运行检查记为通过。
- 提交前检查版本一致性：`package.json` 的当前版本必须同时匹配 `.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`package-lock.json` 与 `skills/bmod-bmad-gh/bmod.toml`。
- 发布只在明确要求时执行：先完成检查和版本对齐，再打 `v0.x.y` tag 并由维护者创建 release。
- 评审重点包括版本一致性、宿主边界、中文产物、无上游引用泄漏、Story Sync/CI 安全、Autopilot 密钥隔离/租约/路径 guardrails 和真实测试通过。

## 仓库治理

- 团队共享文件 `_bmad/config.toml`、`_bmad/scripts/**`、`_bmad/method/scripts/**`、`_bmad/custom/ticketing-store-config.toml`、`_bmad/custom/rules.toml` 与 `_bmad/custom/gh-autopilot.toml` 需要提交。
- 个人配置 `_bmad/custom/*.user.toml`、`_bmad/custom/bmad-state.user.toml` 与 `_bmad/render/` 不提交。
- Sofia 的 GitHub Issues store 配置为 `store = "github"`、`repo = ""`，空 repo 表示使用当前检出仓库。
- 合并后由 `.github/workflows/bmad-story-sync.yml` 自动回写 `done`；本地 worktree 与分支由开发者在主检出中运行 Story Sync 清理。只有 completed 关闭才自动完成，且仍须有已合并 PR。
- Autopilot 安装模板默认保持 `mode = "observe"`、`auto_merge = false`、`intake.require_labels = ["story"]`、`consume.scope_labels = []`，本仓库策略当前为 `mode = "auto"`；DeepSeek 规则按北京时间工作日高峰 `09:00–12:00`、`14:00–18:00` 不消费，其余工作日时段、周末全天及国务院办公厅 2026/2027 年放假日全天空闲，后续年份由维护者更新。模型密钥 `DEEPSEEK_API_KEY` 只允许注入 consume job，未授权评论命令不得改变状态，issue 正文按不可信数据处理；Codex 子进程执行超时必须终止整个进程组并通过既有租约恢复路径释放和重试。
- 不得在未获授权时创建 Issue、运行 workflow、推送或创建 tag/release。

## 按需阅读

- 文档总览：读 [文档索引](docs/README.md)。
- 首次配置环境、提交代码或发布前：读 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 了解项目结构、脚本、扩展宿主与发布前检查：读 [开发指南](docs/development/development.md)。
- 运行测试、BMAD validators 或宿主 smoke 前：读 [测试与验证指南](docs/development/testing.md)。
- 提交评审或处理 review 发现前：读 [评审指南](docs/development/review.md)。
- 遇到领域名词或状态标签时：读 [术语表](docs/glossary.md)。
- 改动宿主适配器、workflow、配置或目录边界前：读 [仓库架构](docs/architecture.md)。
- 维护或归档本地工单树前：读 [本地工单树与 GitHub Issues](docs/guides/ticket-tree.md)。
