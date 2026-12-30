# P3.1 验收

功能提交 `c929e1ce`。catrice 作业 `12-30-user-preferences-impl` 负责命令、帮助和文档，`12-30-user-preferences-store` 负责存储与原子写入，`12-30-user-preferences-check` 独立只读审查。两项实现均接续原作业修正，MA 独立核验。

- 正式 Linux x64 包在源码树外隔离安装、开发入口接管及升级通过。提交后根目录 pnpm build 完成，开发链接经 current 指向 c929e1cea488，版本 0.6.17。隔离升级保留个人库和项目文件哈希。
- 临时 Git 仓库验证首次初始化、已有 Shared、本地克隆、旧 Private 和 External Private，含无 Git 标记的 Private。第二用户未设置，查询不创建个人目录。普通项目配置 JSON、任务文件、私有历史和业务树保持原样。跟踪普通配置与 startup 未见个人文件访问。
- 项目 normal、任务覆盖 focused 与个人 focused 返回 same，来源仍为 task_override。项目 learning、任务快照 development 和个人 creative 返回 different。项目或任务 skip 可对照，个人 skip 和作用域混用被拒绝。真实只读 Codex 根据隔离包返回的 JSON 与实际项目文件解释来源，未创建或绑定任务。
- 并发不同键均保留，文件权限 0600，同值设置及重复重置不改写。损坏、重复键、未知版本、链接和工作树重合均安全拒绝。首次验收发现用户库自身为工作树时误写，以及调试事件额外写入，修复后原场景复验通过。项目 PATH 前置不可用解释器、错误 PYTHONHOME 不影响个人更新。用户目录内的解释器可用于非 Git Private 项目对照。
- pnpm lint、pnpm typecheck、暂存检查及完整回归通过，core 347 通过、1 跳过，CLI 3345 通过。已核对提交与验收源码一致。测试结果见 testing.json。

个人值只作候选。写入需要 Linux ext 系列或 tmpfs 与可信系统 Python 3.9+。Windows 无法验证所有权时拒绝个人操作。异常遗留锁需人工检查，不自动接管。无标记项目的解释器排除范围较保守。跨平台能力以配置指南为准。
