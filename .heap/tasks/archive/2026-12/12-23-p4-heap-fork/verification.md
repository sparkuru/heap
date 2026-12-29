# 12 验收 · a55371e3

catrice p4-fork-ledger 与 p4-fork-workflow 各两轮，p4-fork-preserve 一轮。CLI 2123 项通过。构建、定向 ESLint、类型检查和镜像一致性通过。MA 用 /tmp/heap-p2-ma.pvIw4a 下三组本地双分支项目验证。fork 覆盖共同、单边、删除、暂存及工作树保留，五项仅处理一项时仍保留四项且拒绝同步。fork-extra 覆盖不同路径等价方法 formatTaskName、readTaskState 返回值与调用方冲突、PNG 和重复记录。cycles 验证首轮否决后再修改能查到旧决定，重新添加后解除删除标记。私有记录触发无人确认卸载保护。

首版依赖支持 --no-lazy-fetch 的 Git 和完整本地历史。按最新路径采样最多十二条标识符重合候选，需 Agent 审查语义。大仓库性能及其他平台未验证。记录仅保存在项目内，不自动整合或授权。
