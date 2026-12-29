---
name: bmad-gh-github-ops
description: 'Run minimal atomic GitHub issue/PR actions with one JSON contract and strict repository/head validation. Use when an orchestrator, skill, or test needs find-issue, ensure-issue-ref, update-status, pr-checks, comment, or shared GitHub/CI validation against Sofia''s GitHub Issues store.'
---

# GitHub Ops：最小原子 issue/PR CLI

这个 skill 提供 bmad-gh 共享的底层 GitHub 动作与 `github-core.mjs` 模块。其他 skill、Autopilot、外部编排器与测试通过同一实现执行低风险操作，避免复制 `gh` 命令、仓库解析或 CI 评估语义。

## 共享模块

`./scripts/github-core.mjs` 是所有调用方共用的实现，负责：

- 解析 Sofia GitHub Issues store 与 checkout repo，并拒绝不匹配的 `--repo` 断言；
- 统一解析 `codeRepo`、`issueRepo`、`issueRepoQualified` 与 `sameRepo`，格式化并校验仓库限定关闭引用与合并证明；
- 评估 `statusCheckRollup` 为 `green|pending|failed|timeout|no-checks`；
- 提取并截断/转义失败检查名称、链接与摘要；
- 清理评论正文，生成稳定的内容哈希。

技能脚本通过相对路径导入该模块；安装到 `.github/scripts/` 的 Autopilot/Story Sync 副本随附同字节的 `github-core.mjs`。

## CLI 契约

从项目根或 story worktree 执行；`{skill-root}` 指本 skill 的安装目录：

```bash
node "{skill-root}/scripts/github-ops.mjs" <action> [options]
```

先开放 5 个低风险动作：

| 动作 | 类型 | 作用 |
|---|---|---|
| `find-issue` | 只读 | 按 issue 编号或本地工单 ref 查找 Sofia store repo 中的 Issue，返回统一 `issue` 摘要。 |
| `ensure-issue-ref` | 只读断言 | 校验本地工单的 `tracker_id`、`remote` 与 Sofia store repo 一致且 Issue 存在；缺失或不匹配时 fail-closed。 |
| `update-status` | 受控写入 | 只交换 Sofia 状态标签，可显式加当前用户 assignee；始终不修改 title/body。 |
| `pr-checks` | 只读 | 按 PR 编号或分支读取 `statusCheckRollup`，严格校验 checkout repo、同仓库 PR 与 head，返回五态报告。 |
| `comment` | 受控写入 | 向 Issue 或 PR 写一条清理并限长后的评论；PR 必须提供完整 `--expected-head`。 |

写动作支持 `--dry-run`，dry-run 与真实执行使用同一 `plan`。`--repo` 只能作为断言，不能越权指向其他仓库：issue 动作要求等于 Sofia store repo，PR 动作要求等于 checkout repo。

跨仓时，issue 动作只写 `issue_repo` 并拒绝与解析结果不一致的 `remote`；`pr-checks` 与 PR `comment` 只查询 `code_repo`。报告除目标 `repo` 外还包含 `issue_repo`、`code_repo` 与 `same_repo`；Story 分支能解析到工单时，`pr-checks` 输出带源仓库前缀的 `issue_ref`（例如 `acme/planning#38`）。跨仓 PR 的 head、URL 或仓库归属指向其他仓库时返回非零错误；PR 正文关闭引用是否绑定 `issueRepo` 由 Story Sync 的合并证明检查，不匹配时记录 `needs_decision` 且不写 `done`。

JSON 顶层固定包含 `schema_version`、`ok`、`action` 与 `dry_run`；成功写动作还包含 `executed` 与 `plan`，失败包含 `error.code`、`error.message` 与 `error.details`。退出码：`0` 表示得到有效报告，`2` 表示参数、仓库、PR head 或前置条件失败，`1` 表示外部命令失败。

## 使用边界

- `pr-checks` 默认只查一次；`--wait-seconds` 仅允许 `0..60`，不会执行 30 分钟长轮询。`no-checks` 单独输出，绝不视为 `green`。
- `gh pr view` 的 CheckRun 通常只有名称、结论与链接；`pr-checks` 会在失败检查缺少摘要时用只读 GraphQL 补全 `title/summary/text`。补全不可用时仍以 rollup 结论为准，不会把失败或畸形节点当绿，摘要字段保持 `null`。
- `comment` 在写入前重新校验目标；PR 评论要求 `--expected-head` 与当前 PR head 完全一致，Issue 评论要求目标未在计划后变化。
- 不在参数、日志或输出中传递或打印 GitHub token、模型密钥或原始正文。
- 该 skill 不负责创建/发布新工单，不修改 PR 合并状态，也不执行 `done`/`dropped` 关闭；这些仍由 Sofia、Story Open PR、Story Sync 与受控 Autopilot 负责。
