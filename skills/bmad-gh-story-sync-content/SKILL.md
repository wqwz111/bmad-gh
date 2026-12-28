---
name: bmad-gh-story-sync-content
description: 'Safely sync local BMad ticket title/body to GitHub Issue content with dry-run, check mode, and remote-edit conflict detection. Use when Sofia refines a ticket or a GitHub Issue title/body is stale; status labels and assignees stay owned by Story Sync.'
---

# Story Sync Content：本地 title/body → GitHub Issue 的单向安全同步

本地 `_bmad-output/initiative-*` 工单树是事实源；本 skill 只把已发布工单的 title/body 安全同步到 Sofia GitHub Issues store。它不改变状态标签、assignee、父子关系或 blocked-by，也不替代 Story Sync 的 GitHub → 工单树状态回写。

## 前置核对

- 上游 Sofia GitHub store 只有 `gh issue edit --body-file` 写回能力，没有安全正文更新或冲突检测接口。因此本动作通过 `tickets.py body` 取目标 title/body，再与远端和上次同步基线比较；不得复制或改写正文格式。
- issue store repo 采用 `_bmad/custom/ticketing-store-config.toml` 的 `[tickets] repo`；为空时使用当前 checkout 仓库。指向其他 GitHub 仓库时，所有 `gh issue` 调用都带 `-R <store-repo>`，并拒绝与本地 `remote` 不匹配的工单。
- 仅处理已发布工单（存在 `tracker_id`）。未发布工单在批量范围中报告为 `skipped/unpublished`。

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
   - `skipped`/`error`：未发布工单跳过，缺失 Issue 等错误不会被静默当成成功。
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
- 不在日志或输出中打印 Issue 正文、token 或密钥；冲突信息只展示哈希、Issue 链接和错误码。
