# 独立复现

配合作业 `12-25-codex-subdir-evidence`。在临时 Git 仓库初始化 External Private，隔离 HOME，使用 Heap 0.6.17 和 Linux Codex CLI 0.180.0。从各工作目录执行 `codex sandbox -c 'sandbox_mode="workspace-write"' -- …`，只读对照改为 `read-only`。

| 起点 | 可见 .git | heap probe / 退出码 | startup 退出码 | task current --source |
|---|---|---|---|---|
| 根，可写 | 原仓库 | private / 0 | 0 | none / 1 |
| 子目录，只读 | 无 | private / 0 | 0 | none / 1 |
| 同一子目录，可写 | 宿主不存在的 0555 目录 | unmanaged / 0 | 1 | unmanaged / 1 |

隔离 HOME 初次安装适配缺少开发入口链接，补齐该临时链接后 doctor 报 installed/current。宿主直接调用 SessionStart 处理器，根和子目录均返回 Private、no_task、bound=false。此项只验证处理器，未证明模型收到事件。

真实嵌套仓库、空 0555 标记及复制副本均为 unmanaged。以复制副本占用原路径为 conflict，恢复原仓库后为 private。保留最近边界，不能依赖权限位、空目录或进程环境判定可越过。可写会话临时从注册根启动。
