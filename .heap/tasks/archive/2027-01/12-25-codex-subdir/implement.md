# 执行与验收

1. 启动前核对批准范围、任务阶段、测试策略与上下文。涉及文件系统时实施和审查均手读完整 filesystem-safety.md。
2. 在 /tmp 独立 Git 仓库准备场景 PRD，按场景用 heap init 初始化，记录 git status --porcelain 和版本。
3. 分别从根、只读子目录、可写子目录启动真实 Codex，记录 heap probe 与 heap context --mode startup 的状态、退出码、Hook 输出和前后指针。
4. 对照嵌套仓库、空只读 .git、复制和冲突副本。核对未暴露父项目记录，未修改业务树。
5. 仅对复现的契约缺陷安排修复和针对性回归。代码交付运行 pnpm build，核对本机链接和 heap --version。共享模块变更先同步模板再跑完整回归，按项目要求完成检查。
6. 独立复核并在 verification.md 记录脱敏证据、失败与限制。未满足的验收条件单列，阻塞时继续其他独立任务。
