# 授权验收

OpenCode 作业 `finish-permissions-guidance` 负责模板与测试。复核后补齐 TDD 和 Channel 工作流、独立操作授权及批次限制。MA 比对三套内置源与分发模板，内容一致。

- `finish-permissions-live` 在临时 Shared 仓库中收到一次提交并归档的请求。MA 核对实际 Git 历史，依次只包含业务文档、当前任务归档、开发者日志与索引，日志只引用业务提交。任务 completed，工作区干净。
- 旧项目同版本更新刷新工作流及 Codex、OpenCode 收尾模板，自定义 AGENTS.md 保持原样。
- CLI 对照检查使用未改动的记账脚本。关闭自动提交时归档和日志仅落盘，无关暂存内容完全保留。Private 两项记录均在外部知识目录，业务仓库没有新增提交或文件。
- 77 项工作流、宿主、归档与日志测试通过。lint、类型检查、根构建及本机 CLI 入口通过。
