# [P0–P5] Heap 路线图

依据 [README](../../../readme.md) 的 project fixtures 和 todo，2026-12-23 整理。2026-12-24 更新，各项实施状态见文末进度，编号用于讨论，不表示优先级。先看[统一决策清单](decisions.md)。

已交付基线包括 OpenCode 兼容、六平台精简（Codex、Claude Code、GitHub Copilot、OpenCode、DeepSeek Harness、Oh My Pi）及 Codex 模型覆盖保留。12 月 4 日已归档的上游批次不重新打开。

## P0 基础可靠性

- 01 [上游修复与提交筛选](../12-23-p0-heap-upstream/prd.md) — 解决 URL 重复打开问题，筛选对 Heap 有价值的上游变更。
- 15 [六平台维护与安全卸载](../archive/2026-12/12-23-p0-heap-platforms/prd.md) — 保留六平台和项目自定义集成，收尾模板一致性、过期引用与卸载。
- 16 [隔离会话和活动任务](../archive/2026-12/12-23-p0-heap-sessions/prd.md) — 验证六平台真实会话标识，防止并行会话串用任务。

## P1 产品独立化

- 02 [统一 heap 命令和 .heap 目录](../archive/2026-12/12-23-p1-heap-identity/prd.md) — 新安装仅提供 heap 命令，所有项目运行数据以 .heap/ 为根。
- 03 [迁移现有 Trellis 项目](../archive/2026-12/12-23-p1-heap-migration/prd.md) — 在新布局稳定后提供迁移指南和迁移工具。

## P2 初始化体验

- 04 [让 heap init 适应项目阶段](../archive/2026-12/12-23-p2-heap-init/prd.md) — 融合 Trellis Plus 的项目检查、PRD 导入、规则和主线建立，减少 00-bootstrap-guidelines 的人工处理。
- 05 [前端项目初始化](../archive/2026-12/12-23-p2-heap-frontend/prd.md) — 让前端项目选择设计参考、交互规范及浏览器验证能力。

## P3 日常工作体验

- 06 [随手记录和处理项目想法](../archive/2026-12/12-23-p3-heap-todo/prd.md) — 通过 heap todo add、heap todo 和 heap todo done <id> 记录、查看和处理想法。
- 09 [文件式跨 Agent 交接](../archive/2026-12/12-23-p3-heap-handoff/prd.md) — 当前 Agent 无法继续时，允许另一个 Agent 根据交接记录接手。
- 10 [允许关闭测试流程](../archive/2026-12/12-23-p3-heap-testing/prd.md) — 让不需要测试阶段的工作显式跳过相应步骤。

## P4 差异化能力

- 12 [维护 fork 差异并辅助同步](../archive/2026-12/12-23-p4-heap-fork/prd.md) — 自动维护本地变更记录，在请求同步上游时支持保留、适配、丢弃和跟踪剩余工作。
- 14 [学习、讨论与创作工作流](../archive/2026-12/12-23-p4-heap-modes/prd.md) — 为三类工作分别定义过程和完成条件。

## P5 自动化与经验复用

- 11 [无人值守执行](../archive/2026-12/12-23-p5-heap-unattended/prd.md) — 允许 Agent 在预先确定的范围内连续推进工作。
- 13 [从完成的项目提炼可分发蓝图](../archive/2026-12/12-23-p5-heap-blueprint/prd.md) — 把已验证流程打包给其他项目，用于里程碑、开发计划和进度追踪。

## 已归档

