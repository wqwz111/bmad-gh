# 文档索引

本目录集中存放 `bmad-gh` 的架构、开发、测试、评审、参考配置与工单树指南。根目录的 [README](../README.md) 提供快速开始、调用和工作流程入口。

## 仓库入口

- [README](../README.md)：项目定位、快速开始、调用方式、工作流程与文档导航。
- [AGENTS.md](../AGENTS.md)：编码代理进入本仓库时的执行约束、验证命令与修改边界。
- [CONTRIBUTING.md](../CONTRIBUTING.md)：本地开发、分支与提交、BMAD 工单交付、版本发布和中文产物要求。

## 核心概念

- [快速开始与安装](guides/getting-started.md)：前置条件、Codex CLI/OpenCode v2/BMAD v7 模块安装、可选 Autopilot 安装、首个验证命令与故障排查。
- [仓库架构](architecture.md)：单一事实源 `skills/`、宿主适配层、BMAD 配置、测试架构与 GitHub Actions 分工。
- [术语表](glossary.md)：BMAD v7 工单、GitHub Issues store、TEA 固定测试门禁、worktree、Story 系列 skill 与 Autopilot 术语。
- [BMAD 场景使用指南](guides/bmad-scenarios.md)：按场景名称组织的入口，指向可随 `bmad-gh` 分发的共享场景规范与 Autopilot 自主执行参考，并概述 review 默认、跟踪与配置分层。
- [本地工单树与 GitHub Issues](guides/ticket-tree.md)：说明 `_bmad-output/initiative-*` 作为本地工作副本与事实源、GitHub Issues 作为镜像的关系，以及 GitHub 布局、标签、状态生命周期、阶段职责、并行 worktree 与完成后归档到 `_bmad-output/.archive/` 的最佳实践。

## 参考

- [BMAD Autopilot 参考](reference/autopilot.md)：一仓一策、固定 TEA 门禁、DeepSeek 峰谷时段、运行模式、自主执行与人工闸门、命令权限、安全边界、排障与本地验证。
- [配置参考](reference/configuration.md)：工作树目录、Sofia GitHub Issues store、旧 issue map 接管与 Story Sync 脚本参数。

## 开发与验证

- [开发指南](development/development.md)：环境前提、脚本、项目结构、扩展新宿主与发布前版本一致性。
- [测试与验证指南](development/testing.md)：自动化测试、BMAD v7 validators、宿主 smoke、Story Sync 与 Autopilot 本地验证。
- [评审指南](development/review.md)：评审顺序、核心标准、Autopilot 安全边界与 `review=medium` 要求。
