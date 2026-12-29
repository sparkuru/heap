# P1.2 修改和重置项目配置并提示影响

## 目标
用户和 Agent 可按单个键调整 P1.1 已支持的六项项目默认值，了解生效时间、写入范围和恢复默认的后果。

## 需求与验收
- 支持 heap config set <key> <value> 和 heap config reset <key>。只修改项目级 task_mode、testing_policy、codex.dispatch_mode、session_auto_commit、session_commit_message、max_journal_lines。拒绝 --task 写入、未知键和无效值。
- set 显式写入与内置默认相同的值也应显示 project 来源。reset 移除显式覆盖。重复相同设置或重置不存在的键保持文件不变，不凭空建文件。
- 告知变更前后值、来源、作用范围和生效时机。开启自动提交、切换到 skip 或重新启用自动委派时先说明影响并确认。非交互不得挂起。取消或失败保留原配置。
- 保留注释、无关设置、换行风格和任务快照。拒绝有歧义的编辑和覆盖确认期间的外部修改。结果可通过 P1.1 回读验证。
- Shared 只改项目配置，Private 仅写独立知识库并遵循既有历史机制。保留查询只读、启动开销和初始化交互。不得触发业务 Git 提交、宿主操作、依赖安装或授予执行权限。

## 范围外
个人偏好、批量设置或全部重置、Preset、拆分 Journal 与归档开关、任意 YAML 编辑、迁移旧存储模式。
