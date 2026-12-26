# 执行
1. Catrice installer-cli 负责 packages/cli/src/installer 与对应测试，installer-pack 负责 debug/pack.mjs、启动及完整性检查、打包测试。无交叉写入。主控维护指南和 spec。
2. 临时 HOME 和隔离仓库验证真实解压包，包括自定义路径、探测无写入、交互和 JSON、宿主选择、重装、冲突、卸载、数据保护。验收失败回原作业。
3. lint、typecheck、根 pnpm build、相关回归、current 与版本核验，独立审查，提交前确认。

## 验收
- e4141045。Catrice installer-cli 实现与返工、installer-pack 打包、installer-review 只读审查，实际均为 Codex gpt-6.3-astra medium。修复分发包内目标、不同 prefix 的宿主抢占、未选择宿主改写、Shell 补偿和构建身份展示。
- 安装器 11 项及打包回归通过，pnpm lint、typecheck、build 和 diff 检查通过。主控 /tmp/heap-installer.F7cTASvQ 隔离 HOME，实际分发包校验、探测无写入、带空格路径、模拟宿主自动选择、默认交互、版本切换、回滚、管理集成、卸载、用户文件和私人数据保留均已验证。
- 仅 Linux。Codex 沙箱映射可能导致属主检查拒绝，在真实用户权限下隔离验证通过。未代批或验证真实宿主事件。进程强制终止后仍可能需要人工恢复。未修改本机用户级集成。
