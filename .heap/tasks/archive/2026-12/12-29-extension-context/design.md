# P4.1c 按需发现扩展 Context · 设计

遵循父任务 12-29-content-extensions 的来源、版本和授权契约。仅在对应类型已实现时接纳该类型。

依赖 12-29-extension-workflow。kind=context 的 path 指向描述符，声明逻辑名称与受限路径列表。heap extension apply context ext:heap-rust/adr 保存经校验的规则到项目知识根。运行时只读项目副本。以 JSON 保存规则，保持 Python 标准库离线支持。

首期允许明确的 .md 文件或固定目录下末段 *.md。设扫描条目、文件长度与结果数量上限，超限显式提示。匹配范围受项目根约束，排除隐藏路径、链接和原生指令来源。名称规范化后拒绝内置名和重复声明。

复用 context list、context show adr --source <path> 与 doctor。自定义类型不能进入 startup 的可信规则、上下文写入、记忆或自动拼装路径。规则失效时隔离并提示，保留原文件。
