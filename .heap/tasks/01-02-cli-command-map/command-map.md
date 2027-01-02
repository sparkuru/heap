# Heap 0.6.17 命令逐项映射

以下所有规范路径和处置均为 **候选**。真实参数、选项、默认值和只读帮助原文按 ID 收录在 [机器清单](command-inventory.json) 的 `help`、`arguments`、`manual_syntax` 字段；帮助未注明的默认值及未执行的操作错误不得推测。详细冲突、调用方、直接脚本、清理边界和覆盖对账见 [覆盖说明](coverage-ledger.md)。

每行源码以 `repo:路径:L行号` 表示：路径始终相对仓库根，不随此任务目录归档而改变。同目录的文档链接使用相对文件名。

列中「快捷」仅为候选，必须整树静态对应；`—` 表示不提出根快捷。G 为已安装全局，L 为本项目离线，D/A 为直接脚本、内部协议或语法形式。各入口使用上的输出与错误见清单和覆盖说明；未核实处明确为未知。

## 全局已安装 CLI

| 唯一 ID / 现有入口 | 作用 | 规范候选 | 快捷候选 | 处置及理由 | 解析/注册证据 |
| --- | --- | --- | --- | --- | --- |
| `G:init`<br>`heap init` | 初始化 Shared / External Private 工作区，涉及文件、可选依赖和集成 | `heap project init` | `heap init` | 保留：初始化工作区；project init 与根 init 固定映射 | `repo:packages/cli/src/cli/index.ts:L91` |
| `G:update`<br>`heap update` | 比较并更新项目运行时、模板及可选迁移 | `heap project update` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/index.ts:L181` |
| `G:upgrade`<br>`heap upgrade` | CLI 自升级当前不可用 | `—` | `—` | 移除：当前自升级不可用，避免占用无功能入口 | `repo:packages/cli/src/cli/index.ts:L226` |
| `G:uninstall`<br>`heap uninstall` | 卸载项目 Heap；--global 卸载托管 CLI 与集成 | `heap project uninstall` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/index.ts:L245` |
| `G:migrate`<br>`heap migrate` | 迁移旧 Trellis 项目 | `heap project migrate` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/index.ts:L289` |
| `G:ablate`<br>`heap ablate` | 暂时移除项目 Heap 并建立可恢复事务 | `heap project ablate` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/index.ts:L307` |
| `G:restore`<br>`heap restore` | 恢复 ablate 创建的备份 | `heap project restore` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/index.ts:L333` |
| `G:mem`<br>`heap mem` | 查询本机 AI 会话记录，默认限定当前项目 | `heap host mem` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/cli/index.ts:L357` |
| `G:workflow`<br>`heap workflow` | 选择、列出、切换或保存工作流模板 | `heap project workflow template` | `heap workflow template` | 改名：裸命令语义冲突；将离线读取作为共同默认，将全局模板选择移到明确子命令 | `repo:packages/cli/src/cli/index.ts:L386` |
| `G:debug`<br>`heap debug` | 本地诊断；--clear 删除诊断事件 | `heap host debug` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/cli/index.ts:L453` |
| `G:platforms`<br>`heap platforms` | 列举项目或可用 AI 平台 | `heap project platforms` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/commands/platforms.ts:L72` |
| `G:status`<br>`heap status` | 汇总项目、宿主、用户安装和运行时状态 | `heap project status` | `heap status` | 保留：保留现有跨项目/宿主汇总，整个快捷子树固定对应 project status | `repo:packages/cli/src/cli/environment.ts:L10` |
| `G:doctor`<br>`heap doctor` | 诊断本机依赖、配置与项目环境 | `heap host doctor` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/cli/environment.ts:L15` |
| `G:setup`<br>`heap setup` | 配置宿主集成 | `heap host setup` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/cli/environment.ts:L32` |
| `G:doctor:storage`<br>`heap doctor storage` | 只读检查 Heap 存储边界、Git 跟踪及覆盖缺口，默认目录为当前目录 | `heap host doctor storage` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/cli/environment.ts:L19` |
| `G:pack`<br>`heap pack` | 分派 pack 子命令 | `heap project pack / heap user pack` | `—` | 改名：现有项目应用与个人注册表混组 | `repo:packages/cli/src/commands/pack.ts:L1231` |
| `G:pack:add`<br>`heap pack add` | 向项目应用 pack | `heap project pack add` | `—` | 改名：按实际作用域区分项目应用与个人 pack 库 | `repo:packages/cli/src/commands/pack.ts:L1237` |
| `G:pack:status`<br>`heap pack status` | 显示项目 pack 状态 | `heap project pack status` | `—` | 改名：按实际作用域区分项目应用与个人 pack 库 | `repo:packages/cli/src/commands/pack.ts:L1267` |
| `G:pack:register`<br>`heap pack register` | 注册个人 pack 快照 | `heap user pack register` | `—` | 改名：按实际作用域区分项目应用与个人 pack 库 | `repo:packages/cli/src/commands/pack.ts:L1280` |
| `G:pack:list`<br>`heap pack list` | 列出个人 pack | `heap user pack list` | `—` | 改名：按实际作用域区分项目应用与个人 pack 库 | `repo:packages/cli/src/commands/pack.ts:L1301` |
| `G:pack:unregister`<br>`heap pack unregister` | 注销个人 pack 快照 | `heap user pack unregister` | `—` | 改名：按实际作用域区分项目应用与个人 pack 库 | `repo:packages/cli/src/commands/pack.ts:L1314` |
| `G:extension`<br>`heap extension` | 分派 extension 子命令 | `heap project extension / heap user extension` | `—` | 改名：项目应用与个人扩展注册表混组 | `repo:packages/cli/src/commands/extension.ts:L196` |
| `G:extension:register`<br>`heap extension register` | 注册个人扩展包 | `heap user extension register` | `—` | 改名：按实际作用域区分应用与个人扩展库 | `repo:packages/cli/src/commands/extension.ts:L202` |
| `G:extension:list`<br>`heap extension list` | 列出个人扩展包 | `heap user extension list` | `—` | 改名：按实际作用域区分应用与个人扩展库 | `repo:packages/cli/src/commands/extension.ts:L223` |
| `G:extension:unregister`<br>`heap extension unregister` | 注销个人扩展包 | `heap user extension unregister` | `—` | 改名：按实际作用域区分应用与个人扩展库 | `repo:packages/cli/src/commands/extension.ts:L240` |
| `G:extension:apply`<br>`heap extension apply` | 向项目应用扩展条目 | `heap project extension apply` | `—` | 改名：按实际作用域区分应用与个人扩展库 | `repo:packages/cli/src/commands/extension.ts:L254` |
| `G:channel`<br>`heap channel` | 分派多 agent 通信子命令 | `heap project channel / heap host channel` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L44` |
| `G:channel:create`<br>`heap channel create` | 创建通信频道 | `heap project channel create / heap host channel create` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L54` |
| `G:channel:send`<br>`heap channel send` | 发送消息 | `heap project channel send / heap host channel send` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L126` |
| `G:channel:wait`<br>`heap channel wait` | 等待消息或状态 | `heap project channel wait / heap host channel wait` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L179` |
| `G:channel:interrupt`<br>`heap channel interrupt` | 中断工作者 | `heap project channel interrupt / heap host channel interrupt` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L236` |
| `G:channel:spawn`<br>`heap channel spawn` | 启动 agent 工作者 | `heap project channel spawn / heap host channel spawn` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L280` |
| `G:channel:run`<br>`heap channel run` | 运行有监督的多 agent 流程 | `heap project channel run / heap host channel run` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L397` |
| `G:channel:rm`<br>`heap channel rm` | 移除频道 | `heap project channel rm / heap host channel rm` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L477` |
| `G:channel:prune`<br>`heap channel prune` | 清理符合条件的频道 | `heap project channel prune / heap host channel prune` | `—` | 改名：旧无 --scope 会扫描全部项目桶；迁移须由宿主子命令显式承接全桶行为，不能变成当前项目。 | `repo:packages/cli/src/commands/channel/index.ts:L494` |
| `G:channel:list`<br>`heap channel list` | 列出频道 | `heap project channel list / heap host channel list` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L542` |
| `G:channel:messages`<br>`heap channel messages` | 查询或跟随事件 | `heap project channel messages / heap host channel messages` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L580` |
| `G:channel:kill`<br>`heap channel kill` | 停止频道工作者 | `heap project channel kill / heap host channel kill` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L638` |
| `G:channel:post`<br>`heap channel post` | 发送线程事件 | `heap project channel post / heap host channel post` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L659` |
| `G:channel:forum`<br>`heap channel forum` | 列举线程 | `heap project channel forum / heap host channel forum` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L715` |
| `G:channel:thread`<br>`heap channel thread` | 查看单个线程 | `heap project channel thread / heap host channel thread` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L736` |
| `G:channel:thread:rename`<br>`heap channel thread rename` | 重命名线程 | `heap project channel thread rename / heap host channel thread rename` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L763` |
| `G:channel:context`<br>`heap channel context` | 管理频道上下文 | `heap project channel context / heap host channel context` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L788` |
| `G:channel:context:add`<br>`heap channel context add` | 添加上下文 | `heap project channel context add / heap host channel context add` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L812` |
| `G:channel:context:delete`<br>`heap channel context delete` | 移除上下文 | `heap project channel context delete / heap host channel context delete` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L829` |
| `G:channel:context:list`<br>`heap channel context list` | 列举上下文 | `heap project channel context list / heap host channel context list` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L847` |
| `G:channel:title`<br>`heap channel title` | 管理频道标题 | `heap project channel title / heap host channel title` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L871` |
| `G:channel:title:set`<br>`heap channel title set` | 设置标题 | `heap project channel title set / heap host channel title set` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L875` |
| `G:channel:title:clear`<br>`heap channel title clear` | 清除标题 | `heap project channel title clear / heap host channel title clear` | `—` | 改名：现有 --scope 可选 project/global；迁移到静态项目或宿主路径，不能作为动态快捷 | `repo:packages/cli/src/commands/channel/index.ts:L894` |
| `G:channel:__supervisor`<br>`heap channel __supervisor` | 内部工作者监督入口 | `heap host internal channel __supervisor` | `—` | 改名：内部或开发协议；逐一迁移实际调用方，不引入通用根快捷。 | `repo:packages/cli/src/commands/channel/index.ts:L915` |
| `G:channel:__parse-trace`<br>`heap channel __parse-trace` | 内部跟踪解析入口 | `heap host internal channel __parse-trace` | `—` | 改名：内部或开发协议；逐一迁移实际调用方，不引入通用根快捷。 | `repo:packages/cli/src/commands/channel/index.ts:L935` |
| `G:mem:list`<br>`heap mem list` | 列出本机 AI 会话，默认命令 | `heap host mem list` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/commands/mem.ts:L501` |
| `G:mem:search`<br>`heap mem search` | 搜索本机会话正文 | `heap host mem search` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/commands/mem.ts:L503` |
| `G:mem:extract`<br>`heap mem extract` | 提取会话对话 | `heap host mem extract` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/commands/mem.ts:L505` |
| `G:mem:context`<br>`heap mem context` | 按命中轮次展开上下文 | `heap host mem context` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/commands/mem.ts:L507` |
| `G:mem:projects`<br>`heap mem projects` | 列出来源项目与会话数 | `heap host mem projects` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/commands/mem.ts:L509` |
| `G:probe`<br>`heap probe` | 检查项目身份；JSON 默认 | `heap project probe` | `heap probe` | 保留：独立检查项目身份；根 probe 固定映射 project probe。 | `repo:packages/cli/src/cli/runtime.ts:L12` |
| `G:project`<br>`heap project` | 管理宿主上的私有项目注册表 | `heap host projects` | `—` | 改名：现有 project 管的是宿主注册表；释放 project 名称给工作区 | `repo:packages/cli/src/cli/runtime.ts:L13` |
| `G:history`<br>`heap history` | 私有知识历史 | `heap project history` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L14` |
| `G:convert`<br>`heap convert` | Shared 与 External Private 之间转换 | `heap project convert` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L15` |
| `G:private-convert`<br>`heap private-convert` | 迁移旧 private 项目及恢复 | `heap project private-convert` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L19` |
| `G:integration`<br>`heap integration` | 管理 AI host 集成 | `heap host integration` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/cli/runtime.ts:L20` |
| `G:context`<br>`heap context` | 读取会话上下文或管理上下文文档 | `heap project context` | `heap context` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/cli/runtime.ts:L21` |
| `G:agreement`<br>`heap agreement` | 管理私有工作约定 | `heap user agreement` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/cli/runtime.ts:L22` |
| `G:developer`<br>`heap developer` | 初始化项目开发者身份 | `heap project developer` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L23` |
| `G:session`<br>`heap session` | 记录项目会话 | `heap project session` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L24` |
| `G:journal`<br>`heap journal` | session 的同义入口 | `heap project session` | `—` | 合并：journal 与 session 当前共享入口和参数 | `repo:packages/cli/src/cli/runtime.ts:L25` |
| `G:todo`<br>`heap todo` | 管理项目想法 | `heap project todo` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L27` |
| `G:handoff`<br>`heap handoff` | 准备任务交接 | `heap project handoff` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L28` |
| `G:continue`<br>`heap continue` | 读取任务交接 | `heap project continue` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L29` |
| `G:fork`<br>`heap fork` | 跟踪本地 fork 变更 | `heap project fork` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L30` |
| `G:unattended`<br>`heap unattended` | 已授权批次状态与检查点 | `heap project unattended` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L31` |
| `G:blueprint`<br>`heap blueprint` | 可复用项目计划 | `heap project blueprint` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/cli/runtime.ts:L32` |
| `G:config`<br>`heap config` | 项目配置与个人偏好 | `heap project config / heap user config` | `—` | 改名：原入口混合项目配置与个人偏好；候选按作用域拆开，比较仍显式进行。 | `repo:packages/cli/src/cli/runtime.ts:L33` |
| `G:task`<br>`heap task` | 管理项目任务 | `heap project task` | `heap task` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/cli/runtime.ts:L26` |
| `G:project:register`<br>`heap project register` | 注册当前私有项目 | `heap host projects register` | `—` | 改名：现有 project 管的是宿主注册表；释放 project 名称给工作区 | `repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L17` |
| `G:project:list`<br>`heap project list` | 列出已登记项目及副本 | `heap host projects list` | `—` | 改名：现有 project 管的是宿主注册表；释放 project 名称给工作区 | `repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L17` |
| `G:project:attach`<br>`heap project attach` | 按项目 ID 关联副本 | `heap host projects attach` | `—` | 改名：现有 project 管的是宿主注册表；释放 project 名称给工作区 | `repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L17` |
| `G:project:detach`<br>`heap project detach` | 分离当前副本 | `heap host projects detach` | `—` | 改名：现有 project 管的是宿主注册表；释放 project 名称给工作区 | `repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L17` |
| `G:project:relocate`<br>`heap project relocate` | 迁移已登记副本位置 | `heap host projects relocate` | `—` | 改名：现有 project 管的是宿主注册表；释放 project 名称给工作区 | `repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L17` |
| `G:history:log`<br>`heap history log` | 列出私有历史 | `heap project history log` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_history.py:L142` |
| `G:history:status`<br>`heap history status` | 检查私有历史状态 | `heap project history status` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_history.py:L142` |
| `G:history:retry`<br>`heap history retry` | 重试待处理历史事务 | `heap project history retry` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_history.py:L142` |
| `G:history:diff`<br>`heap history diff` | 比较私有历史修订 | `heap project history diff` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_history.py:L144` |
| `G:history:commit`<br>`heap history commit` | 提交指定知识路径 | `heap project history commit` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_history.py:L145` |
| `G:history:restore`<br>`heap history restore` | 预览或应用路径恢复 | `heap project history restore` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_history.py:L148` |
| `G:integration:install`<br>`heap integration install` | 安装 host 集成 | `heap host integration install` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L198` |
| `G:integration:update`<br>`heap integration update` | 更新 host 集成 | `heap host integration update` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L198` |
| `G:integration:uninstall`<br>`heap integration uninstall` | 卸载 host 集成 | `heap host integration uninstall` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L198` |
| `G:integration:register`<br>`heap integration register` | 注册 host 集成模板 | `heap host integration register` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L198` |
| `G:integration:doctor`<br>`heap integration doctor` | 检查 host 集成 | `heap host integration doctor` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L198` |
| `G:integration:hook`<br>`heap integration hook` | 运行 host 上下文 hook | `heap host integration hook` | `—` | 改名：机器、集成与本机会话来源归 host | `repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L198` |
| `G:context:list`<br>`heap context list` | 列出上下文来源 | `heap project context list` | `heap context list` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L44` |
| `G:context:show`<br>`heap context show` | 读取选定上下文 | `heap project context show` | `heap context show` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L45` |
| `G:context:add`<br>`heap context add` | 创建上下文文档 | `heap project context add` | `heap context add` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L46` |
| `G:context:edit`<br>`heap context edit` | 在编辑器中编辑上下文 | `heap project context edit` | `heap context edit` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L47` |
| `G:context:doctor`<br>`heap context doctor` | 检查上下文来源 | `heap project context doctor` | `heap context doctor` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L48` |
| `G:context:remember`<br>`heap context remember` | 把任务记忆写入 MEMORY 或 DECISIONS | `heap project context remember` | `heap context remember` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L62` |
| `G:agreement:add`<br>`heap agreement add` | 新增约定 | `heap user agreement add` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:check`<br>`heap agreement check` | 按声明检查约定 | `heap user agreement check` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:list`<br>`heap agreement list` | 列出约定 | `heap user agreement list` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:show`<br>`heap agreement show` | 查看一条约定 | `heap user agreement show` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:update`<br>`heap agreement update` | 更新约定 | `heap user agreement update` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:revoke`<br>`heap agreement revoke` | 撤销约定 | `heap user agreement revoke` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:history`<br>`heap agreement history` | 查看约定历史 | `heap user agreement history` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:clear`<br>`heap agreement clear` | 清除本副本可验证约定 | `heap user agreement clear` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:summary`<br>`heap agreement summary` | 概览约定 | `heap user agreement summary` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L115` |
| `G:agreement:local:prepare`<br>`heap agreement local prepare` | 准备本机目标输入 | `heap user agreement local prepare` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L98` |
| `G:agreement:local:import`<br>`heap agreement local import` | 导入本机目标输入 | `heap user agreement local import` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L98` |
| `G:agreement:local:discard`<br>`heap agreement local discard` | 丢弃待处理目标输入 | `heap user agreement local discard` | `—` | 改名：用户管理的工作约定；其声明范围仍须显式区分 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L98` |
| `G:agreement:local:set`<br>`heap agreement local set` | 旧本机目标设置，当前不可用 | `—` | `—` | 移除：旧 adapter 当前固定不可用 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L98` |
| `G:agreement:local:resolve`<br>`heap agreement local resolve` | 旧本机目标解析，当前不可用 | `—` | `—` | 移除：旧 adapter 当前固定不可用 | `repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L98` |
| `G:private-convert:resume`<br>`heap private-convert resume` | 继续旧 private 转换 | `heap project private-convert resume` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_private_convert.py:L21` |
| `G:private-convert:rollback`<br>`heap private-convert rollback` | 回滚旧 private 转换 | `heap project private-convert rollback` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_private_convert.py:L21` |
| `G:task:mode`<br>`heap task mode` | 读取或设置任务模式 | `heap project task mode` | `heap task mode` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L844` |
| `G:task:create`<br>`heap task create` | 创建任务 | `heap project task create` | `heap task create` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L849` |
| `G:task:add-context`<br>`heap task add-context` | 追加任务 JSONL 上下文 | `heap project task context add` | `heap task context add` | 改名：集中任务上下文操作；直接调用方须迁移，参数与结果保持 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L884` |
| `G:task:validate`<br>`heap task validate` | 校验任务上下文清单 | `heap project task context validate` | `heap task context validate` | 改名：集中任务上下文操作；直接调用方须迁移，参数与结果保持 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L891` |
| `G:task:list-context`<br>`heap task list-context` | 列出任务上下文条目 | `heap project task context list` | `heap task context list` | 改名：集中任务上下文操作；直接调用方须迁移，参数与结果保持 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L895` |
| `G:task:start`<br>`heap task start` | 启动任务并绑定当前会话 | `heap project task start` | `heap task start` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L899` |
| `G:task:testing`<br>`heap task testing` | 读取或设置测试策略及证据 | `heap project task testing` | `heap task testing` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L912` |
| `G:task:current`<br>`heap task current` | 显示当前任务 | `heap project task current` | `heap task current` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L920` |
| `G:task:finish`<br>`heap task finish` | 清除当前任务指针 | `heap project task finish` | `heap task finish` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L927` |
| `G:task:set-branch`<br>`heap task set-branch` | 记录源分支 | `heap project task set-branch` | `heap task set-branch` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L930` |
| `G:task:set-base-branch`<br>`heap task set-base-branch` | 记录目标分支 | `heap project task set-base-branch` | `heap task set-base-branch` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L935` |
| `G:task:set-scope`<br>`heap task set-scope` | 设置任务范围 | `heap project task set-scope` | `heap task set-scope` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L940` |
| `G:task:set-meta`<br>`heap task set-meta` | 设置任务元数据 | `heap project task set-meta` | `heap task set-meta` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L945` |
| `G:task:rename`<br>`heap task rename` | 重命名任务并更新引用 | `heap project task rename` | `heap task rename` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L951` |
| `G:task:archive`<br>`heap task archive` | 归档任务 | `heap project task archive` | `heap task archive` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L961` |
| `G:task:list`<br>`heap task list` | 列出当前任务 | `heap project task list` | `heap task list` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L974` |
| `G:task:add-subtask`<br>`heap task add-subtask` | 关联子任务 | `heap project task add-subtask` | `heap task add-subtask` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L980` |
| `G:task:remove-subtask`<br>`heap task remove-subtask` | 解除子任务关联 | `heap project task remove-subtask` | `heap task remove-subtask` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L985` |
| `G:task:list-archive`<br>`heap task list-archive` | 列出归档任务 | `heap project task list-archive` | `heap task list-archive` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L990` |
| `G:task:init-context`<br>`heap task init-context` | 旧入口，仅输出移除提示并退出 2 | `—` | `—` | 移除：现状已仅输出移除提示；修正残留调用方 | `repo:packages/cli/src/templates/trellis/scripts/task.py:L811` |
| `G:todo:list`<br>`heap todo list` | 列出待处理想法 | `heap project todo list` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_todo.py:L240` |
| `G:todo:add`<br>`heap todo add` | 记录想法 | `heap project todo add` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_todo.py:L240` |
| `G:todo:done`<br>`heap todo done` | 标记想法已处理 | `heap project todo done` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_todo.py:L240` |
| `G:fork:init`<br>`heap fork init` | 初始化本地 fork 元数据 | `heap project fork init` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_fork.py:L691` |
| `G:fork:capture`<br>`heap fork capture` | 捕获本地历史 | `heap project fork capture` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_fork.py:L691` |
| `G:fork:review`<br>`heap fork review` | 对比本地与上游引用 | `heap project fork review` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_fork.py:L691` |
| `G:fork:decide`<br>`heap fork decide` | 记录某项决策 | `heap project fork decide` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_fork.py:L691` |
| `G:fork:sync-point`<br>`heap fork sync-point` | 确认同步点 | `heap project fork sync-point` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_fork.py:L691` |
| `G:unattended:init`<br>`heap unattended init` | 创建获批批次 | `heap project unattended init` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1224` |
| `G:unattended:next`<br>`heap unattended next` | 只读查看下一步 | `heap project unattended next` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1225` |
| `G:unattended:begin`<br>`heap unattended begin` | 认领步骤 | `heap project unattended begin` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1226` |
| `G:unattended:finish`<br>`heap unattended finish` | 记录已核对的步骤结果 | `heap project unattended finish` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1227` |
| `G:unattended:fail`<br>`heap unattended fail` | 记录失败 | `heap project unattended fail` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1228` |
| `G:unattended:block`<br>`heap unattended block` | 阻塞任务 | `heap project unattended block` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1229` |
| `G:unattended:resume`<br>`heap unattended resume` | 恢复已解除阻塞步骤 | `heap project unattended resume` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1230` |
| `G:unattended:revoke`<br>`heap unattended revoke` | 撤销批次 | `heap project unattended revoke` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L1231` |
| `G:blueprint:draft`<br>`heap blueprint draft` | 从已归档任务生成草稿 | `heap project blueprint draft` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_blueprint.py:L641` |
| `G:blueprint:export`<br>`heap blueprint export` | 导出审阅后的计划 | `heap project blueprint export` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_blueprint.py:L654` |
| `G:blueprint:import`<br>`heap blueprint import` | 导入计划 | `heap project blueprint import` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_blueprint.py:L664` |
| `G:blueprint:status`<br>`heap blueprint status` | 显示进度 | `heap project blueprint status` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_blueprint.py:L673` |
| `G:blueprint:done`<br>`heap blueprint done` | 记录里程碑完成 | `heap project blueprint done` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_blueprint.py:L680` |
| `G:config:list`<br>`heap config list` | 列出项目配置 | `heap project config list` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_config.py:L104` |
| `G:config:get`<br>`heap config get` | 读取项目配置 | `heap project config get` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_config.py:L105` |
| `G:config:explain`<br>`heap config explain` | 解释配置来源 | `heap project config explain` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_config.py:L107` |
| `G:config:set`<br>`heap config set` | 设置项目配置 | `heap project config set` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_config.py:L109` |
| `G:config:reset`<br>`heap config reset` | 重置项目配置 | `heap project config reset` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:packages/cli/src/templates/trellis/scripts/heap_config.py:L112` |
| `G:config:--user:list`<br>`heap config --user list` | 列出个人偏好候选 | `heap user config list` | `—` | 改名：个人偏好独立于项目配置；不自动生效 | `repo:packages/cli/src/commands/user-preferences.ts:L41` |
| `G:config:--user:get`<br>`heap config --user get` | 读取个人偏好 | `heap user config get` | `—` | 改名：个人偏好独立于项目配置；不自动生效 | `repo:packages/cli/src/commands/user-preferences.ts:L41` |
| `G:config:--user:explain`<br>`heap config --user explain` | 解释个人偏好 | `heap user config explain` | `—` | 改名：个人偏好独立于项目配置；不自动生效 | `repo:packages/cli/src/commands/user-preferences.ts:L41` |
| `G:config:--user:set`<br>`heap config --user set` | 设置个人偏好 | `heap user config set` | `—` | 改名：个人偏好独立于项目配置；不自动生效 | `repo:packages/cli/src/commands/user-preferences.ts:L41` |
| `G:config:--user:reset`<br>`heap config --user reset` | 重置个人偏好 | `heap user config reset` | `—` | 改名：个人偏好独立于项目配置；不自动生效 | `repo:packages/cli/src/commands/user-preferences.ts:L41` |
| `G:config:explain:--compare-user`<br>`heap config explain --compare-user` | 按明确选择的项目键及可选任务对比个人候选；不自动继承 | `heap project config explain --compare-user` | `—` | 改名：显式对比跨作用域来源；不改变继承 | `repo:packages/cli/src/commands/user-preferences.ts:L41` |
| `G:uninstall:--global`<br>`heap uninstall --global` | 卸载当前托管 CLI 与托管集成，保留项目和用户数据 | `heap host uninstall` | `—` | 改名：全局托管 CLI 清理归宿主，区别项目卸载 | `repo:packages/cli/src/cli/index.ts:L251` |
| `G:init:--private`<br>`heap init --private` | 初始化 External Private 项目 | `heap project init --private` | `heap init --private` | 保留：初始化工作区；project init 与根 init 固定映射 | `repo:packages/cli/src/cli/index.ts:L118` |
| `G:config:--user`<br>`heap config --user` | 个人偏好子树入口 | `heap user config` | `—` | 改名：个人偏好独立于项目配置；不自动生效 | `repo:packages/cli/src/commands/user-preferences.ts:L140` |

## 项目离线入口

| 唯一 ID / 现有入口 | 作用 | 规范候选 | 快捷候选 | 处置及理由 | 解析/注册证据 |
| --- | --- | --- | --- | --- | --- |
| `L:task`<br>`./.heap/bin/heap task` | 管理项目任务 | `heap project task` | `heap task` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/heap.py:L17` |
| `L:context`<br>`./.heap/bin/heap context` | 读取会话上下文或管理上下文文档 | `heap project context` | `heap context` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/heap.py:L18` |
| `L:session`<br>`./.heap/bin/heap session` | 记录项目会话 | `heap project session` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L19` |
| `L:journal`<br>`./.heap/bin/heap journal` | session 的同义入口 | `heap project session` | `—` | 合并：journal 与 session 当前共享入口和参数 | `repo:.heap/scripts/heap.py:L20` |
| `L:developer`<br>`./.heap/bin/heap developer` | 初始化项目开发者身份 | `heap project developer` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L21` |
| `L:workflow`<br>`./.heap/bin/heap workflow` | 输出项目 .heap/workflow.md 原始字节 | `heap project workflow` | `heap workflow` | 改名：裸命令语义冲突；将离线读取作为共同默认，将全局模板选择移到明确子命令 | `repo:.heap/scripts/heap.py:L156` |
| `L:todo`<br>`./.heap/bin/heap todo` | 管理项目想法 | `heap project todo` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L23` |
| `L:handoff`<br>`./.heap/bin/heap handoff` | 准备任务交接 | `heap project handoff` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L23` |
| `L:continue`<br>`./.heap/bin/heap continue` | 读取任务交接 | `heap project continue` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L23` |
| `L:fork`<br>`./.heap/bin/heap fork` | 跟踪本地 fork 变更 | `heap project fork` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L23` |
| `L:blueprint`<br>`./.heap/bin/heap blueprint` | 可复用项目计划 | `heap project blueprint` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L23` |
| `L:unattended`<br>`./.heap/bin/heap unattended` | 已授权批次状态与检查点 | `heap project unattended` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap.py:L23` |
| `L:config`<br>`./.heap/bin/heap config` | 仅查询或修改项目配置；个人偏好及比较需已安装 CLI | `heap project config` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_config.py:L82` |
| `L:task:mode`<br>`./.heap/bin/heap task mode` | 读取或设置任务模式 | `heap project task mode` | `heap task mode` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L841` |
| `L:task:create`<br>`./.heap/bin/heap task create` | 创建任务 | `heap project task create` | `heap task create` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L846` |
| `L:task:add-context`<br>`./.heap/bin/heap task add-context` | 追加任务 JSONL 上下文 | `heap project task context add` | `heap task context add` | 改名：集中任务上下文操作；直接调用方须迁移，参数与结果保持 | `repo:.heap/scripts/task.py:L881` |
| `L:task:validate`<br>`./.heap/bin/heap task validate` | 校验任务上下文清单 | `heap project task context validate` | `heap task context validate` | 改名：集中任务上下文操作；直接调用方须迁移，参数与结果保持 | `repo:.heap/scripts/task.py:L888` |
| `L:task:list-context`<br>`./.heap/bin/heap task list-context` | 列出任务上下文条目 | `heap project task context list` | `heap task context list` | 改名：集中任务上下文操作；直接调用方须迁移，参数与结果保持 | `repo:.heap/scripts/task.py:L892` |
| `L:task:start`<br>`./.heap/bin/heap task start` | 启动任务并绑定当前会话 | `heap project task start` | `heap task start` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L896` |
| `L:task:testing`<br>`./.heap/bin/heap task testing` | 读取或设置测试策略及证据 | `heap project task testing` | `heap task testing` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L909` |
| `L:task:current`<br>`./.heap/bin/heap task current` | 显示当前任务 | `heap project task current` | `heap task current` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L917` |
| `L:task:finish`<br>`./.heap/bin/heap task finish` | 清除当前任务指针 | `heap project task finish` | `heap task finish` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L924` |
| `L:task:set-branch`<br>`./.heap/bin/heap task set-branch` | 记录源分支 | `heap project task set-branch` | `heap task set-branch` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L927` |
| `L:task:set-base-branch`<br>`./.heap/bin/heap task set-base-branch` | 记录目标分支 | `heap project task set-base-branch` | `heap task set-base-branch` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L932` |
| `L:task:set-scope`<br>`./.heap/bin/heap task set-scope` | 设置任务范围 | `heap project task set-scope` | `heap task set-scope` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L937` |
| `L:task:set-meta`<br>`./.heap/bin/heap task set-meta` | 设置任务元数据 | `heap project task set-meta` | `heap task set-meta` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L942` |
| `L:task:rename`<br>`./.heap/bin/heap task rename` | 重命名任务并更新引用 | `heap project task rename` | `heap task rename` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L948` |
| `L:task:archive`<br>`./.heap/bin/heap task archive` | 归档任务 | `heap project task archive` | `heap task archive` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L958` |
| `L:task:list`<br>`./.heap/bin/heap task list` | 列出当前任务 | `heap project task list` | `heap task list` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L971` |
| `L:task:add-subtask`<br>`./.heap/bin/heap task add-subtask` | 关联子任务 | `heap project task add-subtask` | `heap task add-subtask` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L977` |
| `L:task:remove-subtask`<br>`./.heap/bin/heap task remove-subtask` | 解除子任务关联 | `heap project task remove-subtask` | `heap task remove-subtask` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L982` |
| `L:task:list-archive`<br>`./.heap/bin/heap task list-archive` | 列出归档任务 | `heap project task list-archive` | `heap task list-archive` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/task.py:L987` |
| `L:task:init-context`<br>`./.heap/bin/heap task init-context` | 旧入口，仅输出移除提示并退出 2 | `—` | `—` | 移除：现状已仅输出移除提示；修正残留调用方 | `repo:.heap/scripts/task.py:L808` |
| `L:context:list`<br>`./.heap/bin/heap context list` | 列出上下文来源 | `heap project context list` | `heap context list` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/common/context_cli.py:L44` |
| `L:context:show`<br>`./.heap/bin/heap context show` | 读取选定上下文 | `heap project context show` | `heap context show` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/common/context_cli.py:L45` |
| `L:context:add`<br>`./.heap/bin/heap context add` | 创建上下文文档 | `heap project context add` | `heap context add` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/common/context_cli.py:L46` |
| `L:context:edit`<br>`./.heap/bin/heap context edit` | 在编辑器中编辑上下文 | `heap project context edit` | `heap context edit` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/common/context_cli.py:L47` |
| `L:context:doctor`<br>`./.heap/bin/heap context doctor` | 检查上下文来源 | `heap project context doctor` | `heap context doctor` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/common/context_cli.py:L48` |
| `L:context:remember`<br>`./.heap/bin/heap context remember` | 把任务记忆写入 MEMORY 或 DECISIONS | `heap project context remember` | `heap context remember` | 保留：项目任务/上下文；根快捷映射整棵对应子树 | `repo:.heap/scripts/common/context_cli.py:L62` |
| `L:todo:list`<br>`./.heap/bin/heap todo list` | 列出待处理想法 | `heap project todo list` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_todo.py:L240` |
| `L:todo:add`<br>`./.heap/bin/heap todo add` | 记录想法 | `heap project todo add` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_todo.py:L240` |
| `L:todo:done`<br>`./.heap/bin/heap todo done` | 标记想法已处理 | `heap project todo done` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_todo.py:L240` |
| `L:fork:init`<br>`./.heap/bin/heap fork init` | 初始化本地 fork 元数据 | `heap project fork init` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_fork.py:L691` |
| `L:fork:capture`<br>`./.heap/bin/heap fork capture` | 捕获本地历史 | `heap project fork capture` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_fork.py:L691` |
| `L:fork:review`<br>`./.heap/bin/heap fork review` | 对比本地与上游引用 | `heap project fork review` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_fork.py:L691` |
| `L:fork:decide`<br>`./.heap/bin/heap fork decide` | 记录某项决策 | `heap project fork decide` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_fork.py:L691` |
| `L:fork:sync-point`<br>`./.heap/bin/heap fork sync-point` | 确认同步点 | `heap project fork sync-point` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_fork.py:L691` |
| `L:unattended:init`<br>`./.heap/bin/heap unattended init` | 创建获批批次 | `heap project unattended init` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L679` |
| `L:unattended:next`<br>`./.heap/bin/heap unattended next` | 只读查看下一步 | `heap project unattended next` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L680` |
| `L:unattended:begin`<br>`./.heap/bin/heap unattended begin` | 认领步骤 | `heap project unattended begin` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L681` |
| `L:unattended:finish`<br>`./.heap/bin/heap unattended finish` | 记录已核对的步骤结果 | `heap project unattended finish` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L682` |
| `L:unattended:fail`<br>`./.heap/bin/heap unattended fail` | 记录失败 | `heap project unattended fail` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L683` |
| `L:unattended:block`<br>`./.heap/bin/heap unattended block` | 阻塞任务 | `heap project unattended block` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L684` |
| `L:unattended:resume`<br>`./.heap/bin/heap unattended resume` | 恢复已解除阻塞步骤 | `heap project unattended resume` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L685` |
| `L:unattended:revoke`<br>`./.heap/bin/heap unattended revoke` | 撤销批次 | `heap project unattended revoke` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_unattended.py:L686` |
| `L:blueprint:draft`<br>`./.heap/bin/heap blueprint draft` | 从已归档任务生成草稿 | `heap project blueprint draft` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_blueprint.py:L641` |
| `L:blueprint:export`<br>`./.heap/bin/heap blueprint export` | 导出审阅后的计划 | `heap project blueprint export` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_blueprint.py:L654` |
| `L:blueprint:import`<br>`./.heap/bin/heap blueprint import` | 导入计划 | `heap project blueprint import` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_blueprint.py:L664` |
| `L:blueprint:status`<br>`./.heap/bin/heap blueprint status` | 显示进度 | `heap project blueprint status` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_blueprint.py:L673` |
| `L:blueprint:done`<br>`./.heap/bin/heap blueprint done` | 记录里程碑完成 | `heap project blueprint done` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_blueprint.py:L680` |
| `L:config:list`<br>`./.heap/bin/heap config list` | 列出项目配置 | `heap project config list` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_config.py:L104` |
| `L:config:get`<br>`./.heap/bin/heap config get` | 读取项目配置 | `heap project config get` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_config.py:L105` |
| `L:config:explain`<br>`./.heap/bin/heap config explain` | 解释配置来源 | `heap project config explain` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_config.py:L107` |
| `L:config:set`<br>`./.heap/bin/heap config set` | 设置项目配置 | `heap project config set` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_config.py:L109` |
| `L:config:reset`<br>`./.heap/bin/heap config reset` | 重置项目配置 | `heap project config reset` | `—` | 改名：项目工作区、任务状态或项目维护归 project | `repo:.heap/scripts/heap_config.py:L112` |

