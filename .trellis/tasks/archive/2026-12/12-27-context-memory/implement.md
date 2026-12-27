# 执行清单

- [x] 对照父任务设计、research/storage.md 和既有测试核对依赖，确认本任务已进入 in_progress。
- [x] 提供可追溯的人工确认沉淀流程，避免静默写入及重复。 同步涉及的模板、帮助和规范，检查安装版及仓库本地路径。
- [x] 用两种模式验收归档、取消、并发编辑、重复、目标只读、来源失效及重试。检查归档提交范围和记忆变更分离。
- [x] 定向回归执行 `pnpm --filter @sparkuru/heap exec vitest run test/scripts/task-archive test/scripts/add-session test/scripts/private-history`，新增用例按实际文件补充。运行 lint 和 typecheck。涉及共享模块时按父计划验证全套。
- [x] 独立检查 PRD 验收项、实际 diff、失败路径和副作用。未通过时保留原始数据并停止集成，记录证据后修复。

## 验收记录
实现提交 fbd546cf。pc-memory、pc-review-ux。真实隔离归档后验证拒绝、确认、重复写入，只有一份可追溯决策。记忆写入与归档提交分离，需显式提交。
