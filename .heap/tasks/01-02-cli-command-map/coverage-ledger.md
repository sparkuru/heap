# Heap 0.6.17 命令覆盖账本

## 阅读方式和边界

[逐项命令映射](command-map.md) 的每一行都有唯一 ID、实际入口、作用、候选规范路径、候选快捷、处置理由和源码行。[机器清单](command-inventory.json) 保存相同 ID、实际隔离帮助的原文及退出码、补充语法和调用方文本引用。G 是 PATH 指向的已安装 CLI，L 是本 checkout 的项目离线入口，D/A 是直接脚本、内部分发和语法形式。**候选不代表当前已实现**；表中 `—` 表示不提出快捷，不是说入口已不存在。

来源范围是当前 checkout 的 0.6.17 源码、当前项目的离线副本及当前 PATH 的已安装包；不把已有项目或其他版本的全部历史断言为已扫描。帮助中没有披露的默认值、未执行的错误分支和没有命中的调用方均标记为未知；一次帮助成功不证明读写命令运行成功，也不证明跨版本兼容。

`repo:路径:L行号` 是仓库根相对源码引用，路径从 checkout 根解析，与 A 位于活动目录还是归档目录无关。机器清单的 `source`、`entry_source`、`parser_source`、`dispatch_source` 和调用方引用也以仓库根为基准。同目录三份文件之间仍使用相对链接；下文的持久检查会模拟两种任务位置，不移动文件。

模拟假定 MA 将任务目录连同三份文件以原名整体归档，并保持同一个仓库源码树；它不证明未来归档工具实际保留了哪些文件。归档后应以实际路径重新运行检查。

## 版本、来源和可信只读边界

| 独立来源 | 实际证据 | 结论 |
| --- | --- | --- |
| 源码 | `repo:packages/cli/package.json:L3`，HEAD `b3dba0a7f8a67ffddfd7304195d61f1e73f40a53` | 包版本 0.6.17；版本常量从包元数据读取。 |
| 本项目离线 | `repo:.heap/scripts/heap.py:L15`、runtime.json:3（`repo:.heap/scripts/runtime.json:L3`）、.version:1（`repo:.heap/.version:L1`）及本地 `./.heap/bin/heap --version` | 三份元数据和运行时各为 0.6.17。普通项目命令在导入命令模块前关闭字节码写入并验证本项目脚本收据；顶层帮助、版本和 distribution 使用不同分支。 |
| 已安装全局 | `readlink -f /home/wkyuu/.local/bin/heap` → `debug/dist/e2d88e83811b-967gf5/bin/heap.js`；该包 `package.json` 为 0.6.17；隔离运行 `heap --version` 输出 0.6.17，退出 0 | 已安装包版本由自身验证，不从源码或离线版本推导。`BUILD_ID=e2d88e83811b` 是包内标记而非内容一致性证明。 |

本地 63 个 Python 脚本文件，源码模板和安装模板各 68 个；`diff -qr` 对本地与源码模板报告 **5 个仅在模板存在、11 个同名文件不同**。模板新增 `common/agreements.py`、`common/local_values.py`、`common/unattended_inputs.py`、`heap_agreement.py`、`heap_doctor.py`；其中 agreement 是已安装发行入口，不是本地 launcher 支持的命令。本地与模板的 `task.py` 有不同的 testing 提示，`common/task_context.py` 三份 SHA-256 完全相同。源码模板与已安装模板均为 68 文件，仅 `common/startup_context.py` 不同；安装模板缺少源码中的工作约定摘要提示。编译后的 TypeScript 全量字节或行为一致性**未证明**。`git diff e2d88e83811b HEAD -- packages/cli/src/...` 仍有差异，而安装包含模板中的 agreement 文件；不能由 BUILD_ID 单独推断构建输入。

执行前已审阅 `repo:.heap/bin/heap:L1`、离线分发:156（`repo:.heap/scripts/heap.py:L156`）、启动只读路径:163（`repo:.heap/scripts/common/startup_context.py:L163`）、全局调试记录开关:111（`repo:packages/cli/src/cli/debug.ts:L111`）及 `repo:.husky/pre-commit:L1`、生命周期示例 hook:229（`repo:.heap/scripts/hooks/linear_sync.py:L229`）。首次帮助采集使用只读根挂载和隔离环境；本次返工没有重设 HOME 或 CODEX_HOME，也没有读取或更改真实用户偏好。启动诊断显示本会话 `bound=false, phase=no_task`；A 的独立 `task.json` 为 `in_progress`。本执行者没有绑定或改变任务。

## 注册、解析和数量对账

计数单位是表中 **可区分的入口形式**，不是功能数或实际用户数量。父命令与子命令分开计数；G/L 同名路径是两条不同运行时证据；明确选项分支、旧诊断入口和内部入口保留单独 ID。

