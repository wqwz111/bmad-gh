# 开发指南

## 环境前提

- [Node.js](https://nodejs.org/) v22+（Vitest 5 需要 Node 22.12+；CI 使用 Node 26）。
- npm，用于 `npm ci`、`npm run check` 与 `npm test`。
- [`uv`](https://docs.astral.sh/uv/)，用于 BMAD validators 和 v7 工单脚本。
- `gh` CLI 2.94+；只在执行 Autopilot 真实 plan/consume 或人工 GitHub 联调时需要。
- 可选：Codex CLI，用于 Autopilot `consume` 的非交互调用；单元测试使用 fake `codex`，不会访问真实模型。
- 可选：OpenCode v2 CLI（`opencode --version` 主版本为 2；CI 与固定版本门禁验证 v2.0.32，兼容 v2.6.7 的 `skill://` 宿主内置技能），用于 `npm run test:opencode-v2`；单元测试使用 fake `opencode`，仅覆盖门禁分支。

## 初始化

```bash
npm ci
```

## 脚本

| 命令 | 说明 |
|---|---|
| `npm test` | 一次运行全部 Vitest 测试。 |
| `npm run test:opencode-v2` | 在隔离环境运行真实 OpenCode v2 宿主回归门禁（0 passed / 1 failed / 2 blocked）。 |
| `npm run test:watch` | 监听模式运行 Vitest。 |
| `npm run check` | 运行 Biome 检查与格式校验。 |
| `npm run release:check` | 运行只读发布前检查：版本声明、Git 工作树、目标 tag、可配置单项超时的必跑命令与 JSON 报告；`--verify-tag <v-semver>` 供 tag 触发 CI 验证已存在 tag。 |

## 测试

测试位于 `tests/`：

```text
tests/
  bmad-gh/
    skills.test.mjs             # skill 布局与去重、bmod.toml、路由、版本、workflow pin 与安装副本
    sync-github-status.test.mjs # Story Sync 计划、旧 v2 接管与 fake uv/gh CLI 边界
    autopilot-policy.test.mjs   # 策略解析/校验、story 标签与执行超时、全天/日期窗口、时区、跨年、跨午夜、DST、窗口外动作与 Codex profile 构造
    autopilot-engine.test.mjs   # 选择、租约、自然中文评论、meta 去重、命令授权、生命周期、超时进程组、guardrails 与 fake gh/uv/codex 端到端
    opencode-v2-host.test.mjs   # OpenCode v2 真实安装/API 门禁、插件失败隔离、workflow 与包脚本静态契约
    release-check.test.mjs      # 发布前检查：版本、工作树、tag/--verify-tag、必跑命令、JSON 与只读边界
  fixtures/
    fake-opencode.mjs           # 仅用于门禁分支测试的 OpenCode CLI/HTTP 替身，不进入发布包
  packaging.test.mjs            # Codex/OpenCode v2/npm 打包、YAML 解析、宿主边界、文档与上游隔离
```

运行单个文件：

```bash
npx vitest run tests/bmad-gh/autopilot-policy.test.mjs
npx vitest run tests/bmad-gh/autopilot-engine.test.mjs
npx vitest run tests/bmad-gh/sync-github-status.test.mjs
npx vitest run tests/bmad-gh/skills.test.mjs
npx vitest run tests/bmad-gh/opencode-v2-host.test.mjs
npx vitest run tests/bmad-gh/release-check.test.mjs
npx vitest run tests/packaging.test.mjs
```

CLI 测试把临时 fake `uv`、`gh`、`codex` 可执行文件放到 `PATH` 前面；OpenCode fake 通过 `--opencode`（或 `OPENCODE_BIN`）显式传入，不依赖 `PATH`。覆盖 Story Sync 的 dry-run、单 issue 同步、事件仓库匹配、人工接受关闭、旧 issue map 接管和非 GitHub store；也覆盖 Autopilot 的 `--check`、固定 `--now` 的峰谷/周末/节假日 `plan --dry-run`、`handle`、`consume`、可读中文评论与静默 meta 去重、无 `bmad` 标签的 `story` intake/已映射消费、Codex 超时/崩溃/父进程取消时的进程组清理、租约恢复、命令权限、PR 生命周期、模型密钥与输出脱敏、损坏报告 fallback 去重与失败退避。OpenCode v2 门禁测试覆盖隔离源快照中的 `npm pack`、`git+file://` 安装契约、先 `/api/plugin` 后 `/api/skill` 的 session 物化、内置技能过滤、载荷/失败隔离、宿主缺失/v1/v3/server 阻断与 workflow 静态契约；真实宿主证据由本地 `npm run test:opencode-v2` 或 `.github/workflows/opencode-v2-regression.yml` 提供。

### BMAD v7 validators

BMAD v7 提供两个确定性校验器。`validate_manifests.py` 校验模块记录、成员列表、帮助路由、必需 skill 和已退役元数据；
`validate_skills.py --strict` 校验每个 skill 的 frontmatter、命名、引用路径、脚本与模板表达式。CI 针对 BMAD v7.2.1 运行两者。
本地可从固定 v7 检出运行：

```bash
git clone --depth 1 --branch v7.2.1 https://github.com/bmad-code-org/BMAD-METHOD.git /tmp/bmad-method
uv run /tmp/bmad-method/skills/core-tools/bmad/scripts/validate_manifests.py --project-root .
for skill in skills/*/; do uv run /tmp/bmad-method/tools/validate_skills.py --strict "$skill"; done
```

已安装的 BMAD 缓存也包含 `validate_manifests.py`；任意等价的 BMAD v7 检出都可以运行同一组命令。升级到更高 BMAD v7
版本时，同步更新 `.github/workflows/ci.yml` 的 pin 与 tag 注释、README 与 [快速开始与安装](../guides/getting-started.md) 的前置版本，以及
`skills/bmod-bmad-gh/bmod.toml` 中 `required_skills` / `recommended_skills` 的版本。

### 配置与自定义校验

```bash
uv run _bmad/scripts/resolve_config.py --project-root . --check
for skill in "$HOME"/.codex/plugins/cache/bmad/*/*/skills/*; do
  [ -f "$skill/customize.toml" ] || continue
  uv run _bmad/scripts/resolve_customization.py --skill "$skill" --project-root . --check
done
```

### Workflow pins

`.github/workflows/ci.yml`、`.github/workflows/release.yml`、`.github/workflows/opencode-v2-regression.yml`、`skills/bmad-gh-story-sync/assets/bmad-story-sync.yml` 与
`skills/bmad-gh-autopilot/assets/bmad-gh-autopilot.yml` 中的每个 action 都必须固定到完整 40 位提交 SHA，并在行尾保留
`# vN...` tag 注释。所有使用 `astral-sh/setup-uv` 的 workflow 固定相同的 `astral-sh/setup-uv` 提交，BMAD 检出固定到 v7.2.1 提交；Release 与 CI 共用 `checkout`、`setup-node` 与 `setup-uv` 固定提交，OpenCode v2 门禁的 `checkout`、`setup-node` 与 `upload-artifact` 同样固定完整 SHA。

Autopilot workflow 中的 npm 包也固定版本：Codex CLI 为 `@openai/codex@0.180.0`，BMAD 为 `bmad-method@7.2.1`，
`bmad-gh` 插件通过完整提交 `a0e9579778a1f5f4a7d0abe9f07f6e523ec0e91b # v0.1.0` 安装。tag 可能移动，提交不会。

```bash
gh api repos/<owner>/<repo>/commits/<tag> --jq .sha
```

`tests/bmad-gh/skills.test.mjs` 会拒绝 tag、缺少 tag 注释和 `setup-uv` pin 不一致。

## 代码检查与格式化

本仓库使用 [Biome](https://biomejs.dev/) 检查 `.opencode/**/*.js`、`scripts/**/*.mjs`、`skills/**/*.mjs` 与 `tests/**/*.mjs`，
格式为 2 空格缩进、100 列、单引号、尾随逗号与分号。

```bash
npx biome check --write .
npm run check
```

## Version consistency（版本一致性）

当前版本 `0.2.0` 必须同时匹配以下声明：

| 文件 | 字段 |
|---|---|
| `.codex-plugin/plugin.json` | `version` |
| `.agents/plugins/marketplace.json` | `plugins[0].version` |
| `package.json` | `version` |
| `package-lock.json` | 根 `version` 与 `packages[""].version` |
| `skills/bmod-bmad-gh/bmod.toml` | `[bmod]` `version` |

仓库名、插件名、npm 包名与 `[bmod] code` 都是 `bmad-gh`。`tests/packaging.test.mjs` 与
`tests/bmad-gh/skills.test.mjs` 会一起校验这些值。BMAD 更新检查读取 `main` 上的 `bmod.toml`，因此合并新版本后用户即可看到更新。

发布前检查使用 `npm run release:check -- --version <version>` 或 `node scripts/release-check.mjs --version <version>`（未指定 `--version` 时取 `package.json` 版本），默认要求目标 `v<version>` tag 尚不存在。四项必跑命令的单项超时默认为 `300000ms`，可用 `--timeout-ms <ms>`（兼容 `--timeout-ms=<ms>`）或 `RELEASE_CHECK_TIMEOUT_MS` 覆盖；CLI 优先于环境变量，非法值会返回 `invalid_arguments` 阻断。`scripts/release-check.mjs` 只读核对上述五处版本声明（`package-lock.json` 含两处）、Git 工作树、目标 `v<version>` tag 与四项必跑命令，并向 stdout 输出单个 JSON；顶层固定含 `ok` 与 `blockers`，版本不一致时 `checks.versions.mismatched_files` 与 `blockers` 列出全部不一致文件，工作树不干净、tag 已存在或必跑命令失败也会一次列出全部阻断项。

tag 触发 `.github/workflows/release.yml` 时，目标 tag 已存在且检出工作树干净；workflow 调用 `node scripts/release-check.mjs --verify-tag "$RELEASE_TAG" --timeout-ms 900000`，从 tag 推导目标版本，校验 tag 解析到当前 `HEAD`、五处版本声明一致、工作树干净及四项必跑命令通过。随后使用内置 `github.token` 查询远端 tag ref，确认运行期间未移动，再运行 `gh release create "$RELEASE_TAG" --verify-tag --generate-notes`。校验或复核失败时不会创建 Release；该流程不执行 `npm publish`，不依赖额外 secret。检查器本身不会修改版本、提交、push、创建 tag、调用 `gh` 或创建 GitHub Release，本地与 CI 可复用同一 JSON 契约。

## 项目结构

```text
bmad-gh/
├── .agents/plugins/marketplace.json             # Codex 本地 marketplace
├── .codex-plugin/plugin.json                    # Codex 插件清单
├── .github/workflows/ci.yml                     # npm 检查/测试 + BMAD v7 validators
├── .github/workflows/release.yml                # v* SemVer tag 自动校验与 GitHub Release
├── .github/workflows/opencode-v2-regression.yml  # 统一宿主兼容门禁（参考适配器 + OpenCode v2）
├── .github/workflows/bmad-story-sync.yml        # 仓库 dogfood 的 Story Sync workflow 副本
├── .github/workflows/bmad-gh-autopilot.yml       # 仓库 dogfood 的 Autopilot workflow 副本
├── .github/scripts/bmad-story-sync.mjs          # Story Sync 同步脚本安装副本
├── .github/scripts/bmad-gh-autopilot.mjs         # Autopilot 引擎安装副本
├── .github/scripts/github-core.mjs              # 共享 GitHub/CI 模块安装副本
├── .github/scripts/intake-core.mjs              # 共享 Intake 领域模块安装副本
├── .github/scripts/feedback-core.mjs            # 外部反馈非语义边界安装副本
├── .opencode/plugins/bmad-gh.js                 # OpenCode v2 插件：id + setup(ctx) skill transform
├── host-adapter-contract.mjs                    # 宿主无关技能发现、解析、注册转换与失败隔离契约
├── _bmad/                                       # 团队共享的 BMAD 配置、脚本与自定义规则
├── _bmad-output/
│   └── initiative-bmad-gh/                      # 可跟踪的本地工单树（工作副本与事实源）
├── docs/
│   ├── README.md                                # 文档索引
│   ├── architecture.md                          # 仓库架构
│   ├── glossary.md                              # 术语表
│   ├── development/
│   │   ├── development.md                       # 开发指南
│   │   ├── testing.md                           # 测试与验证指南
│   │   └── review.md                            # 评审指南
│   ├── guides/
│   │   ├── bmad-scenarios.md                    # BMAD 场景人读入口（正文在共享 skill reference）
│   │   ├── getting-started.md                   # 前置条件、安装、首次验证与故障排查
│   │   └── ticket-tree.md                       # 本地工单树、GitHub 布局与归档
│   └── reference/
│       ├── autopilot.md                         # BMAD Autopilot 参考
│       └── configuration.md                     # 工作树、store 与同步参数配置
├── index.js                                     # OpenCode 2 插件目录入口
├── package.json                                 # npm 元数据与测试脚本
├── package-lock.json                            # 锁定的开发依赖与包元数据
├── scripts/
│   ├── host-adapter-contract.mjs                # 隔离 npm pack 与测试专用参考适配器契约
│   ├── host-compat-gate.mjs                     # 合并参考适配器与 OpenCode v2 的可失败门禁输出
│   ├── opencode-v2-regression.mjs               # 隔离 npm pack 与真实 OpenCode v2 宿主回归门禁
│   └── release-check.mjs                        # 只读发布前检查器与 JSON 报告
├── skills/                                      # 所有宿主共用的唯一事实源
│   ├── bmod-bmad-gh/                            # 模块记录：bmod.toml、SKILL.md、help/routing.toml
│   ├── bmad-gh-github-ops/
│   │   └── scripts/
│   │       ├── github-core.mjs                  # 共享 GitHub/CI 原子实现
│   │       └── github-ops.mjs                   # 5 个原子 JSON CLI 动作
│   ├── bmad-gh-autopilot/
│   │   ├── assets/bmad-gh-autopilot.yml         # Actions 模板
│   │   ├── assets/gh-autopilot.toml             # 默认一仓一策（observe）
│   │   ├── references/autonomy-model.md         # 自主执行前提与人工闸门
│   │   ├── scripts/intake-core.mjs              # issue-first Intake 领域模型共享源
│   │   └── scripts/autopilot.mjs                # 策略/调度/计划/生命周期/consume 引擎
│   ├── bmad-gh-feedback-intake/
│   │   ├── assets/issue-templates/               # bug/feature/spike/other Issue Forms
│   │   └── scripts/feedback-core.mjs             # 来源、限额、未接纳隔离与不可信信封
│   ├── bmad-gh-story-setup-autopilot/           # 用户可调用的安装 skill
│   ├── bmad-gh-story-init/
│   ├── bmad-gh-story-build/
│   │   └── scripts/story-handoff.mjs            # 显式 ownership/stop_after 交接 JSON
│   ├── bmad-gh-story-open-pr/
│   ├── bmad-gh-story-review/
│   ├── bmad-gh-story-pr-check/
│   │   └── scripts/pr-check.mjs                 # 手动 Story PR CI 五态入口
│   ├── bmad-gh-story-sync-content/
│   │   └── scripts/sync-issue-content.mjs       # 本地 title/body 受控单向同步
│   ├── bmad-gh-story-setup-ci/
│   ├── bmad-gh-story-context/
│   │   ├── references/bmad-scenarios.md         # 可随包分发的共享场景规范
│   │   ├── references/rules-template.toml       # 可选团队场景持久事实模板
│   │   ├── scripts/resolve-repo.mjs             # codeRepo / issueRepo 共享边界解析
│   │   └── scripts/validate-tea-gate.mjs        # 手工交付固定 TEA gate 校验
│   └── bmad-gh-story-sync/
│       ├── assets/bmad-story-sync.yml            # Story Sync Actions 模板
│       └── scripts/sync-github-status.mjs        # GitHub → BMAD 工单树同步
├── tests/
│   ├── bmad-gh/
│   │   ├── github-ops.test.mjs                  # 共享模块、5 个原子动作与 PR 检查入口
│   │   ├── sync-issue-content.test.mjs          # C1 dry-run/check/冲突/外部 repo
│   │   ├── story-handoff.test.mjs               # C2 显式交接与真实 Git branch/head
│   │   ├── host-adapter.test.mjs                # 宿主契约、参考骨架与隔离包行为测试
│   │   ├── host-compat-gate.test.mjs            # 统一门禁聚合、摘要与非零退出测试
│   │   ├── opencode-v2-host.test.mjs            # 门禁契约、失败隔离与 workflow 静态断言
│   │   └── release-check.test.mjs               # 发布前检查 CLI、阻断聚合与只读边界测试
│   ├── fixtures/
│   │   ├── fake-opencode.mjs                    # 仅用于门禁分支测试的 OpenCode CLI/HTTP 替身
│   │   └── reference-host-adapter.mjs           # 测试专用、不发布的参考宿主适配器骨架
│   └── packaging.test.mjs
├── README.md                                    # 安装、调用、流程与文档入口
├── AGENTS.md                                    # 仓库代理指南
├── CONTRIBUTING.md                              # 贡献与发布指南
└── LICENSE
```

除共享 `bmad-gh-github-ops/scripts/` 模块与 `bmad-gh-autopilot/scripts/intake-core.mjs` 外，skill 目录不得在彼此之间复制文件；共享步骤放在
`bmad-gh-story-context`，由其他 skill 按名称调用。所有 GitHub 仓库解析、PR 检查评估与失败摘要清洗都通过
`bmad-gh-github-ops` 的单一模块实现；Intake 领域模型以 `intake-core.mjs` 为 JS 共享源，`_bmad/method/scripts/tickets.py` 提供 Python 语义镜像并由跨语言 parity 测试约束一致；安装到 `.github/scripts/` 的副本必须与来源逐字节一致。Autopilot 的策略与
可执行资产留在 `bmad-gh-autopilot` 内。

## Extending to another host（扩展新宿主）

`skills/` 树是唯一事实源。新宿主适配器应注册该目录而不复制内容：

1. 在宿主专属目录增加清单或 marketplace 文件，使用相同的 `bmad-gh` 名称与同步版本。
2. 适配器通过 `host-adapter-contract.mjs` 的 `registerSkills` 接入统一发现、frontmatter 解析、注册转换与失败隔离；提供 transform API 的宿主注册 `{ id, name, description, path, content }`，自定义载荷只传 `transform`，不得复制 `SKILL.md`。
3. 复用契约内置的 YAML frontmatter 解析（单引号 `''` 转义、双引号转义、块标量与 BOM），不要在宿主目录另写解析器。
4. 增加新清单、加载器、幂等注册、npm/包文件包含测试与隔离宿主 smoke；测试专用骨架只能放在 `tests/` 并确认不进入发布包。
5. 更新[本指南](development.md)、[快速开始与安装](../guides/getting-started.md)与 [README](../../README.md) 的入口命令，保持 Codex 与 OpenCode 安装行为不变。

## 在 BMAD v7 项目中试用

按[快速开始与安装](../guides/getting-started.md)在一次性 Git 仓库中安装 BMAD v7 core tools/method、本插件，并完成 `bmad setup bmad-gh`。本地开发可先准备演示仓库：

```bash
mkdir /tmp/bmad-gh-demo
cd /tmp/bmad-gh-demo
git init
npx bmad-method install -d . -m core-tools,method
```

随后按快速开始的[本地检出安装](../guides/getting-started.md#从本地检出安装)执行 BMAD 模块的本地 `skills/` 命令（从演示仓库使用 `$OLDPWD/skills`）；Codex CLI 或 OpenCode v2 的本地调试按[测试与验证指南](testing.md)中的隔离宿主 smoke 与回归门禁进行。Story Init 需要带 GitHub 仓库的 Sofia store；没有 GitHub 仓库时，仍可确认
`bmad` 能列出模块并把请求路由到对应 skill。OpenCode v2 打包产物的真实加载与失败隔离可通过 `npm run test:opencode-v2` 在隔离
`HOME`/XDG/npm 缓存中验证，或由 `.github/workflows/opencode-v2-regression.yml` 在 CI 执行；门禁报告与退出码语义见[测试与验证指南](testing.md)。

## Autopilot 本地验证

外部反馈入口通过 `[external_feedback]` 默认关闭；维护者启用前将 `skills/bmad-gh-feedback-intake/assets/issue-templates/*.yml` 复制到 `.github/ISSUE_TEMPLATE/`，创建单一 `feedback:*` 状态族并审阅作者关联与限额。共享 `feedback-core.mjs` 只做来源判定、不可信内容信封、限额和未接纳隔离，不做模型语义分析。

Autopilot 的一仓一策固定为 `_bmad/custom/gh-autopilot.toml`；本仓库当前策略为 `mode = "auto"` 且 `auto_merge = true`，安装模板 `skills/bmad-gh-autopilot/assets/gh-autopilot.toml` 仍默认 `mode = "observe"`、`auto_merge = false` 且 `require_ci_green = true`。自动合并仍须满足 CI 绿灯、同仓库/分支匹配/目标默认分支/可信所有权（已知 Autopilot 登录/可信 bot，或关联该 issue 的可信 succeeded run marker；策略 hash 变化不否定历史 PR）、非 draft、无冲突、路径 guardrails，并在合并前重新确认 head commit 未变化且使用 `--match-head-commit`；合入默认分支后由同一 plan 使用现有 `GITHUB_TOKEN` 显式关闭关联 issue 并回写 `done`。workflow 通过 `pull_request` 生命周期事件与显式 CI 工作流的 `workflow_run` 完成可靠触发，concurrency 仅串行短暂的 `plan` job，consume 使用按 issue 的独立 concurrency。两者通过 `[intake.type_labels]` 显式映射 `story`/`spike`/`bug` 叶子类型与 `epic` 容器类型，将 `intake.require_labels` 设为 `[]`、`consume.scope_labels = []` 以接纳并消费已映射工单，并设置 `lease_ttl_minutes = 180`、`implement_timeout_minutes = 90`、`review_timeout_minutes = 60`（各阶段预算都必须严格小于租约 TTL）；旧策略仍可用 `execution_timeout_minutes` 作为每阶段回退，代码默认值为租约 `60` 与每阶段 `45`。本仓真实 consume 需要配置 `DEEPSEEK_API_KEY`。受控无人值守的自动执行前提、人工闸门与 `bmad-agent-dev auto`/Story Sync 的分工见 `skills/bmad-gh-autopilot/references/autonomy-model.md`。在提交或发 PR 前从仓库根目录执行：

```bash
node .github/scripts/bmad-gh-autopilot.mjs --check
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T04:30:00Z
node .github/scripts/bmad-gh-autopilot.mjs plan --dry-run --now 2026-12-28T02:00:00Z
uv run _bmad/scripts/resolve_config.py --project-root . --check
```

上述两个 `--now` 分别对应北京时间周一 `12:30`（空闲，可消费）与 `10:00`（高峰，不消费）。本地 `--dry-run` 只读取策略、BMAD 工单与 GitHub Issues，不修改 issue、工单或调用 Codex；离线环境改用
`npx vitest run tests/bmad-gh/autopilot-policy.test.mjs tests/bmad-gh/autopilot-engine.test.mjs` 中的 fake 边界。
