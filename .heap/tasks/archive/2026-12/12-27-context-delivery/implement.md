# 执行清单

- [x] 对照父任务设计、research/delivery.md 和既有测试核对依赖，确认本任务已进入 in_progress。
- [x] 让新会话和子代理发现适用指令，保留原有任务边界及机器接口。 同步涉及的模板、帮助和规范，检查安装版及仓库本地路径。
- [x] 对比新旧 default、record、packages、phase、--json、--minimal。对 Codex、Claude Code、OpenCode 做事件回放，其他 Shared 宿主检查入口兼容。验证大文件降级、无宿主、无候选和多候选。
- [x] 定向回归执行 `pnpm --filter @sparkuru/heap exec vitest run test/scripts/user-integration test/scripts/shared-hooks test/scripts/context-injection-limits test/scripts/six-platform-runtime`，新增用例按实际文件补充。运行 lint 和 typecheck。涉及共享模块时按父计划验证全套。
- [x] 独立检查 PRD 验收项、实际 diff、失败路径和副作用。未通过时保留原始数据并停止集成，记录证据后修复。

## 验收记录
实现提交 fbd546cf。pc-hooks 第三轮、pc-review-ux。覆盖六个 Shared 宿主与三个 Private 宿主的模板和事件。更新 OMP 断言和已核实的 Copilot 提示基线。未在真实账号验证宿主批准或模型遵循。
