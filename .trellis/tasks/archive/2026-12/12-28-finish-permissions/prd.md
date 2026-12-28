# 统一 Shared 收尾提交授权

## Goal
交互式 Shared 项目中，用户明确要求提交并归档当前任务后，在配置允许且安全时自动提交该任务的归档和日志，无需重复询问。

## Requirements
- F1 · P1。通用收尾指引要求逐笔授权（packages/cli/src/templates/common/commands/finish-work.md:3），同分支示例固定禁用提交（packages/cli/src/templates/trellis/workflow.md:96）。明确的组合授权应覆盖当前任务的业务提交、归档和本次 Journal。
- F2 · P1。保留用户限定范围、项目配置、分支及 Git 安全检查。只提交业务代码、只归档或只写日志均不得推断为整套授权。
- F3 · P1。Private 元数据保持隔离，无人值守批次维持独立权限。各宿主首次安装与已有项目刷新后语义一致。

## Acceptance Criteria
- [ ] F1。默认开启自动提交且安全时，按业务、归档、Journal 顺序产生对应提交，日志关联业务提交，无本次遗漏或无关内容。
- [ ] F2。未授权元数据提交、用户明确禁止提交或 `session_auto_commit: false` 时，获准写入的记录只落盘，不自动暂存或提交。忽略路径不强制加入，冲突时明确报告实际结果。
- [ ] F2/F3。无关暂存、其他任务和自定义宿主指令保持完整。Private 不向业务库写入或提交私有记录，无人值守权限不扩大。
- [ ] F3。验证新项目及更新后的已有项目，至少一次真实 Agent 按组合授权完成交互式收尾。

## Out of Scope
不改变直接调用 CLI 的默认行为，不新增配置、Shell Hook 或远端操作，不追补历史日志。
