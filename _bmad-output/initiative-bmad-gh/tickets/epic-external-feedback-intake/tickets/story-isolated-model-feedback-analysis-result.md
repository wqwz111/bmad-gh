---
title: "隔离只读模型运行、写回交接与双路径契约"
type: feature
ticket: 3
story: 7.3
created: '2026-12-28'
updated: '2026-12-28'
status: built
baseline_revision: 'f003b1ff9340e4955ef0ccf79eba24b11bf592df'
source_sha: '78ce4d7aafa550bf2f0733164712a7c3810abe1d'
risk: high
review: medium
review_source: repository-policy
branch: "story/7.3-隔离只读模型运行-写回交接与双路径契约"
covers: [E07-REQ-10, E07-REQ-11, E07-REQ-12]
invariants: [INV-5, INV-7, INV-8]
---

# Story 7.3 交付结果：隔离只读模型运行、写回交接与双路径契约

## 实现摘要

Story 7.3 已完成外部反馈模型唯一语义分析的三段运行边界与双路径契约，覆盖 E07-REQ-10、E07-REQ-11、E07-REQ-12。

- **隔离只读分析与最小权限交接（E07-REQ-10）**
  - 新增 skills/bmad-gh-feedback-intake/scripts/feedback-analysis.mjs 及其 .github/scripts/ 安装副本：只通过配置 provider 的受信任 endpoint 调用模型，请求不包含 tools；只看清洗、截断、封装后的不可信信封；模型返回严格 JSON 提案 artifact；不调用 shell、git、gh 或 GitHub API。
  - 新增 skills/bmad-gh-feedback-intake/scripts/feedback-pipeline.mjs 及其安装副本：提供只读 collect、人工 prepare 与无模型密钥 writeback；写回阶段重新读取 issue/comments 与工单树，复用共享 planner/executor 校验 schema、allowlist、来源哈希、策略哈希、模型身份、版本、目标引用与状态标签 allowlist，执行前再次确认新鲜状态。
  - Autopilot workflow 新增 feedback-collect（contents: read / issues: read）、feedback-analyze（permissions: {}、无 checkout、无 GitHub/Deploy/consume 密钥）与 feedback-writeback（contents: read / issues: write、无模型密钥）三段 job。分析步骤使用 env -i 仅传入外部分析密钥与基础运行路径，避免 GitHub Actions 自动注入的 ACTIONS_RUNTIME_TOKEN 触发隔离哨兵或泄露给模型进程。
  - 模型失败、超时、隔离违规、非 JSON、未知字段、越界与引用错误均 fail-closed/跳过，不套用规则回退，不产生部分写入。
- **双路径共享提案契约（E07-REQ-11）**
  - 人工 BMAD 宿主模型路径与 Autopilot 配置模型路径复用 feedback-proposal.mjs 的同一 schema、strict JSON/allowlist 校验器、状态机与简体中文渲染器。
  - 共享 writeback planner 与 executor 拒绝 plan 之外的 issue、标签 allowlist 之外的标签及不匹配的 proposal_hash；人工编辑内容不被覆盖，重复运行保持 no-op，来源/策略/模型变化后只追加新提案。
  - 策略新增 [external_feedback.analysis] 与可选 models.roles.feedback_analysis；启用时支持 model_profile 优先或角色映射，并强制所选 profile 的 api_key_env 与 triage/plan/implement/review 使用的密钥分离，否则校验 fail-closed。
- **保守启用、零写入与 OKR-7 测量（E07-REQ-12）**
  - 安装模板保持 external_feedback.enabled = false 与全局 observe；禁用、observe 与 dry-run 保持旧 intake/triage 行为并执行零 GitHub/工单树写入。
  - plan、collect、analyze、writeback 报告输出 proposals、classifications、skipped、model_retries、schema_rejections、model_profile、model_role 等 OKR-7 指标；不包含规则回退字段。
  - 同步更新模板、仓库策略、Autopilot skill、安装说明、架构与参考文档；模板与安装副本、feedback 脚本源与 .github/scripts 安装副本逐字节一致。

## Verification & AC Proof

以下命令均在最终代码状态（78ce4d7aafa550bf2f0733164712a7c3810abe1d）上实际运行：

| 命令 | 结果 | 证据 |
| --- | --- | --- |
| npm run check | PASS | biome check 40 files，0 errors |
| npx vitest run tests/bmad-gh/feedback-pipeline.test.mjs tests/bmad-gh/feedback-pipeline-writeback.test.mjs tests/bmad-gh/feedback-proposal.test.mjs tests/bmad-gh/feedback-intake.test.mjs tests/bmad-gh/skills.test.mjs | PASS | 5 test files / 214 tests passed / 3.17s；其中 Story 7.3 两个新测试文件 19/19 |
| git diff --check | PASS | 无空白或补丁格式错误 |
| uv run _bmad/scripts/resolve_config.py --project-root . --check | PASS | ok=true，errors=[] |
| node .github/scripts/bmad-gh-autopilot.mjs --check | PASS | ok=true，policy_hash=fa8f3496...，mode=auto |
| uv run _bmad/method/scripts/tickets.py --project-root . status | PASS | ready_entries 包含 7.3，无 order/undeclared 冲突 |
| uv run _bmad/method/scripts/tickets.py --project-root . trace | PASS | clean=true，OKR-7 与 E07-REQ-10..12 映射无漂移 |
| node skills/bmad-gh-story-context/scripts/validate-tea-gate.mjs --project-root . --worktree . --plan-file _bmad-output/initiative-bmad-gh/tickets/epic-external-feedback-intake/tickets/story-isolated-model-feedback-analysis-result.md --ticket-ref 7.3 | PASS | status=pass，gate_status=PASS，run_key=story-bmad-gh--e7-s3 |