| 实际扫描来源 | 对账方法及数量 | 例外和交叉核对 |
| --- | --- | --- |
| cli/index.ts:91（`repo:packages/cli/src/cli/index.ts:L91`）、environment.ts:8（`repo:packages/cli/src/cli/environment.ts:L8`）、platforms.ts:70（`repo:packages/cli/src/commands/platforms.ts:L70`）、pack.ts:1229（`repo:packages/cli/src/commands/pack.ts:L1229`）、extension.ts:194（`repo:packages/cli/src/commands/extension.ts:L194`）、channel/index.ts:42（`repo:packages/cli/src/commands/channel/index.ts:L42`） | 51 个静态 `.command(...)`：依次 10、4、1、6、5、25。 | 人工跟踪变量归属和链式注册；`doctor storage` 是 `doctor` 的子节点，`channel thread rename` 是 thread 子节点，context/title 由各自变量注册。 |
| runtime.ts:11（`repo:packages/cli/src/cli/runtime.ts:L11`）、动态注册:500（`repo:packages/cli/src/cli/runtime.ts:L500`）、模板 heap.py:187（`repo:packages/cli/src/templates/trellis/scripts/heap.py:L187`） | `Map` 的 19 个组均进入 G；再按 Python 解析和手写选择展开。 | 对照 TS 注册、原始 argv 转发、Python `--distribution` 特殊组及模块选择；不能靠 `.command(name)` 的一次正则命中计成一个命令。 |
| Python task.py:844（`repo:packages/cli/src/templates/trellis/scripts/task.py:L844`）、context_cli.py:40（`repo:packages/cli/src/templates/trellis/scripts/common/context_cli.py:L40`）、context_memory.py:23（`repo:packages/cli/src/templates/trellis/scripts/common/context_memory.py:L23`）、各 `heap_*.py` | G 的 Python 子入口共 85：project 5、history 6、integration 6、context 6、agreement 14、private-convert 2、task 20、todo 3、fork 5、unattended 8、blueprint 5、config 5。 | task 的 20 含 19 个解析器子命令和 1 个仅报移除的 `init-context`；project、context、unattended 含循环注册；integration 是 `action` choices；agreement、todo、fork、blueprint 有手写分派。 |
| mem.ts:46（`repo:packages/cli/src/commands/mem.ts:L46`）、mem.ts:490（`repo:packages/cli/src/commands/mem.ts:L490`）、user-preferences.ts:41（`repo:packages/cli/src/commands/user-preferences.ts:L41`） | mem 手写分派 5；独立个人配置及比较 6；另外 3 个已存在的选项分支单列。 | 不将手写命令、个人 `--user` 分派或 `--global` 混进静态注册数。 |
| **已安装 G** | **51 + 19 + 85 + 5 + 6 + 3 = 169** 唯一 ID。 | 其中内部 supervisor 和 parse-trace 共 2；`local set/resolve` 共 2 个当前不可用；`init-context` 为旧诊断 1 个。 |
| 本地 heap.py:16（`repo:.heap/scripts/heap.py:L16`）、本地 task/context 及 `heap_*.py` | **13 个根组 + 52 个下级/旧诊断 = 65** 唯一 L ID。 | LEGACY 5 + MODULES 7 + workflow 1；task 20、context 6、todo 3、fork 5、unattended 8、blueprint 5、config 5。`session/journal` 是两个命令名，同一个模块；`workflow` 不进入 Python 子解析器。 |
| 直接脚本、内部协议和帮助形式 | **49** 唯一 D/A ID：12 个本地可直接运行脚本、Windows launcher 1、安装模板 doctor 1、Linear hook 4、安装发行器内部协议 5、帮助/版本/其他形式 10、本地 `--distribution` 特殊分支 10、`common` 包的测试或诊断模块 5、源码树 JS 启动器 1。 | [脚本表](command-map.md#直接脚本内部协议和帮助形式) 中每个入口都有文件行号。导入模块但没有 `__main__` 分派的 `heap_project.py`、`heap_integration.py`、`heap_probe.py`、`heap_private_convert.py`、`heap_handoff.py`、`heap_continue.py`、`heap_runtime.py` 和 `private_runtime_entry.py` 不冒充可直接运行的同名命令；它们由分发器或其他模块调用。 |
| **合计** | **169 + 65 + 49 = 283**，ID 去重后仍为 283。 | 这不是声称 283 个不同功能；选项分支和别名的重叠是有意记录。 |

首次采集 214 个不同帮助请求：212 个得到对应帮助、1 个 `channel rename --help` 错误地返回父帮助且退出 0、1 个 `convert --help` 超时。针对前者追加一次 `channel thread rename --help`，成功退出 0，清单已更正；不能用父帮助的 0 证明一个子命令存在。`convert --help` 20 秒超时，独立再试限时 8 秒退出 124，无输出；原因未知，其参数来自 conversion.py 的解析器（`repo:packages/cli/src/templates/trellis/scripts/common/conversion.py:L330`），没有执行转换。`agreement local prepare|import|discard` 的手写解析器会把第三个 token 当 alias，因此不运行 `agreement local prepare --help`；清单引用组帮助和 解析代码（`repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L94`）。

内部/旧入口不可仅依赖根帮助发现：`__supervisor`、`__parse-trace` 出现在 `channel --help`，尽管源码注释把前者称为 Hidden，二者不是 Commander 隐藏注册；spawn.ts:299（`repo:packages/cli/src/commands/channel/spawn.ts:L299`） 调用前者。发行器还有 `--distribution`、`init-private`、`init-check`、`uninstall-detach`、`context --minimal --json --host HOST --session SESSION` 等内部协议；后者由 heap_integration.py:104（`repo:packages/cli/src/templates/trellis/scripts/heap_integration.py:L104`） 调用。`init-context` 在解析器之前报移除并退出 2。`private-convert` 的位置 `resume|rollback` 与对应长选项互斥。全局 `-v` 与离线 `-V` 不同。项目 `journal` 和 `session` 导入同一处理器，但用法错误中的程序名前缀可能不同，不能声称当前错误输出逐字相同。

本地 launcher 也能通过显式 `--distribution` 到达其脚本中的 9 个特殊组及 `context --minimal`；这是内部协议，不属于上述 13 个普通离线组。隔离运行 `--distribution project --help` 和 `--distribution probe --help` 均退出 0，`--distribution agreement --help` 则报告未知命令并退出 2。其 project/integration/history 等子解析器按 D 行所指的本地源码及 G 子树对账，不能因同名而推定全部行为一致：本地 convert 的 stdin JSON 恰含 `core`、`integrations`，新模板还要求 `historical`。本地 conversion.py:269（`repo:.heap/scripts/common/conversion.py:L269`）、模板 conversion.py:315（`repo:packages/cli/src/templates/trellis/scripts/common/conversion.py:L315`）。

## 本地 distribution 与安装模板：分别对账

下表比较本项目 `.heap/scripts` 与发行源码模板；安装包所含相应 Python 文件与源码模板的比较另见版本表。仅参数同名并不证明身份、错误、写入和恢复行为相同。D 表中每个本地分支均列出自己的 `parser_source` 与参数。

| 路径 | 本项目本地 distribution | 发行源码模板及安装版证据 | 已知差异与未核实项 |
| --- | --- | --- | --- |
| `agreement` | 不在特殊组或普通组，之前的隔离帮助查询返回未知命令、退出 2。`repo:.heap/scripts/heap.py:L202` | 模板在特殊组中列出 agreement；安装包包含同名实现。`repo:packages/cli/src/templates/trellis/scripts/heap.py:L202`、`repo:packages/cli/src/templates/trellis/scripts/heap_agreement.py:L94` | 不把已安装的个人约定功能算作普通本地命令。 |
| `unattended` | 本地解析器列出 8 个操作；本地 distribution 的 Private 分支不将其列为允许组。`repo:.heap/scripts/heap_unattended.py:L666`、`repo:.heap/scripts/heap.py:L258` | 模板允许其进入 Private 分支，并有额外的状态及验证代码。`repo:packages/cli/src/templates/trellis/scripts/heap.py:L258`、`repo:packages/cli/src/templates/trellis/scripts/heap_unattended.py:L163` | 两份解析器选项相近不证明 Private、状态或错误相同；未执行批次操作。 |
| `convert` | 在解析命令参数之前从 stdin 读取 JSON，顶层要求恰有 `core` 和 `integrations`。`repo:.heap/scripts/common/conversion.py:L269` | 模板还要求 `historical`，并有不同的转换边界检查。`repo:packages/cli/src/templates/trellis/scripts/common/conversion.py:L315` | 请求参数可按各自解析器核对，输入协议和转换行为不可互换；未执行转换。 |
| `project` | 本地解析 register/list/attach/detach/relocate；无 `UnattendedGuardError` 专门捕获分支。`repo:.heap/scripts/heap_project.py:L13` | 模板有同名参数，并专门捕获 `UnattendedGuardError`、报告其内容。`repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L14` | 本地 `ERRORS` 包括 `ValueError`，不能仅凭 catch 形式断言所有失败均不同；下层保护和错误需分别验证。 |
| `task testing` 和 startup | 本地 task 的 skip 指引文本与 startup 内容见 `repo:.heap/scripts/task.py:L489`、`repo:.heap/scripts/common/startup_context.py:L163`。 | 模板 task 的 skip 指引更具体；安装模板与当前源码模板的 startup_context 还存在一个文件差异。`repo:packages/cli/src/templates/trellis/scripts/task.py:L489`、`repo:packages/cli/src/templates/trellis/scripts/common/startup_context.py:L163` | 不用其中一份输出替代另一份。当前模板与安装模板的 unattended、config Python 文件分别经 `cmp -s` 相等；不代表编译 JS 或全部分支等价。 |

## 配置和直接脚本抽查

`L:config` 只查询或修改项目配置；个人偏好与比较需要已安装 CLI。它有自己的五个项目子解析器，默认 list，六个受支持键和参数见 `repo:.heap/scripts/heap_config.py:L82`；`--user` 与 `--compare-user` 均不被该解析器接受。本次在只读挂载、未重设 HOME/CODEX_HOME 的条件下，分别运行 `./.heap/bin/heap config --user` 和 `./.heap/bin/heap config explain task_mode --compare-user`，两者均返回 2 和 `Invalid config command`，在解析阶段结束。全局转发及个人候选另见 `repo:packages/cli/src/cli/runtime.ts:L500` 和 `repo:packages/cli/src/commands/user-preferences.ts:L41`。

直接脚本的 12 条 D 行已分别核对入口、解析器及差异；以下是对易误判入口的抽查。机器清单记录各脚本的参数、parser 和入口行，而不是把 launcher 的帮助当作直接脚本的证明。

| 直接入口 | 自身语义 | 与 launcher 的区别及调用方 |
| --- | --- | --- |
| `get_developer.py` | 无参数解析，不读取 `sys.argv[1:]`，附加词包括 `--help` 都被忽略。名称存在时 stdout 输出名称、正常退出 0；解析不到名称时 stderr 输出 `Developer not initialized`、退出 1。`repo:.heap/scripts/get_developer.py:L15`、`repo:.heap/scripts/common/paths.py:L106` | 不存在 `developer show` 解析器；`project identity show` 仅是候选。模板直接使用该脚本及其 stdout，见 `repo:packages/cli/src/templates/markdown/workspace-index.md:L54` 和 `repo:packages/cli/src/templates/markdown/workspace-index.md:L59`。未读取真实开发者身份。 |
| `init_developer.py` | 自行检查是否有首参；缺参打印用法并退出 1，只用第一个附加参数，忽略后续词。`repo:.heap/scripts/init_developer.py:L25` | launcher 要求恰好一个合法名称，不能把两个参数处理视为相同。项目工作流和测试直接调用此脚本，见 `repo:.heap/workflow.md:L44`、`repo:packages/cli/test/scripts/task-meta.integration.test.ts:L41`。 |
| `get_context.py`、`task.py`、`add_session.py` | 分别进入自身引用的 context parser、task parser 和 session argparse；session 的 `--title` 必填。`repo:.heap/scripts/get_context.py:L12`、`repo:.heap/scripts/task.py:L803`、`repo:.heap/scripts/add_session.py:L1487` | 直调不先经过 launcher 的收据检查及 chdir；程序名和环境也可能不同。workflow、Codex hook 和模板均有直接调用，例如 `repo:.heap/workflow.md:L119`、`repo:.codex/hooks/session-start.py:L469`。 |
| `heap.py`、`heap_config.py`、`heap_todo.py` | 分别由自身分发器、config argparse 和 todo 手写解析器处理参数。`repo:.heap/scripts/heap.py:L187`、`repo:.heap/scripts/heap_config.py:L82`、`repo:.heap/scripts/heap_todo.py:L301` | **直接运行 heap.py 的普通项目命令仍执行项目根定位和收据检查**；顶层帮助/版本在这些检查前返回，distribution 有不同分发路径，执行其命令需 `-IS`。shell launcher 总是添加 `-IS`；其余脚本不得套用该检查结论。 |

其余 blueprint、fork、history、unattended 的自身解析器、参数和未验证行为分别记录在 D 行。全量错误和运行时副作用仍为未知，未执行这些直接脚本。

`mem` 手写解析的无子命令默认是 list，但在隔离 HOME 实测 `heap mem -h` 和 `heap mem --json` 都退出 2，分别报告 `unknown command: -h`、`unknown command: --json`；`heap mem --help` 可用。该差异不能被帮助文字中的 `-h` 覆盖。mem.ts:46（`repo:packages/cli/src/commands/mem.ts:L46`）

## task 上下文三个入口

| 现状及候选 | 实际参数和行为 | 输出、错误和迁移约束 |
| --- | --- | --- |
| `task add-context` → `project task context add` / `task context add` | `DIR FILE PATH [REASON]`；`REASON` 省略或空字符串时为 `Added manually`。`FILE` 是不含路径分隔符的普通文件名，未以 `.jsonl` 结尾则自动追加；`implement`/`check` 只是常用示例，并非解析器的唯一允许值。`PATH` 必须是已有文件或目录；目录保存尾 `/` 和 `type=directory`，追加 JSONL。 | 成功打印 `Added file/directory`；按文本包含路径判重，重复只警告并返回 0；目录或路径无效返回 1；参数错误返回 2。候选必须保留任意合法 JSONL 文件名、可选 reason、重复和目录语义，不能把 `FILE` 收窄为 enum。task.py:881（`repo:.heap/scripts/task.py:L881`）、task_context.py:65（`repo:.heap/scripts/common/task_context.py:L65`） |
| `task list-context` → `project task context list` / `task context list` | **只有 `DIR`**；依次显示存在的 `implement.jsonl` 和 `check.jsonl`，略过无效 JSON、非对象及无 `file` 的行；没有可用行显示 `no curated entries yet`。 | 本轮隔离运行 `task list-context 01-02-cli-command-map` 返回 0，两个文件各显示 2 条；多传 `implement` 则 `unrecognized arguments: implement`，返回 2。项目 workflow.md:83（`repo:.heap/workflow.md:L83`）、模板 workflow.md:83（`repo:packages/cli/src/templates/trellis/workflow.md:L83`）、TDD workflow:59（`repo:packages/cli/src/templates/trellis/workflows/tdd.md:L59`） 写成 `[action]`，与 解析器:892（`repo:.heap/scripts/task.py:L892`） 实际不符；不是现有过滤能力。 |
| `task validate` → `project task context validate` / `task context validate` | 只有 `DIR`；逐个校验两份标准 JSONL。缺失的文件跳过；存在但没有有效条目则失败；无效 JSON、非对象、`_example`、路径不存在等报错。已记录分支不存在、代码文件或过大为警告。 | 成功返回 0，错误返回 1；两份文件都不存在也会因均被跳过而通过，不能将其解释为已具备注入上下文。隔离运行 A 的 validate 返回 0、两份各 2 条。详见 task_context.py:159（`repo:.heap/scripts/common/task_context.py:L159`）、校验器:272（`repo:.heap/scripts/common/task_context.py:L272`）。 |

`curated_entry_count` 同时承认旧 `path` 字段，而 list/validate 按 `file` 判定；迁移或一致化时不能把这几种行为当成完全相同。task_context.py:130（`repo:.heap/scripts/common/task_context.py:L130`）

实际下游：项目和发行模板工作流直接写三条命令；heap-meta skill:112（`repo:.agents/skills/heap-meta/references/local-architecture/task-system.md:L112`） 及其发行副本使用直接 Python 路径；Copilot parallel 模板:114（`repo:packages/cli/src/templates/copilot/prompts/parallel.prompt.md:L114`） **仍调用已移除的 `init-context`**，124–125、153 行调用 add/validate；Codex 注入 hook:498（`repo:.codex/hooks/inject-subagent-context.py:L498`） 是 JSONL 消费方而非上述命令的直接调用者；OpenCode 注入模板:55（`repo:packages/cli/src/templates/opencode/plugins/inject-subagent-context.js:L55`） 直接读取 implement JSONL。测试证据包括 regression.test.ts:6386（`repo:packages/cli/test/regression.test.ts:L6386`）、空清单校验:6447（`repo:packages/cli/test/regression.test.ts:L6447`）、非对象 list:6585（`repo:packages/cli/test/regression.test.ts:L6585`）、task-switch:147（`repo:packages/cli/test/scripts/task-switch.integration.test.ts:L147`）。这些测试被阅读而非本轮执行。文档含旧 `.trellis` 示例，如 everyday-use.mdx:230（`repo:docs-site/start/everyday-use.mdx:L230`）；不能把旧项目路径当成当前项目路径。

除上述人工检查外，对仓库脚本、工作流、`.agents`、`.codex`、发行模板、CLI 测试和 docs-site 的 **1,128** 个可读文本文件做了精确命令文本扫描；234 条 G/L 路径中 194 条至少有一条文本引用、40 条未命中。结果保存在每行 `caller_references`；文本引用不是执行证明，动态构造调用、未扫描旧项目及大于 2 MB 的文件可能遗漏。检查现有脚本、Skills、Hooks、模板、文档、测试及旧项目时，应分别更新调用位置、JSONL 消费协议、错误和退出码测试；不应因命中数推定迁移已完成。

## 静态快捷和语义冲突：可评审候选

已确认的五对是 **整棵** `project init ↔ init`、`project status ↔ status`、`project task ↔ task`、`project context ↔ context`、`project workflow ↔ workflow`。额外建议 `project probe ↔ probe`；这是候选。实现时每对同一参数必须有相同作用、输出、错误和退出码；不可根据 cwd、Shared/Private、版本或 Python 是否存在改指另一个命令，也不可形成链或环。能力缺失时两侧须返回同一明确不可用结果。

| 冲突 | 当前证据 | 候选迁移与代价 |
| --- | --- | --- |
| `workflow` | 全局裸命令进入模板选择，在非 TTY 且无 `--template` 时报错；离线裸命令输出 `.heap/workflow.md`。见 workflow.ts:615（`repo:packages/cli/src/commands/workflow.ts:L615`）、离线分发:156（`repo:.heap/scripts/heap.py:L156`）。 | 候选 `project workflow` 默认显示当前文件；原全局选择、列出、保存参数迁至 `project workflow template ...`，根 `workflow` 是整树快捷。已有全局脚本和交互调用必须显式迁移；不按环境重定向。离线不具备模板能力时须明确不可用。 |
| `status` / `probe` | 全局 status 是项目、安装、用户/宿主及运行时的综合视图；离线无 status/probe 注册。environment-report.ts:362（`repo:packages/cli/src/cli/environment-report.ts:L362`） | `project status` 保留原综合输出，根 status 是其静态快捷；`project probe` 独立检查身份，不合并用途。离线不可实现相同结果时明确报不可用，不偷偷改为 context 或其他语义。 |
| `project` | 现有全局 `heap project register/list/attach/detach/relocate` 实际是 host 私有项目注册表；离线正常入口不注册它。heap_project.py:14（`repo:packages/cli/src/templates/trellis/scripts/heap_project.py:L14`） | 迁至 `host projects ...`，释放 `project` 作为规范对象；不能保留把 `heap project` 动态解释为旧注册表的根别名。`--git-marker` 的显式写入和跨副本身份检查须保留。 |
| `config` | 默认项目配置；`--user` 转个人偏好；`--compare-user` 仅显式比较，个人候选不自动生效。runtime.ts:515（`repo:packages/cli/src/cli/runtime.ts:L515`）、user-preferences.ts:41（`repo:packages/cli/src/commands/user-preferences.ts:L41`） | 拆到 `project config` 和 `user config`，比较保持显式参数；不保留根据选项改变目标的根快捷。当前六个项目键和两个个人键的默认值/限制见 config 规范（`repo:.heap/spec/cli/backend/commands-config.md:L1`） 与清单帮助。 |
| `channel` | 现有 `--scope` 可选 project/global；无 scope 的 `channel prune` 例外地遍历所有项目桶，而非仅当前项目。rm.ts:82（`repo:packages/cli/src/commands/channel/rm.ts:L82`） | 候选按固定 `project channel` / `host channel` 分开；旧无 scope prune 须由显式宿主全桶操作承接，或作为破坏性行为变更明确迁移。不要让根快捷根据 scope 换目标。 |
| 裸入口及直接脚本 | 全局裸 `heap` 是概览，本地裸入口是帮助；直接 `init_developer.py` 只取首参并忽略额外参数，而 launcher 要求恰好一个合法名字。 | 保持入口发现与项目能力分开；迁移直接脚本时核对根定位、脚本收据、隔离、参数验证及错误，不能声称旧脚本与 launcher 完全等价。 |

## 清理和所有权：只评估，不执行

| 范围 | 已有能力 / 候选 | 边界与影响 |
| --- | --- | --- |
| Heap 数据 | `heap storage prune` **当前不存在**；可评审 `host storage prune`，若提供 `storage` 快捷须整棵固定映射 host storage。现有 `doctor storage [directory] [--recursive] [--json]` 只报告，默认目录 `.`，不是清理。environment-storage.ts:99（`repo:packages/cli/src/cli/environment-storage.ts:L99`） | Heap 数据中有用户偏好、私有知识、历史、状态和注册表，不是所有内容都可删除。候选必须明确所有者、对象、引用、保留/恢复与授权；不预设 `~/.heap` 整体可删。 |
| 频道和调试事件 | `channel prune` 只清频道，且无 scope 默认跨项目桶；`debug --clear` 清本机跨项目调试事件。 | 二者均不是通用存储 prune；频道仍需排除活跃工作者和显式保留项。channel/rm.ts:82（`repo:packages/cli/src/commands/channel/rm.ts:L82`）、debug.ts:95（`repo:packages/cli/src/cli/debug.ts:L95`） |
| host 注册表 | `host projects ...` 是对现有 `heap project ...` 的候选改名；当前 `detach` 删除副本登记，可移除对应 Git marker，保留私有知识与其他副本。project_identity.py:197（`repo:packages/cli/src/templates/trellis/scripts/common/project_identity.py:L197`） | 注册表、项目知识 `projects/<id>/knowledge` 和每副本 `state/<copy>` 是不同对象；无引用或无副本不等于可安全删除知识。project_identity.py:39（`repo:packages/cli/src/templates/trellis/scripts/common/project_identity.py:L39`） |
| 项目和业务构建产物 | `heap project clean` **当前不存在**。这是项目清理候选，具体目标及声明机制未定。 | 业务仓库中的 `dist/` 可能属于其他工具或用户，不能根据目录名宣称 Heap 所有；须以可验证的项目产物声明和授权限定。Shared `.heap/`、Private 外置知识、项目文件与业务产物分别处理。 |
| 已安装 CLI / 本地构建 | 全局 `uninstall --global` 与项目 `uninstall` 是不同分支；后者在 Private 只 detach，在 Shared/legacy Private 删除项目管理内容。index.ts:245（`repo:packages/cli/src/cli/index.ts:L245`） | `debug/dist/current` 是开发 CLI 稳定链接及可能被 host hook 引用的版本，不能当业务 `dist/` 自动删除；旧包可被运行进程或集成使用。`repo:debug/README.md:L55`、release-process.md:20（`repo:.heap/spec/cli/backend/release-process.md:L20`） |

## 可复核命令与本轮结果

以下源码命令均只读；`diff` 的退出 1 表示观察到差异，不能算同一性通过。此前全局帮助查询的隔离环境与结果已按 ID 保存；本次返工不重设 HOME 或 CODEX_HOME，也不需要重跑全局帮助。

```sh
git rev-parse HEAD
readlink -f /home/wkyuu/.local/bin/heap
cat packages/cli/package.json .heap/.version .heap/scripts/runtime.json
rg -c '\.command\(' packages/cli/src/cli/{index,environment}.ts packages/cli/src/commands/{channel/index,pack,extension,platforms}.ts
rg -n 'const groups|\.command\(name\)|runRuntime\(' packages/cli/src/cli/runtime.ts
rg -n 'add_parser\(|for (name|op|action) in|choices=' .heap/scripts/task.py .heap/scripts/heap_*.py .heap/scripts/common/{context_cli,context_memory}.py
rg -n 'add-context|list-context|init-context|task\.py validate' .heap/workflow.md .agents packages/cli/src/templates packages/cli/test docs-site
sha256sum .heap/scripts/common/task_context.py packages/cli/src/templates/trellis/scripts/common/task_context.py debug/dist/current/dist/templates/trellis/scripts/common/task_context.py
diff -qr .heap/scripts packages/cli/src/templates/trellis/scripts -x __pycache__ -x runtime.json
diff -qr packages/cli/src/templates/trellis/scripts debug/dist/current/dist/templates/trellis/scripts -x __pycache__ -x runtime.json
```

本次返工对本地 config 做了以下只读挂载下的解析检查；两个调用均在执行配置读取或写入前返回 2。

```sh
bwrap --ro-bind / / --dev-bind /dev/null /dev/null --setenv GIT_OPTIONAL_LOCKS 0 \
  -- ./.heap/bin/heap config --user
bwrap --ro-bind / / --dev-bind /dev/null /dev/null --setenv GIT_OPTIONAL_LOCKS 0 \
  -- ./.heap/bin/heap config explain task_mode --compare-user
```

本轮这些检查分别得到：HEAD 与链接如上；静态注册计数 `10,4,1,6,5,25`；本地/模板/安装 Python 文件数 `63/68/68`；三份 `task_context.py` 的 SHA-256 均为 `777b0e229567f3f0c9ca3146ab8696fa3c52c73d266372d9d5bfd06f3006c313`；多传 action 的退出码为 2。`task validate 01-02-cli-command-map` 在只读挂载下通过，两份清单各 2 条；测试策略查询为 `normal`、历史证据未记录。本交付未写 task testing 记录，交由 MA 处理。

### 持久、可复制的只读验算

从仓库根复制并运行下面整块；默认读取当前 A 目录。归档后只将第一行改为 `HEAP_MAP_DIR=.heap/tasks/archive/2027-01/01-02-cli-command-map python3 -B - <<'PY'`，月份替换为 MA 实际归档月份。程序不修改环境变量、不写文件、不执行项目代码，也不移动任务；`2027-01` 只是用于模拟的路径形状。

算法从 283 条记录的**现有路径**选择五棵已确认子树，逐行推导规范路径和根快捷；同时显式检查六个 task context 改名、全局 workflow 迁移、两个已移除入口、本地缺失 init/status、内部协议和旧直接脚本的排除，以及额外 probe 候选。它不依赖已有快捷字段来决定是否检查。另逐列比对 Markdown 与 JSON，核对静态注册行、动态组、task AST、手工核验的 Python 家族成员、结构化来源/调用方行号、空白和两个虚拟位置的源码引用与同目录链接。正则与预先审阅的家族名单是覆盖辅助；源码变化后仍须人工重新核对动态注册与转发，程序通过不证明命令副作用等价。

预期退出 0、`problems: 0`；当前数据为 283 条、G/L/D=169/65/49，静态注册 51、动态组 19、Python 家族 85，每份 task parser 19；五棵子树检查 61 行，其中 59 行有映射、2 个旧入口已移除、6 个改名和 1 个 workflow 例外；额外 probe 候选 1，唯一快捷 33。检查 12 个直接脚本、1,419 条结构化来源/调用方引用、383 个 Markdown 源码引用和 5 个同目录链接；后两项分别在活动和虚拟归档位置各检查一次。

首次从账本运行时，检查器因匹配到自身的旧链接检测字面量而误报；已将该字面量拆开，复验通过。该问题只影响检查脚本，没有修改项目代码。

另在独立进程内临时将 `G:task:create` 的快捷字段设为 `—`，检查器按预期报该 ID 并非零退出；这验证了漏填也会被检查。该试验只改变进程内数据，没有修改清单文件。

```sh
python3 -B - <<'PY'
from pathlib import Path, PurePosixPath
from collections import Counter, defaultdict
import ast
import json
import os
import posixpath
import re

# Run from the repository root. After archive set HEAP_MAP_DIR to the new
# repository-relative task directory. This script only reads files.
root = Path.cwd().resolve()
task = root / os.environ.get('HEAP_MAP_DIR', '.heap/tasks/01-02-cli-command-map')
assert (root / '.git').exists() and task.is_dir(), 'run from the repository root; check HEAP_MAP_DIR'
map_file = task / 'command-map.md'
ledger_file = task / 'coverage-ledger.md'
manifest_file = task / 'command-inventory.json'
manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
rows = manifest['rows']
by_id = {r['id']: r for r in rows}
counts = Counter(r['runtime'] for r in rows)
assert len(rows) == len(by_id) == 283
assert counts == {'G': 169, 'L': 65, 'D': 49}
for row in rows:
    if row['runtime'] in ('G', 'L'):
        assert row['id'] == row['runtime'] + ':' + row['path'].replace(' ', ':'), row['id']
        prefix = 'heap ' if row['runtime'] == 'G' else './.heap/bin/heap '
        assert row['existing'] == prefix + row['path'], row['id']
assert json.loads((root / 'packages/cli/package.json').read_text())['version'] == '0.6.17'
assert json.loads((root / '.heap/scripts/runtime.json').read_text())['version'] == '0.6.17'
assert (root / '.heap/.version').read_text().strip() == '0.6.17'

# Compare each visible table cell with its corresponding machine record.
map_text = map_file.read_text(encoding='utf-8')
table_rows = {}
for line in map_text.splitlines():
    if not line.startswith('| `'):
        continue
    cols = [x.strip() for x in re.split(r'(?<!\\)\|', line[1:-1])]
    assert len(cols) == 6, line
    match = re.fullmatch(r'`([^`]+)`<br>`([^`]+)`', cols[0])
    assert match, cols[0]
    key, existing = match.groups()
    assert key not in table_rows, key
    table_rows[key] = (existing, cols[1:])
assert set(table_rows) == set(by_id)

def escape(text):
    return str(text).replace('|', r'\|').replace('\n', ' ')

for key, row in by_id.items():
    for field in ('existing', 'effect', 'canonical', 'shortcut', 'decision', 'reason', 'source', 'help'):
        assert row.get(field), (key, field)
    assert row['decision'] in ('保留', '合并', '改名', '移除'), key
    source_path, number = row['source'].rsplit(':', 1)
    expected = (escape(row['existing']), [escape(row['effect']),
        '`' + escape(row['canonical']) + '`', '`' + escape(row['shortcut']) + '`',
        escape(row['decision'] + '：' + row['reason']),
        '`repo:' + source_path + ':L' + number + '`'])
    assert table_rows[key] == expected, ('table/manifest mismatch', key)

# Source registration coverage: literal TS calls plus dynamic Map expansion.
static_files = ['packages/cli/src/cli/index.ts', 'packages/cli/src/cli/environment.ts',
    'packages/cli/src/commands/platforms.ts', 'packages/cli/src/commands/pack.ts',
    'packages/cli/src/commands/extension.ts', 'packages/cli/src/commands/channel/index.ts']
static = {f'{p}:{n}' for p in static_files
    for n, line in enumerate((root / p).read_text(encoding='utf-8').splitlines(), 1)
    if '.command(' in line}
assert len(static) == 51
actual_sources = {r['source'] for r in rows if r['runtime'] == 'G'}
assert static <= actual_sources, ('unaccounted TS registrations', sorted(static - actual_sources))
source = (root / 'packages/cli/src/cli/runtime.ts').read_text(encoding='utf-8')
block = source.split('const groups = new Map([', 1)[1].split(']);', 1)[0]
dynamic = set(re.findall(r'\[\s*"([a-z-]+)"\s*,', block))
actual_dynamic = {r['path'] for r in rows if r.get('kind') == 'dynamic'}
assert len(dynamic) == 19 and dynamic == actual_dynamic

# AST extraction covers both copies of the task parser and the removed guard.
def task_commands(path):
    tree = ast.parse((root / path).read_text(encoding='utf-8'))
    return {n.args[0].value for n in ast.walk(tree)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)
        and n.func.attr == 'add_parser' and n.args
        and isinstance(n.args[0], ast.Constant) and isinstance(n.args[0].value, str)}
