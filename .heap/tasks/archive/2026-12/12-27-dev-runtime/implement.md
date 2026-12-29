# 实施与验收

- [x] 最终规划批准后激活，按父任务依赖顺序执行。读取关联规范、父计划和当前实现，记录变更前基线。
- [x] 用经过验证的开发 current 路径生成持久命令，运行时固定单次事件的同一版本。分离持久入口与内部调用，核对实际用户入口、构建归属及旧收据。迁移只处理已启用、原样且属于本仓库的绑定，包括 Codex、Claude、OpenCode 及相关 Shell 路径。显式执行一次迁移，备份和复核并保留其他用户项。构建脚本不改个人配置。
- [x] 在 /tmp 隔离 HOME、Git 项目、trellis init 基线和分发包中验证。A→B 后 CLI 和 Hook 同步，命令文本稳定。失败构建保留 A。旧收据可升级，外部、被编辑或已接管的配置不动。
- [x] pnpm --filter @sparkuru/heap exec vitest run test/scripts/user-integration test/scripts/user-shell test/commands/environment
- [x] 复核实际 diff、权限、失败和回滚证据。保留已通过项、记录限制及提交，在父任务验收时统一交付。

## 验收记录

Catrice rs-dev 第二轮通过 4 项 Python 与 37 项 Vitest 定向验证。rs-review 发现分发时 argv 已被改写，改用主脚本原始入口校验，真实分发入口拒绝指向独立包的伪造 current。打包测试验证失败保留旧链接，成功切换并离线执行。个人迁移结果见父任务。
