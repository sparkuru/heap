# [P1] 统一 heap 命令和 .heap 目录

新安装仅提供 heap 命令，所有项目运行数据以 .heap/ 为根。

## 实现路径

先盘点二进制入口、路径常量，再同步生成模板、脚本、技能、钩子和帮助。旧项目交给 migration。

## 验收

- [x] 全新目录能用 heap 完成初始化、任务读写与更新，无需 trellis 命令。
- [x] 发现旧目录或双目录时不静默覆盖、不隐式迁移。

## 已确认 02

只提供 heap 和 .heap/，包名 @sparkuru/heap 与 @sparkuru/heap-core。保留环境变量和配置键。暂停联网自升级及版本探测，保留本地 update。 保留用户主目录的频道与恢复备份位置。

[集中决策](../../../12-23-p0-p5-heap-roadmap/decisions.md) · 来源 [README](../../../../../readme.md)
