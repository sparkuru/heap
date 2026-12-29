# P11.2 · Heap 命名空间统一

用户希望从新建项目得到一致的 Heap 名称，同时保留旧项目数据与升级能力。

- 新建 Shared 的 AGENTS.md 使用 HEAP:START/END、/heap:… 示例。实际宿主命令、skills、subagents、工作流、引导、提示和配置一致，以各平台支持的格式使用 heap 命名。保留来源、版权和迁移说明。
- HEAP_CONTEXT_ID 优先，兼容旧 TRELLIS_CONTEXT_ID；项目与用户级运行时、hooks、子进程、debug 保持一致。保护团队 Trellis 和外置 Private。
- 旧 Heap 通过 update 升级，未修改且有所有权证据的旧文件可迁移。冲突、用户修改、未知所有权必须保留并提示。uninstall 能安全处理新旧标记。真正的 .trellis 须显式 migrate。原地共存不碰团队文件。内部源码目录、历史清单、旧协议和兼容读取不做盲替换。
- 验收覆盖真实构建、旧版现场、混合标记、重复升级、卸载、显式迁移、回归和本地 current。保留原项目规则，勿改本仓 .trellis/scripts 或项目级宿主配置。
