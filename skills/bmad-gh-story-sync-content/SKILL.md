---
name: bmad-gh-story-sync-content
description: 'Safely sync local BMad ticket title/body to GitHub Issue content with dry-run, check mode, and remote-edit conflict detection. Use when Sofia refines a ticket or a GitHub Issue title/body is stale; status labels and assignees stay owned by Story Sync.'
---

# Story Sync Content：本地 title/body → GitHub Issue 的单向安全同步

接纳前以 live GitHub Issue 与经校验的 proposal/决策为准；接纳后本地 `_bmad-output/initiative-*` 工单树继续作为规划内容工作副本。本 skill 只把已接纳且已映射工单的 title/body 安全同步到 Sofia GitHub Issues store，不改变状态标签、assignee、父子关系或 blocked-by，也不替代 Story Sync 的 GitHub → 工单树状态回写；未接纳候选或缺少 live Issue 的草稿不得写回或伪装为正式工单。

## 前置核对

- 上游 Sofia GitHub store 只有 `gh issue edit --body-file` 写回能力，没有安全正文更新或冲突检测接口。因此本动作通过 `tickets.py body` 取目标 title/body，再与远端和上次同步基线比较；不得复制或改写正文格式。
- 仓库边界由 `bmad-gh-story-context` 的共享解析器给出 `issueRepo` 与 `codeRepo`：issue 读取、写回和冲突检测只针对 `issueRepo`；`codeRepo` 只用于确认当前代码仓库与报告上下文。当 store repo 指向其他 GitHub 仓库时，所有 `gh issue` 调用都带 `-R <issueRepo>`，并拒绝与本地 `remote` 不匹配的工单；已发布工单缺少 `remote` 时返回 `remote_missing`，指向其他仓库时返回 `remote_repo_mismatch`。
- 仅处理已接纳工单（同时存在 `tracker_id` 与匹配 `issueRepo` 的 live `remote`）。未接纳或缺失 live Issue 的工单在批量范围中报告为 `skipped/unadmitted` 或错误，绝不补建 Issue。

## 执行步骤

1. 调用 `bmad-gh-story-context`，从主检出运行。
2. 先预览：

   ```bash
   node "{skill-root}/scripts/sync-issue-content.mjs" --dry-run
   node "{skill-root}/scripts/sync-issue-content.mjs" --dry-run --ticket <ref>
   ```

   按 initiative、epic、backlog 或单工单范围使用 `--container <dir>` / `--ticket <ref>`。

3. 阅读 JSON 中的 `items`：
   - `update`：本地相对基线变化且远端仍等于基线，可按同一计划写回；
   - `noop`：本地与远端一致，仅按需记录基线；
   - `conflict`：出现 `remote_edited`、`both_changed`、`baseline_missing` 或 `external_feedback_source_isolated` 时停止，展示冲突并请用户人工合并后重新运行；已接纳外部反馈的原始 issue 默认保持来源记录，只有维护者显式使用 `--allow-external-update` 才允许人工写回；
   - `skipped`/`error`：未接纳工单跳过，缺失 Issue、remote 不匹配等错误不会被静默当成成功。
4. 确认无冲突后执行写回：

   ```bash
   node "{skill-root}/scripts/sync-issue-content.mjs" --ticket <ref>
   ```

5. 自动化只读检查使用 `--check`：存在待同步项或冲突时以非零退出，且不写任何远端内容或基线。

## 状态文件与安全边界

- 默认基线文件是 `_bmad-output/.bmad-gh/issue-content-state.json`（被仓库忽略规则保持本地）；可用 `--state-file` 显式指定其他路径。状态文件只保存 title/body/content 的 SHA-256 与时间戳，不保存正文，也不切换运行模式。
- 写回前会重新读取远端 Issue；如果计划后远端内容再次变化，整批更新中止并报告 `remote_changed`，避免覆盖竞态编辑。
- 带 `feedback_accepted: true` 或 `bmad-gh-feedback:accept` Notes 的已接纳外部反馈工单默认报告 `external_feedback_source_isolated`，不会自动覆盖原始来源 issue；本地工单正文也不会被远端编辑反向改写。
- 写入只调用 `gh issue edit <n> -R <store-repo> --title <tickets.py title> --body-file -`，不包含 `--add-label`、`--remove-label`、assignee 或 close 参数。
- 报告中的 `repo` 与 `issue_repo` 是解析后的 issue 源仓库，`code_repo` 是当前代码仓库，`same_repo` 标明两者是否相同；任何命令都不得把 issue 写入路由到 `code_repo`。
- 不在日志或输出中打印 Issue 正文、token 或密钥；冲突信息只展示哈希、Issue 链接和错误码。
