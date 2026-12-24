分发层管理安装维护，项目层提供核心命令，宿主负责权限与集成。全局命令不得隐式执行项目代码。版本不兼容、文件被修改、隐私保护失败均须保留数据并报告恢复路径。技术路线见下方决策。

## 用户决定 2026-12-24
用户选择仅 Python，接受迁移成本。research/distribution.md 的 JS 建议已否决。项目只需 Python 3.9+ 标准库，Git 能力按需。维护端仍为 Node CLI。项目与全局入口共用 scripts/heap.py，后者必须来自安装包，隔离 Python 导入，不能隐式运行项目钩子或仓库脚本。项目 .heap/bin/heap 和 heap.cmd 转发，.runtime 仍只存本地状态。按最近项目根解析。
命令模块位于 packages/cli/src/templates/trellis/scripts/heap_<name>.py，各提供 main(argv: list[str]) -> int，argv 不含组名，cwd 为项目根。continue 单独 heap_continue.py 可转发 heap_handoff。按既有 CLI、数据格式和安全契约迁移，禁止通过 Node 或 PATH heap 回退。只在临时项目自测，不并发构建 dist。

## 版本与恢复
- 本地入口显式运行受审查的 checkout。校验 scripts/runtime.json 的 schema、版本、脚本摘要及 .version。一致性清单不构成签名或信任证明。修改、不完整、中断时先备份并检查 git diff，恢复同一版本的文件或用可信发行端 update 处理冲突。不得自动下载或改信任。
- 无全局 CLI 直接使用本地入口。旧 CLI 不认识的命令用本地入口。相同或较新的 CLI 使用安装包 Python，不能根据工作目录切换运行代码。版本差异时先核对 CLI 和项目版本，以已审查的本地入口复现项目行为。维护命令另行显式运行。
- 旧项目保留 Python 脚本。使用 CLI update 获取受管入口，原版项目使用 migrate。避免单独复制某个脚本或根据 0.6.17 版本字符串推断能力。
- Channel 的进程、Mem 的宿主记录、Ablate 与 Restore 的备份和框架写入留在安装端。没有 Node 不影响项目文件式接续。任何 Hook 的存在都不能证明宿主审批和实际注入。
