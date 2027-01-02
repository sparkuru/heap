# CLI 设计交付计划

先核实 0.6.17 基线，再按真实清单审查目标契约。父任务最后核对两项归档、映射差异、授权边界及未验证项，交付设计索引。仅限文档和只读核查。

## 子任务：`cli-command-map`

- **目标**：建立可复核的 0.6.17 全局 CLI 与项目离线运行时命令基线，为三个对象的规范树和迁移提供证据。
- **交付物**：真实命令清单、覆盖账本和逐项「现有 → 规范 → 快捷 → 处置及理由」候选表；记录每个入口的运行时、命令/子命令、参数、选项/默认值、别名、隐藏/旧入口、输出/错误/退出、作用及源码/帮助/调用方证据，标明未核实项。
- **验收**：覆盖全部 0.6.17 入口，包括未分级项、TS 静态/动态注册、Python 子解析器、离线入口和直接脚本/旧入口；按来源核对数量、唯一标识、遗漏和重复。保留并评估现有调用语义，逐项提出保留/合并/改名/移除，不假定所有旧别名保留。核实 `task context add|list|validate` 候选的参数、行为和调用方，复核 `list-context` 差异；比较存储清理、项目清理与 host 注册表、项目和 dist 边界。
- **验证**：记录所查源码、全局/离线入口和版本，交叉核对注册与解析代码、可信只读帮助、测试资料及调用方；列出已验证与未知。设计阶段以文档和只读检查为准，不安排初始化或实际清理。
- **影响范围**：`packages/cli/src/cli/index.ts`、相关注册文件及命令，`.heap/scripts/heap.py`、`.heap/scripts/task.py`、`.heap/scripts/common/task_context.py`、`.heap/scripts/heap_project.py`，以及模板副本、工作流、Skills、Hooks、文档和测试；只产出设计资料。
- **依赖**：父 PRD 的已确认原则和对象职责；分别核实代码、全局 CLI 和离线运行时是否为目标 0.6.17，不能以一方版本替另一方作证。

## 子任务：`cli-design-contract`

- **目标**：依据实际清单制定可复用、可验证的 P0–P2 CLI 设计契约，并解释现有调用的迁移。
- **交付物**：对象及命名规范、静态整树映射、逐键配置和强制规则契约、四级帮助实例、Agent JSON 发现/错误/退出码/非交互契约、清理与注册表边界、下游迁移和回退、验收矩阵及未来独立实施阶段建议。
- **验收**：`user` 管个人身份与偏好，`host` 管机器环境、AI host 集成和项目注册表，`project` 管工作区、任务和会话；五对已确认映射满足整树参数、语义及结果一致，禁止冲突、链、环或随环境换目标。覆盖零配置、会话不可覆盖强制规则、`init --private`、`status`/`probe`、`task list`、Shared/Private、多机多项目多 Agent、全局/离线和版本错配。逐项评估脚本、Skills、Hooks、模板、工作流、文档、测试及旧项目的影响；候选命名不冒充已决定事项。
- **验证**：用来源标识和覆盖账本逐条回查 `cli-command-map` 的**真实命令清单**，包括隐藏项、参数、旧入口和调用方；对每条记录规范入口、快捷关系、处置、理由及验证/未决状态。用场景矩阵和只读检查验证映射、来源 explain、授权、兼容与迁移。
- **影响范围**：命令地图涉及的注册、运行时、配置和项目身份/注册表，以及所有已识别下游调用方；只产出设计契约和实施建议。
- **依赖**：可先研究，但最终一致性审查和定稿必须消费 `cli-command-map` 的实际交付版本；清单变更后回查受影响的契约和验收。

## 建议的设计核验入口

检查当前工作区和版本，审阅入口后使用只读命令；以下搜索只是清单起点，不能证明完整覆盖：

```sh
./.heap/bin/heap --version
./.heap/bin/heap task list-context --help
rg -n '\.command\(|\.alias\(|\.aliases\(|add_parser|add_argument' packages/cli/src/cli packages/cli/src/commands .heap/scripts
rg -n 'add-context|list-context|task context|heap project|heap workflow' .heap/workflow.md .agents/skills packages/cli/src/templates packages/cli/test docs-site
git diff --check
git status --short --untracked-files=all
```

对未跟踪的规划文件另做空白与链接检查；设计阶段不安排实际清理或无关的全套测试。
