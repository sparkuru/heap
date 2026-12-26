# heap convert
用户在项目根通过用户级 CLI 在 Shared 和 External Private 间双向转换。典型场景为只维护 docs 的 sparse checkout，既有本地初始化和 Codex 集成，不改变业务 Git 索引和分支。仅在隔离副本验证。
- 支持普通 init 和全新 private init，保留 spec、workflow、配置、任务、工作日志和开发者身份。私有历史可恢复，不导出私有 Git、宿主状态或凭据。
- 明确提示私有内容落盘，要求确认。保护用户修改、混合文件、稀疏路径及其他 checkout。清理可证明归属的项目集成，有歧义安全停止。
- 支持失败恢复和回滚，保持 legacy private-convert 兼容。提供帮助、示例和正反回归。
