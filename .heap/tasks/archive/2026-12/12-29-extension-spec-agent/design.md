# P4.1b 可复用 Spec 与 Agent · 设计

遵循父任务 12-29-content-extensions 的来源、版本和授权契约。仅在对应类型已实现时接纳该类型。

依赖 12-29-extension-workflow。kind=spec 的 path 指向资源清单，列出相对 Markdown 文件和目标层，不能声明任意写入根。复用 init-packages 校验，显式 --template ext:heap-rust/backend 走本地来源，不联网。已有项目用 heap extension apply spec ext:heap-rust/backend，可用 --package 指定已配置包。

kind=agent 指向现有 Channel 格式的 Markdown。heap extension apply agent ext:heap-rust/reviewer 预览名称与执行端，按项目身份保存定义，再由 --agent reviewer 显式选择。只接受既有 Provider，尊重调用方覆盖参数，模型字段不是授权。角色不写入宿主原生目录。

写入前检测所有目标和冲突，失败仅撤回本次确认创建且未修改的文件。Private 通过受限知识根和精确文件白名单读取，核对历史归属，避免扩大 Channel 信任根。
