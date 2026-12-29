---
id: 4
type: story
title: "跨仓 Issue 源抽象与手工交付闭环"
parent: epic-autopilot-intake
after: []
hitl: false
tracker_id: "62"
remote: "https://github.com/wqwz111/bmad-gh/issues/62"
tracker_status: backlog
---

# 跨仓 Issue 源抽象与手工交付闭环

## Description

本 story 建立跨仓 Issue 源的共享解析和代码/issue 仓库边界，让维护者在 `[tickets] repo` 指定独立 GitHub issue 仓库后，仍能在当前代码仓库完成 Story Init、领取、worktree、Open PR、GitHub Ops、手工 Story Sync、内容同步与 Story PR Check。维护者需要先选择并确认 issue 源仓库、校验本地 `gh` 对两个仓库的访问，并决定是否迁移旧 issue；本 story 不自动迁移旧 issue，也不把分支、worktree 或 PR 迁出代码仓库。

## Requirements

- **E09-REQ-01 — 配置默认与显式源：** WHEN `[tickets] repo` 为空，系统 shall 将 issue 源解析为当前代码仓库；WHEN 配置 `OWNER/REPO` 或 `HOST/OWNER/REPO`，系统 shall 使用规范化配置并让项目层覆盖 workspace 继承值；IF 配置非法或无法解析，THEN 系统 shall 在写入前 fail-closed。
- **E09-REQ-02 — 单源粒度：** 同一 BMAD 项目 shall 绑定一个 issue 源仓库；同一 initiative、epic 与工单树 shall 不混用多个 issue 仓库；不同 BMAD 项目或 workspace 子项目 shall 可以分别配置不同 issue 仓库。
- **E09-REQ-03 — 仓库职责路由：** WHEN 系统读取或写入 issue 标签、里程碑、评论、关系或 assignee，系统 shall 使用 `issueRepo`；WHEN 系统操作分支、worktree、PR、PR 标签、PR 评论、CI 或合并，系统 shall 使用 `codeRepo`；IF `--repo` 断言不匹配解析结果，THEN 系统 shall 拒绝操作。
- **E09-REQ-04 — Issue 身份与关系：** WHEN 系统解析工单或 issue 引用，系统 shall 以规范化仓库身份、`tracker_id` 与 `remote` 校验目标 issue；父子、blocked-by、milestone、assignee、类型/状态标签和 issue 评论 shall 只在 `issueRepo` 内建立；IF `remote` 或关系指向其他仓库，THEN 系统 shall fail-closed。
- **E09-REQ-05 — PR 关闭引用规则：** WHEN `issueRepo` 与 `codeRepo` 不同，Story Open PR 与 Autopilot shall 在 PR 正文写入带 `OWNER/REPO`（或主机限定）的关闭引用；WHEN 两者相同，系统 shall 继续使用 `Closes #N`；IF 关闭引用指向其他仓库或 PR 非同一代码仓库，THEN 系统 shall 忽略并报告。
- **E09-REQ-06 — 合并证明：** WHEN Story Sync 或 Autopilot 准备把工单写为 `done` 或关闭 issue，系统 shall 同时验证 `codeRepo` 中目标默认分支 PR 已合并、PR 属于可信任代码仓库且 `issueRepo` 中 issue 与关闭引用匹配；IF 只有手工关闭、无已合并 PR、PR 属于其他仓库或 head/分支不匹配，THEN 系统 shall 不写 `done` 并进入需要决定/失败状态。
- **E09-REQ-07 — 手工发布与内容闭环：** WHEN 用户执行 Story Init、Story Build、Story Open PR、GitHub Ops 或内容同步，各入口 shall 在 `issueRepo` 操作 issue 数据、在 `codeRepo` 操作 PR 与代码数据；IF 目标是已接纳外部反馈工单或已有 `tracker_id`，Story Init shall 不创建重复 issue，内容同步 shall 保留来源隔离和 `remote` 校验。
- **E09-REQ-08 — 手工/全量 Story Sync：** WHEN 用户运行全量或单 issue Story Sync，脚本 shall 从 `issueRepo` 读取状态和标签，从 `codeRepo` 获取 PR 合并证据并只更新本地镜像字段；WHEN `--event-repo` 不匹配 `issueRepo`，脚本 shall 跳过或返回明确错误；dry-run 与真实写回 shall 使用同一计划。
- **E09-REQ-09 — Story PR Check：** WHEN 用户在 story worktree 运行 PR Check，入口 shall 只查询 `codeRepo` 当前分支对应 PR、校验完整 head 并保留五态 CI 结果；IF PR 属于其他仓库、跨仓库、关闭或 head 不匹配，THEN 入口 shall 返回非零错误；输出 issue 引用 shall 带源仓库前缀。
- **E09-REQ-16 — 向后兼容与迁移：** WHEN 默认 `repo` 为空或显式等于代码仓库，既有发布、同步、Autopilot、反馈与 workflow 行为 shall 不变；WHEN 维护者修改 issue 源仓库，系统 shall 不自动迁移或重映射旧 issue，并在发现 `remote` 不匹配时 fail-closed；旧数值外部反馈 marker 仅在 `remote` 匹配时继续有效。

