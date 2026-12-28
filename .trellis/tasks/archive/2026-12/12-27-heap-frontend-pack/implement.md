# 集成计划
1. 审阅批准后按 cleanup → loader → example 分别激活子任务。每项完成独立检查、规范同步与提交，父任务负责集成验收。
2. 检查各子任务的测试证据。落实 pnpm lint、pnpm typecheck，共享模块变化执行 pnpm test。已通过且没有后续影响的检查不重复。
3. 根目录 pnpm build 后核对 readlink -f ~/.local/bin/heap、debug/dist/current 和 heap --version。使用独立临时 Git 仓库及隔离宿主验证分发物。
4. 按父 PRD 记录实际结果、跳过项、外部残留和失败恢复。阻塞项不标通过。核对 git status --short 和提交边界，完成子任务及父任务归档，不推送。
