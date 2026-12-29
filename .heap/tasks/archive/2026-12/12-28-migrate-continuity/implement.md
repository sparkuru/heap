# 实施与验收

获批后启动。以同一事务的完整往返为交付单位。MA 负责契约、复核与验收，OpenCode 负责代码、测试及返工。每轮记录职责和验收证据。

1. 复现原版与改名前分支的现有行为。在 /tmp 独立 Git 仓库和 HOME 中建立 PRD、原版初始化样本、受管与定制宿主、归档忽略、日志属性和历史引用。保存独立迁移前快照及旧版恢复样本。
2. 先扩展事务与恢复校验，验证新增、替换、改名、中断、旧记录、链接和编辑冲突。通过后接入 Git 可见性、宿主映射、当前引用与摘要。同步 commands-migrate 规范、MIGRATION.md 和必要的现有使用提示。按需读取 platform-integration.md、quality-guidelines.md 相关章节。
3. 在 packages/cli 执行 pnpm exec vitest run test/commands/migrate*.test.ts test/commands/runtime-distribution.test.ts 及受影响的平台、update 和模板测试。根目录 pnpm lint、pnpm typecheck、pnpm build。共享模块变更按仓库要求完成全套检查。
4. MA 在隔离仓库复验迁移、重入和回滚。比较原跟踪路径映射、原忽略文件、git check-attr、索引、HEAD、权限和字节。验证干净及定制宿主、冲突跳过、缺失平台、Private 隔离与摘要。实际启动 Agent 验证入口，不运行用户项目脚本或更改业务状态。
5. 临时项目通过后，先复核获授权的真实项目、旧事务、暂停任务与当前改动。保存独立私有快照，包含本地宿主文件、忽略规则和原恢复记录。只在确认无并发写入、无冲突时回滚。旧事务外的临时例外须逐行核实，仅撤回本轮已知新增项以验证自动修复，保留其他编辑。遇到未知改动或恢复风险停止，不强制覆盖。
6. 在原分支重新迁移并保持迁移后状态。核对启动上下文、真实 Agent 只读发现、活跃任务清单、归档、文档、Git 与可回滚性。业务仓库不暂存、不提交、不更新平台第二次。若实迁失败，保留恢复证据并按冲突安全方式还原。
7. 仅在 Heap 仓库完成验收、提交、归档、Journal 和合回本地 main。核对本机入口、debug/dist/current、heap --version，不推送。