local_task = task_commands('.heap/scripts/task.py')
template_task = task_commands('packages/cli/src/templates/trellis/scripts/task.py')
assert len(local_task) == 19 and local_task == template_task
for runtime in ('G', 'L'):
    have = {r['path'].split(' ', 1)[1] for r in rows
        if r['runtime'] == runtime and r['path'].startswith('task ')}
    assert have == local_task | {'init-context'}, (runtime, have ^ (local_task | {'init-context'}))

# Manually reviewed loop/hand-written families: check exact members, not just totals.
families = {
    'project': ('heap_project.py', 'register list attach detach relocate'),
    'history': ('heap_history.py', 'log status retry diff commit restore'),
    'integration': ('heap_integration.py', 'install update uninstall register doctor hook'),
    'context': ('common/context_cli.py', 'list show add edit doctor remember'),
    'agreement': ('heap_agreement.py', 'add check list show update revoke history clear summary|local prepare|local import|local discard|local set|local resolve'),
    'private-convert': ('heap_private_convert.py', 'resume rollback'),
    'task': ('task.py', ' '.join(sorted(local_task | {'init-context'}))),
    'todo': ('heap_todo.py', 'list add done'),
    'fork': ('heap_fork.py', 'init capture review decide sync-point'),
    'unattended': ('heap_unattended.py', 'init next begin finish fail block resume revoke'),
    'blueprint': ('heap_blueprint.py', 'draft export import status done'),
    'config': ('heap_config.py', 'list get explain set reset'),
}
family_total = 0
for group, (file, words) in families.items():
    if group == 'agreement':
        first, *others = words.split('|')
        expected = set(first.split()) | set(others)
    else:
        expected = set(words.split())
    prefix = 'packages/cli/src/templates/trellis/scripts/' + file + ':'
    found = {r['path'][len(group)+1:] for r in rows if r['runtime'] == 'G'
        and r['path'].startswith(group + ' ') and r['source'].startswith(prefix)}
    assert found == expected, (group, sorted(found ^ expected))
    family_total += len(found)
    if group in {'task', 'context', 'todo', 'fork', 'unattended', 'blueprint', 'config'}:
        local_children = {r['path'][len(group)+1:] for r in rows if r['runtime'] == 'L'
            and r['path'].startswith(group + ' ')}
        assert local_children == expected, ('local family', group, sorted(local_children ^ expected))
        assert 'L:' + group in by_id and 'G:' + group in by_id
