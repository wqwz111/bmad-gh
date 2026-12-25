# 评审指南

本指南用于人工评审和 BMAD 自动评审。评审目标是发现真实缺陷、契约漂移和验证缺口，不以风格偏好代替可复现证据。

## 评审顺序

1. **先读 diff 和测试**：查看相对基线的完整 diff、未跟踪任务文件、受影响调用方和新增/修改的测试；先理解行为变化，再看作者说明。
2. **确认检查证据**：核对 `npm run check`、`npm test`、BMAD v7 validators、`resolve_config.py --check`、`resolve_customization.py --check` 的真实命令和退出结果。测试必须真实通过；未运行的检查必须标记为未验证，不能用静态阅读代替。
3. **检查可复现缺陷**：对每个发现给出文件/行号、触发条件、影响和最小修复；区分已确认（CONFIRMED）、合理待证（PLAUSIBLE）与已驳回（REFUTED）。
4. **查看覆盖缺口**：确认评审人实际检查了哪些文件、调用方和边界；缺失的必需视角不能以“未发现问题”代替。

## 核心评审标准

- **版本一致性**：当前版本在所有版本声明中一致，包括 `.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json`、`package.json`、`package-lock.json` 与 `skills/bmod-bmad-gh/bmod.toml`；不得混入过期版本。
- **宿主边界**：`skills/` 是唯一事实源；Codex 清单、OpenCode v2 adapter 和 BMAD 模块不得复制或分叉 skill 内容；不得残留旧宿主标记或旧调用语法。
- **中文文档与产物**：新增或修改的仓库文档、spec、plan、review 记录和 result 文档使用简体中文；代码、命令、标识符、路径、分支名、标签名和提交类型前缀保持原文。
- **上游引用泄漏**：除 README 中受测试约束的参考章节外，production files 与新增文档不得出现原始上游仓库、原参考作者或通用仓库所有者占位符。
- **Story Sync 与 CI**：`.github/workflows/bmad-story-sync.yml` 与 `.github/scripts/bmad-story-sync.mjs` 必须和 `skills/bmad-gh-story-sync/` 内模板/脚本逐字节一致；workflow 只在 `issues` 的 `closed` 事件且 `state_reason == 'completed'` 时运行，权限包含 `contents: write`、`issues: write`、`pull-requests: read`；与 `.github/workflows/ci.yml` 使用相同 `setup-uv` 固定提交。
- **BMAD Autopilot 策略与安全**：`_bmad/custom/gh-autopilot.toml` 是唯一一仓一策；本仓库当前策略使用 `mode = "auto"`，安装模板必须保持 `mode = "observe"` 与 `auto_merge = false`，真实消费需配置 `DEEPSEEK_API_KEY`。DeepSeek 规则须反映 2026-12-25 核实的官方峰谷：北京时间工作日 `09:00–12:00`、`14:00–18:00` 高峰不消费，其余工作日时段、周末全天与国务院办公厅 2026/2027 年放假日全天空闲；后续年份须由维护者更新。检查 `--check`、`24:00` 全天窗口、`dates` 本地日期/跨年、跨午夜/DST、固定 `--now` 峰谷与节假日求值、`observe|assist|auto`、`pause|fallback|run`、租约/并发/每日上限/退避、`max_attempts`、路径 guardrails 与命令权限。
- **Autopilot 消费边界**：模型密钥只能注入 consume；临时 `CODEX_HOME/config.toml` 只能写 `api_key_env` 名称，不能包含密钥值；issue 正文必须按不可信数据处理；Codex 子进程不得继承 `GH_TOKEN`/`GITHUB_TOKEN` 或未选中的模型密钥。内部评论 marker 必须校验作者、只解析前导 marker 并绑定授权 `/bmad` 命令；真实 comment ID 必须按不透明字符串处理。真实 Codex 参数与 fake `codex`/`gh`/`uv` 测试必须能证明领取、worktree/分支、提交、推送、PR、失败恢复和 guardrails，不得只断言源码字符串。
- **Autopilot 生命周期与安装副本**：覆盖新建/编辑/标签/关闭/重开、blocked/after、hitl、assignee、completed 无 merged PR、`/bmad accept`、not planned、非工单关闭、PR 合并/关闭未合并、CI 失败/超时、epic 完成与清理建议。`.github/workflows/bmad-gh-autopilot.yml` 与 `.github/scripts/bmad-gh-autopilot.mjs` 必须和 `skills/bmad-gh-autopilot/` 内模板/脚本逐字节一致；`_bmad/custom/gh-autopilot.toml` 必须与策略模板保持同一非注释结构，仅允许 `mode` 与说明注释不同（本仓 `auto`，模板 `observe`）。workflow 必须 pin 完整 SHA、映射 plan job outputs、保持 per-repo concurrency、`observe` 跳过 consume 且失败不改 issue、密钥只在 consume、上传 artifact 并写 job summary。自动合并必须验证同仓库/授权 PR、green CI、重命名路径 guardrails 与 `--match-head-commit`。
- **测试真实性**：优先检查能真实失败的行为测试、边界测试和安装副本测试；不得削弱既有断言、跳过失败测试或把源码字符串断言当作完整运行时证明。
- **仓库治理**：`_bmad/` 团队配置与脚本可跟踪，`_bmad-output/initiative-*/` 工单树可跟踪；个人配置、渲染缓存和非 initiative 草稿继续忽略。
- **安全边界**：评审未授权的外部副作用，包括创建 GitHub Issue、触发 workflow、推送、创建 tag/release 或修改本机个人配置。

## BMAD `review=high` 适用场景

以下改动默认使用 `review=high`：

- 权限、CI/workflow、发布或删除/清理逻辑发生变化。
- 同时修改多个宿主入口、共享 skill、安装副本或跨目录契约。
- 修改 Autopilot 策略 schema、调度/时区、租约、命令授权、密钥注入、路径 guardrails、自动合并、PR 生命周期或 GitHub Actions 权限。
- 涉及版本发布、版本一致性、BMAD 配置、工单树或持久化状态。
- 改动跨 3 个以上文件，或用户/工单明确要求高等级评审。

非平凡仓库治理任务应执行 `review=high` 的四条独立评审路径与一次 fresh gap sweep：

1. 冷启动控制流与删除行为评审。
2. 冷启动跨文件/跨区域评审。
3. 知情的测试覆盖缺口评审。
4. 知情的契约、源代码规范与仓库标准评审。

评审记录写入对应 result 文档的 `## Review`，至少包含：执行等级、评审目标或 fallback、每位评审人的 `Checked:` 覆盖清单、CONFIRMED/PLAUSIBLE/REFUTED 分类、已驳回发现的理由、覆盖缺口以及最后一次 gap sweep 结论。冷启动评审不提供 spec、仓库规则、验证结果或作者总结。

低风险且可逆的单文件文档修订可在 result 中说明理由后使用较低等级；任何权限、安全、版本或发布相关改动不得降级。
