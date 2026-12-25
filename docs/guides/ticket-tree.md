# 本地工单树与 GitHub Issues

`bmad-gh` 同时使用本地 BMAD v7 工单树与 GitHub Issues。理解两者关系的关键是：**`_bmad-output/initiative-*` 是本地工作副本与事实源，GitHub Issues 是对外协作与状态展示的镜像。**

本地工单树保存在仓库可跟踪目录中，可离线编辑、可做 diff/review，也方便 agent 通过 `tickets.py` 读取需求、依赖和计划。GitHub Issues 把同一结构发布为 milestone、父 issue、子 issue、标签、assignee 与 blocked-by 关系，供多人协作、PR 关联和自动化消费使用。

## 关系模型

```text
_bmad-output/initiative-*（本地工作副本 / 事实源）
        │
        │ bmad-gh-story-init：发布工单与依赖
        ▼
GitHub Issues（协作镜像）
        │
        │ bmad-gh-story-build / open-pr / review：领取、PR 与标签
        ▼
bmad-gh-story-sync（手工或 CI）：把远端状态镜像回本地工单树
```

| 本地工单树概念 | GitHub Issues 镜像 |
|---|---|
| Initiative 目录与文档 | Milestone |
| Epic 容器 | 带 `epic` 标签的父 issue |
| Story、Spike、Bug 叶子工单 | 带对应类型标签的子 issue |
| `after` 前置依赖 | Blocked-by 关系 |
| `tracker_id`、`remote` | issue 编号与网页地址 |
| `tracker_status`、`assignee` | issue 状态标签、打开/关闭状态与 assignee |

详细标签与状态映射见 [README 的 GitHub 布局](../../README.md#github-布局)，术语见 [术语表](../glossary.md)。

## 事实源与镜像的职责

本地工单树是事实源，因为以下内容只在这里作为可评审的源文件维护：

- initiative、epic、story、spike、bug 的层级、文件名与容器文档。
- `tickets.toml` 中的顺序、依赖、覆盖关系和工单元数据。
- 需求、验收条件、边界、计划、invariants、OKR 与上下文文件列表。
- `context:` 引用的仓库路径、文档路径与本地实现位置。

GitHub Issues 是镜像，因为它服务于协作和自动化：

- milestone、父/子 issue、blocked-by、标签和 assignee 是可共享的协作视图。
- PR 的 `Closes #N` 与合并事件驱动 `done` 状态。
- 可选 BMAD Autopilot 通过 issue 标签、评论与租约执行受控消费。
- Story Sync 将远端状态与 assignee 回写到本地工单的镜像字段，并按 Sofia 约定同步/清理 GitHub 状态标签，但不会把 GitHub issue 正文当作规划内容的事实源。

修改规划内容时应先更新本地工单树，再通过 Sofia 与 `bmad-gh-story-*` 流程让 GitHub 镜像保持一致。不要只修改 GitHub issue 正文而让本地树继续漂移。`tracker_id`、`remote`、`tracker_status` 与 `assignee` 属于镜像元数据，由 Story Init、Story Sync 或 Autopilot 写回；手写工单时应避免覆盖这些字段。

## 日常流程

1. **在本地规划**：Sofia 在 `_bmad-output/initiative-<slug>/` 创建或更新 initiative、epic、story 与 `tickets.toml`，并把文件纳入 Git 评审。
2. **发布到 GitHub**：`bmad-gh-story-init` 连接 Sofia 的 GitHub Issues store，发布尚未发布的工单并写回 `tracker_id`/`remote`。
3. **开始开发前校验**：运行 `uv run _bmad/method/scripts/tickets.py --project-root . status` 与 `uv run _bmad/method/scripts/tickets.py --project-root . trace`，确认工单状态、依赖、覆盖关系以及所有 `context:` 路径均有效。
4. **领取与交付**：Story Build 领取 GitHub issue、准备 worktree 并完成 PR；GitHub 上的状态标签和 assignee 随 PR 生命周期变化。
5. **镜像回本地**：PR 合并后由 `bmad-gh-story-sync` 或 Story Sync CI 把 `done` 状态与 assignee 写回本地树，并在 GitHub 侧同步/清理状态标签。没有已合并 PR 的人工完成关闭会停下等待明确批准，不自动记为完成。

Story Sync 只会写回 `tracker_status` 与 `assignee` 等镜像字段，不会替换本地规划正文；标签同步/清理发生在 GitHub 侧。遇到 issue 被编辑时，本地工单树仍是事实源；启用 Autopilot 时按其 `intake.issue_edit` 策略处理冲突，未启用时人工核对并更新镜像，不能让一次远端编辑静默覆盖本地事实源。

## 完成后归档

当一个 initiative 的全部工作完成后，建议把本地工单树移出活动目录并归档，保留 Git 历史，避免 `tickets.py status`、`next` 和新的 initiative 混入已完成条目。

### 归档前检查

- 所有叶子工单（story、spike、bug）均为 `done` 或 `dropped`，且每个 epic 的全部子工单均已完成（以 Story Sync 报告的 epic 完成状态为准）；没有遗留的 `backlog`、`in-progress` 或 `review`。
- 对应的 GitHub Issues 已按 completed 或 not planned 关闭，状态标签、assignee 与本地树一致。
- 所有已合并 PR 对应的 worktree 和分支已按 Story Sync 的建议清理；未改动或未合并的分支已人工确认。
- 运行以下只读检查，确认没有待写差异，且工单状态与 trace 均通过：

  ```bash
  node skills/bmad-gh-story-sync/scripts/sync-github-status.mjs --dry-run
  uv run _bmad/method/scripts/tickets.py --project-root . status
  uv run _bmad/method/scripts/tickets.py --project-root . trace
  ```

- 回顾、结果文档和 epic 完成记录已保存到对应交付位置。

### 归档步骤

移动前先检查配置中的 `core.active_initiative`。如果它指向即将归档的 initiative，先在个人 `_bmad/custom/config.user.toml` 中清空该值或切换到下一个活动 initiative；`tickets.py` 在活动目录不存在时会直接报错。

随后在仓库根目录执行：

```bash
mkdir -p _bmad-output/.archive
mv _bmad-output/initiative-<slug> _bmad-output/.archive/initiative-<slug>
git add -A _bmad-output/initiative-<slug>
git commit -m "chore: archive initiative-<slug>"
```

`.gitignore` 默认只跟踪 `_bmad-output/initiative-*/`，因此 `_bmad-output/.archive/` 中的归档副本留在本机，而 Git 提交会记录活动工单树的删除。需要追溯已完成内容时，从 Git 历史恢复或查看归档副本。

### 归档约束

- 不要删除 GitHub Issues、milestone 或已合并 PR；关闭记录是协作审计链的一部分。
- 不要在仍有未镜像状态、未完成工单或脏 worktree 时移动目录。
- 需要继续修复归档 initiative 时，先把目录移回 `_bmad-output/initiative-<slug>/`，更新活动 initiative 配置，再运行 `tickets.py status`、`trace` 与 Story Sync。
- 新 initiative 应使用新的 `<slug>`，不要把新工单追加到已归档目录。
