# P3.0 证据与反例

以下只使用已有命令。各样本均为独立临时 Git 仓库与隔离用户目录，不包含真实个人数据。以 `heap config list --json` 和精确任务的 `heap config explain <key> --task <dir> --json` 为准，不从会话绑定猜测。

## 复现顺序

1. 在同一隔离用户目录的两个空仓库，分别执行 `heap init --core-only -y -u tester` 和 `heap init --private -y -u tester`。记录六项来源，结果见[设计矩阵](preferences.md)。在两个仓库之外执行 `heap config list --json`，返回 no_project。个人库需要独立的全局读写入口。
2. 各执行 `heap config set testing_policy normal --json`。Shared 已有这一行，写入无变化。External Private 原先没有该显式值，设置产生变化。再查均为 project。因而不能用 normal 判断该值是模板生成还是人工确认。
3. 两端各执行 `heap task create demo --slug demo --base-branch main --description fixture`。下文 DIR 指实际返回的任务目录名。执行 `heap task testing --task DIR --set focused`，再执行 `heap config reset testing_policy`。项目 normal 来自 default，任务 focused 来自 task_override。执行 `heap task testing --task DIR --set inherit` 后任务使用 normal。此时修改项目 task_mode 为 learning，原任务仍为 development。External Private 业务工作树保持干净。
4. 在 Shared 恢复任务 focused，将项目及任务的可跟踪文件提交到临时仓库。用 git archive 导出 HEAD 到新的空仓库，切换到第二个空用户目录并将 PATH 限制为系统工具。确认无全局 heap，仅使用 `./.heap/bin/heap`。启动无绑定，项目测试策略 normal、任务策略 focused、任务模式 development。第二个用户目录仍为空。这验证具体值可交接。没有运行未来的个人偏好命令，也没有使用远端。
5. 在原 Shared 中再次显式设置项目 normal，来源从 default 变为 project。任务 inherit 后来源也是 project。创建第二个任务读取到 learning，首个任务仍为 development。说明“缺字段”的含义取决于所属数据结构。

## 关键边界

- `packages/cli/src/cli/runtime.ts` 将 config 和 task 路由到发行版 Python。模板 scripts/heap.py 的分发入口会进行项目探测，项目本地入口由仓库提供。个人读写必须先在可信安装端识别用户作用域，不能交由项目运行时处理。全局入口也要避免通过工作目录寻找不可信程序。普通 config 及本地启动器语义不变。
- `scripts/common/task_store.py` 的 _store_mode 在 development 时移除模式键，task_mode 在旧任务没有模式键时仍解析为 development。新设计中的“保存模式”沿用这一编码，不新增对用户库的引用。
- `scripts/task.py` 的 cmd_testing 在任务锁内更新 override，inherit 移除它。历史结果保留实际策略与来源。配置查询的 task_override 与测试记录的 task 是两个现有字段语义，不改枚举。重新使用相同值仍必须核对变更范围和输入。
- 无人值守的检查依据实际策略、来源、时效、任务和历史摘要。仅用户库变更不得使进行中的验收改变。若已有项目脚本版本不支持目标操作，应先提示兼容手段，不能通过隐式升级或降级绕过。

## 独立评审后补证

- 另以 git clone --local --no-hardlinks 从上述临时 Shared 仓库的 HEAD 创建真实本地克隆，全程无网络。第二个隔离用户只有系统 PATH，项目入口读到 focused 与 development，初始工作树干净。未测试未来的个人库代码或任意历史版本兼容性。
- 在此克隆中以仅作样本的本地 verify、commit 计划开始 verify，记录 focused 通过并结束该步。加入未跟踪输入，将任务策略切为 normal，next 提示验证证据变化。再切回 focused，next 再次给出 commit。未执行提交。由此确认记录摘要不会替 Agent 检查实际变更，不能承诺任何一次策略切换都会永久让旧记录失效。
- 将导出的 Git 工作树作为隔离 HOME，项目入口仍可查询配置，git check-ignore 表明拟议的 .heap/preferences.json 并未被忽略。未创建个人文件。scripts/common/identity_registry.py 的 home_checkout 已考虑这种目录重合。只依赖忽略规则也无法阻止既有跟踪或仓库脚本读取。
- scripts/common/task_utils.py 的 run_task_hooks 在发行版模式直接返回，本地模式可按仓库配置运行生命周期命令。全局与本地入口不得静默互换。缺少 --description 的任务创建被 common/task_store.py 拒绝，已纠正拟议示例。
