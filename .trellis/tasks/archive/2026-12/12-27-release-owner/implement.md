# 实施与验收

- [x] 最终规划批准后激活，按父任务依赖顺序执行。读取关联规范、父计划和当前实现，记录变更前基线。
- [x] 依赖 dev-runtime 的来源校验。保留默认冲突保护，增加专用显式接管入口，显示当前来源、选项、目标与备份。校验收据、链接链和配置指纹，锁内再次验证。未处理的开发绑定须明示并阻止混用。正式入口仅由 prefix/current 与安装器收据决定，支持自定义路径。发布物不携带本机路径；禁止靠 PATH 猜归属。同步 debug/installer 指南及安装规范。
- [x] 在 /tmp 隔离 HOME、Git 项目、trellis init 基线和分发包中验证。普通新装不需要开发仓库。开发 A→正式 B→开发 C 后用户命令和所选绑定仍用 B。升级回滚跟随正式包。模拟中断恢复原状，拒绝未确认、异主、篡改和普通文件，保留另目录并装。
- [x] pnpm --filter @sparkuru/heap exec vitest run test/installer/installer test/commands/environment test/scripts/user-integration
- [x] 复核实际 diff、权限、失败和回滚证据。保留已通过项、记录限制及提交，在父任务验收时统一交付。

## 验收记录

Catrice rs-install 实现显式接管及锁内复核。rs-review 提出写后失败恢复和双 Shell 选择问题，第二轮 32 项定向验证通过。写后故障注入使用异常退出，未模拟真实的超时或整机掉电。遇到并发外部变化应保留现场并提示恢复。rs-verify 复查要求进一步验证禁用 Shell 和重排 JSON。

第三轮复现 4 个故障用例并修复。回滚检查区分 Shell 提示禁用与签名归属。更新只改已验证的命令 token，保留原有注释、排版和外部内容。10 项定向复测通过。真实离线包接管证据见父任务。
