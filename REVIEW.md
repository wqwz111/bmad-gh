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
- **测试真实性**：优先检查能真实失败的行为测试、边界测试和安装副本测试；不得削弱既有断言、跳过失败测试或把源码字符串断言当作完整运行时证明。
- **仓库治理**：`_bmad/` 团队配置与脚本可跟踪，`_bmad-output/initiative-*/` 工单树可跟踪；个人配置、渲染缓存和非 initiative 草稿继续忽略。
- **安全边界**：评审未授权的外部副作用，包括创建 GitHub Issue、触发 workflow、推送、创建 tag/release 或修改本机个人配置。

## BMAD `review=high` 适用场景

以下改动默认使用 `review=high`：

- 权限、CI/workflow、发布或删除/清理逻辑发生变化。
- 同时修改多个宿主入口、共享 skill、安装副本或跨目录契约。
- 涉及版本发布、版本一致性、BMAD 配置、工单树或持久化状态。
- 改动跨 3 个以上文件，或用户/工单明确要求高等级评审。

非平凡仓库治理任务应执行 `review=high` 的四条独立评审路径与一次 fresh gap sweep：

1. 冷启动控制流与删除行为评审。
2. 冷启动跨文件/跨区域评审。
3. 知情的测试覆盖缺口评审。
4. 知情的契约、源代码规范与仓库标准评审。

评审记录写入对应 result 文档的 `## Review`，至少包含：执行等级、评审目标或 fallback、每位评审人的 `Checked:` 覆盖清单、CONFIRMED/PLAUSIBLE/REFUTED 分类、已驳回发现的理由、覆盖缺口以及最后一次 gap sweep 结论。冷启动评审不提供 spec、仓库规则、验证结果或作者总结。

低风险且可逆的单文件文档修订可在 result 中说明理由后使用较低等级；任何权限、安全、版本或发布相关改动不得降级。