## Invariants & Boundaries

- Binding invariants: `INV-2`（无静默漂移）, `INV-5`（显式授权与最小暴露）, `INV-7`（共享 GitHub 语义）, `INV-10`（仓库职责分离）, `INV-11`（仓库身份无歧义）
- Must not change: 默认 `repo = ""` 的同仓行为、现有状态标签名称与 PR 五态语义；不把 `no-checks` 视为绿灯，不把 PR 移到 issue 仓库，不把 issue 状态标签写入 PR。
- Must not change: 状态同步永不修改 issue 标题/正文；内容同步继续复用 `tickets.py body` 并保留基线冲突检测与已接纳外部反馈来源隔离。
- Security boundary: `[tickets] repo` 是唯一 issue 源配置；所有仓库断言、remote、事件来源和 PR 关闭引用都必须校验，错误仓库必须在写操作前 fail-closed；不得在日志、评论或报告中输出 token。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E09-REQ-01, E09-REQ-02 | `repo` 留空、显式同仓、外部 `OWNER/REPO`、GHE `HOST/OWNER/REPO`、非法值、workspace 继承 + 项目覆盖 | 默认/同仓保持旧行为；外部仓库规范化解析；项目覆盖 workspace；非法值零写入并返回结构化错误 | 临时配置 fixture、`github-core` 纯函数与 fake `gh`/`uv` |
| E09-REQ-03, E09-REQ-04 | issue 动作、PR 动作、remote 指向另一仓库、关系跨仓库、`--repo` 断言错误 | issue 数据只走 `issueRepo`，PR/CI 只走 `codeRepo`；remote/关系/断言不匹配被拒绝 | fake `gh` 调用序列断言、异常路径与 5 个原子 CLI 测试 |
| E09-REQ-05, E09-REQ-06 | 同仓 PR、跨仓 PR、PR 关闭另一仓库 issue、手工关闭无 merged PR、代码仓库 PR 已合并 | 同仓生成 `Closes #N`，跨仓生成限定关闭引用；只有 code PR merged + issueRepo 匹配才写 `done`；其他情况停下 | fake `gh`/GraphQL、Story Open PR 与 Story Sync 计划纯函数测试 |
| E09-REQ-07, E09-REQ-08 | Story Init/Build/Open PR/GitHub Ops/内容同步/手工 Story Sync 在跨仓 fixture 中运行 | issue 创建、领取、标签、评论、关系在 issue 仓库；PR 与 worktree 在代码仓库；已有 tracker/已接纳反馈不重复建 issue；dry-run 与写回同计划 | fake `gh`/`uv`、真实临时 Git 仓库与临时工单树 CLI 测试 |
| E09-REQ-09 | `story/<ref>` worktree 中 PR 位于 code repo；PR 位于其他仓库/已关闭/head 不匹配 | 五态 CI 结果不变；跨仓/关闭/head 不匹配返回非零；链接 issue 显示仓库限定引用 | `pr-check` CLI、`github-ops pr-checks` fake `gh` 测试 |
| E09-REQ-16 | 默认与显式同仓回归；修改 issue 仓库后存在旧 remote；旧反馈 marker 数字来源 | 同仓全部旧测试通过；旧 remote 不匹配时 fail-closed 且零写入；新 marker 带仓库；旧 marker 仅 remote 匹配时接受 | 全量回归、配置切换故障注入、临时工单树与 marker fixture |

