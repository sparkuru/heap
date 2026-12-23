# Heap 路线图

依据 [README](../../../readme.md) 的 project fixtures 和 todo，2026-12-23 整理。所有子任务都在规划中，编号用于讨论，不表示优先级。先看[统一决策清单](decisions.md)。

已交付基线包括 OpenCode 兼容、六平台精简（Codex、Claude Code、GitHub Copilot、OpenCode、DeepSeek Harness、Oh My Pi）及 Codex 模型覆盖保留。12 月 4 日已归档的上游批次不重新打开。

## 建议顺序

先用 init 的三类项目验证保护边界，再统一命令和路径，随后交付迁移工具。URL 问题可独立排查。隐私边界先于共享、交接和导出。先定义工作流完成条件，再接入无人值守和蓝图。fork 模式可复用上游筛选记录。

## README 需求

- 01 [上游修复与提交筛选](../12-23-heap-upstream/prd.md) — 解决 URL 重复打开问题，筛选对 Heap 有价值的上游变更。
- 02 [统一 heap 命令和 .heap 目录](../12-23-heap-identity/prd.md) — 新安装仅提供 heap 命令，所有项目运行数据以 .heap/ 为根。
- 03 [迁移现有 Trellis 项目](../12-23-heap-migration/prd.md) — 在新布局稳定后提供迁移指南和迁移工具。
- 04 [让 heap init 适应项目阶段](../12-23-heap-init/prd.md) — 融合 Trellis Plus 的项目检查、PRD 导入、规则和主线建立，减少 00-bootstrap-guidelines 的人工处理。
- 05 [前端项目初始化](../12-23-heap-frontend/prd.md) — 让前端项目选择设计参考、交互规范及浏览器验证能力。
- 06 [随手记录和处理项目想法](../12-23-heap-todo/prd.md) — 通过 heap todo add、heap todo 和 heap todo done <id> 记录、查看和处理想法。
- 07 [本地追踪与项目历史隐私](../12-23-heap-privacy/prd.md) — 允许持续记录工作，同时控制哪些历史进入共享仓库。
- 08 [明确 Heap 的 MCP 能力](../12-23-heap-mcp/prd.md) — 确定 Heap 与 MCP 的交互对象及首个可验证场景。
- 09 [跨 Agent 交接与续作](../12-23-heap-iac/prd.md) — 当前 Agent 无法继续时，允许另一个 Agent 根据交接记录接手。
- 10 [允许关闭测试流程](../12-23-heap-testing/prd.md) — 让不需要测试阶段的工作显式跳过相应步骤。
- 11 [无人值守执行](../12-23-heap-unattended/prd.md) — 允许 Agent 在预先确定的范围内连续推进工作。
- 12 [维护 fork 差异并辅助同步](../12-23-heap-fork/prd.md) — 自动维护本地变更记录，在请求同步上游时支持保留、适配、丢弃和跟踪剩余工作。
- 13 [从完成的项目提炼可分发蓝图](../12-23-heap-blueprint/prd.md) — 把已验证流程打包给其他项目，用于里程碑、开发计划和进度追踪。
- 14 [学习、讨论与创作工作流](../12-23-heap-modes/prd.md) — 为三类工作分别定义过程和完成条件。

## 旧任务候选，待决定是否继续

- 15 [六平台维护与安全卸载](../12-23-heap-platforms/prd.md) — 候选维护工作。保留六平台和项目自定义集成，收尾模板一致性、过期引用与卸载。
- 16 [隔离会话和活动任务](../12-23-heap-sessions/prd.md) — 候选维护工作。验证六平台真实会话标识，防止并行会话串用任务。
- 17 [压缩后恢复可用会话记录](../12-23-heap-recall/prd.md) — 候选维护工作。恢复保留平台可读取的历史，明确缺失片段。
- 18 [更新并发布架构图](../12-23-heap-architecture/prd.md) — 候选文档工作。决定是否将本地 Mermaid 草稿转成可维护的 Heap 文档。

## 旧任务去向

归档状态 completed 表示旧记录已关闭，未验收内容以新 PRD 为准。原始设计与历史结论仍可查阅。

- [06-17-architecture-diagram](../archive/2026-12/06-17-architecture-diagram/prd.md) → [heap-architecture](../12-23-heap-architecture/prd.md)
- [07-23-codex-inline-default-agent-model](../archive/2026-12/07-23-codex-inline-default-agent-model/prd.md) → [heap-platforms](../12-23-heap-platforms/prd.md)
- [08-05-opencode-shell-env](../archive/2026-12/08-05-opencode-shell-env/prd.md) → [heap-sessions](../12-23-heap-sessions/prd.md)
- [08-05-purge-fake-env-names](../archive/2026-12/08-05-purge-fake-env-names/prd.md) → [heap-sessions](../12-23-heap-sessions/prd.md)
- [08-05-session-identity-hardening](../archive/2026-12/08-05-session-identity-hardening/prd.md) → [heap-sessions](../12-23-heap-sessions/prd.md)
- [08-05-session-identity-propagation](../archive/2026-12/08-05-session-identity-propagation/prd.md) → [heap-sessions](../12-23-heap-sessions/prd.md)
- [08-06-converge-platform-templates](../archive/2026-12/08-06-converge-platform-templates/prd.md) → [heap-platforms](../12-23-heap-platforms/prd.md)
- [08-06-mem-full-recall](../archive/2026-12/08-06-mem-full-recall/prd.md) → [heap-recall](../12-23-heap-recall/prd.md)
- [08-06-purge-stale-references](../archive/2026-12/08-06-purge-stale-references/prd.md) → [heap-platforms](../12-23-heap-platforms/prd.md)
- [09-09-codex-session-fallback-isolation](../archive/2026-12/09-09-codex-session-fallback-isolation/prd.md) → [heap-sessions](../12-23-heap-sessions/prd.md)
- [12-07-project-todo-inbox](../archive/2026-12/12-07-project-todo-inbox/prd.md) → [heap-todo](../12-23-heap-todo/prd.md)
- [12-07-six-core-platforms](../archive/2026-12/12-07-six-core-platforms/prd.md) → [heap-platforms](../12-23-heap-platforms/prd.md)