- 07 已合并至 [04 的私有初始化模式](../archive/2026-12/12-23-p2-heap-init/prd.md)。
- 08 MCP 已否决。
- 17 已取消压缩后对话恢复的新增需求，保留现有 mem。
- 18 已完成 [README 架构目录树](../../../readme.md#architecture)。

## 旧任务去向

归档状态 completed 表示旧记录已关闭，未验收内容以新 PRD 为准。原始设计与历史结论仍可查阅。

- [06-17-architecture-diagram](../archive/2026-12/06-17-architecture-diagram/prd.md) → [heap-architecture](../archive/2026-12/12-23-heap-architecture/prd.md)
- [07-23-codex-inline-default-agent-model](../archive/2026-12/07-23-codex-inline-default-agent-model/prd.md) → [heap-platforms](../archive/2026-12/12-23-p0-heap-platforms/prd.md)
- [08-05-opencode-shell-env](../archive/2026-12/08-05-opencode-shell-env/prd.md) → [heap-sessions](../archive/2026-12/12-23-p0-heap-sessions/prd.md)
- [08-05-purge-fake-env-names](../archive/2026-12/08-05-purge-fake-env-names/prd.md) → [heap-sessions](../archive/2026-12/12-23-p0-heap-sessions/prd.md)
- [08-05-session-identity-hardening](../archive/2026-12/08-05-session-identity-hardening/prd.md) → [heap-sessions](../archive/2026-12/12-23-p0-heap-sessions/prd.md)
- [08-05-session-identity-propagation](../archive/2026-12/08-05-session-identity-propagation/prd.md) → [heap-sessions](../archive/2026-12/12-23-p0-heap-sessions/prd.md)
- [08-06-converge-platform-templates](../archive/2026-12/08-06-converge-platform-templates/prd.md) → [heap-platforms](../archive/2026-12/12-23-p0-heap-platforms/prd.md)
- [08-06-mem-full-recall](../archive/2026-12/08-06-mem-full-recall/prd.md) → [heap-recall](../archive/2026-12/12-23-heap-recall/prd.md)
- [08-06-purge-stale-references](../archive/2026-12/08-06-purge-stale-references/prd.md) → [heap-platforms](../archive/2026-12/12-23-p0-heap-platforms/prd.md)
- [09-09-codex-session-fallback-isolation](../archive/2026-12/09-09-codex-session-fallback-isolation/prd.md) → [heap-sessions](../archive/2026-12/12-23-p0-heap-sessions/prd.md)
- [12-07-project-todo-inbox](../archive/2026-12/12-07-project-todo-inbox/prd.md) → [heap-todo](../archive/2026-12/12-23-p3-heap-todo/prd.md)
- [12-07-six-core-platforms](../archive/2026-12/12-07-six-core-platforms/prd.md) → [heap-platforms](../archive/2026-12/12-23-p0-heap-platforms/prd.md)

## 实施进度

2026-12-24 · [架构评估](research/architecture.md) 已完成。07 merged → 04，08 rejected，17 cancelled，18 implemented。01 开始核查本地基线。
01 等待复现及候选范围，见 [交接](../12-23-p0-heap-upstream/HANDOFF.md)。继续 15。
15 implemented · 4be0599b · [162 项回归和 CLI 验收](../archive/2026-12/12-23-p0-heap-platforms/verification.md)。下一项 16。
16 implemented · a4a3a052 · [隔离验收和宿主覆盖限制](../archive/2026-12/12-23-p0-heap-sessions/verification.md)。返回 01 核实候选。
01 部分完成 · 28d16e4c · 四项候选已筛选，URL pending reproduction。15 和 16 保持已归档。继续 02，不关闭 01。
02 implemented · 6877b26d · [安装、隔离、回归和兼容限制](../archive/2026-12/12-23-p1-heap-identity/verification.md)。继续 03。
03 implemented · bda3e818 · [真实项目迁移、回滚与平台限制](../archive/2026-12/12-23-p1-heap-migration/verification.md)。P1 两项完成，项目独立使用 heap，本仓库保留原调度框架。P0 URL 仍待复现。继续 04。
04 implemented · 9f65bcba · [按需引导、私有模式及兼容限制](../archive/2026-12/12-23-p2-heap-init/verification.md)。继续 05。
05 implemented · 704366ec · [前端增强验收](../archive/2026-12/12-23-p2-heap-frontend/verification.md)。P2 两项完成，私有保护和项目数据边界供 P3 复用。P0 URL 仍待复现。继续 06。
06 implemented · ba17d806 · [收件箱并发与卸载验收](../archive/2026-12/12-23-p3-heap-todo/verification.md)。继续 09。
09 implemented · 4760ef6f · [双会话交接与授权边界](../archive/2026-12/12-23-p3-heap-handoff/verification.md)。继续 10。
10 implemented · fc897cfc · [六平台策略及证据验收](../archive/2026-12/12-23-p3-heap-testing/verification.md)。P3 三项完成。P4 复用任务结果与交接上下文，P0 URL 仍待复现。继续 12。
12 implemented · a55371e3 · [双分支和跨轮决策复核](../archive/2026-12/12-23-p4-heap-fork/verification.md)。继续 14。
14 implemented · 85ca8c2b · [模式及锁定验收](../archive/2026-12/12-23-p4-heap-modes/verification.md)。P4 两项完成，P5 复用已确认工作模式与交接记录。继续 11。
11 implemented · 48235faa · [批次、阻塞与在途恢复](../archive/2026-12/12-23-p5-heap-unattended/verification.md)。继续 13。
13 implemented · 85da28f1 · [独立导入、验收和更新保护](../archive/2026-12/12-23-p5-heap-blueprint/verification.md)。P5 两项完成。P1–P5 已交付，批次需要活跃 Agent，蓝图须人工审阅。14 个实施任务中 13 个已归档。返回 01 等待 URL 复现，父任务保持进行中。
