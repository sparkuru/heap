# 实施与独立验收

- [x] 审批后启动任务、复核上下文及 testing，建立本地工作分支。MA 按 catrice 默认配置探测并派发，SA 负责代码、测试、模板同步和文档。
- [x] 接入运行时与帮助，完成六键查询、任务对照、诊断和 JSON 契约。对照 P1.0 运行时证据审查。若读取器会写入，改用无副作用路径。
- [x] SA 验证类型、来源、显式同值、继承、无效值、路径越界及兼容性。MA 独立复核 diff 和输出，问题交原作业返工。
- [x] MA 在 /tmp 隔离 Git 和用户目录验证 Shared、Private、空仓和已有代码，比较 task mode/testing 与查询，检查绑定、文件及 Git 状态。核对本地入口、安装包和旧项目帮助，确认 startup 无新增读取。
- [x] 按实际改动执行 pnpm lint、pnpm typecheck、相关测试，共享模块变更执行 pnpm test。执行根 pnpm build，核对开发链接与 heap --version。失败保留可用构建。
- [x] 记录证据、检查 spec，提交、归档、Journal、合回本地 main。无远端操作。
