# 交互式收尾的授权范围

授权由 Agent 根据本轮用户指令和项目规则判断。显式要求提交并归档同一任务即可包含该次常规日志。按语义判断，避免匹配固定措辞。明确排除某一步时优先遵守。单项授权只覆盖该项，归档或记录本身不授予 Git 权限。

同步 common/commands/finish-work.md、Copilot 的 finish-work 与 record-session 提示，以及 trellis/workflow.md 的分支示例。将分支检查例外与 Git 权限分开，保留原有分支校验门槛。核对渲染产物、分阶段上下文和已有项目更新路径，保护用户自行修改的指令。

业务提交仍在原工作阶段完成。归档和日志分别沿用 task_store.py、add_session.py 与 safe_commit.py 的范围保护。未获准提交时对相应操作传 --no-commit，禁止绕过配置手工补交。Private 和无人值守保留更严格约束。以实际 Git 结果报告已写入、已提交和被阻止的步骤，不自动撤销已成功的业务提交。
