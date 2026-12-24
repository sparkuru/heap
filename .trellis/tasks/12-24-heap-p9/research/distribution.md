# P9 离线分发与项目接续

建议采用混合入口。发布端从同一份 TypeScript 构建项目专用 ESM，随初始化提交到共享项目，继续原样交付 Python 脚本。B 审查后直接运行项目文件。全局 Heap 负责安装维护，已有命令保留，但不得自动委派到仓库。下面的路径和版本协议属于建议，尚未落地。

## 本地基线与证据

比较本地 Git 原版 833a5846 与 Heap 00affd68。下文源码相对 packages/cli/src。开发仓库的 .trellis 与产品 .heap 分开，包名以两个 packages/*/package.json 为准，技术规范包表仍列旧名。

| 项 | Trellis 0.6.17 | Heap 0.6.17 |
| --- | --- | --- |
| 分发 | @mindfoldhq/trellis，trellis、tl，配套 trellis-core，原版 README 推荐 npm 全局安装 | @sparkuru/heap，heap，配套 @sparkuru/heap-core |
| 构建 | CLI 与 core 两包，workspace 引用 | packages/cli/bin/heap.js 导入 dist/cli/index.js，tsc 后 scripts/copy-templates.js 复制模板与迁移清单，发布 dist、bin、README、LICENSE |
| 项目 | .trellis/scripts，types/ai-tools.ts 还列 Cursor、Kiro 等 | templates/trellis/scripts 安装到 .heap/scripts，保留 Claude Code、OpenCode、Codex、Copilot、DSH、OMP、自定义平台和纯文件交接 |
| 脚本模板 .py | 28 件，408868 B | 29 件，407928 B |
| commands 下 .ts | 45 件，474150 B | 53 件，537691 B |

两版 CLI 都声明 Node ≥18.17.0。原版 trellis-v0.6.17-readme.md 写 Node ≥18、Python ≥3.9，Python 基线沿用 script-conventions.md 的 3.9+ 标准库。相同版本号无法识别产品、布局或运行时能力。原版项目继续旧入口，迁移须单独显式授权。

**依赖闭包。** 两版 pnpm-lock.yaml 从 packages/cli 的生产依赖递归走 snapshots 的 dependencies 和 optionalDependencies，各有 57 个外部快照键，含 peer 变体，另有 link:../core。现版直接锁定 chalk 5.6.2、commander 12.1.0、figlet 1.9.4、giget 3.1.1、inquirer 9.3.8、undici 6.23.0、zod 4.4.2。core 无声明的生产依赖，导出 channel、mem、task、testing 等子路径。figlet 还拉入要求 Node ≥20 的 commander 14.0.2，严格引擎安装有风险，不能据此认定所有路径都需 20。复制 dist 留下裸包引用，复制 pnpm 链接树仍依赖外部目标。

**本机体积。** 已有 CLI dist 全部 747 文件共 3554986 B，其中 commands JS 53 件 517422 B。core dist JS 53 件 236730 B。以 todo、handoff、blueprint、unattended、fork、mem 六个现成 commands JS 为根，正则跟随相对 from 和字面量 import() 得到 14 文件 118356 B，外部引用剩 commander、zod、@sparkuru/heap-core/mem 及 Node 内建模块。此数未含外部实现、入口、channel、资源、无绑定导入和计算路径，不能当最终包大小。dist 未重建或验证对应提交，以上均为逻辑字节，不能相加估算压缩包。发布时记录每块原始、gzip、跨版本 Git 增量和冷启动，按变化频率拆出稳定依赖块，避免每次更新重写整包。

**许可证。** 根 LICENSE 与两包声明为 AGPL-3.0-only，本机七个直接外包 manifest 均标 MIT。仅为清单观察，传递依赖、字体和复制资源未审计。按实际构建输入输出模块版本、来源、完整许可与版权声明、修改记录、对应源码及可复现构建脚本，离线交付也要能取得配套材料。发布前复核转发、修改和网络使用场景及业务仓库边界，未知许可先阻断该产物。不要把开发工具或未用字体带进项目。

## 方案取舍

| 路线 | 离线与稳定性 | 实现和长期维护 |
| --- | --- | --- |
| Python 重写 TS 命令 | 可减少项目 Node 依赖，但宿主插件仍可能需要 Node。重做 zod 校验、Git、进程和 channel 协议易产生行为差异 | 初期高，保留原 CLI 后两套实现持续同步，体积需重测 |
| 预构建 JS 覆盖全部项目逻辑 | Node 单入口便于调用，仍须交付旧 Python。重做任务、身份、上下文会造成双写与格式漂移。直接打包 cli/index.ts 又引入安装和联网路径 | 构建中等，替代 Python 成本高，整包更新差异大 |
| 混合入口 | Python 独占原任务与会话语义，项目 JS 复用现有命令及 core，双解释器需显式检查 | 初期中等，新增构建、入口和兼容测试，长期只维护一套各自领域逻辑 |

### 建议落点

1. 在发布构建中增加独立项目入口，复用 commands 下注册器和 core 公共子路径。以锁定工具链产出可读、确定性的 .heap/runtime/heap.mjs 和必要相对模块。禁止依赖项目 node_modules、开发仓库路径、包管理器、首次下载或安装脚本。构建报告核对外部引用仅有 Node 内建模块，逐项登记动态资源和子进程。保留 Python 全部相对路径和文件字节，用模板复制链安装，版本清单随包提供。templates/trellis/gitignore.txt 忽略 .runtime/，该目录仅放本地状态，不能放共享程序。
2. cli/index.ts 静态导入 init、update、upgrade、migrate、uninstall 等，启动比较 .version。项目入口独立注册本地能力，维护操作留在受信分发端。constants/version.ts 按 import.meta.url 找 ../../package.json，改由构建注入产品版本。commands/channel/spawn.ts 的 resolveCliEntry() 回找 dist/cli/index.js，须显式传本地入口并用 process.execPath 重入。按需加载 channel 和 mem，区分本地记录与需要宿主、凭据或联网的操作。禁止静默启动 worker、读取其他人的会话或联网。无宿主仍可文件交接，保留已有模式，逐条核对命令及退出码。
3. 共享指南仅给出受信后可复制的根目录命令，如 node .heap/runtime/heap.mjs --help、python3 -B .heap/scripts/get_context.py、python3 -B .heap/scripts/task.py current --source。Python 保留 task、开发者初始化、上下文、日志与归档。跨语言复用现有解析器，以参数数组、明确 cwd、UTF-8 JSON、退出码和 stderr 通信，禁止 shell 拼接。templates/trellis/scripts/common/session_context.py:331,363,888 的更新提示链可能运行 PATH 上的 heap --version，项目模式改读本地清单，缺失只提示。上下文只注入当前任务、阶段、必要规范、版本异常和下一步，完整帮助按需读取，不把 bundle、历史会话或整个依赖清单送入模型。
4. commands/handoff.ts 的 current() 用 -IB 后显式导入项目 common.active_task，禁写缓存和路径检查均不能建立信任。全局调用改用分发自带解析器读取数据，或要求用户审查后显式运行本地入口。同样盘点维护命令、钩子、插件及子进程。首次审查应在启用宿主自动加载前，从外部可信发布摘要或受信提交核对清单、入口、脚本、配置与钩子。仓库内自报哈希只用于检查一致性。换提交或程序变化重新审查，不把信任许可提交进 Git。未信任时只用可信工具阅读数据，不能先执行仓库自检来建立信任。

## 兼容与更新决策

建议清单分别记录产品、分发与 core 版本、运行时协议、可读写数据格式范围、最低工具版本、能力及文件摘要。以下为目标判定。

| 场景 | 行为 |
| --- | --- |
| B 无全局 CLI，清单及工具兼容 | Git、Python 3.9+、Node ≥18.17 为候选基线，业务验证工具另列。审查后直接用项目版，不安装依赖。B 新建本地身份并显式选择未完任务 |
| 全局比项目新或旧 | 不自动切换或迁移。项目独立运行。维护器只在明确支持该协议及格式时允许用户显式更新，旧维护器拒绝未知布局 |
| 旧 Heap 无清单 | 保留旧 Python 和既有命令，说明缺少离线 JS，由 A 用可信发行包显式补装后提交。B 不从网络补齐 |
| 主协议未知、混装、缺件、摘要变化、数据超出写范围 | 停止受影响执行或写入，报告路径和所需版本。保留用户文件，使用可信副本比对或恢复同版完整集合。仅在声明可读时查看数据 |
| Node 或 Python 缺失或过旧 | 提示缺失工具，保留不依赖它且格式兼容的独立入口。无 Git 不声称已验证跟踪状态或私有保护 |

更新复用 commands/init.ts、commands/update.ts、utils/template-hash.ts、private-init.ts、atomic-write.ts。A 从受信本地发行包显式更新，预检全部目标和收据，按旧基线区分未改、改动、无归属和冲突。禁止覆盖修改或认领同名用户文件。冲突保留原件，安全时独占写候选副本，拒绝激活混版。先暂存并验证完整集合，最后发布版本与收据，保留中断记录和可恢复旧集。逐文件原子替换不能保证多文件事务。B 拉取或离线取得审查过的完整提交后再核对。共享只纳入受管程序、规范、决策、任务和已审核证据，排除身份、指针、票据、宿主私有配置与本地日志。

私有模式优先检查 .heap/.private、HEAD、索引、既有收据、精确排除及新旧外部路径，涵盖可选钩子和冲突副本。失败即停，不扩大平台目录忽略范围，不自动暂存或提交。保护 .heap/blueprints/、.heap/.runtime/unattended/ 与用户数据，避免更新备份和迁移收录。保持共享根已有链接语义，拒绝链接私有根及不安全目标。

| 系统 | 运行与更新验证重点 |
| --- | --- |
| Linux | ext4、tmpfs 既有替换按规范验证权限、ACL、xattr 和 Python helper。overlay、网络盘不放宽拒绝 |
| macOS | 验证 python3、大小写、空格、Unicode、链接与权限。现有 TS 替换门禁拒绝，改由兼容环境制作更新提交 |
| Windows | 验证 python 或 py -3 参数分离、盘符、长路径、CRLF、UTF-8、文件锁和子进程。直接 node 调用，避免依赖 shebang、Bash 或执行位。既有替换同样拒绝 |

运行、新建和替换分别验收。新建还需硬链接支持。Python common/io.py 原子写没有 TS 等价元数据保证，不能用作绕行。建议受管文本固定 LF，检查真实 checkout 字节与摘要，避免全仓改换行。

## 取证与未测

本轮只读使用 git status --short、git log -1 --oneline、git log -4 --oneline -- packages/cli/package.json、git show 833a5846:packages/cli/package.json、git ls-tree -rl、rg、sed、cat 和 python3 -B。Python 用 yaml.safe_load 读取 git show <ref>:pnpm-lock.yaml，按上文快照键去重，源码取 ls-tree 长度，现有 dist 用 pathlib 逐文件 stat。PyYAML 仅用于研究。未调用安装、构建、远程、宿主、任务操作或临时项目。

尚无项目专用产物和三系统实测，不能宣称离线接续已通过。后续用全新独立 A/B 仓库隔离 HOME、PATH、缓存和父目录依赖，阻断网络并记录尝试，验证无全局命令、无继承身份、跨会话恢复、业务修改测试及交付。以恶意同名 PATH 占位、修改清单、缺件、错误版本、私有排除失败、更新中断和无宿主作负例，比较退出码、文件、HEAD、索引、排除与网络记录。核对 Python 模板安装字节及六平台、自定义和文件模式。发布前仍需解决全局执行项目代码、动态入口重定位、实际产物许可闭包和跨平台替换限制。只读研究无阻塞。
