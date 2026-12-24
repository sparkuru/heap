# 2026-12-24 实施前评估 · 162665eb

从 P5 反推，自动执行需要可靠的当前任务和明确的停止条件。蓝图需要知道哪些步骤经过验证，哪些只是历史记录。沿用本地文件和现有脚本，按需求逐步补齐。

| 现有依据 | 风险与落点 | 验证 |
| --- | --- | --- |
| CLI constants/paths.ts 的 DIR_NAMES、package.json bin、Python common/paths.py 和平台模板分别引用名字 | P1 同步修改入口与生成路径，迁移保留历史正文，先检测新旧目录冲突 | 在仓库外安装并从子目录执行，检查旧项目未被静默覆盖 |
| common/config.py、trellis_config.py、workflow_phase.py 和 workflow.md 分别负责配置与阶段提示 | P3 测试策略和 P4 模式共用同一解析结果，P5 无人值守遇到未授权动作停止 | 对比 CLI 与钩子的阶段提示，区分跳过与通过 |
| common/tasks.py、task_store.py 和已归档 07/08/17/18 均体现关闭状态与交付结果的差别 | 现在在父任务记录结果及替代关系，P5 只选有验收证据的 implemented，旧记录缺证据时保留未知 | merged、rejected、cancelled、superseded 不计成交付 |
| common/active_task.py 默认关闭单会话回退，但存在兼容入口 | P0 检查调用方及父进程身份来源，身份不明不借用唯一指针 | 双会话交错 start/current/finish，另测无身份与显式继承 |
| PRD、decisions、实现提交、归档路径分散 | P4 按来源提交关联取舍、依赖和回归证据，保留原始需求，记录归档后的链接 | 从父任务追到具体版本及未解决项 |
| init/update/uninstall 与模板散列及平台配置器 | P0 对照写入与更新清单，卸载前验证所有权及元数据。P2 复用项目阶段 fixtures | 空目录、PRD、脏 Git、已安装和自定义项目比较文件、HEAD 和 index |
| workflow.md 阶段标记和生命周期 hook 已可扩展 | P4 先按模式定义完成证据，P5 不将可编辑 shell hook 当授权边界 | 缺少证据、异常退出和权限不足均停止推进 |
| task.json、任务目录和开发者 journal 持久化，mem 另存会话信息 | P3 HANDOFF.md 记录任务、基线、现场、验证和下一步。恢复时重读 Git 与任务，避免重复提交 | 模拟提交后归档前中断，换 Agent 核查提交范围 |
| 归档含项目路径、个人日志及决策上下文 | P5 蓝图按白名单提炼阶段、依赖、决策理由、完成条件和验证方法，排除 mem、个人身份和本地路径 | 在新目录导入后里程碑可执行且进度从零开始 |
