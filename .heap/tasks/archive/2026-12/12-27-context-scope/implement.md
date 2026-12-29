# 执行清单

- [x] 对照父任务设计、research/storage.md 和既有测试核对依赖，确认本任务已进入 in_progress。
- [x] 分离 PROJECT、WORKSPACE 和 AGENTS，支持无任务定位和副本隔离。 同步涉及的模板、帮助和规范，检查安装版及仓库本地路径。
- [x] 建两个关联的 Private checkout 及两个 Shared worktree，验证副本切换、路径变更、缺文档、原生与补充规则冲突、长摘要和控制字符。
- [x] 定向回归执行 `pnpm --filter @sparkuru/heap exec vitest run test/scripts/project-identity test/scripts/runtime-private test/commands/init-project-stages`，新增用例按实际文件补充。运行 lint 和 typecheck。涉及共享模块时按父计划验证全套。
- [x] 独立检查 PRD 验收项、实际 diff、失败路径和副作用。未通过时保留原始数据并停止集成，记录证据后修复。

## 验收记录
实现提交 fbd546cf。pc-scope、pc-review-data。在同一私有项目的两个独立 checkout 验证 PROJECT 共享而 WORKSPACE 不串用，无任务可见。2 KiB 摘要、旧指令共存及控制字符测试通过。
