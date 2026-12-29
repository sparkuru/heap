# P4.1 内容型扩展的声明式注册 · 设计

父任务只负责跨阶段契约、依赖与最终验收。子任务依次为 12-29-extension-workflow、12-29-extension-spec-agent、12-29-extension-context、12-29-extension-bundle。a 建立目录，b 和 c 依赖 a，d 依赖前三者。按 a → b → c → d 交付，避免并行修改同一解析器。

## 公共契约（拟议）

- heap extension register ./heap-rust、heap extension list、heap extension register ./heap-rust --replace、heap extension unregister heap-rust 管理个人来源，使用已安装 CLI。显式来源目录包含 manifest.yaml，声明 schema、id、version、description 和 entries。每项有 kind、id、path，path 相对清单，指向类型入口。类型与条目 ID 组合在包内唯一。首期整包同版。
- 例：扩展 heap-rust 提供 workflow 条目 review，引用 ext:heap-rust/review，由 --workflow 或 --template 指定类型。通用应用命令显式给出类型。裸 ID、user:、本地路径、已有 Registry 均保持原有解析规则。优先匹配显式相对路径，限定引用不得降级为其他来源。
- 扩展存放在 HEAP HOME 下 extensions/bundles，和 extensions/packs 独立。按清单构建候选快照，验证后切换当前版本。拒绝未支持的类型、未知 schema、重复键、重名、链接及逃逸路径。元数据限量，读取时核对正文，预览和写入之间发生变化须中止。失效项不阻断其他扩展。
- 项目持有已应用内容。注册与应用分离，保留现有默认值、用户授权和原生指令。项目目标由项目身份确定，Private 仅写外部知识，不能把个人目录设为隐式可信根。跨平台无新增常驻服务或 Shell Hook。
- 取舍：一份清单一个版本，牺牲独立升级单个条目的灵活性，降低混用不同版本的风险。旧 CLI 可继续读取已应用的普通 Markdown，遇到未知格式须显式提示。回退保留个人和项目数据，禁止自动清理。
