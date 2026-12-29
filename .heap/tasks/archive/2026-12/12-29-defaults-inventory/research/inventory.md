# P1.0 项目默认行为清单

基线为 d76a0f4e。下文脚本路径相对 .heap/scripts。产品默认以运行时代码和新项目为准。本仓库要求的测试范围、分工、构建与本地交付是额外约束，不能推断为通用默认。

## 如何读表

项目文件指 common/config.py:75–105 解析的知识目录 config.yaml。Shared 位于 .heap，External Private 位于 HEAP HOME 内相应项目的 knowledge，首次初始化可能无此文件。不要在 Private 业务目录补建 .heap。除特别注明，两种模式的 Python 读取逻辑相同。项目键现可查看和手动编辑，删除相应键恢复内置回退值，保留其他配置。表中命令以 heap 表示项目入口。缺省、文件显式同值、任务覆盖应分别展示。

|用户决策|缺省与生效时机|查询、修改与恢复|依据与边界|
|---|---|---|---|
|新任务采用什么模式|development，创建时保存。旧任务缺元数据按 development 解释|task mode 看项目，带 --task 名称看任务。项目 task_mode 或 create --mode，可选 development、discussion、learning、creative。仅 planning 可用 mode --set 改回具体值|common/config.py:107，common/task_store.py:350、420–488。改项目不追改任务|
|何时需要审批|Native 普通咨询免建任务。建任务和批准实施分开，复杂任务需三份规划文档|查看 context --mode phase 及任务 workflow.md 或项目工作流。按任务选择 create --workflow，后续切换项目默认不改已有快照|.heap/workflow.md Phase 1，task.py 的 start。人工同意属于流程要求，命令成功不能证明已获授权|
|自动测试范围|normal 按相关性，focused 按风险缩小并复用证据，skip 仍须记录原因|testing_policy 为项目键。task testing --task 名称 显示值、来源及上次证据，--set focused 临时覆盖该任务，--set inherit 删除覆盖，下一次重新解析|task.py:443 附近，common/config.py:118。用户明确要求、审查、静态检查和 CI 仍适用。策略不等于已执行测试|
|Codex 如何分工|codex.dispatch_mode 缺省 auto，旧 sub-agent 等价，inline 显式内联，非法值保守回退 inline|查看项目键，修改后核对下一次阶段提示和新任务清单。删除键恢复 auto|common/config.py:175，common/task_store.py:276，packages/cli/src/templates/shared-hooks/inject-workflow-state.py:279。宿主须实际支持并启用，Private core-only 未安装宿主集成，不能据此判断真实派工|
|独立审查|由所选工作流、宿主及用户要求决定|查看阶段 2.2 和当前宿主规则，未发现通用独立审查开关|.heap/workflow.md Phase 2。分派模式不证明已有独立审查|
|记录 Journal|journal 写入知识目录，session_commit_message 默认 chore: record journal，max_journal_lines 默认 2000|项目键控制下次自动提交文案和写入时的分卷。journal --no-commit 单次跳过提交，记录仍写入|common/config.py:129–144，add_session.py:1086、1269、1457。未发现用自动提交键关闭记录的能力|
|是否自动提交|session_auto_commit 缺省 true，Journal 与归档共用。非法布尔值告警并回退 true，旧 .private 标记另行禁用|查看项目键，false 关闭脚本自动暂存和提交，删键可能重新打开自动提交。两个命令均有 --no-commit|common/config.py:145–174。Shared 写项目 Git，External Private 写知识 Git。恢复默认有副作用，须提示|
|归档是否产生提交|先移动任务。Shared 仅 development 进入自动提交流程，Private 各模式均可进入，再受上述开关限制|task archive 名称 --no-commit 仅对本次生效。没有单独的归档文案键，Journal 文案不作用于归档|common/task_store.py:1696、1751–1763、1849。提交失败后须检查实际移动结果。讨论任务还需 MODE.md 证据|

## 关联配置与例外

- 初始化选择宿主、Workflow、Spec、Pack。Native 为默认工作流，Spec 和 Pack 是项目内容，应用后不能靠删除配置键撤回。保留 workflow、pack 等专用入口。参见 packages/cli/src/commands/init.ts、private-init.ts 与 .heap/spec/cli/backend/commands-workflow.md。
- Channel 单独解析 worker_guard，默认空闲 5 分钟、并发 6。命令参数优先于环境、项目配置和内置值。按来源移除覆盖。见 packages/cli/src/commands/channel/guard.ts:42–98。未实测 Private 下该 TypeScript 读取器，不承诺与 Python 路径一致。
- context_injection 的 max_file_bytes、max_artifact_bytes、max_total_bytes 默认分别为 32768、65536、131072，0 取消对应上限。prompt_injection.skip_keyword 默认 no-heap，空串关闭跳过功能。按项目键调整或删除，在对应注入发生时生效。见 common/config.py:216、270 和 .codex/hooks/inject-{subagent-context,workflow-state}.py。跳过提示不能撤销规则。未启动真实宿主。
- hooks 由 common/config.py:get_hooks 按事件读取。涉及执行命令，不纳入普通偏好批量写入。任务绑定、会话指针、测试证据也不作为可重置配置。

## 实测与复核

在隔离 HOME、HEAP_HOME 和临时 Git 仓库中使用 heap init --core-only -y -u tester，Private 加 --private。四个仓库覆盖两模式空仓与已有 README 提交的仓库。后者属于已有 Git 内容，Private 仍报告 new，未覆盖成熟代码库阶段识别。

1. 既有 README 内容保持不变。两模式 task mode 返回 development。Shared 出现 .heap、AGENTS.md、.gitattributes，Private 业务仓库 git status --short 为空。
2. 空仓创建 discussion 任务后分别执行 task testing --set focused 和 --set inherit。两者先显示 focused/task，再分别显示 normal/project 和 normal/default。Shared 模板显式写值，Private 未生成 config.yaml。
3. 写 Journal 后 Shared HEAD 为 chore: record journal，Private 业务 HEAD 不变，知识 Git 出现同名提交。另在 Shared 设置 session_auto_commit 为 false，观察到跳过提示、HEAD 不变且暂存区为空。
4. 两模式均拒绝空 MODE.md 的讨论任务归档。补齐四节后 Shared 工作树显示任务移动，HEAD 不变。Private 知识 Git 新增 Archive 提交，业务仓库保持干净。
5. 根目录 pnpm build 通过，开发入口和 current/bin/heap 解析到同一目标，版本 0.6.17。仅调研资料变化，不涉及分发或扩展运行时。
