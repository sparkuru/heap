# 实施与验收

- [x] 最终规划批准后激活，按父任务依赖顺序执行。读取关联规范、父计划和当前实现，记录变更前基线。
- [x] 新增 heap context --mode startup，共用摘要，包含来源、当前副本、明确绑定及阶段、必要规则入口。明确缺失和截断，按 UTF-8 计量。普通问答只走轻量路径。涉及实施、恢复或状态变化时按既有规则读取 workflow、任务和阶段信息。兼容 Shared 本地启动器及 Private。
- [x] 在 /tmp 隔离 HOME、Git 项目、trellis init 基线和分发包中验证。空项目、无任务、已绑定、恢复、压缩与子代理不误选任务。默认、record、packages、phase、JSON 和 Hook minimal 兼容。对比启动输出字节及实际命令。
- [x] pnpm --filter @sparkuru/heap exec vitest run test/scripts/runtime-entry test/scripts/task-workflow test/scripts/task-switch test/scripts/context-summary
- [x] 复核实际 diff、权限、失败和回滚证据。保留已通过项、记录限制及提交，在父任务验收时统一交付。

## 验收记录

Catrice rs-startup 完成 69 项定向验证。Private 样例启动文本 1613 字节，完整工作流 57330 字节。两种模式下 startup JSON 与默认 JSON 一致。实测 Shared 全局 workflow 为模板选择器，本地入口才打印默认工作流。第二轮更正提示并通过 4 项启动测试。实施与恢复仍按 phase 核对选定工作流。
