# P4.1c 按需发现扩展 Context · 执行计划

1. 实施前核对任务绑定、依赖、最新方案审批、项目规则和测试策略。遵循父任务 12-29-content-extensions 的来源、版本和授权契约。仅在对应类型已实现时接纳该类型。
2. 先核对 context_files、context_catalog、context_cli 及 private_history_git 的职责边界，再实现启用、只读查询与故障隔离。同步 Python 模板及自用受管文件，核验现有上下文与启动输出。
3. 由 MA 通过 catrice 按当前配置派发 OpenCode 编码与测试。新增行为回归，按改动选择已有用例。候选命令为 `cd packages/cli && pnpm exec vitest run test/scripts/context-*.test.ts test/scripts/startup-context.integration.test.ts test/scripts/private-history.integration.test.ts`。
4. MA 在隔离 HOME 的临时 Git 仓库中准备 prd.md，按本任务验收条件运行真实 CLI，覆盖首次与已有项目、Shared 与 Private、取消和失败。核对 git status --porcelain --ignored、索引、知识目录和已绑定任务。涉及角色行为时按需实测宿主。
5. 改动涉及代码时执行 pnpm lint、pnpm typecheck，依仓库规则对共享变更复用提交钩子的 pnpm test。交付在根目录执行 pnpm build 并核对本地入口、构建目标和版本。发现异常时停止发布，保留旧快照与项目资料，回退本阶段变更。仅按授权提交、归档、记录 Journal 和合回本地 main。
