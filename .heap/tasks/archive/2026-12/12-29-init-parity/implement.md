# 实施与验收计划

1. 实施前确认用户已批准最新摘要，复核启动绑定、任务模式、工作流、当前工作树和清单。建本地开发分支，按该任务启动，保留其他规划。MA 负责决策、审查、独立验收与交付。使用 catrice 当前 OpenCode 配置派工，代码和测试均交 SA。
2. SA 核对 init.ts、private-init.ts、private-assets.ts、init-context.ts、pack.ts、宿主注册表及现有交互测试，先固定首次、重入、加入、显式参数的决策表。共享选择器只产出决策，延后 Shared 分包下载写入。移除两端 Context 问卷，复用现有发现入口。
3. SA 统一分包选项与 Spec 方案，补齐 Private 计划校验、持久化和回读，核对 packages/cli/src/templates/trellis/scripts 与本仓库 .heap/scripts 运行文件及生成回执的一致性。变动范围与第二步耦合，按顺序集成。不要手工伪造受管哈希。
4. SA 补充行为回归和必要的现行文档，README 只补简短用法。验证无参数 TTY、-y、--core-only、显式宿主与工作流、空规范、离线、模拟 Registry、Pack 拒绝安装、重入、取消、路径冲突与事务失败。重点防止首次提问落入重入、覆盖旧规范、误装全局集成和回执漂移。
5. 在 packages/cli 执行 pnpm exec vitest run test/commands/init*.test.ts test/commands/private-assets.test.ts test/commands/private-init-plan.test.ts test/commands/pack.test.ts test/commands/shared-context-lifecycle.integration.test.ts 以及新增相关用例。根目录 pnpm lint、pnpm typecheck。共享模块变动时完成一次 pnpm test，复用提交检查结果。
6. MA 在 /tmp 隔离 HOME 和 Git 仓库准备 prd.md，真实运行 heap init 与 heap init --private。覆盖空项目、已有原生指令和文档、多包、新克隆加入、重复执行。记录问题数量、顺序、默认值和取消效果。对照 git status --porcelain --ignored、索引、宿主设置、远程请求和私有历史。用 heap context list、heap context show roadmap、heap context add、heap context --mode packages、heap context --mode startup 及任务工作流回读验证结果。按需用真实 Agent 验证知识复用。模拟来源与实际联网结果分开报告。
7. 发现缺陷由原 SA 返工。通过后更新适用规范、记录验证、提交、归档、Journal、合回本地 main。根目录 pnpm build，核对 ~/.local/bin/heap、debug/dist/current 及 heap --version。禁止 push 和远端操作。

宿主集成规范较长，实施和复核时单独读取 .heap/spec/cli/backend/platform-integration.md，避免自动注入截断。
