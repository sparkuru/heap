## 子任务：`cli-command-map`
- **交付物**：真实命令清单、覆盖账本和逐项「现有 → 规范 → 快捷 → 处置及理由」候选表；记录每个入口的运行时、命令/子命令、参数、选项/默认值、别名、隐藏/旧入口、输出/错误/退出、作用及源码/帮助/调用方证据，标明未核实项。
- **影响范围**：`packages/cli/src/cli/index.ts`、相关注册文件及命令，`.heap/scripts/heap.py`、`.heap/scripts/task.py`、`.heap/scripts/common/task_context.py`、`.heap/scripts/heap_project.py`，以及模板副本、工作流、Skills、Hooks、文档和测试；只产出设计资料。
- **依赖**：父 PRD 的已确认原则和对象职责；分别核实代码、全局 CLI 和离线运行时是否为目标 0.6.17，不能以一方版本替另一方作证。
采用父设计 user/host/project 三对象，注册表归 host，静态子树映射不得动态改向。仅 P0–P2 文档。