### AC 逐项证明

- **E07-REQ-10：** feedback-pipeline.test.mjs 覆盖 provider endpoint、无 tools、禁止 GitHub/Deploy/consume 密钥、来源哈希绑定、超时/重试/脱敏、workflow 最小权限与 CLI 全链路；feedback-pipeline-writeback.test.mjs 覆盖只读 collect、新鲜状态重读、accept/close 竞态、失效来源与伪造提案 fail-closed、标签 allowlist 和评论重放 no-op。
- **E07-REQ-11：** feedback-pipeline-writeback.test.mjs 对照人工 prepare 与 Autopilot analyze 的 schema/校验/状态机/渲染结果；人工编辑保护、来源哈希不匹配拒绝和重复运行幂等均有断言。
- **E07-REQ-12：** feedback-pipeline.test.mjs 覆盖 model_profile/role 解析与密钥重叠拒绝、禁用默认值、无规则回退字段、OKR-7 指标；writeback 用例覆盖 observe/dry-run/disabled 零写入与模型失败无部分写入。

### 本次收尾中确认并修复的问题

- 修复 GitHub Actions run 步骤自动注入 ACTIONS_RUNTIME_TOKEN 时，隔离分析环境哨兵会错误判定 isolation_failed 的问题：feedback-analyze 改用 env -i，只向 Node 进程传入 PATH、HOME、TMPDIR 与外部分析专用密钥；同步更新模板、仓库 workflow 与静态契约测试。
- 修复 feedback-proposal.mjs 的格式化问题，并同步 .github/scripts 安装副本。
- 将原 1318 行 feedback-pipeline.test.mjs 拆为 553 行测试文件、416 行 writeback 测试文件及 388 行共享 fixtures，消除 TEA test-review H5（>1000 行）高风险缺口，测试总数与覆盖保持不变。

## TEA Gate

**Status**: PASS

- Test Design: _bmad-output/test-artifacts/test-design/test-design-epic-7.md
- Test Review: _bmad-output/test-artifacts/test-review/test-review-story-bmad-gh--e7-s3.md（sequential；19/19 新测试通过质量门槛；Recommendation: Approve；100/100）
- Trace Matrix: _bmad-output/test-artifacts/trace/traceability-matrix-story-bmad-gh--e7-s3.md（E07-REQ-10/11/12 全部 FULL，P0 100%、P1 100%、overall 100%）
- Trace Summary: _bmad-output/test-artifacts/trace/e2e-trace-summary-story-bmad-gh--e7-s3.json
- Gate Decision: _bmad-output/test-artifacts/trace/gate-decision-story-bmad-gh--e7-s3.json（schema 0.1.0，COLLECTED，PASS）
- Validator: validate-tea-gate.mjs 返回 ok=true、status=pass、gate_status=PASS。当前环境没有 TEA headless CLI，本次按 sequential 工作流在本会话内执行，不启动额外多代理会话。

## Review

本次为快速收尾，按用户明确要求未启动多代理独立 review 子会话，也未重跑耗时全量 autopilot-engine 测试。已完成本地冷读 diff、关键安全边界静态复核与定向测试：

- 复核了策略 profile/role 解析、密钥分离、分析环境哨兵、不可信信封、严格 JSON/allowlist、写回新鲜状态重算、标签 allowlist、人工编辑保护与双路径渲染一致性。
- 未发现需重构的缺陷；仅修复了上述 ACTIONS_RUNTIME_TOKEN 隔离问题、格式问题和测试文件超长问题。
- 评审结论：可进入 PR 人工复核；不把未执行的全量套件或多代理评审记为通过。

## Rulings

- 外部反馈分析输入必须同时满足 envelope.content_sha256 与 source_hash 一致；collect 与 manual prepare 均由共享哈希路径生成并验证。
- feedback-analyze 只接收环境清洗后的外部分析密钥；GitHub Actions runner 的内部 ACTIONS_* 变量不得进入 Node 分析进程。
- 写回阶段只做非语义硬边界校验和落盘，不得重新分类、规则去重、补全归属或调用模型。
- 外部反馈默认 disabled/observe；未配置有效且密钥分离的 profile 时必须 fail-closed。

## Unverified Risks

- 未在真实 GitHub Actions 运行中端到端执行新增三段 job（需要推送分支、配置 EXTERNAL_FEEDBACK_API_KEY 与实际 GitHub API 权限）；workflow 权限、密钥注入与 env -i 调用仅通过静态契约测试和本地 fake GitHub/provider 验证。
- 未使用真实外部模型 provider 验证推理质量、限流与成本；当前以本地 HTTP fake provider 验证 endpoint、无 tools、超时、重试、脱敏与严格 JSON 处理。
- 因用户时间预算要求，本次未重跑超过 2 分钟的全量 npm test / autopilot-engine 套件；此前会话已记录通过，本次只重跑了 5 个相关测试文件共 214 项测试。
- 未启动独立多代理 code review；PR 阶段仍应由维护者按仓库规则复核。

## Delivery Notes

- 分支：story/7.3-隔离只读模型运行-写回交接与双路径契约
- Issue：#51
- 不修改版本号，不创建 tag/release，不合并 PR。
- 最终提交：feat(feedback): 实现隔离只读模型分析与写回交接

{"result":"implemented","status":"built","changed_files":35,"blocked_reason":null,"unverified_risks":["真实 GitHub Actions 端到端未运行","真实模型 provider 调用未运行","全量 npm test / autopilot-engine 本次未重跑","独立多代理 code review 未启动"]}