assert family_total == 85
assert sum(r.get('kind') == 'manual' for r in rows if r['runtime'] == 'G') == 5
assert sum(r.get('kind') == 'personal' for r in rows if r['runtime'] == 'G') == 6
assert sum(r.get('kind') == 'branch' for r in rows if r['runtime'] == 'G') == 3
assert 51 + 19 + 85 + 5 + 6 + 3 == counts['G']

# Five whole subtrees: derive expected mappings from every actual G/L source
# path, including rows with an empty shortcut. Explicit exceptions are checked.
roots = {'init', 'status', 'task', 'context', 'workflow'}
scoped = [r for r in rows if r['runtime'] in ('G', 'L') and r['path'].split()[0] in roots]
assert len(scoped) == 61
renames = {'add-context': 'add', 'list-context': 'list', 'validate': 'validate'}
removed = workflow_exception = renamed = mapped = 0
for row in scoped:
    path, rt = row['path'], row['runtime']
    parts = path.split()
    if path == 'task init-context':
        assert row['canonical'] == row['shortcut'] == '—' and row['decision'] == '移除', row['id']
        removed += 1
        continue
    if len(parts) == 2 and parts[0] == 'task' and parts[1] in renames:
        suffix = 'task context ' + renames[parts[1]]
        assert row['decision'] == '改名', row['id']
        renamed += 1
    elif path == 'workflow' and rt == 'G':
        suffix = 'workflow template'
        assert row['decision'] == '改名', row['id']
        workflow_exception += 1
    else:
        suffix = path
    assert row['canonical'] == 'heap project ' + suffix, row['id']
    assert row['shortcut'] == 'heap ' + suffix, row['id']
    mapped += 1
