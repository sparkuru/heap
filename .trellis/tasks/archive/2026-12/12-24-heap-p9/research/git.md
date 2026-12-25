# P9 Git 离线接续调查

首修任务创建的隐式联网和 Git 目标错位，再统一状态展示。保留 Python 入口、六平台及自定义平台、文件交接和私有模式。全局分发命令只读取声明数据，不加载项目脚本。以下为调查和建议，未实施修复。

## 基线与复核

本地无匹配标签。用 git log --all --grep=0.6.17 定位 833a5846，git show 833a5846:packages/cli/package.json 确认版本。比较 Heap 00affd68。下文 C 为 packages/cli/src，S 为 C/templates/trellis/scripts（安装到 .heap/scripts），不以开发用 .trellis/scripts 代替产品。

- git diff 833a5846 HEAD -- packages/cli/src/templates/trellis/scripts/common/git.py 只有两处注释更名。git grep、git show 和 rg 交叉核查调用点。git ls-tree -r --name-only 833a5846 packages/cli/src 未见下列 private-init、fork-git、handoff 三个 TS 文件。
- Git 2.47.3，命令进程设置 GIT_OPTIONAL_LOCKS=0。git rev-parse --show-toplevel --git-common-dir 返回开发仓库根和 .git，git symbolic-ref -q HEAD 返回 refs/heads/heap/roadmap-p0。写报告前 git --no-optional-locks -c core.fsmonitor=false status --porcelain=v1 -z -uall --no-renames 按 XY 统计为 71 个 ??、1 个工作区修改，属并行现场快照。git -C .. rev-parse --is-inside-work-tree 在父目录失败，诊断为中文“不是 git 仓库”。这些只验证 Git 本身。没有执行远程查询。

## 行为与兼容边界

