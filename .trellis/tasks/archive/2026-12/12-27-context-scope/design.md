# 项目定位、工作副本与 Agent 指令

依赖 storage。PROJECT 是长期目的，WORKSPACE 归当前副本，AGENTS 为行为指引。使用 project_identity.py 的 project_id、copy_id 和 state_root。Shared 不向版本库写副本专用资料。工作树重定位、脱离和身份不明时不沿用猜测的副本。

## 兼容与回退
共用父任务 design.md 的来源、权限和输出契约。保留此前可用的读取入口，不在读取时迁移或修改项目。 遇到身份或文件归属不明时停止写入并说明原因。回退时保留用户资料及原始记录。
