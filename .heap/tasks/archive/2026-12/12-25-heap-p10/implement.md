# 顺序与所有权
1. p10-audit 只读审查。A/D 独占 migrate.ts 与分发检查及专项测试。B 独占 migrate-plan.ts 和平台测试。C 独立扫描器，由 A/D 集成。
2. MA 审查、针对性测试和构建。核心稳定后 E 工作流和 F PROJECT 样本。保留基线未跟踪内容。
3. G 纯 Git 与完整副本验证、隔离 Clone、独立会话。记录初始状态、期望、命令、退出码、干预、风险与证据，按 PASS/FAIL/BLOCKED/NOT TESTED/NOT APPLICABLE 分类。逐轮 review 后按范围提交。
