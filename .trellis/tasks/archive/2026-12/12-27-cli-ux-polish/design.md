# 设计
沿用 3fd2c045 的终端和确认逻辑。一个跨入口体验任务，按文件分工，统一验收。

1. 以 packages/cli/src/installer/display.ts 为公共渲染入口。品牌与命令青色，标题默认色加粗，成功绿、警示黄、错误红，未配置用可读前景色和空心圆。提取共用 heading、命令、带说明的建议和状态渲染，避免直接拼 ANSI，按可视宽度换行。
2. cli/environment-report.ts 消费已有 inspect 数据。故障先给 doctor，未管理先选初始化或关联，已管理给当前任务或上下文与列表。按需要提示 setup，status 和帮助带用途。宿主检查说明仅在相关时出现。机器数据与展示分离。
3. commands/private-assets.ts、private-init.ts、init.ts 和 cli/runtime.ts 在人类交互边界汇总已有结果。保持集成子命令及非交互调用兼容。不可解析的结果不能误报成功，保留有效错误和撤销提示。
4. cli/environment-setup.ts 仅在交互终端使用选择器。宿主多选，Shell 单选并允许保持。保留显式参数和非终端输入路径，复用 plan、确认后重新检查、所有权验证及 apply。未知状态不可自动移除。注意取消和无改动不能触发写入。
5. 风险为公共样式影响安装器、TTY 输入兼容性和误删现有选择。用隔离 HOME、窄屏、真实 PTY、JSON 回归和安装器检查控制。宿主实时审批探测与跨平台实机矩阵延后。
