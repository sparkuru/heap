# 执行清单

- [x] 对照父任务设计、research/storage.md 和既有测试核对依赖，确认本任务已进入 in_progress。
- [x] 覆盖 16 类上下文，共用已有 Spec、任务、规划和日志。 同步涉及的模板、帮助和规范，检查安装版及仓库本地路径。
- [x] 以表驱动覆盖所有类型、缺失、重名、稀疏未检出、超大、只读与重复发现。检查无扫描副作用、无默认批量生成。
- [x] 定向回归执行 `pnpm --filter @sparkuru/heap exec vitest run test/commands/init-project-stages test/scripts/task-list-tree test/commands/update-internals-agents`，新增用例按实际文件补充。运行 lint 和 typecheck。涉及共享模块时按父计划验证全套。
- [x] 独立检查 PRD 验收项、实际 diff、失败路径和副作用。未通过时保留原始数据并停止集成，记录证据后修复。

## 验收记录
实现提交 fbd546cf。pc-catalog、pc-review-data。16 类物理文档和 SPEC、PLAN、TASKS 派生视图已覆盖。验证原生 docs、根文件、派生来源和任务列表随任务变化。
