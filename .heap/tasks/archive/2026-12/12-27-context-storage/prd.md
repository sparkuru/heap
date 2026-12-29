# 统一上下文发现与私有历史

## 用户目标
旧版 knowledge/AGENTS.md 在磁盘存在却不出现在 heap history status。用户需要直接管理该文件，也能看到上游同名文件。

## 范围
统一来源标识、安全读写、私有历史和旧文件兼容。 遵循父任务 Heap Project Context 的 R1 及跨模式约束。其他子任务的功能由对应任务交付。

## 验收
旧文件的 status、diff、指定路径 commit、restore 均可用。普通无关文件不入库。Shared 复用上游文件。Private 的上下文操作不改变业务 Git 和排除规则。 在隔离环境保留原有工作流和命令行为。
