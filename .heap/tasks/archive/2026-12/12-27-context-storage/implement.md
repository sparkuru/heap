# 执行清单

- [x] 对照父任务设计、research/storage.md 和既有测试核对依赖，确认本任务已进入 in_progress。
- [x] 统一来源标识、安全读写、私有历史和旧文件兼容。 同步涉及的模板、帮助和规范，检查安装版及仓库本地路径。
- [x] 构建旧版和新版 fixture，覆盖未跟踪、已有提交、冲突、重试、链接越界、非普通文件及恢复。确认旧迁移不扩大范围。
- [x] 定向回归执行 `pnpm --filter @sparkuru/heap exec vitest run test/scripts/private-history test/scripts/private-convert test/scripts/private-init-plan test/scripts/project-identity`，新增用例按实际文件补充。运行 lint 和 typecheck。涉及共享模块时按父计划验证全套。
- [x] 独立检查 PRD 验收项、实际 diff、失败路径和副作用。未通过时保留原始数据并停止集成，记录证据后修复。

## 验收记录
实现提交 fbd546cf。pc-files、pc-history、pc-lifecycle、pc-review-data。旧 AGENTS 的 status、diff、commit、restore 均通过，转换须逐项确认全部文档，不支持部分导出。验证忽略、稀疏、元数据、链接拒绝及更新卸载保护。Windows 元数据未实测。
