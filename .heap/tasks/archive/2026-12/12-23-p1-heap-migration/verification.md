# 2026-12-24 · implemented · bda3e818

catrice p1-migrate-impl 第 2 轮通过，独立审查 p1-migrate-review 第 1 轮。备份与缺失依赖采用无覆盖发布，实测继承 ACL 的文件为 0600。原子替换仅支持现有 Linux 已验证文件系统，需要 python3、flock 和 renameat2。见 [迁移指南](../../../../../MIGRATION.md)。

MA 在 /tmp/heap-p1-accept.m9sTcb 分别从 0.6.17 原版和改名前 fork 构建 CLI，生成 Claude/Codex 项目。两者均可迁移、重复执行、读取原会话。回滚比对 174 和 175 份文件、HEAD 和索引。新编辑引发冲突时保持原状。重建 CLI 期间一次回滚缺少辅助脚本，构建完成后重试恢复。复现默认 ACL 与 umask 不一致后修复，重新验证迁移、回滚、0600 备份及 JSONL 大整数。fork 更新保留配置和用户段落。

定向 19 项通过。pnpm build、lint、typecheck 通过。LC_ALL=C LANGUAGE=C pnpm test 的 core 343 通过、1 跳过，CLI 2026 通过。未验证其他宿主实机或非 Linux 自动迁移。当前开发仓库未迁移。
