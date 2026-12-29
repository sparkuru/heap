# 执行清单

- [x] 对照父任务设计、research/delivery.md 和既有测试核对依赖，确认本任务已进入 in_progress。
- [x] 提供来源可见的查询、维护和诊断入口，初始化可跳过。 同步涉及的模板、帮助和规范，检查安装版及仓库本地路径。
- [x] 真实 PTY 覆盖 40/80 列、NO_COLOR、退出及取消。检查 --yes、管道、旧选项、非法类型、帮助、编辑器失败和路径冲突。
- [x] 定向回归执行 `pnpm --filter @sparkuru/heap exec vitest run test/commands/help.integration test/commands/init.integration test/commands/init-private test/commands/private-init-plan test/scripts/runtime-entry`，新增用例按实际文件补充。运行 lint 和 typecheck。涉及共享模块时按父计划验证全套。
- [x] 独立检查 PRD 验收项、实际 diff、失败路径和副作用。未通过时保留原始数据并停止集成，记录证据后修复。

## 验收记录
实现提交 fbd546cf。pc-commands、pc-init 第二轮、pc-accept 第二轮、pc-review-ux。真实 PTY 12 项通过，覆盖两种模式、40/80 列、NO_COLOR、双选填写、跳过及取消。Shared 本地启动器、重复初始化、旧 JSON、编辑器和无管理项目拒绝通过。
