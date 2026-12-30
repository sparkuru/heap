# 验证与场景推演

## 直接验证

在临时 Git 仓库使用隔离 HOME 与 HEAP_HOME，各执行一次 heap init --core-only -u tester -y --workflow tdd，第二个项目追加 --private。未连接宿主或安装依赖。两边都在修改默认值前创建 Sample，修改后用 --no-start 创建 Next。

|操作|两种模式的观察|
|---|---|
|config set task_mode learning，随后 config --task 指定原任务|项目 learning，旧任务 development，来源 task_snapshot。task mode 查询 Next 为 learning|
|config set testing_policy focused|原任务经 task testing 显示 focused，来源 project|
|task testing --set skip，随后 context --mode phase|前者显示 skip，来源 task，证据 unverified。后者仍展示先红后绿再重构|
|task testing --set inherit|恢复 focused，来源 project|
|git status --short|Shared 新增 .gitattributes、.heap/、AGENTS.md。Private 业务仓库无改动|

这证明两种信号能同时出现。未实际派发 Agent，不能据此断言 Agent 会忽略 TDD。未启动开发或在项目中执行跳过测试的代码工作。参考归档 12-29-defaults-inventory/research/inventory.md、12-29-config-inspect/verification.md 和 12-29-config-edit/verification.md 的既有配置、提交目标与隔离验收。

## 规则推演，未执行相应动作

- 普通问答只读现状。轻量改动经同意可缩短规划。跨层需求仍需需求、设计和实施计划，建任务批准不替代实施批准。
- Native 的检查步骤、TDD 的行为验证和 Channel 的执行端是不同决策。指定独立审查但执行端不可用时，保留已完成部分并报告审查缺口。没有授权时不自行改换提供方。
- 用户要求必须跑某项回归时，即使项目偏好 skip 也保留该要求。明确禁止执行测试且流程要求 TDD 时，报告受阻步骤并等冲突解决。没有有效执行证据不能写 passed。
- 仅允许本地合回时，验证本地 HEAD 即可。不能因为有远端跟踪分支就推送。未开展实际远端、发布或新执行器验证。

## 调研交付检查

任务上下文清单校验通过。根目录 pnpm build 完成，开发链接与 current/bin/heap 指向同一 281b4b13 构建，版本 0.6.17。本次仅写任务与工作记录，未改共享模块，不运行全套代码测试。