assert (mapped, renamed, workflow_exception, removed) == (59, 6, 1, 2)
assert 'L:init' not in by_id and 'L:status' not in by_id
assert by_id['G:probe']['shortcut'] == 'heap probe'
assert by_id['G:probe']['canonical'] == 'heap project probe'
assert all(r['shortcut'] == '—' for r in rows if r['runtime'] == 'D')
assert by_id['D:local-distribution:context:--minimal']['shortcut'] == '—'

# All shortcut entries, including optional probe: no conflicts, chains or
# inconsistent descendant mappings. D entries are distinct old/internal paths.
targets = defaultdict(set)
for row in rows:
    if row['runtime'] in ('G', 'L') and row['shortcut'] != '—':
        assert row in scoped or row['id'] == 'G:probe', row['id']
        targets[row['shortcut']].add(row['canonical'])
assert sum(len(v) for v in targets.values()) == len(targets)
aliases = {a: next(iter(v)) for a, v in targets.items()}
for a, target in aliases.items():
    assert not any(target == b or target.startswith(b + ' ') for b in aliases), ('shortcut chain', a)
    for descendant, dest in aliases.items():
        if descendant.startswith(a + ' '):
            assert dest == target + descendant[len(a):], ('subtree conflict', a, descendant)

# Check corrected local config and direct scripts without executing them.
assert '个人偏好及比较需已安装 CLI' in by_id['L:config']['effect']
assert [o['exit'] for o in by_id['L:config']['observations']] == [2, 2]
direct = [r for r in rows if r['id'].startswith('D:script:')]
assert len(direct) == 12
assert all('继承清单中' not in r['arguments'] for r in direct)
getdev = by_id['D:script:get_developer.py']
assert '不解析' in getdev['arguments'] and '退出 1' in getdev['errors']
tree = ast.parse((root / '.heap/scripts/get_developer.py').read_text())
assert not any(isinstance(n, ast.Attribute) and n.attr == 'argv' for n in ast.walk(tree))
assert 'Developer not initialized' in (root / '.heap/scripts/get_developer.py').read_text()

