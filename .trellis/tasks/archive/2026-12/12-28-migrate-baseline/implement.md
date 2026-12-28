# 执行顺序

实施和复核时按变更范围读取 .trellis/spec/cli/backend/quality-guidelines.md 相关章节。
1. 获批后启动任务，保留工作区已有五处路径相关改动，纳入本次交付。由 OpenCode 在 packages/cli 内复现，核对原版发布物及改名前布局，固定最小基线和独立样本。
2. 修改迁移规划及恢复校验，覆盖六模块新增、相同名称冲突、回执丢失文件、非法恢复及回滚。同步 commands-migrate 规范。
3. 在 packages/cli 执行 pnpm exec vitest run test/commands/migrate*.test.ts。根目录执行 pnpm lint、pnpm typecheck、pnpm build。共享模块变更按仓库要求跑全套。
4. MA 在 /tmp 隔离 HOME 和 Git 仓库，准备验收 PRD，用原版 trellis init 初始化并保存文件、权限、索引及 HEAD 快照。运行 heap migrate、项目 CLI、重复迁移及 heap migrate --rollback，比较快照。另用等价历史记录验证恢复，无需访问真实项目。
5. 检查本机入口、debug/dist/current、heap --version。发现异常交原 SA 返工。验收后仅提交本任务，归档、记录 journal、合回本地 main。恢复失败时保留备份并停止写入。
