# 初始化边界

复用 Shared 的输入语义、项目检测、模板解析和工作流解析。按存储模式分离执行，External Private 不调用项目级配置器。仅 TTY 首次交互。保留原来的非交互入口和内置默认值。

临时准备下载与引导材料，在写入前完成校验。运行时持有 checked_write 期间只接收限定的知识数据，拒绝链接、越界路径和配置脚本。私人知识初次提交包含所选内容。重复初始化保留选择和编辑。宿主适配经明确同意后调用既有 integration install，在私人初始化成功后执行，失败说明实际状态和恢复方式。

## B/C 接口

- B 在 commands/init.ts 的 External 分支编排。B 拥有 cli/runtime.ts，把 initializeRuntime(cwd,true,user,plan) 编码为 heap.py --distribution init-private --plan（不再传位置用户名），stdin 为 JSON。老的无 plan 路径仍然可用。B 负责只读 probe 判定首次，用户身份、host、project、参数校验及帮助，导出 InitOptions 类型。TTY 须 stdin/stdout 且 !yes，支持 core-only 和显式选项。用户级安装要求独立确认或新增明确的 --install-integrations 加显式宿主，单独 --codex 不可隐式改全局。非交互仅指定宿主时提供可执行下一步。
- C1 在 commands/private-assets.ts 导出 async function resolvePrivateAssets(options: InitOptions, interactive: boolean): Promise<{spec?: Record<string,string>, workflow?: string}>，import type { InitOptions } from "./init.js"。B 调用，interactive 仅首次交互为 true。C1 负责 spec 和 workflow 的交互及所有对应参数校验。默认返回 {}，empty 返回 {spec:{}}，自选返回 spec 相对目录下的 Markdown 文件名到 UTF-8 正文，workflow 仅自选时提供。外部来源通过既有可信下载边界，只在临时目录准备。不要覆盖用户旧知识，拒绝 --overwrite，--append 显式可补缺失 spec。
- B 传给 C2 的 plan 类型 {version:1,user?:string,spec?:Record<string,string>,workflow?:string,mainline?:string,bootstrap?:{task:object,prd:string},append?:boolean}，bootstrap 只允许固定 00-bootstrap-guidelines 任务，task 是完整 task.json 对象。mainline 是正文。B 与 C2 约定传输上限 16 MiB。B 首次用 inspectProject 提供证据，重入不再传 mainline/bootstrap。宿主不进 plan。B 若已有 private 且有显式定制参数，明确报错或提示 --append，避免吞掉参数。
- C2 负责 Python 接收、校验和私人落盘、历史。先校验再登记，无 plan 保持兼容。已有知识不重新灌默认 spec，避免后二次 init 破坏空或自定义选择。仅自选 workflow 使用自选内容，保留原生 workflow 转换。保护既有文件、团队和业务状态。
