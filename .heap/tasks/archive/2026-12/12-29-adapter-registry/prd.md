# P4.2d 离线资源目录

## 目标

通过显式注册的本地资源索引离线选择工作流与规范。

## 现状

packages/cli/src/utils/template-fetcher.ts:595 探测远程索引，utils/workflow-resolver.ts:426 解析工作流，commands/init-extension-specs.ts:101 支持本地规范，commands/private-assets.ts:492 负责 Private 资产。以上短路径相对 packages/cli/src。

## 需求

- D1 作者可分发一个本地索引，声明可用的工作流与规范。用户能按资源种类离线浏览与选取。
- D2 保留内置、已有 Git Registry 和直接 ext 引用的解析语义，限定来源失败不得隐式联网。
- D3 提供四类可复制的作者示例、兼容说明和最小 README 入口，验证多适配器组合。

## 验收条件

- [ ] D1 注册本地镜像后移走来源，在 Shared 和 Private 离线按类型列出并分别初始化工作流和规范。
- [ ] D2 未知资源、重复别名、跨类型引用、循环、缺文件和版本漂移安全失败，旧快照保留。与同名内置或 Git 来源不会串用。
- [ ] D3 已应用副本在注销后可用。按指南在发行包外完成组合示例，未选条目无副作用，原 P4.1 示例仍可用。
