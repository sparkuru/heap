# 实施与验收

- [x] 最终规划批准后激活，按父任务依赖顺序执行。读取关联规范、父计划和当前实现，记录变更前基线。
- [x] 依赖 startup-context。启动时对用户维护的私有 AGENTS 提供按来源标记的有界指令与必要完整读取指引。禁止把业务树任意正文作为高权限 Hook 指令。保留原生层级、冲突提示、子代理范围和无 Hook 回退。事件仅传轻量引导。更新宿主模板与提示预算。
- [x] 在 /tmp 隔离 HOME、Git 项目、trellis init 基线和分发包中验证。临时 Git 项目放置独立随机校验词。自然提问不泄露答案，核对真实 Codex 日志、模型回答及实际读取命令。验证旧知识文件、多来源、超限、禁用、无任务和子代理。区分配置、执行、送达、遵循。
- [x] pnpm --filter @sparkuru/heap exec vitest run test/scripts/user-integration test/scripts/shared-hooks test/scripts/context-injection-limits test/templates/omp
- [x] 复核实际 diff、权限、失败和回滚证据。保留已通过项、记录限制及提交，在父任务验收时统一交付。

## 验收记录

Catrice rs-guidance 完成 204 项定向验证，第二轮用历史原文固定旧版样例，升级和卸载 25 项通过。未放宽归属判断。临时 Shared 项目使用真实 Codex 只读自然问答，未启用项目级配置。日志记录本地 startup 调用，回答正确包含星图用途、北半球副本限制和独立校验词。Private 证据见父任务。
