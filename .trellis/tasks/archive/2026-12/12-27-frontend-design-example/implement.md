# 实施与验收
1. 在 loader 契约就绪后逐项验证工具的隔离安装与探测。先验证高风险的 gstack 和 Impeccable 写入行为，再组合资源与阶段规则。记录版本、授权及恢复方法。
2. 在 marketplace/packs/frontend-design 编写示例和作者说明。复制到本地改名验证，检查分发物不依赖源码路径。
3. 执行 pnpm --filter @sparkuru/heap test pack startup-context，检查启动开销和已有项目规则。分别用隔离 Shared、Private 记录 git status --short --untracked-files=all 和含忽略文件的目录快照。
4. 在临时 Git 项目以真实 Codex 完成带交互的页面，验证一次浏览器操作和结果。随后小改按钮、普通问答、禁用浏览器并复测缺项。保留可复核记录，不记录凭据。失败时停用本次示例，保留原项目配置并记录未验项。

## 验收结果
已通过，提交 267d4ad7。集成证据与实机范围见[父任务验收记录](../12-27-heap-frontend-pack/acceptance.md)。
