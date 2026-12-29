# 设计方案

安装介质与运行目录分离。新增安装目录选项和对应交互提示，明确展示最终文件和链接。保留已有显式 prefix 和 bin-dir 的目录语义以及旧回执维护流程。命令目录与安装目录相同时仅创建文件，避免自链接。

当前 Node 入口依赖相邻的 dist、node_modules 和 Python 模板。建议在所选目录生成可执行启动文件，由它调用 ~/.heap/runtime/current 下的版本化程序。仅允许安装器管理这个专用子目录，维持对其他用户数据的路径保护。保留原子切换和受管版本校验。

在安装回执记录启动文件、命令链接及其所有权依据。安装发现和维护命令共同验证链路。拒绝覆盖未知文件、被修改的启动文件或链接。发布失败恢复原入口，卸载只移除能证明归属的文件。不得递归清理用户数据目录。

## 并行接口
- 安装核心保留 destination(payload, home, prefix, bin, action, installDir?: string) 的前五参，新加第六参为用户选择的可执行目录绝对路径。仅当 prefix 精确为 path.join(home, ".heap/runtime") 时使用新布局。读取旧收据自动复用 D，若无 D 和收据则使用 ~/.local/bin。新布局 bin 固定 ~/.local/bin。Location.entry 为命令路径，Location.target 为 D/heap（同路径时也如此），Location.launcher?: string 新布局为 D/heap。旧布局不变。State.launcher?: string 同上。discovery 的 Installation 原有字段不变，新增 launcher?: string。保持格式 1，Python 仍根据 prefix/current 找版本。
- UI 在 installer/index.ts 负责选择 prefix。默认新布局，未指定参数且仅旧默认 ~/.local/opt/heap 有回执则复用旧版。显式 --prefix/--bin-dir 走原布局，和 --dir 互斥。承认内部维护使用 --prefix ~/.heap/runtime --bin-dir ~/.local/bin（已有收据）。新布局 JSON 仍含 executable 命令入口，另有 launcher。若无介质，CLI 按 environment-setup.ts 的 manage 调用同一安装器入口，参数 --uninstall --prefix ... --bin-dir ... [--yes] [--json]，核心允许已核验的 self-uninstall。无 --yes 要确认，展示删除与保留项。
- 所有测试仅用临时 HOME。保留 --takeover-dev、新旧布局下的升级回滚、宿主与数据保护。已安装目录变更需卸载后重装，无隐式搬迁。
