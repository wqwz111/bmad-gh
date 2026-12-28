---
epic: epic-external-feedback-intake
date: 2026-12-28
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Epic #43 回顾：外部反馈入口与模型驱动提案

## 交付成果

Epic #43 通过 PR #53、#55、#57 完成交付，三个子故事 #45、#46、#51 均已完成/关闭，并已在本地工单树标记为 `tracker_status: done`。

| Story | 主要成果 | 证据 |
| --- | --- | --- |
| 7.1 / #45 | 新增 bug、功能建议、spike/调研与其他四类 Issue Forms；基于 `author_association`、仓库权限与配置表单结构判定来源；建立单一 `feedback:*` 状态族、正文/评论/单轮/单作者限额、不可信内容清洗脱敏与未接纳隔离，阻断旧 intake、triage、Autopilot、PR 生命周期、ticket sync 与 Story Build 消费 | [story result](tickets/story-feedback-intake-boundary-result.md)、[PR #53](https://github.com/wqwz111/bmad-gh/pull/53)、[Issue #45](https://github.com/wqwz111/bmad-gh/issues/45) |
| 7.2 / #46 | 新增共享 `feedback-proposal.mjs`：模型是唯一语义分析引擎，生成分类、摘要、范围/非目标、验收条件、bug 复现/环境/严重程度、重复候选、风险/`hitl`、依赖与归属建议；严格 schema/allowlist 校验、模型重试与 fail-closed、版本化中文 marker、幂等写回规划与人工编辑保护 | [story result](tickets/story-feedback-analysis-and-proposal-result.md)、[PR #55](https://github.com/wqwz111/bmad-gh/pull/55)、[Issue #46](https://github.com/wqwz111/bmad-gh/issues/46) |
| 7.3 / #51 | 新增隔离只读分析 CLI、collect/prepare/writeback 管线与三段最小权限 workflow；模型请求无 tools，分析上下文无 GitHub/Deploy/consume 密钥，外部分析密钥与既有角色密钥分离；人工与 Autopilot 路径复用同一提案契约，默认禁用/`observe`/dry-run 零写入并输出 OKR-7 指标 | [story result](tickets/story-isolated-model-feedback-analysis-result.md)、[PR #57](https://github.com/wqwz111/bmad-gh/pull/57)、[Issue #51](https://github.com/wqwz111/bmad-gh/issues/51) |

PR #53、#55、#57 均已合并，三个子 Issue 均为 `CLOSED/COMPLETED`。本次 Epic 收尾不修改实现代码、版本号，不创建 tag 或 release，也不安装默认关闭的 live Issue Forms。

## 验证证据

- 本次收尾执行 `git diff --check`：退出 0，无空白或补丁格式问题。
- 本次收尾复跑 `uv run _bmad/method/scripts/tickets.py --project-root . status`：退出 0，共 19 个条目（15 done、4 backlog）；Story 7.1、7.2、7.3 均为 `state: done`，无 `order_conflict`、`undeclared_after` 或 `unpinned_after`。
- 本次收尾复跑 `uv run _bmad/method/scripts/tickets.py --project-root . trace`：退出 0，`clean: true`；E07-REQ-01 至 E07-REQ-12 全部覆盖，无 `uncovered_ids`、`dangling_covers`、`covers_drift` 或 `missing_context`；OKR-7 映射到 Epic 7 及 7.1、7.2、7.3，INV-5、INV-7、INV-8 无悬空引用。
- Story 7.1：`npm run check` 通过（31 files）；`npx vitest run --testTimeout=15000` 通过（13 files，687/687）；完成四路独立评审、安全风险专项与一次 fresh gap sweep，相关缺口均按 RED → 修复 → 回归关闭；PR #53 已合并。
- Story 7.2：`feedback-proposal.test.mjs` 39/39 与 `skills.test.mjs` 135/135 通过（合计 174/174）；`npm run check` 通过（33 files）；packaging 契约子集 19/19 通过；全量 `npm test` 因受限沙箱 `spawnSync ... EPERM` 阻塞，结果未记为通过；PR #55 已合并。
- Story 7.3：`npm run check` 通过（40 files）；5 个相关测试文件共 214/214 通过（含新增 19 项测试）；`validate-tea-gate.mjs` 返回 `status=pass`、`gate_status=PASS`；本次按时间预算未重跑全量 `npm test`/`autopilot-engine`，也未启动多代理独立 review；PR #57 已合并。

## 过程中发现并修复的问题