# Every structured evidence reference is repository-root relative. The same
# reference is resolved for a virtual active and a virtual archive position;
# sibling Markdown links are remapped to the real three files without moving.
def check_ref(ref):
    path, number = ref.rsplit(':', 1)
    pure = PurePosixPath(path)
    assert not pure.is_absolute() and '..' not in pure.parts, ref
    file = root / pure
    assert file.is_file() and 1 <= int(number) <= len(file.read_text(encoding='utf-8').splitlines()), ref

structured = 0
for row in rows:
    for field in ('source', 'entry_source', 'parser_source', 'dispatch_source'):
        if row.get(field):
            check_ref(row[field]); structured += 1
    for ref in row.get('caller_references', []):
        check_ref(ref); structured += 1
texts = {f.name: f.read_text(encoding='utf-8') for f in (map_file, ledger_file)}
for f in (map_file, ledger_file, manifest_file):
    text = f.read_text(encoding='utf-8')
    assert text.endswith('\n') and '\r' not in text, f.name
    assert not any(line.endswith((' ', '\t')) for line in text.splitlines()), f.name
virtual = [PurePosixPath('.heap/tasks/01-02-cli-command-map'),
    PurePosixPath('.heap/tasks/archive/2027-01/01-02-cli-command-map')]
source_refs = sibling_links = 0
for filename, text in texts.items():
    assert ('](' + '../' * 3) not in text, filename
    refs = re.findall(r'`repo:([^`\s]+):L([1-9][0-9]*)`', text)
    links = re.findall(r'\[([^\]]+)\]\(([^)]+)\)', text)
    source_refs += len(refs); sibling_links += len(links)
    for base in virtual:
        for path, number in refs:
            check_ref(path + ':' + number)
        for _, target in links:
            dest, _, anchor = target.partition('#')
            assert dest in ('command-map.md', 'coverage-ledger.md', 'command-inventory.json'), target
            simulated = PurePosixPath(posixpath.normpath(str(base / dest)))
            assert simulated.parent == base and (task / dest).is_file(), target
            if anchor:
                content = (task / dest).read_text(encoding='utf-8')
                headings = re.findall(r'^#{1,6}\s+(.+?)\s*$', content, re.M)
                slugs = {re.sub(r'[^\w -]', '', h.lower()).replace(' ', '-') for h in headings}
                assert anchor in slugs, target
