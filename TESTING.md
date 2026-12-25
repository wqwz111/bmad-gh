# 测试与验证指南

本指南列出本仓库的自动化测试、BMAD v7 validators、宿主 smoke 与 Story Sync 本地验证方式。所有命令均从仓库根目录执行。

## 基础检查

```bash
npm ci
npm run check
npm test
```

- `npm run check` 运行 Biome 检查 `.opencode/**/*.js`、`skills/**/*.mjs` 与 `tests/**/*.mjs`。
- `npm test` 运行 Vitest 全部 3 个测试文件；测试不访问真实 GitHub，也不写入工单树。
- `npm ci` 按 `package-lock.json` 安装锁定依赖，适用于本地干净复现和 CI。

## 测试文件与覆盖范围

| 文件 | 覆盖范围 |
|---|---|
| `tests/packaging.test.mjs` | Codex 清单与 marketplace、OpenCode v2 插件与包入口、YAML frontmatter 解析、npm 打包文件集合、版本一致性、宿主边界、禁用标记、上游引用隔离、中文仓库文档约束。 |
| `tests/bmad-gh/skills.test.mjs` | skill 目录与 `bmod.toml`、自包含与去重、模块记录和路由、workflow action 固定 SHA、Story Sync 已安装文件字节一致、权限与 completed 守卫、setup-uv pin 一致、版本一致性。 |
| `tests/bmad-gh/sync-github-status.test.mjs` | `sync-github-status.mjs` 的 store 配置解析、状态映射、标签清理、分支匹配、同步计划、旧 issue map 接管与 CLI 模式；CLI 测试用临时假 `uv`/`gh` 可执行文件驱动真实入口，不访问网络。 |

运行单个文件：

```bash
npx vitest run tests/packaging.test.mjs
npx vitest run tests/bmad-gh/skills.test.mjs
npx vitest run tests/bmad-gh/sync-github-status.test.mjs
```

## BMAD v7 validators

CI 固定检出 BMAD v7.2.1，再运行两个确定性校验器。本地复现可使用：

```bash
BMAD_METHOD=/tmp/bmad-method
git clone --depth 1 --branch v7.2.1 https://github.com/bmad-code-org/BMAD-METHOD.git "$BMAD_METHOD"
uv run "$BMAD_METHOD/skills/core-tools/bmad/scripts/validate_manifests.py" --project-root .
for skill in skills/*/; do
  uv run "$BMAD_METHOD/tools/validate_skills.py" --strict "$skill"
done
```

`validate_manifests.py` 校验模块记录、成员列表、帮助路由和 required/recommended skill；`validate_skills.py --strict` 逐目录校验 frontmatter、命名、引用路径、脚本与模板表达式。升级 BMAD v7 pin 时，同步更新 `.github/workflows/ci.yml`、本指南、`README.md` 与 `skills/bmod-bmad-gh/bmod.toml`。

### BMAD 配置校验

项目级配置和跨 skill 规则还应通过：

```bash
uv run _bmad/scripts/resolve_config.py --project-root . --check
for skill in "$HOME"/.codex/plugins/cache/bmad/*/*/skills/*; do
  [ -f "$skill/customize.toml" ] || continue
  uv run _bmad/scripts/resolve_customization.py --skill "$skill" --project-root . --check
done
```

`resolve_customization.py --check` 需对所有已安装且带 `customize.toml` 的 BMAD skill 分别运行；本仓库的 `_bmad/custom/rules.toml` 只匹配实际暴露 `persistent_facts` 的 10 个 agent 与 22 个 workflow surface，因此全部检查应得到零 error、零 warning。如需确认规则实际生效，可对支持该键的 skill 追加 `--key agent.persistent_facts` 或 `--key workflow.persistent_facts`，应得到两条中文规则。

## 隔离 `CODEX_HOME` 的 Codex 插件 smoke

该检查不修改本机真实 `~/.codex`，用于确认本地 marketplace、插件安装与列表输出：

```bash
SMOKE_HOME=$(mktemp -d)
CODEX_HOME="$SMOKE_HOME" codex plugin marketplace add "$PWD" --json
CODEX_HOME="$SMOKE_HOME" codex plugin add bmad-gh@bmad-gh --json
CODEX_HOME="$SMOKE_HOME" codex plugin list --marketplace bmad-gh --json
```

预期输出包含 `bmad-gh@bmad-gh`、与 `package.json` 一致的版本、`installed: true` 和 `enabled: true`。完成 smoke 后可删除临时目录。

## 真实 OpenCode v2 插件加载验证

OpenCode 宿主验证必须在安装 OpenCode v2（`engines.opencode >= 2.0.0`）的真实环境中执行；普通 Node/Vitest 测试不能替代宿主加载。发布后执行：

```bash
opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"
```

重启 OpenCode，确认启动日志没有插件加载错误，skill 选择器能看到 7 个 `bmad-gh-story-*` 成员 skill（`bmod-bmad-gh` 是模块记录，不单独调用），并调用 `bmad-gh-story-context` 验证 skill 已注册且可执行。当前自动化环境如果没有 `opencode` 可执行文件，应在结果文档中把该检查记为 `NOT VERIFIED`。

## Story Sync 本地 dry-run

在主检出、`main` 分支且 `gh auth status` 正常时，可用只读 dry-run 检查同步计划：

```bash
node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run
node .github/scripts/bmad-story-sync.mjs --dry-run
```

脚本从 `_bmad/custom/ticketing-store-config.toml` 读取 `github` store，向 stdout 输出 JSON 报告，dry-run 不写工单、不修改标签。离线或不需要访问 GitHub 时，改用 `npm test` 中的 fake `uv`/`gh` 测试。不要通过创建测试 Issue 来验证 Story Sync CI。

## 已知外部前提

- **真实发布后的远程安装验证**：`codex plugin marketplace add wqwz111/bmad-gh`、`opencode plugin add "bmad-gh@git+https://github.com/wqwz111/bmad-gh.git"`、`npx skills add wqwz111/bmad-gh/skills --skill '*'` 指向远程源；在提交推送并发布前只能验证本地路径和打包内容，不能声称远程安装已通过。
- **OpenCode v2 宿主**：本仓库 CI 不安装 OpenCode v2，因此真实插件加载需要独立宿主环境手工验证。
- **GitHub Actions 运行时**：Story Sync workflow 只在 issue completed 关闭时触发；本地测试校验静态契约和脚本行为，不触发远程 workflow。仓库 Actions 默认权限由维护者配置，至少需要 `contents: write`、`issues: write` 与 `pull-requests: read`。
- **GitHub Actions 机器人推送**：Story Sync CI 使用默认 `GITHUB_TOKEN` 推送到 `main`；GitHub 不会自动为该推送触发 `ci.yml`，runner 也不会清理开发机 worktree。需要额外验证或本机清理时由维护者执行对应检查与手工 Story Sync。
- **`gh` 网络与权限**：dry-run 未使用 fake `gh` 时会读取 GitHub Issues，需要有效 `GH_TOKEN`/`gh auth login` 和仓库只读权限。