Verify: 运行 `npm run check`、`npm test`、`uv run _bmad/method/scripts/tickets.py --project-root . status`、`uv run _bmad/method/scripts/tickets.py --project-root . trace`、`uv run _bmad/scripts/resolve_config.py --project-root . --check` 与 `node .github/scripts/bmad-gh-autopilot.mjs --check`。

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-cross-repo-issues/epic-cross-repo-issues.md, Requirements
- architecture — docs/architecture.md, 单一事实源：`skills/`
- reference — docs/reference/configuration.md, Sofia GitHub Issues store
- guide — docs/guides/ticket-tree.md, 事实源与镜像的职责
- testing — docs/development/testing.md, 自动化测试与真实边界
- review — docs/development/review.md, 共享契约与安全改动
- covers — **E09-REQ-01 — 配置默认与显式源：** WHEN `[tickets] repo` 为空，系统 shall 将 issue 源解析为当前代码仓库；WHEN 配置 `OWNER/REPO` 或 `HOST/OWNER/REPO`，系统 shall 使用规范化配置并让项目层覆盖 workspace 继承值；IF 配置非法或无法解析，THEN 系统 shall 在写入前 fail-closed。
- covers — **E09-REQ-02 — 单源粒度：** 同一 BMAD 项目 shall 绑定一个 issue 源仓库；同一 initiative、epic 与工单树 shall 不混用多个 issue 仓库；不同 BMAD 项目或 workspace 子项目 shall 可以分别配置不同 issue 仓库。
- covers — **E09-REQ-03 — 仓库职责路由：** WHEN 系统读取或写入 issue 标签、里程碑、评论、关系或 assignee，系统 shall 使用 `issueRepo`；WHEN 系统操作分支、worktree、PR、PR 标签、PR 评论、CI 或合并，系统 shall 使用 `codeRepo`；IF `--repo` 断言不匹配解析结果，THEN 系统 shall 拒绝操作。
- covers — **E09-REQ-04 — Issue 身份与关系：** WHEN 系统解析工单或 issue 引用，系统 shall 以规范化仓库身份、`tracker_id` 与 `remote` 校验目标 issue；父子、blocked-by、milestone、assignee、类型/状态标签和 issue 评论 shall 只在 `issueRepo` 内建立；IF `remote` 或关系指向其他仓库，THEN 系统 shall fail-closed。
- covers — **E09-REQ-05 — PR 关闭引用规则：** WHEN `issueRepo` 与 `codeRepo` 不同，Story Open PR 与 Autopilot shall 在 PR 正文写入带 `OWNER/REPO`（或主机限定）的关闭引用；WHEN 两者相同，系统 shall 继续使用 `Closes #N`；IF 关闭引用指向其他仓库或 PR 非同一代码仓库，THEN 系统 shall 忽略并报告。
- covers — **E09-REQ-06 — 合并证明：** WHEN Story Sync 或 Autopilot 准备把工单写为 `done` 或关闭 issue，系统 shall 同时验证 `codeRepo` 中目标默认分支 PR 已合并、PR 属于可信任代码仓库且 `issueRepo` 中 issue 与关闭引用匹配；IF 只有手工关闭、无已合并 PR、PR 属于其他仓库或 head/分支不匹配，THEN 系统 shall 不写 `done` 并进入需要决定/失败状态。
- covers — **E09-REQ-07 — 手工发布与内容闭环：** WHEN 用户执行 Story Init、Story Build、Story Open PR、GitHub Ops 或内容同步，各入口 shall 在 `issueRepo` 操作 issue 数据、在 `codeRepo` 操作 PR 与代码数据；IF 目标是已接纳外部反馈工单或已有 `tracker_id`，Story Init shall 不创建重复 issue，内容同步 shall 保留来源隔离和 `remote` 校验。
- covers — **E09-REQ-08 — 手工/全量 Story Sync：** WHEN 用户运行全量或单 issue Story Sync，脚本 shall 从 `issueRepo` 读取状态和标签，从 `codeRepo` 获取 PR 合并证据并只更新本地镜像字段；WHEN `--event-repo` 不匹配 `issueRepo`，脚本 shall 跳过或返回明确错误；dry-run 与真实写回 shall 使用同一计划。
- covers — **E09-REQ-09 — Story PR Check：** WHEN 用户在 story worktree 运行 PR Check，入口 shall 只查询 `codeRepo` 当前分支对应 PR、校验完整 head 并保留五态 CI 结果；IF PR 属于其他仓库、跨仓库、关闭或 head 不匹配，THEN 入口 shall 返回非零错误；输出 issue 引用 shall 带源仓库前缀。
- covers — **E09-REQ-16 — 向后兼容与迁移：** WHEN 默认 `repo` 为空或显式等于代码仓库，既有发布、同步、Autopilot、反馈与 workflow 行为 shall 不变；WHEN 维护者修改 issue 源仓库，系统 shall 不自动迁移或重映射旧 issue，并在发现 `remote` 不匹配时 fail-closed；旧数值外部反馈 marker 仅在 `remote` 匹配时继续有效。

## Notes

- Decision (2026-12-29): 复用 Sofia 的 `[tickets] repo` 作为唯一 issue 源配置；不新增仓库字段到 `gh-autopilot.toml`，所有入口共用 `github-core` 的解析与校验。
- Decision (2026-12-29): 同一 BMAD 项目只绑定一个 issue 源仓库；历史 `tracker_id`/`remote` 不自动重写，配置切换属于显式迁移。
- Decision (2026-12-29): 跨仓 PR 使用仓库限定关闭引用；合并证明同时绑定 `codeRepo` PR 与 `issueRepo` issue，避免相同编号误判。
- Hitl: 维护者负责选择并确认外部 issue 仓库、检查 `gh` 双仓访问，并在存在旧工单时决定迁移范围。
- Risk check (high): 评审必须额外验证仓库身份/remote 不匹配时的零写入、跨仓关闭引用与合并 PR 证据不会被同号 PR/issue 绕过。


## Requirements

Verify: 

## References

- parent — _bmad-output/initiative-bmad-gh/tickets/epic-autopilot-intake/epic-autopilot-intake.md

## Notes

- GitHub issue: https://github.com/wqwz111/bmad-gh/issues/62
