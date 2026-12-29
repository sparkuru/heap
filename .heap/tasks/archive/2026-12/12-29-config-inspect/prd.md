# P1.1 查询项目配置并解释生效来源

## 目标
用户和 Agent 能按需确认项目默认行为，辨别来源和实际作用范围，无需打开配置文件或创建任务。

## 需求与验收
- heap config 与 heap config list 等价。get <key> 便于取值，explain <key> 说明默认值、来源、生效时间、影响范围和已有调整入口。均支持 --json。
- 仅展示 task_mode、testing_policy、codex.dispatch_mode、session_auto_commit、session_commit_message、max_journal_lines。显式同值与缺省可区分。
- 默认只看项目。可用 --task <目录名> 对照指定任务的模式快照和测试策略，保留项目值。无效任务不得伪装成继承，查询不改变绑定。
- 解释 Journal 和归档共用设置、单次跳过、任务类型例外和 Git 目标。派工偏好不代表宿主能力或授权。
- Shared 与 External Private 提供一致语义。无配置、无项目、非法值、不可读取、未知键均给出可判断结果，不静默误报或输出其他配置。
- 不新增常规 startup 读取、初始化提问、配置写入、宿主调用或网络访问。排除 set/reset、偏好合并、拆分提交开关和策略变更。
