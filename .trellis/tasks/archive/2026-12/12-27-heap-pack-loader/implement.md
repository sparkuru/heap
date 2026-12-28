# 实施与验收
1. 先用本地样例和模拟适配器验证清单、路径约束、构建收录及作用域，再接入 init、add、status。
2. 覆盖无授权零安装、部分授权、范围变化、取消、安装中断、冲突、重试、缺失宿主和 Private 文件树对比。对照探测结果与实际写入。
3. 运行 pnpm --filter @sparkuru/heap test pack init.integration private-init-plan runtime-private，按实际新增测试名选择。检查共享模块修改范围。
4. 用临时 Git 目录运行 heap init --pack ./sample、heap pack status 和重复追加，核对用户文件和配置。失败时保留旧状态，不自动卸载复用依赖。向案例任务交付清单与适配器契约。

## 验收结果
已通过，提交 267d4ad7。集成证据与实机范围见[父任务验收记录](../12-27-heap-frontend-pack/acceptance.md)。