print(json.dumps({'rows': len(rows), 'runtimes': dict(counts), 'static_registrations': len(static),
    'dynamic_groups': len(dynamic), 'python_family_entries': family_total,
    'task_parsers_per_runtime': len(local_task), 'whole_subtree_rows': len(scoped),
    'mapped': mapped, 'task_context_renames': renamed, 'workflow_exception': workflow_exception,
    'removed_legacy': removed, 'optional_probe_rows': 1, 'unique_shortcuts': len(aliases),
    'direct_scripts': len(direct), 'structured_refs': structured, 'markdown_source_refs': source_refs,
    'sibling_links': sibling_links, 'virtual_positions': len(virtual), 'problems': 0}, ensure_ascii=False))
PY
```

`git diff --check` 在先前检查中退出 0；A 当前未跟踪，因此上面的逐文件空白和表格检查独立覆盖 A 内容。


## 原始要求逐项复核

| 要求 | 交付与结果 |
| --- | --- |
| 先审阅并 startup；不绑定、切换或推进 A | 本页记录审阅和 `bound=false`；A 状态独立核对为 `in_progress`，生命周期留给 MA。 |
| 只修改获准的 A 交付，不改计划、JSONL 或其他仓库文件 | 本次仅修订 `command-map.md`、`command-inventory.json` 和本账本；只读分析辅助脚本位于 `/tmp`，交付验证不依赖它。 |
| 全局、离线、动态注册、子解析器、直接脚本、模板及未分级项 | 映射表与 283 个 ID 按来源对账；内部 `--distribution`、手写解析和诊断模块单列。 |
| 每项映射、作用、参数、默认值、别名、错误及证据 | 表格和机器清单逐行对应；帮助或源码不支持的默认值、错误及调用方明确标为未知，不把候选当现状。 |
| user/host/project 归属与整树静态快捷 | 本页冲突表及快捷检查覆盖五对已确认映射和一对 probe 候选；不承诺现有版本已实现。 |
| workflow、status、project 等语义冲突 | 已给出各自来源、具体迁移候选和不兼容代价，离线缺能力不动态改向。 |
| task 上下文三命令与工作流差异 | 参数、默认、输出、失败、文件内容和 `[action]` 冲突均单列，并记录实际只读命令结果。 |
| 脚本、Skills、Hooks、模板、文档、测试与旧项目影响 | 人工证据和 1,128 文件文本扫描均已记录；动态构造及未提供的旧项目保持未知。 |
| storage prune、project clean、注册表、项目与 dist 归属 | 清理边界表逐项区分现有命令与未实现候选；未执行清理。 |
| 三方版本来源、覆盖数、验证和限制 | 独立记录 0.6.17、来源及内容差异；记录 283 个 ID、帮助例外和各项检查结果。 |
| 归档前后引用及同目录链接 | `repo:` 源码引用从仓库根解析；持久检查模拟活动和归档两种位置，并核对三个同目录交付文件，不移动目录。 |
| 不依赖临时脚本的覆盖和整树检查 | 本页嵌入可复制只读程序，从每个现有 G/L 路径推导整树预期，并逐项检查已移除及改名等例外；不仅检查已填快捷的行。 |

尚未核实：`convert --help` 超时的原因及操作行为；逐个命令的所有数据状态、错误/退出分支和未在帮助列出的动态默认值；实际 Windows launcher 行为；未扫描的旧项目及动态生成调用方；全部编译 JS 与当前 TS 的严格一致性。没有执行初始化、清理、构建、发布、提交、归档或真实用户数据操作，也没有运行无关测试套件。
