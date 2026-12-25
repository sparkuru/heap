# Objective
判断 Heap 能否独立支撑长期开发。开发仓库继续使用 Trellis。

## Current phase / Current task
P8，12-24-p8-field。可信宿主集成验收受阻。

## Completed work
P6 与 P7 已归档。双进程交接、独立指针、局部阻塞、蓝图跨业务调整、Private 保护、真实旧版本迁移回滚及本地分支复核见 verification.md。

## Pending work / Blockers
Codex exec 禁用了未受信任项目配置。需要用户在受控项目完成项目信任和 hook 审批后，再测真实 UserPromptSubmit。没有授权修改全局配置，不使用自动信任。禁止递归派工，SubagentStart 不能由测试 SA 实际触发。

## Decisions / Known risks
保留六平台、本地文件、完整参考和既有安全约束。无自动证据复用。未核实原 Mem 私有记录的封装。普通项目忽略文件和卸载后重装仍需小心。无充分证据让 Heap 成为唯一自动化控制手段。

## Relevant files / Git state
分支 heap/roadmap-p0。beebe792、10fddee0、c8b2e48a、6372c532。保留用户 readme.md 和两个未跟踪的项目阶段测试文件。父任务 research/field.md 为历史反馈摘要。新项目 /tmp/heap-p8.ypPwxS/project 和同级 bin/heap 为临时黑盒环境。

## Catrice jobs / Verification
同一 heap678，开发仓库 p6-fork-entry、p6-mem-role、p6-blue-scope、p7-context、p7-cli、p7-handoff、p8-private-uninstall 均通过。P7 三项各返工一次。独立项目 p8-lending 未启动成功，p8-lending-git 与 p8-return 通过。无待执行作业。详情见 verification.md。

## Recommended next steps
先确认受信任环境已就绪。仅通过 catrice 指定 Codex CLI、gpt-6.3-astra、low 开新会话，检查首次输入和切换任务后的真实提示，区分手工加载。不得迁移开发仓库。无需重复已通过的全套回归。
