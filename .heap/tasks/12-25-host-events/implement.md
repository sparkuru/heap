# 执行与验收

1. 启动前核对批准范围、任务阶段、测试策略与上下文。涉及文件系统时实施和审查均手读完整 filesystem-safety.md。
2. 在 /tmp 独立 Git 仓库准备场景 PRD，按场景用 heap init 初始化，记录 git status --porcelain 和版本。
3. 在 Shared 和 External Private 建立基线，实测 Codex 压缩恢复及 Codex、Claude Code 原生子代理，逐项记录版本、权限、事件和首次结果。
4. 用 heap task current --source 与 startup 交叉核对父指针、子代理可见范围及状态变化。未触发、未送达、未遵循与宿主不支持分别记录。
5. 仅对复现的契约缺陷安排修复和针对性回归。代码交付运行 pnpm build，核对本机链接和 heap --version。共享模块变更先同步模板再跑完整回归，按项目要求完成检查。
6. 独立复核并在 verification.md 记录脱敏证据、失败与限制。未满足的验收条件单列，阻塞时继续其他独立任务。
