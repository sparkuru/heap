## 子任务：`cli-command-map`
- **验收**：覆盖全部 0.6.17 入口，包括未分级项、TS 静态/动态注册、Python 子解析器、离线入口和直接脚本/旧入口；按来源核对数量、唯一标识、遗漏和重复。保留并评估现有调用语义，逐项提出保留/合并/改名/移除，不假定所有旧别名保留。核实 `task context add|list|validate` 候选的参数、行为和调用方，复核 `list-context` 差异；比较存储清理、项目清理与 host 注册表、项目和 dist 边界。
- **验证**：记录所查源码、全局/离线入口和版本，交叉核对注册与解析代码、可信只读帮助、测试资料及调用方；列出已验证与未知。设计阶段以文档和只读检查为准，不安排初始化或实际清理。
- **影响范围**：`packages/cli/src/cli/index.ts`、相关注册文件及命令，`.heap/scripts/heap.py`、`.heap/scripts/task.py`、`.heap/scripts/common/task_context.py`、`.heap/scripts/heap_project.py`，以及模板副本、工作流、Skills、Hooks、文档和测试；只产出设计资料。
- **依赖**：父 PRD 的已确认原则和对象职责；分别核实代码、全局 CLI 和离线运行时是否为目标 0.6.17，不能以一方版本替另一方作证。
