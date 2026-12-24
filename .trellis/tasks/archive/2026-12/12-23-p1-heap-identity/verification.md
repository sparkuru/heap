# 2026-12-24 · implemented · 6877b26d

- 仅提供 heap，项目根 .heap。两个包使用 @sparkuru 作用域。旧目录、双目录和断链在写入前拒绝。旧恢复事务需用原工具先恢复，历史清单只转换操作路径和显示指令。
- 保留环境变量、配置键、技能 ID、全局频道及恢复路径。关闭联网版本探测与自升级，保留离线提醒和本地更新。仓库自身继续运行原 Trellis 框架。
- catrice 作业及最终轮次：p1-package-identity 2，p1-platform-paths 1，p1-workflow-assets 2，p1-script-roots 3，p1-cli-roots 4，p1-regression-layout 2，p1-identity-review 1。独立审查发现的两处新增问题已补回归并修复。
- MA 在 /tmp/heap-p1-accept.m9sTcb 使用可执行入口安装六平台。子目录、两个会话和无身份隔离符合预期。update --skip-all 保留 PRD、开发者、两个任务和自定义配置的哈希。另一临时项目卸载保留平台文件和 PRD。legacy 与 mixed 对强制初始化、强制更新、卸载均拒绝写入。真实 init 脚本集与模板字节一致。
- pnpm build、lint、typecheck 通过。末次 LC_ALL=C LANGUAGE=C pnpm test 的 core 343 通过、sqlite-readonly 1 跳过，CLI 2007 通过。Linux 验证，未运行所有原生宿主或发布包。日志 /tmp/heap-p1-ma-finaltest.log 可被系统清理。
- 既存风险：uninstall 的 Git 状态检查失败时可能漏报未提交数据，尤其非 Git 项目。未更改原卸载策略。使用前备份。下一项为显式迁移。
