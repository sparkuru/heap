# 上下文文件目录与既有文档复用

依赖 storage 和 scope。登记 PROJECT、WORKSPACE、AGENTS、DESIGN、ARCHITECTURE、REQUIREMENTS、SPEC、PLAN、TASKS、SECURITY、TESTING、CONTRIBUTING、DECISIONS、MEMORY、GLOSSARY、ROADMAP。固定检查根和 docs 下同名文件，AGENTS 遵守原生路径作用域。SPEC、PLAN、TASKS 提供指向 spec、mainline、当前任务资料和任务清单的只读视图。区分项目 DESIGN 与任务 design.md。

## 兼容与回退
共用父任务 design.md 的来源、权限和输出契约。保留此前可用的读取入口，不在读取时迁移或修改项目。 遇到身份或文件归属不明时停止写入并说明原因。回退时保留用户资料及原始记录。
