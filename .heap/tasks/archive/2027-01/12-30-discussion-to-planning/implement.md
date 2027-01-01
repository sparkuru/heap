# 实施与验收顺序

1. 获批后启动任务。按 workflow-state-contract 核对默认及可选工作流、共享技能和独立宿主入口，区分模板源与生成副本。
2. 更新分流和需求探索提示，沿用既有同步机制。核对简短提示不会跳过意图判断或扩大创建与实施权限。
3. 用 pnpm --filter @sparkuru/heap exec vitest run test/commands/workflow-continuity.test.ts test/templates/codex-start.integration.test.ts 检查入口与授权契约。按实际改动执行 lint、类型和构建检查。
4. 在 /tmp 创建隔离样例和场景 PRD，使用本次构建的 heap init。核对生成的工作流与技能。按 PRD 七组场景回放对话，对照回复、任务目录、绑定及阶段变化。对比赞同建议和同意规划两种“好”。只记录时确认内容已保存且没有开始实施。
5. 保存观察结果，标明未实测的宿主和环境限制。误建任务、越权启动或生成内容冲突均须先修正再交付。仅在有相应授权时提交及归档。
