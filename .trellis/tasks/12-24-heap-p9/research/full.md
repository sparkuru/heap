# FULL 现场复核
原会话 01a2a6d4-a348-7e82-a90d-dcaa497781e0，/tmp/heap-p8.ju15zl/project。只读核对 HEAP-FEEDBACK.md、ACCEPTANCE.md、evidence/heap-tasks.log、advanced-logs/channel.log 及两个 status。原报告 90 项中 76 通过、2 失败、4 阻塞、8 未测，不能当作本轮重跑。
- 高。默认 main 尚无提交，显式 .local-repo 与同一工作树则干净。宿主拒绝写元数据与产品选择 Git 视图是两个问题。不能把旧项目备用仓库当作自动恢复方案。
- 高。Python 脚本已随项目分发，但 cli/index.ts 注册的 Todo、Handoff、Continue、Fork、Unattended、Blueprint 依赖安装端。任务可执行但发现困难。PROJECT/start 目前注入相邻 bin，会令接续测试假通过。
- 中。core-only 日志显示无 hooks.json，模板 task.py 在启动成功后无条件承诺自动注入。P8 真实审批仍阻塞。
- 低。Channel message 3 后紧接 undeliverable 4。core/channel/api/send.ts 在严格模式先持久化再按注册表判定，返回原事件。0 表示已记录。改进 stderr，不能把没有失败事件解释为送达或确认。
