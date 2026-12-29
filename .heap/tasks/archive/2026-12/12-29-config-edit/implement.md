# 执行和验收计划

- [x] 批准后启动任务，复核 testing、绑定和分支。MA 按 catrice 当前默认调度 SA 编码和测试，另行复核。
- [x] 实现单键编辑、风险判断及 JSON，接入两种存储模式。补充文档与契约，同步入口及收据。
- [x] SA 覆盖六键合法与非法值、显式同值、无变化、嵌套键、注释、CRLF、引号、未知字段、错误输入与原子失败。检查已有查询和任务命令。
- [x] MA 用 /tmp 隔离 Git 仓库验证新旧项目、Shared 及 Private。对照 get/list/explain 和 task mode/testing。检查真实 TTY 拒绝、接受与确认期间文件变化，非交互和 JSON 无阻塞。验证业务 Git、私有历史与工作树隔离。
- [x] 复核完整 diff，缺陷交原作业返工。按顺序执行 pnpm lint、pnpm typecheck、pnpm build，再按共享模块改动范围执行测试，避免并发重建。验证源码树外发行包、本机开发入口与版本。
- [x] 记录证据，提交、归档、Journal、合入本地 main。无远端操作。
