# 安装契约
入口建议为 heap init --pack <id|本地路径>、heap pack add <id|本地路径> 和 heap pack status。交互在工作流选择附近提供可跳过的包入口。无包时不探测第三方工具。
pack.yaml 声明格式版本、包 ID、版本、说明、阶段指引、规范、资源和能力 ID。按包根校验文件、符号链接和输出路径。只允许声明式依赖。Heap 维护可审核的安装适配器及固定版本、来源与完整性依据，拒绝任意命令、未经审核的下载地址或执行参数。
读取清单 → 检测已有版本和宿主 → 展示计划 → 授权 → 暂存并验证资源 → 安装 → 实际探测 → 记录结果。预览不执行包代码。计划变化重新确认。非交互仅显式 --install-deps 授权列出的包内隔离安装，普通 -y 不扩权，其他范围须另行确认或跳过。仅配置时保留指引及缺项状态，可重新 add 补齐。
使用已有工作区解析器。包配置与版本记录随所属工作区存储，机器路径和工具缓存留本机。Private 不可隔离时停止对应组件，禁止退回仓库或全局。按条目区分可用、未安装、不支持、失败和待验证，记录原因、归属及恢复方式。写入前检查冲突，原子发布 Heap 文件。外部安装失败只清理本次可确认归属的暂存，列出残留及重试方式。

## 并行交付接口
- 通用 CLI 负责包发现、安装预览授权、资源快照、状态输出及工作区定位。通过 cli/runtime.ts 的 distribution probe 解析 knowledge_root，禁止假定 cwd 即项目根。快照为 <knowledge_root>/packs/<id>/pack.yaml 和受限相对路径下的文档。使用普通 Markdown workflow.md 作为领域指引，不替换项目流程。
- 适配器独立模块 packages/cli/src/packs/capabilities.ts。导出 capabilityIds: readonly string[]、describeCapability(id: string): {version:string;source:string;target:string}、async probeCapability(id: string): Promise<{ready:boolean;detail:string}>、async installCapability(id: string): Promise<void>。安装失败抛错，由调用者复核。探测不执行下载或不可信代码。detail 包含给智能体实际使用的路径或命令及缺失原因。适配器只接受固定 ID，不接收包指定路径或命令。只写本机隔离工具缓存，不写宿主配置。四个 ID 为 awesome-design-md、ui-ux-pro-max、impeccable、gstack。适配器来源详见父任务 research/sources.md。
- 运行时仅当存在已配置包时给出一行按需查看提示，禁止启动时注入不可信正文。heap pack status 通过全局 CLI 展示领域工作流文件位置及工具状态。无包时保持启动输出兼容。

## 存储与 CLI 接口
packages/cli/src/packs/store.ts 导出 PackManifest {schema:1,id:string,version:string,description:string,workflow:string,capabilities:string[],files:string[]}，文件 pack.yaml 使用 YAML，workflow 默认 workflow.md，files 是额外 Markdown 文件相对路径，capabilities 和 files 默认空。导出同步函数 officialPacks(): PackManifest[]、readPack(source:string): {manifest:PackManifest,documents:Record<string,string>}、savePack(knowledgeRoot:string,pack:ReturnType<typeof readPack>): void、installedPacks(knowledgeRoot:string): PackManifest[]。同一份校验，禁止覆盖用户修改，安装重复幂等。官方资源在 marketplace/packs/<id>，构建复制至 dist/packs/catalog/<id>，开发测试读取源码目录。
