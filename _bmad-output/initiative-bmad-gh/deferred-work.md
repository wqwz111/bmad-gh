- source_plan: `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests-result.md`
  summary: 重复执行 `--adopt-v2` 会重新 mirror 已链接工单并报告非空 `changed_files`，尚未按现有 `tracker_id`/`remote` 做无差异跳过。
  evidence: 基线 `b83b505` 的 `adopt()` 已对 `planAdoption` 的全部 items 无条件调用 `bmad.mirror`，不比较工单当前字段；该行为非本次事务回滚改动引入，且现有全量幂等测试未覆盖 adoption 模式。


- source_plan: `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests-result.md`
  summary: 回滚前已存在的 symlink 工单路径会被 `markChanged` 误报为已改写，失败报告将其列入 `unrestored_files`/`changed_files`，尽管 mirror 从未写入它。
  evidence: `snapshot()` 用跟随 symlink 的 `existsSync`/`readFileSync`/`statSync` 快照目标字节，而 `markChanged` 用 `lstatSync` 将 symlink 无条件加入 `written`；回滚随后拒绝 symlink。触发前提是工单文件在同步前已是 symlink（异常前置状态），且 `tickets.py` 的 `write_atomic` 本就会拒绝写它。

- source_plan: `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests-result.md`
  summary: 回滚的 symlink 守卫是 check-then-act：`lstatSync` 检查与随后的 `writeFileSync`/`chmodSync`/`unlinkSync` 之间可被并发替换为 symlink，进而写入树外目标。
  evidence: `rollback()` 在 `lstatSync` 判定非 symlink 后仍用跟随 symlink 的 `writeFileSync`/`chmodSync` 发布恢复；完全修复需 `O_NOFOLLOW` + `fstat` 或复用 `tickets.py` 的 `write_atomic` 临时文件+rename。需要并发篡改者才能触发。

- source_plan: `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests-result.md`
  summary: 回滚恢复为原地 `writeFileSync` + 单独 `chmodSync`，非原子且不保留属主/不 fsync，崩溃或写失败会留下截断或权限错误的工单文件。
  evidence: `rollback()` 直接原地写回字节，而 `_bmad/method/scripts/tickets.py` 的 `write_atomic` 使用临时文件+`os.replace` 并保留 uid/gid、`fsync`。E02-REQ-01 的常规错误路径已满足，崩溃原子性为加固项。

- source_plan: `_bmad-output/initiative-bmad-gh/tickets/epic-sync-release/tickets/story-sync-boundary-tests-result.md`
  summary: `run()` 对 `uv`/`gh` 子进程未设置超时，卡住的 GitHub 调用或 hung 的 uv 运行会无限阻塞同步。
  evidence: `execFileSync` 只设 `maxBuffer` 无 `timeout`；该行为为基线既有，非本次事务改动引入。