## 直接脚本、内部协议和帮助形式

| 唯一 ID / 现有入口 | 作用 | 规范候选 | 快捷候选 | 处置及理由 | 解析/注册证据 |
| --- | --- | --- | --- | --- | --- |
| `A:G:bare`<br>`heap` | 显示项目、安装和推荐操作的本地概览 | `入口概览（非对象）` | `—` | 保留：裸入口只用于发现，不构成第四个对象 | `repo:packages/cli/src/cli/index.ts:L464` |
| `A:G:help`<br>`heap -h\|--help [--user\|--project]` | 显示完整或指定范围帮助 | `入口帮助（非对象）` | `—` | 保留：按明确范围浏览 | `repo:packages/cli/src/cli/help.ts:L180` |
| `A:G:topic`<br>`heap help <command>` | 命令主题帮助 | `入口帮助（非对象）` | `—` | 保留：手写 runtime/mem 和 Commander 路由各自处理 | `repo:packages/cli/src/cli/index.ts:L73` |
| `A:G:version`<br>`heap -v\|--version` | 输出已安装 CLI 版本 | `入口版本（非对象）` | `—` | 保留：版本查询独立于项目运行时 | `repo:packages/cli/src/cli/index.ts:L87` |
| `A:L:bare`<br>`./.heap/bin/heap` | 输出离线命令帮助 | `入口帮助（非对象）` | `—` | 保留：维持离线能力明确 | `repo:.heap/scripts/heap.py:L196` |
| `A:L:help`<br>`./.heap/bin/heap -h\|--help` | 输出项目离线帮助 | `入口帮助（非对象）` | `—` | 保留：提供离线发现 | `repo:.heap/scripts/heap.py:L196` |
| `A:L:topic`<br>`./.heap/bin/heap help <command>` | 把 help 前缀转为子命令帮助 | `入口帮助（非对象）` | `—` | 保留：按已实现的转发提供帮助 | `repo:.heap/scripts/heap.py:L194` |
| `A:L:version`<br>`./.heap/bin/heap -V\|--version` | 输出离线运行时版本 | `入口版本（非对象）` | `—` | 保留：与已安装版本单独核实 | `repo:.heap/scripts/heap.py:L199` |
| `D:windows`<br>`.heap\bin\heap.cmd <command>` | Windows 离线启动器；依次寻找 py.exe、python.exe | `heap project 对应命令` | `—` | 保留：同一项目离线分发；Windows 未实测 | `repo:.heap/bin/heap.cmd:L1` |
| `D:script:task.py`<br>`python3 .heap/scripts/task.py [args...]` | 任务子解析器，含 19 个子命令和已移除 init-context 提示 | `heap project task` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/task.py:L803` |
| `D:script:get_context.py`<br>`python3 .heap/scripts/get_context.py [args...]` | 会话上下文与文档子解析器 | `heap project context` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/get_context.py:L12` |
| `D:script:add_session.py`<br>`python3 .heap/scripts/add_session.py [args...]` | 会话记录，--title 必填 | `heap project session` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/add_session.py:L1487` |
| `D:script:init_developer.py`<br>`python3 .heap/scripts/init_developer.py [args...]` | 按首个参数初始化开发者 | `heap project developer` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/init_developer.py:L25` |
| `D:script:get_developer.py`<br>`python3 .heap/scripts/get_developer.py [附加参数被忽略]` | 读取开发者名；有值输出名称，缺失则报错 | `heap project identity show` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/get_developer.py:L15` |
| `D:script:heap.py`<br>`python3 .heap/scripts/heap.py [args...]` | 本地分发器；--distribution 是内部模式 | `入口与内部分发协议` | `—` | 保留：普通项目命令执行根定位与收据检查；帮助、版本和 distribution 使用不同分支。 | `repo:.heap/scripts/heap.py:L187` |
| `D:script:heap_blueprint.py`<br>`python3 .heap/scripts/heap_blueprint.py [args...]` | 计划草稿、导出、导入、状态和完成 | `heap project blueprint` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/heap_blueprint.py:L691` |
| `D:script:heap_config.py`<br>`python3 .heap/scripts/heap_config.py [args...]` | 项目配置读取、解释和修改 | `heap project config` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/heap_config.py:L82` |
| `D:script:heap_fork.py`<br>`python3 .heap/scripts/heap_fork.py [args...]` | 本地 fork 跟踪 | `heap project fork` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/heap_fork.py:L691` |
| `D:script:heap_history.py`<br>`python3 .heap/scripts/heap_history.py [args...]` | 私有历史：log/status/retry/diff/commit/restore | `heap project history` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/heap_history.py:L139` |
| `D:script:heap_todo.py`<br>`python3 .heap/scripts/heap_todo.py [args...]` | 项目想法 list/add/done | `heap project todo` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/heap_todo.py:L240` |
| `D:script:heap_unattended.py`<br>`python3 .heap/scripts/heap_unattended.py [args...]` | 已授权批次 8 种检查点操作 | `heap project unattended` | `—` | 改名：迁移时以该脚本自己的解析器和副作用为准；不将直调与 launcher 无条件视为等价。 | `repo:.heap/scripts/heap_unattended.py:L666` |
| `D:template:doctor`<br>`python3 <installed>/dist/templates/trellis/scripts/heap_doctor.py [directory]` | 存储只读诊断辅助入口 | `heap host doctor storage` | `—` | 改名：正式入口由 TS 注入元数据并选择受信 Python；直接脚本不完全等价 | `repo:packages/cli/src/templates/trellis/scripts/heap_doctor.py:L1959` |
| `D:hook:linear:create`<br>`python3 .heap/scripts/hooks/linear_sync.py create` | 创建或关联 Linear issue | `heap host integration linear create` | `—` | 改名：可选生命周期适配器使用外部 linearis；迁移必须审查授权与 task.json 写入 | `repo:.heap/scripts/hooks/linear_sync.py:L229` |
| `D:hook:linear:start`<br>`python3 .heap/scripts/hooks/linear_sync.py start` | 将 issue 更新为 In Progress 并同步 PRD | `heap host integration linear start` | `—` | 改名：可选生命周期适配器使用外部 linearis；迁移必须审查授权与 task.json 写入 | `repo:.heap/scripts/hooks/linear_sync.py:L229` |
| `D:hook:linear:archive`<br>`python3 .heap/scripts/hooks/linear_sync.py archive` | 将 issue 更新为 Done | `heap host integration linear archive` | `—` | 改名：可选生命周期适配器使用外部 linearis；迁移必须审查授权与 task.json 写入 | `repo:.heap/scripts/hooks/linear_sync.py:L229` |
| `D:hook:linear:sync`<br>`python3 .heap/scripts/hooks/linear_sync.py sync` | 把任务 PRD 同步为 issue 描述 | `heap host integration linear sync` | `—` | 改名：可选生命周期适配器使用外部 linearis；迁移必须审查授权与 task.json 写入 | `repo:.heap/scripts/hooks/linear_sync.py:L229` |
| `D:distribution:init-private`<br>`python3 -IS <installed>/dist/templates/trellis/scripts/heap.py --distribution init-private` | 私有初始化内部通道 | `内部协议：project init / project uninstall` | `—` | 保留：仅发行器内部使用，不作为公共快捷 | `repo:packages/cli/src/templates/trellis/scripts/heap.py:L200` |
| `D:distribution:init-check`<br>`python3 -IS <installed>/dist/templates/trellis/scripts/heap.py --distribution init-check` | Shared 初始化前身份检查 | `内部协议：project init / project uninstall` | `—` | 保留：仅发行器内部使用，不作为公共快捷 | `repo:packages/cli/src/templates/trellis/scripts/heap.py:L200` |
| `D:distribution:uninstall-detach`<br>`python3 -IS <installed>/dist/templates/trellis/scripts/heap.py --distribution uninstall-detach` | 基于明确绑定分离副本 | `内部协议：project init / project uninstall` | `—` | 保留：仅发行器内部使用，不作为公共快捷 | `repo:packages/cli/src/templates/trellis/scripts/heap.py:L200` |
| `D:distribution:minimal`<br>`heap context --minimal ...` | 内部最小上下文协议 | `heap host integration protocol context-minimal` | `—` | 保留：内部协议与普通 context 分离；调用方为 heap_integration.py:104，避免公共快捷树出现仅一侧支持的隐藏分支。 | `repo:packages/cli/src/templates/trellis/scripts/heap.py:L240` |
| `D:distribution:raw`<br>`python3 -IS <runtime>/heap.py --distribution <group> ...` | 发行器直接调用 Python 分发协议 | `内部协议` | `—` | 保留：对应 group 源码和分发器，禁止当成无条件等价的用户快捷 | `repo:packages/cli/src/templates/trellis/scripts/heap.py:L188` |
| `A:G:private-recovery-flags`<br>`heap private-convert --resume\|--rollback` | 旧私有转换恢复；与相应位置动作互斥 | `heap project private-convert resume\|rollback` | `—` | 改名：位置动作及 flag 同属旧恢复路径，调用方需迁移 | `repo:packages/cli/src/templates/trellis/scripts/heap_private_convert.py:L21` |
| `A:G:mem-help`<br>`heap mem help\|--help` | 显示 mem 手写解析器的共同帮助 | `heap host mem help` | `—` | 保留：手写 parser 与 Commander 帮助不同 | `repo:packages/cli/src/commands/mem.ts:L490` |
| `D:local-distribution:probe`<br>`./.heap/bin/heap --distribution probe ...` | 项目身份 JSON | `project probe` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:project`<br>`./.heap/bin/heap --distribution project ...` | 项目注册表内部子树 | `host projects` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:integration`<br>`./.heap/bin/heap --distribution integration ...` | 宿主集成内部子树 | `host integration` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:history`<br>`./.heap/bin/heap --distribution history ...` | 私有历史内部子树 | `project history` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:convert`<br>`./.heap/bin/heap --distribution convert ...` | Shared/Private 转换内部入口 | `project convert` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:private-convert`<br>`./.heap/bin/heap --distribution private-convert ...` | 旧 private 转换内部入口 | `project private-convert` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:init-private`<br>`./.heap/bin/heap --distribution init-private ...` | 私有初始化内部入口 | `内部协议：project init` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:init-check`<br>`./.heap/bin/heap --distribution init-check ...` | 初始化前检查内部入口 | `内部协议：project init` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:uninstall-detach`<br>`./.heap/bin/heap --distribution uninstall-detach ...` | 按绑定分离副本内部入口 | `内部协议：project uninstall` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L202` |
| `D:local-distribution:context:--minimal`<br>`./.heap/bin/heap --distribution context --minimal ...` | 最小上下文内部入口 | `host integration protocol context-minimal` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/heap.py:L238` |
| `D:module:paths`<br>`PYTHONPATH=.heap/scripts python3 -m common.paths` | 调试输出项目根、开发者、任务和工作区路径 | `内部诊断 / project context` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/common/paths.py:L547` |
| `D:module:task_utils`<br>`PYTHONPATH=.heap/scripts python3 -m common.task_utils` | 调试输出任务路径和解析结果 | `内部诊断 / project context` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/common/task_utils.py:L497` |
| `D:module:developer`<br>`PYTHONPATH=.heap/scripts python3 -m common.developer` | 调试输出开发者信息 | `内部诊断 / project context` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/common/developer.py:L201` |
| `D:module:task_queue`<br>`PYTHONPATH=.heap/scripts python3 -m common.task_queue` | 调试输出任务统计及待处理任务 | `内部诊断 / project context` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/common/task_queue.py:L182` |
| `D:module:git_context`<br>`PYTHONPATH=.heap/scripts python3 -m common.git_context` | 运行会话上下文主解析器 | `内部诊断 / project context` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:.heap/scripts/common/git_context.py:L135` |
| `D:source-bin`<br>`node packages/cli/bin/heap.js [args...]` | 源码树 JS 启动器，导入 packages/cli/dist/cli/index.js | `对应的 user/host/project 命令` | `—` | 保留：仅内部或诊断入口；迁移前核对实际调用方与隔离边界。 | `repo:packages/cli/bin/heap.js:L1` |
