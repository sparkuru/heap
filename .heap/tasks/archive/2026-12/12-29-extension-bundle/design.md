# P4.1d 组合发布与跨项目验收 · 设计

遵循父任务 12-29-content-extensions 的来源、版本和授权契约。仅在对应类型已实现时接纳该类型。

依赖 12-29-extension-workflow、12-29-extension-spec-agent 和 12-29-extension-context。组合样例提供 review 工作流、backend 规范、reviewer 角色、adr 规则及 rust-guide Pack。kind=pack 指向已有 pack.yaml，明确条目 ID 与内部 Pack ID 一致，复用既有能力白名单和安装确认。heap pack add ext:heap-rust/rust-guide 只应用对应条目。

不把嵌套 Pack 自动写入 P4.0 个人注册目录，避免两份可变来源。注册时统一验证全部条目，按需列举，正文仅在选用时加载。更新失败使用旧版本，项目副本独立保留。样例放入独立示例目录，避免被认作内置包。