| 场景 | 两版证据与差异 | P9 建议 |
|---|---|---|
| 解析与离线 | S/common/git.py:100–141 先查本地 origin/HEAD，用 rsplit 只取末段，会把 release/v1 变成 v1。缺失时执行可能联网的 remote show origin，依赖英文输出，无默认超时。S/common/task_store.py 上游 513、Heap 687–707 创建任务时显式 --base-branch 可绕过，否则最终退到当前分支或 main。Heap S/add_session.py:539 起另有本地探测。 | 显式值优先，精确移除 refs/remotes/origin/ 前缀并验证本地目标，缺失或悬空则提示来源，回退当前分支。保持旧字段兼容，合成 main 不能作为已验证基线。无需配置 origin。 |
| 只读 | 两版 S/common/git.py:29–54 按 PATH 启动 git，继承环境，UTF-8 替换解码，异常折为 1。S/common/session_context.py:73–178 每次探测限 2 秒，但 status 可能刷新索引。Heap C/commands/handoff.ts:117–156 禁可选锁和 fsmonitor。C/utils/fork-git.ts:21–58 另禁懒抓取、替换对象、传输和交互，要求完整根工作树。 | 将只读参数与写命令分离。复用 fork 的离线限制，按 Git 能力检测，缺对象或不支持时报不可用。不要把 fork 的浅克隆限制扩散到普通上下文。可选锁开关不能阻止过滤器或外部工具执行。信任审查前避免 status、子模块递归及项目配置驱动的执行。 |
| 环境覆盖 | Heap C/utils/private-init.ts:135 和 fork-git.ts:50 拒绝非空 GIT_DIR、GIT_WORK_TREE、GIT_COMMON_DIR、GIT_INDEX_FILE。公共 Python 和 handoff 没有同等入口检查，cwd 不能保证目标。 | 在任何探测或写入前检查变量是否存在，覆盖空值、对象目录、替代对象、配置注入及 pathspec 开关。仅报告变量名。只读无法确定目标则 unknown，私有及写入拒绝并提示在干净进程重试。不要静默切回默认索引，尤其 hook 可能合法使用临时索引。不改全局配置。 |
| 私有 | Heap C/utils/private-init.ts:56–78、110–217 检查目录、收据、HEAD 加索引（ls-files --cached -z --with-tree=HEAD）、精确 exclude 和 check-ignore。无仓库警告后允许初始化。S/common/config.py:158–169 对 .private 用 lstat，优先于自动提交配置，S/add_session.py:1089、common/task_store.py:1717 在暂存前调用。上游归档已有路径限定，未具备该 Heap 标记契约。 | 保留旧路径和新路径、可选 hook 和冲突副本的检查。拒绝链接、已跟踪及无法验证的目标，保留原 exclude 和用户数据。私有安装不能依赖 clone 传递本地排除。后补 git init 须复核排除再暂存，不扩大到平台目录。 |
| worktree | 两版 S/common/git.py:143–193 比较 worktree list --porcelain 首记录与 show-toplevel，跳过 bare。S/common/paths.py:126–141 按环境、本地、主树顺序读身份。Heap 私有要求独立根、.git 目录、普通 common-dir 且无 worktrees 元数据，避免共享排除。 | 普通 linked worktree 继续支持，区分项目根、Git 顶层、独立索引和共享目录。主树身份回退限既有同仓模式，独立 B clone 不导入 A 身份和指针。私有主树带链接或链接树本身均建议独立 clone。路径解析优先 NUL，避免 strip 损失合法空格。 |
| 无仓库 | 两版 session_context.py:133 起探测失败返回 isRepo=false、isClean=false、计数 0。缺 Git、权限错误或超时也可落入此分支。Heap handoff 的 status 失败为 unknown。 | 区分确定无仓库与探测失败，保留文件操作。项目嵌在父仓时报告实际范围，禁止误写父仓。私有仅确定无仓库时走警告路径。 |
| 空仓 | 两版 branch --show-current 可有初始分支名，log 失败表现为空列表。Heap handoff 将任意 HEAD 验证失败记作 unborn，private-init 在无 HEAD 时仍检查索引。 | 结合符号 HEAD、分支引用是否存在及对象可读性识别未出生分支。损坏或缺对象不可当空仓。空仓仍可有暂存和未跟踪文件。 |
| 游离 | 两版 current_branch_name 返回 None，上下文为 unknown。Heap handoff 将 symbolic-ref 失败一律记作 detached。 | 仅在 HEAD 提交可验证且确认非符号引用时标游离，保留提交 ID，不臆造分支。其他错误另报。 |
| 脏状态 | 两版上下文按 porcelain 行计数，另跑 short，受未跟踪配置、目录折叠和两次采样影响。Heap handoff 用 v1 -z --no-renames -uall，限当前目录，排除本任务 HANDOFF.md，摘要含状态及大小和时间，无法证明内容相同。Heap task_store.py:1724–1797 按源是否跟踪构造提交范围，上游约 1555 固定附源路径。 | 一次机器格式采样，保留 XY、冲突和未跟踪，明确重命名拆分和范围。保留交接自排除，摘要仅提示变化。区分读取失败和 clean。保留限定路径提交，diff --quiet 仅 1 表示差异，其他错误应停止。不得清理用户暂存。 |

## 修复与验收顺序

1. 先切断默认分支联网回退，统一 Python 与 TS 的离线、环境和根目录检查契约。保留各自实现，避免全局 CLI 执行项目 Python。先覆盖私有、自动暂存、交接，再审计 C/commands/init.ts:1005 的身份探测及 uninstall.ts:111 的状态探测。保护失败先停写并给出恢复提示。
2. 分离仓库类型、HEAD、工作区状态和错误原因，旧 JSON 字段保留并增补可选信息。保持私有拒绝共享排除、普通 worktree 身份兼容和文件交接。日志不泄露私有路径、环境值或差异内容。
3. 后续在全新隔离目录做八组实测：普通有提交、环境覆盖、linked worktree、无仓库、未出生、游离、混合脏状态、私有重入。交叉覆盖无本地默认引用、带斜线分支、超时、缺对象、嵌套根、暂存删除和忽略规则冲突。对照退出码、输出、HEAD、索引字节、工作区内容、exclude、身份与指针。只读探测不得改变这些证据。再跑 packages/cli/test 下 commands/{init-private.integration,handoff}.test.ts 和 scripts/{task-archive,add-session-worktree-warning}.integration.test.ts，改共享模块再跑全套。

本次仅静态比较和现场只读探测。未建临时项目、未运行安装、产品命令、回归或跨平台测试，未验证断网、过滤器和索引不变性。无研究阻塞。上述八组为建议验收分组。
