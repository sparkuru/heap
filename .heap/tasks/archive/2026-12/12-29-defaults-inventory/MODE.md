## Issue

用户如何知道下一次任务、测试或提交会采用什么设置，哪些行为可以安全调整？

## Alternatives

- 仅补文档，成本低，但无法解释当前任务的覆盖及实际写入位置。
- 立即统一读写，操作少，但会把任务快照、授权和带 Git 副作用的设置混在一起。
- 先提供只读查询和来源解释，再逐项开放可逆写入。多一个交付阶段，能先核实解析结果与运行时一致。

## Conclusion

推荐第三种。见 [行为清单与四仓实测](research/inventory.md)。同为 normal 的来源不同，同为讨论任务的归档结果也不同。P1.1 优先展示 task_mode、testing_policy、codex.dispatch_mode、session_auto_commit、session_commit_message、max_journal_lines。区分项目默认和指定任务，列出来源、生效时间、适用条件与目标仓库。无宿主证据时标明未知。按需查询，不增加 startup 读取。

保留 task mode、task testing、workflow 和内容安装命令。下一步再评估任务模式及测试默认值的安全写入，要求保留注释与未知键。延后提交开关拆分、Preset、执行型 Hook 和权限策略。上述为建议，未授权实施。

验收覆盖 PRD 五类问题，实测与代码相符。宿主派工和 Channel 的 Private 配置路径仅有静态证据，不能据此承诺跨平台一致。

## Unresolved disagreements

无已知分歧。P1.1 的命令名称及写入范围另行讨论。
