# 修复任务树关联和过滤列表

## 目标与优先级

P1：避免错误解除关联破坏双向父子关系，并保证任务过滤结果不会漏掉符合条件的子任务。

## 来源与本地证据

- 上游：[issue #632](https://github.com/mindfold-ai/Trellis/issues/632)、[PR #640](https://github.com/mindfold-ai/Trellis/pull/640)；[issue #631](https://github.com/mindfold-ai/Trellis/issues/631)、[PR #646](https://github.com/mindfold-ai/Trellis/pull/646)。
- `.trellis/scripts/common/task_store.py:1696` 在指定父任务与子任务不匹配时仍清空子任务的 parent；隔离复现返回成功、原父任务仍引用子任务、子任务 parent 变为空。
- `.trellis/scripts/task.py:425` 在父节点不匹配过滤条件时提前返回；隔离复现 `--mine` 文本漏掉匹配子任务，而 JSON 包含该子任务。

## 验收标准

- [ ] 对不相关的 parent/child 调用 `remove-subtask` 时返回错误且不写任一任务；合法解除保持双向一致。
- [ ] `--mine` 和 `--status` 在不匹配的父节点下仍显示符合条件的后代，文本结果与 JSON 的匹配集合一致。
- [ ] 覆盖多层、孤儿节点、不同负责人及状态、重复操作和正常树；同步仓库脚本与安装模板。
- [ ] 在 `/tmp` 的初始化项目中以实际命令复现及回归，并运行对应 task 测试。
