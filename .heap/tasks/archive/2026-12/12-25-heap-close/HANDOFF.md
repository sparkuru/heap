# Heap P1–P10 Completion

2026-12-25 · 内部工程基线 `heap-p1-p10-complete`。保留 Trellis 0.6.17 来源、AGPL 与版权，独立维护。开发仓库继续用 .trellis 管理。

## 产品与架构

本地优先，以可审查的文件保存项目知识、决策、验收与交接。多个开发者、会话和 Agent 共享项目材料，身份和活动指针各自隔离。Node.js CLI 负责发行、安装、更新与迁移。共享项目提交受管文件后，后续开发者审查代码再用 Python 3.9+ 标准库运行核心命令，无需全局 CLI 或 Node。Git 用于版本历史。Private 仍在项目内使用 .heap、本地排除和关闭自动提交，已跟踪文件须另行审查。

## 阶段证据

路径均相对本目录上一级。P0 六平台、会话隔离和上游候选处置见[原路线图](../12-23-p0-p5-heap-roadmap/prd.md)及[决策](../12-23-p0-p5-heap-roadmap/decisions.md)。P1–P5 各项 verification.md 由该路线图逐项链接。

|阶段及历史任务|交付与关键提交|实际验收、限制与结论|
|---|---|---|
|P1 12-23-p1-heap-{identity,migration}|独立命令、目录、可逆迁移 6877b26d bda3e818|新装、备份与回滚通过，迁移平台受限。完成|
|P2 12-23-p2-heap-{init,frontend}|项目识别、Private、前端引导 9f65bcba 704366ec|空目录、PRD、冲突及本地引导通过，工具可用性需现场确认。完成|
|P3 12-23-p3-heap-{todo,handoff,testing}|收件箱、跨会话交接、验证策略 ba17d806 4760ef6f fc897cfc|并发、双会话、六平台模板验证，证据复用仍需判断输入。完成|
|P4 12-23-p4-heap-{fork,modes}|分叉决策、任务模式 a55371e3 85ca8c2b|双分支复核及模式锁定通过，语义冲突需人工判断。完成|
|P5 12-23-p5-heap-{unattended,blueprint}|批次恢复、蓝图复用 48235faa 85da28f1|在途恢复和独立导入通过，需活跃 Agent、人工审阅和独立证据。完成|
|[P6](../12-24-p6-reliability/verification.md)|版本参数、消息来源、蓝图归属 beebe792 10fddee0|真实 CLI 和合成消息通过，未重放私人历史。完成|
|[P7](../12-24-p7-light/verification.md)|精简上下文、离线发现、交接 c8b2e48a|离线零请求及简洁输出通过，未推算 token 节省。完成|
|[P8](../12-24-p8-field/verification.md) · 12-24-heap-p6-p8|现场验收、私有卸载保护 6372c532 00affd68|迁移往返、分叉及拒绝误删通过，普通忽略文件仍须备份。阶段结束，宿主专项移交|
|[P9](../12-24-heap-p9/HANDOFF.md) · 12-24-p9-*|分发、Git 隔离、Hook 与频道反馈 c91381d5 b3ca5173 0e89ef4d bfa34356|双开发者独立离线 Clone 接续通过，版本清单只检查一致性。阶段结束，宿主专项移交|
|[P10](../12-25-heap-p10/)|迁移分发审计、工作流与恢复 dc28c25a dc9a5daa 0b25c3c7 6bec1c4b|真实项目与合成仓库见下。原执行位漏检和中文分类失败由本次复验收口|

## 迁移与真实项目

按[迁移指南](../../../../../MIGRATION.md)备份，检查退出码和分发清单，必要时回滚。迁移依赖 Linux 文件系统与元数据支持。上轮独立复核在副本进行。缺少 54 个本地平台文件仍可迁移。714 个忽略归档、两个忽略的启动器触发退出 2，工作区历史单列。缩窄规则后重查。790 个原跟踪路径均有对应文件，714 个归档、32 份规范、3 份历史内容一致，69 个任务元数据完整，18 条活动引用通过。162 条归档引用缺少映射目标，保留历史原文。混合暂存状态回滚还原 1661 条路径、模式、HEAD 和索引。原始项目、备份及会话日志均不入库。

## 专项移交

经用户调整范围，[P8](../12-24-p8-field/HANDOFF.md) 与 [P9 host](../12-24-p9-host/verification.md) 保留原结果。项目未受信任，首次提示未观察到自动注入，SubagentStart 未获得真实事件。将用户级适配交给 P11-C integration，可信项目首次 UserPromptSubmit、任务切换、另一会话及允许的匹配角色 SubagentStart 分别交给 P11-D field 取证。需用户审查批准，手工加载与合成事件不能代替。P11-A identity、B history、C Shell 探测及集成、D 实机均为规划，入口为 .trellis/tasks/12-25-heap-p11/prd.md。

后续平台验收单列 Windows、macOS、Python 3.9 和各宿主实机。CLONE 隔离助手依赖 Linux bubblewrap 和 seccomp。未重新执行 FULL 业务场景。自管切换另行决策。

## 本轮验证与提交

- 1c85c79e 单独保存五项 P11 planning，6110c901 收录既有样本和阶段测试。PROJECT/prepare 实际生成 16 个独立项目，逐一检查 start 可执行、需求与提示非空。启动脚本通过 Bash 语法检查。未启动交互式 Agent。
- d1d86d62 只在模板获取器的 Git 子进程固定 C 诊断语言。首次 Registry 与 Fetcher 六文件 110 项通过。补回继承环境案例后，原名称在默认中文及 LC_ALL=C 均通过，最终套件含三个环境及失败分类回归。
- 193b5177 使用 Git 暂存模式、类型和冲突阶段检查必要运行时，保留 Private 跳过、未知和待暂存提示。迁移四文件首轮 47 项通过，增加目录占位后分发文件 16 项通过。PROJECT/MIGRATE/accept 最终构建通过。core.filemode=false 下工作树可执行、索引 100644 时重查 2，独立 Clone 执行退出 126。仅修同一 blob 模式至 100755，重查 0，第二次 Clone 直接运行 --version 输出 0.6.17，task list 退出 0。heap.cmd 仍为 100644。各次迁移前后索引字节与 HEAD 不变。
- 7ebfe045 按范围归档两个父任务和两个现场任务，保留原始失败。无分支的两个规划项使用归档工具的分支例外，子任务先归档，逐项关闭自动提交。
- 默认 zh_CN.UTF-8 全量 pnpm test 通过。Core 20 文件，344 通过、0 失败、1 跳过（sqlite-readonly 无 Python 环境的占位用例）。CLI 116 文件，2324 通过、0 失败、0 跳过。pnpm build、两包 typecheck、pnpm lint、按复制规则比对模板资源与 git diff --check 均通过。
- Catrice heap-close-mode 首轮通过。heap-close-locale 首轮因未保留原默认环境用例返工，原会话第二轮通过。各轮 SA 未缓存输入 / 缓存读取 / 输出依次为 mode 37811 / 619961 / 5436，locale 26984 / 315742 / 2001、1639 / 161668 / 513。未报告缓存写入。
