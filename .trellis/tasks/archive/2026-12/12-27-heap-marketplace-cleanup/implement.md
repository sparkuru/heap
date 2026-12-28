# 实施与检查
1. 核对构建产物、默认来源调用点、索引读取及旧测试夹具，记录已有项目文件基线。
2. 接入本地工作流、清理隐式来源及提示，移除指定目录和索引项，更新文档。验证打包缺件时明确报错。
3. 执行 init.integration、private-assets、template-fetcher、workflow-resolver、workflow.integration、workflow-continuity 相关测试，覆盖禁网和显式自定义源。按共享模块影响执行仓库检查。
4. 根目录运行 pnpm build，在 /tmp 独立 Git 仓库从分发物验证 PRD 的环境矩阵及更新前后文件差异。检查本机链接及 heap --version。
5. 失败时不交付不完整目录，保留上次可用构建。独立提交以便回退，不回写已初始化项目。
6. 定向命令为 pnpm --filter @sparkuru/heap test init.integration private-assets template-fetcher workflow-resolver workflow.integration workflow-continuity。

## 验收结果
已通过，提交 f8cdb706。集成证据与实机范围见[父任务验收记录](../12-27-heap-frontend-pack/acceptance.md)。
