# 执行与验收

1. 启动前核对批准范围、任务阶段、测试策略与上下文。涉及文件系统时实施和审查均手读完整 filesystem-safety.md。
2. 在 /tmp 独立 Git 仓库准备场景 PRD，按场景用 heap init 初始化，记录 git status --porcelain 和版本。
3. 记录团队配置、Hook 行为和 Git 基线。执行 heap init --private 后在支持两侧 Hook 的真实宿主检查团队规则、任务选择与会话指针。
4. 检查 heap history status 和团队历史，逐步停用、卸载个人适配并重开会话。逐项对比原配置、实际执行与业务树，缺少可信原版材料时暂停该项。
5. 仅对复现的契约缺陷安排修复和针对性回归。代码交付运行 pnpm build，核对本机链接和 heap --version。共享模块变更先同步模板再跑完整回归，按项目要求完成检查。
6. 独立复核并在 verification.md 记录脱敏证据、失败与限制。未满足的验收条件单列，阻塞时继续其他独立任务。
