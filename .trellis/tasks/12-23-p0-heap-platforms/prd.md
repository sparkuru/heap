# [P0] 六平台维护与安全卸载

保留六平台和项目自定义集成，收尾模板一致性、过期引用与卸载。

## 建议实现路径（待定）

核对 init 写入与 update 收集清单，保留必要平台差异。检查分发文档、Codex 模型覆盖、受管块写入和文件元数据限制。

## 验收结果

- [x] 仅自定义平台也可初始化，更新保留用户文件、退役平台记录与 Codex 模型配置。
- [x] 卸载仅移除框架目录和 AGENTS.md 受管块，保留其他内容及平台目录，无法安全替换时不部分删除。

## 已确认 15

统一检查安装和更新的受管文件清单，保留自定义平台能力，不扩展插件系统。卸载只清理框架拥有的内容。

[集中决策](../12-23-p0-p5-heap-roadmap/decisions.md) · 来源 [07-23-codex-inline-default-agent-model](../archive/2026-12/07-23-codex-inline-default-agent-model/prd.md)、[08-06-converge-platform-templates](../archive/2026-12/08-06-converge-platform-templates/prd.md)、[08-06-purge-stale-references](../archive/2026-12/08-06-purge-stale-references/prd.md)、[12-07-six-core-platforms](../archive/2026-12/12-07-six-core-platforms/prd.md)