- 7.1 的安全与隔离评审发现多项真实边界缺口：`accepted: true` marker 被重复隔离、状态标签超长、marker/标签写入顺序导致部分写回、空白来源元数据未 fail-closed、直接 consume、PR CI/自动合并、租约、标签修复与 Story Build 直连可绕过未接纳隔离。均已先补失败行为测试再修复，并由最终 gap sweep 复核。
- 7.2 提案契约评审发现写回竞态、计划重放重复写入、执行器信任计划内容、隔离参数可选、TOML 子集解析器与 marker 扫描器平行实现等风险；评审阶段修复 16 项并记录 11 项 Defer，后续 7.3 在写回管线层增加新鲜状态复核、标签 allowlist 与显式隔离接线。
- 7.3 发现 GitHub Actions 自动注入的 `ACTIONS_RUNTIME_TOKEN` 会触发分析环境隔离哨兵误判；已将 `feedback-analyze` 改为通过 `env -i` 仅传入基础路径与外部分析专用密钥，并同步模板、workflow 与静态契约测试。此外将 1318 行测试拆为 553/416/388 三文件，消除 TEA test-review 的超长文件高风险项。
- 验证环境存在两次证据缺口：7.2 在受限沙箱中无法完成依赖子进程的全量 `npm test`；7.3 因时间预算未重跑全量套件和多代理 review。两者均如实记录，没有把未执行检查记为通过。

## 值得保留的做法

- **模型唯一语义、代码只守硬边界。** 分类、去重候选、摘要、缺陷结构化与归属建议全部由配置模型生成；确定性代码只做不可信信封、schema/allowlist、幂等、状态机、限额与密钥隔离，不保留规则回退。
- **三段隔离与最小权限。** collect 只读收集、analyze 无写入权限且只持有外部分析密钥、writeback 无模型密钥且仅按校验后的提案落盘；`env -i` 与密钥分离哨兵让运行边界可测试、可审计。
- **双路径共享同一契约。** 人工 BMAD 与 Autopilot 共用 schema、校验器、状态机与渲染器，避免两条路径产生语义漂移；append-only 提案与人工编辑保护确保可重跑。
- **用真实边界测试和字节一致副本形成证据链。** fake GitHub/provider/`uv`、真实临时工单树、凭据与子进程哨兵、`.github/scripts` 安装副本校验，以及 `tickets.py status/trace` 共同验证行为边界。
- **允许失败但禁止静默降级。** 限额、查询失败、模型超时、输出不合规或隔离失败一律 fail-closed/跳过并记录结构化原因，不以规则结果补全或产生部分写入。

## 遗留风险与后续建议

- 未在真实 GitHub Actions 中端到端运行 `feedback-collect` / `feedback-analyze` / `feedback-writeback` 三段 job，也未用真实模型 provider 验证推理质量、限流、超时与成本。在将 `external_feedback.enabled` 从 `false` 打开前，请在受控仓库配置实际密钥与权限，完成一次端到端演练并核对 artifact、标签、评论和密钥表面。
- 7.2 的全量 `npm test` 受沙箱阻塞，7.3 未重跑全量套件与多代理 review。完整 CI 或发布前应在干净 runner 上补跑全量 `npm test`、`npm run check` 与仓库校验，并保留结果。
- 7.2 评审记录的若干 Defer 项（例如 GitHub 写回 I/O 超时、自研 TOML 子集解析器、marker JSON 扫描器并行实现）未在本次快速收尾中逐项复核；建议在启用外部反馈或进入 Epic 8 前确认其是否已由 7.3 覆盖并补充必要回归。
- 私有仓库/GitHub Enterprise 的 collaborator permission 404 语义未实测；公网非协作者路径可用，403/404 保持 fail-closed。若目标环境包含 GHE 或私有仓库，应加入对应验收。
- Epic 8（显式接纳闸门与事务性落地）仍为 backlog 且由 Epic 7 的完成状态解锁。在 Epic 8 完成前，保留 `[external_feedback]` 默认关闭与 `observe` 策略，避免维护者缺少正式接纳流程时启用写回。

## 结论

**判定：`accepted-with-open-items`。** 本地工单树与 GitHub 元数据均确认 7.1、7.2、7.3 完成/关闭，Epic 声明的 E07-REQ-01 至 E07-REQ-12、INV-5、INV-7、INV-8、OKR-7 与 `Done when` 均有实现、评审和可查证验证记录，`tickets.py trace` 为 `clean=true`。剩余事项集中在真实远端/真实模型验证、全量回归补跑、少量评审 Defer 项与后续 Epic 8 接纳能力，不阻塞 Epic #43 在本地工单树标记为 `done`，并由本次收尾 PR 关闭远端 Issue。
