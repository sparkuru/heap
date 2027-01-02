# Heap CLI 1.0 设计契约建议

**状态：仅供评审，尚未实现。** 除明确标为现状的内容外，命令示例、行为、退出码和能力均为目标设计。[逐项交叉验收账本](cross-acceptance.json)逐条消费 A 的固定清单；[验收说明](acceptance.md)记录证据、未知及可复制的只读检查。本文 `repo:` 后均为仓库根相对路径，B 内文档互链使用同目录相对路径，便于一起归档。

A 的固定输入为 `repo:.heap/tasks/archive/2027-01/01-02-cli-command-map/command-inventory.json`、`repo:.heap/tasks/archive/2027-01/01-02-cli-command-map/command-map.md` 和 `repo:.heap/tasks/archive/2027-01/01-02-cli-command-map/coverage-ledger.md`；归档提交 `4425c6c0`，清单 SHA-256 为 `bcd1e14b0bece46bc2a0d73b4be8e99e1ee843daeec3c93f1720bd3f24bc119a`。实施前应重新核对固定输入与实际 checkout；B 对 A 候选作出调整时，在对应账本行列出差异和证据。

<a id="principles"></a>
## 1. 已决定原则与设计建议

用户已决定：Heap 本地优先、默认安静、无常驻调度；用户决策授权 → Agent 编排 → Heap 提供状态、规则和可靠操作 → 项目。规范根对象只有 `user`、`host`、`project`；下文五对快捷关系覆盖整棵子树。日常发现突出 `init --private`、`status`/`probe`、`task list`。零配置要有可用默认流程；配置逐键声明允许层级、覆盖和来源；临时会话覆盖不得覆盖强制规则或授予权限。能力或版本缺失时明确报告，不能改变快捷目标。设计覆盖 Shared/Private、多机、多项目、多 Agent、全局 CLI 和项目离线入口。上述原则本身不授予任何实际操作权限。

除已决定原则外，本文的 `member`、`probe` 快捷、`template`、`prune-all-buckets`、全局选项、发现协议、退出码及 P0–P2 划分都是 **B 的建议**，不冒充 0.6.17 现状或已接受的产品决定。优先级不删减 283 条清单。

| 对象 | 职责 | 例子与边界 |
| --- | --- | --- |
| `user` | 个人身份、个人偏好、工作约定和个人 pack/extension 库 | `user identity`、`user config`；仅操作个人对象，不自行创建项目文件或修改宿主。 |
| `host` | 机器环境、AI host 集成、宿主频道/存储与项目副本注册表 | `host projects list`、`host integration`；注册表记录不等于项目知识，也不授予删除权限。 |
| `project` | 选定工作区/副本、任务、规则、工作流、项目频道和会话记录 | `project task list`、`project session`；项目成员选择引用个人并初始化其项目工作区，不创建全局身份。 |

建议以 `user identity set/show` 管理个人身份，以 `project member select <name>` / `project member show` 选择或读取项目关联。`select` 承接现有 `.developer` 和项目 workspace 初始化，包括已有身份及错误处理，但不静默写个人存储。A 曾建议 `project developer` / `project identity show`；B 将项目关联和个人身份分开，因为 `repo:.heap/scripts/init_developer.py:25`、`repo:.heap/scripts/common/developer.py:91`、`repo:.heap/scripts/get_developer.py:15` 操作的是项目状态。迁移应保留现有环境变量 → 当前副本 → 主 worktree 的身份查找顺序，直到另经评审变更（`repo:.heap/scripts/common/paths.py:106`）；不得静默跨机发布身份。

<a id="mapping"></a>
## 2. 命名、作用域与静态整树快捷

命名使用小写 kebab-case；对象通常用单数，宿主集合 `projects` 例外。动作使用稳定动词：`list` 列集合，`show` 读单项，`status` 给汇总状态，`probe` 检测身份，`prune` 清理符合条件的托管对象，须声明所有者和明确范围。新增命令按其读取或修改的状态归属；跨对象行为拆成明确路径。注册前检查名称冲突，并说明参数、默认值、效果、权限、能力、错误、输出及迁移。内部协议不是普通公开命令。

以下每对覆盖所有现有和未来后缀、参数、选项、语义、结果与错误：

| 规范子树 | 根快捷 | 职责 |
| --- | --- | --- |
| `heap project init` | `heap init` | 项目初始化，包括 `--private` |
| `heap project status` | `heap status` | 项目为中心的汇总状态 |
| `heap project task` | `heap task` | 全部任务子树 |
| `heap project context` | `heap context` | 全部项目上下文子树 |
| `heap project workflow` | `heap workflow` | 当前工作流与模板子树 |

B 另建议 `project probe` ↔ `probe` 整树对应；它不是上述五对已决定关系。本文不建议根级 `config`、`channel`、`storage`、`developer` 或旧项目注册表快捷。注册时禁止重名、同一拼写指向多个规范目标、快捷指向快捷、链、环或覆盖规范对象。解析器只将快捷直接归一化到规范动作一次；cwd、Shared/Private、操作系统、全局/离线或版本均不能改变动作目标。`--help`、`--version`、`--discover` 和 `help <path>` 是元信息入口，不是第四个对象；`help <path>` 直接调用规范帮助渲染器，不形成快捷链。建议统一 `-V` / `--version`；当前全局 `-v` 的调用方须迁移。

选项明确拆分如下，**两者是不同名字、不同参数和不同用途**：

| 建议选项 | 参数与适用范围 | 行为 |
| --- | --- | --- |
| `--help-scope <user\|host\|project>` | 必须与 `--help --all` 同用；仅可指定一次；省略时显示全部对象 | 仅过滤完整帮助的显示内容，不选择副本、不检查身份、不改变动作。不能与 `--discover` 或 `--project-copy` 同用。 |
| `--project-copy <COPY_ID>` | 带一个非空副本标识；适用于 `project` 子树、其整树快捷以及只读 `--discover`；仅可指定一次 | 显式选择经核验的本机项目副本；`COPY_ID` 为本机可验证的副本标识，Shared 或 Private 在运行时具备该能力时可通过只读 probe 获得；若当前运行时不能识别该副本则报能力不可用，不为查询自动登记或写入。未知、冲突或不安全时在副作用前报错。无此选项时按文档化的当前目录规则选择；两种方式都不改变命令目标。此选项不用于帮助过滤或选择 `user`/`host` 动作。 |

新接口不再用裸 `--project` 同时表达两件事。旧版完整帮助中的 `--project` 是历史过滤形式，调用方迁至 `--help-scope project`；选择副本的目标写法为 `--project-copy COPY_ID`。例如 `heap --project-copy COPY_ID task list` 与 `heap --project-copy COPY_ID project task list` 选中同一副本并执行同一规范动作。缺值、重复、作用域错误或互斥组合均为用法错误，不能静默忽略。身份不明确时必须先报错。

对同一运行时、副本、输入、参数及授权，规范入口与快捷入口的副作用、数据、stdout、stderr、错误和退出码均一致，包含能力缺失；帮助与 JSON 使用规范路径，避免仅因调用拼写而不同。全局可用而离线不可用时，离线两侧都返回 `CAPABILITY_UNAVAILABLE`，不能改为其他动作或假装获得完整结果。跨运行时能力不同不表示同一运行时内的两侧可以不同。

<a id="conflicts"></a>
## 3. 关键冲突及目标行为

**工作流。** 当前全局裸 `workflow` 进入模板选择，非 TTY 且未指定模板时报错；本地裸 `workflow` 输出项目工作流原始字节（`repo:packages/cli/src/commands/workflow.ts:615`、`repo:.heap/scripts/heap.py:156`）。建议全局和离线的 `project workflow` / `workflow` 都读取当前项目工作流，普通文本保留原字节；JSON 模式包装内容。旧全局模板选择及 `--template`、`--marketplace`、`--list`、`--offline`、`--save-as`、`--force`、`--create-new` 移到 `project workflow template` / `workflow template`，组合约束保持明确。旧全局调用须迁移；离线未实现同等模板能力时，两侧返回同一不可用错误，不按环境改向，也不暗中联网。

**status 与 probe。** 建议 `project status` / `status` 保留以项目为中心、包含安装、用户/宿主及运行时组件的汇总；可选组件不可用须明确标注，必需能力缺失须报不可用。`project probe` / `probe` 专门检测所选副本身份及模式，不注册、关联、修复或初始化。建议 JSON 的 `data` 至少包含 `status` 和 `copyId`：身份经验证且当前运行时能提供本机副本标识时 `copyId` 为非空字符串，否则为 `null` 并说明该能力不可用；不得仅为生成标识写入注册表。无有效标识时，显式 `--project-copy` 返回能力或身份错误。现有全局汇总证据为 `repo:packages/cli/src/cli/environment-report.ts:362`；普通本地入口当前没有公开的 status/probe。不能用 context 冒充其中任一命令。

**任务上下文三命令。** 首次迁移建议保留 0.6.17 的参数与行为；新 JSON 包装和本契约退出码是明确的接口变更，不能宣称旧新输出逐字相同。

| 现有入口 | 建议规范入口；根 `task` 是整树快捷 | 参数与行为核对 |
| --- | --- | --- |
| `task add-context DIR FILE PATH [REASON]` | `project task context add DIR FILE PATH [REASON]` | `FILE` 是任意合法普通文件名，不能收窄成 `implement\|check` 枚举；无 `.jsonl` 时追加后缀。`PATH` 必须存在；目录保存尾 `/` 和 `type=directory`。理由省略或空时为 `Added manually`；重复路径警告并退出 0；路径或任务无效退出 1，参数错误退出 2。 |
| `task list-context DIR` | `project task context list DIR` | 仅接受 `DIR`；列出现存 implement/check 文件中的有效条目，跳过无效 JSON、非对象及无 `file` 的行。旧工作流里的 `[action]` 不是现有过滤能力，多余参数应报用法错误。 |
| `task validate DIR` | `project task context validate DIR` | 校验存在的标准清单；不存在的文件被跳过，存在但为空或无效会失败；两份都缺失也可能通过。curated count 对旧 `path` 的处理与 list/validate 对 `file` 的处理不同。通过不证明已具备注入上下文。 |

证据：`repo:.heap/scripts/task.py:881`、`repo:.heap/scripts/common/task_context.py:65`、`repo:.heap/workflow.md:83` 和 A 的固定账本。迁移调用方及 JSONL 消费协议，不凭帮助缩窄参数。旧 `init-context` 已移除，不应恢复。

**频道。** 将旧 `--scope project/global` 分成 `project channel …` 的当前项目桶和 `host channel …` 的全局桶；新路径拒绝旧 `--scope`，不得依据选项改指另一对象。旧版未指定 scope 的 prune 调用 `listProjects()`，遍历项目桶及 `_global`、`_legacy`、`_default` 保留桶（`repo:packages/cli/src/commands/channel/rm.ts:113`、`repo:packages/cli/src/commands/channel/store/paths.ts:183`）。B 在 A 的两个候选之外建议第三个明确入口 `host channel prune-all-buckets`，并要求全桶范围单独授权；不能把旧无 scope 清理误迁为当前项目清理。保留 `--all`、`--empty`、`--idle <duration>`、`--ephemeral` 互斥、`--keep`、活跃工作者排除和删除前复查，并逐桶报告失败；实际等价仍需未来验证。

**配置与注册表。** 现有根 `config` 同时处理项目设置和 `--user` 个人偏好；建议拆成 `project config` / `user config`，`project config explain KEY --compare-user` 仅显式比较，不自动应用个人候选。普通本地解析器当前不接受 `--user` 或 `--compare-user`，不能冒充已支持（`repo:.heap/scripts/heap_config.py:82`、`repo:packages/cli/src/commands/user-preferences.ts:41`）。当前 `project register|list|attach|detach|relocate` 管宿主私有项目注册表，建议迁为 `host projects …` 并保留身份、`--git-marker` 和授权边界；原根 `project` 不再作为注册表快捷。detach 仅分离选定副本登记及可选 marker，不删除 Private 知识、其他副本或个人偏好（`repo:packages/cli/src/templates/trellis/scripts/common/project_identity.py:197`）。旧 `uninstall --global` 与项目卸载分别迁至 `host uninstall` 和 `project uninstall`，不能继续用选项静默切换对象。

**清理。** `host storage prune` 和 `project clean` 均为 **尚不存在的建议**；不建议根 `storage` 快捷。前者的 `--category cache --plan` 只列出可证明为 Heap 所有且未引用的缓存，展示所有者、具体目标、排除项及原因；`--apply --yes` 仍需对应类别和目标的独立授权，删除前复核身份、引用及活跃使用，计划过期则失败。默认排除个人偏好、Private 知识/历史、项目文件、宿主注册表和正在使用的安装目标。`project clean --plan` 只依据明确的项目产物声明；`--apply --yes` 重新核对所有权和授权。不能仅凭 `dist/` 名称删除业务产物，不能推断 Shared `.heap/`、Private 知识、注册表或 `debug/dist/current` 可删；无有效声明时计划为空。两者不互相卸载集成，不跟随不安全链接；无明确可用备份时须说明不可逆，不假称可恢复。`doctor storage` 继续只读。本轮不执行任何清理。

<a id="discovery"></a>
## 4. 四级帮助示例（目标设计，非现状输出）

裸命令只做只读导航，不初始化、不绑定、不触发宿主写入：

```text
$ heap
Heap 工作区管理
开始：heap init --private        初始化 External Private 知识
检查：heap status                汇总状态    heap probe   身份
任务：heap task list             列出任务
帮助：heap --help                常用命令    heap --help --all   完整命令树
```

```text
$ heap --help
用法：heap [--project-copy COPY_ID] [--session-set KEY=VALUE] [--json] [--non-interactive] <command>
对象：user（身份/偏好）、host（机器/集成）、project（工作区）
常用项目快捷：init、status、probe、task、context、workflow
查看：heap init --private | heap status | heap probe | heap task list
完整帮助：heap --help --all [--help-scope user|host|project]
副本选择：--project-copy COPY_ID；该选项不用于过滤帮助。
Agent 发现：heap --discover --json --schema-version 1
```

以下方括号展开所有列出的子节点；组本身也可能可调用。实际完整帮助还须标记各命令的能力状态：

```text
$ heap --help --all
全局选项：-h, --help; --all; -V, --version
          --discover; --schema-version <N>; --json; --non-interactive
          --help-scope <user|host|project>（仅过滤完整帮助）
          --project-copy <COPY_ID>（仅选择项目副本，不可与帮助过滤同用）
          --session-set <KEY=VALUE>（由 Agent 按调用显式传入）
user identity [set, show]
user config [list, get, explain, set, reset]
user agreement [add, check, list, show, update, revoke, history, clear, summary,
                local [prepare, import, discard]]
user pack [register, list, unregister]; user extension [register, list, unregister]
host projects [register, list, attach, detach, relocate]
host integration [install, update, uninstall, register, doctor, hook]
host doctor [storage]; host setup; host debug; host uninstall
host mem [list, search, extract, context, projects]; host storage [prune]
host channel [create, send, wait, interrupt, spawn, run, rm, prune,
              prune-all-buckets, list, messages, kill, post, forum,
              thread [rename], context [add, delete, list], title [set, clear]]
project init [--private]; project status; project probe; project member [select, show]
project task [mode, create, context [add, list, validate], start, testing, current,
              finish, set-branch, set-base-branch, set-scope, set-meta, rename,
              archive, list, add-subtask, remove-subtask, list-archive]
project context [list, show, add, edit, doctor, remember]
project workflow [template]; project config [list, get, explain, set, reset]
project channel [create, send, wait, interrupt, spawn, run, rm, prune, list,
                 messages, kill, post, forum, thread [rename],
                 context [add, delete, list], title [set, clear]]
project session [options]; project todo [list, add, done]; project handoff; project continue
project fork [init, capture, review, decide, sync-point]
project unattended [init, next, begin, finish, fail, block, resume, revoke]
project blueprint [draft, export, import, status, done]
project pack [add, status]; project extension [apply]; project platforms
project history [log, status, retry, diff, commit, restore]
project convert; project private-convert [resume, rollback]
project update; project migrate; project ablate; project restore; project uninstall
project clean
快捷：init -> project init; status -> project status; probe -> project probe;
      task -> project task; context -> project context; workflow -> project workflow
使用 heap <path> --help 查看完整参数、效果、能力和授权。
```

```text
$ heap task list --help
用法：heap [--project-copy COPY_ID] project task list [--mine] [--status STATUS] [--json]
列出所选项目的任务；只读，不绑定或改变任务。
快捷：heap [--project-copy COPY_ID] task list
能力：以 heap --discover --json 的当前运行时报告为准。
```

此处完整帮助列出本版建议的公开树；内部端点不列入。每个子命令的实际帮助须完整列出参数、默认值、例子、所有者、读写范围、权限、JSON 和能力。规范与快捷帮助逐字一致。若选项变化，须对照 `repo:.heap/scripts/task.py` 和固定 A 清单复核，不能将上述目标示例当作现状证据。

<a id="machine"></a>
## 5. Agent 发现、输出与授权（建议 v1）

`heap --discover --json --schema-version 1` 只读、离线、非交互，不绑定或修复项目。返回单个 UTF-8 JSON 对象：`schemaVersion: 1`、`kind: "discovery"`、`runtime: {version, distribution, projectFormatVersion}`、`objects`、`globalOptions` 和 `commands`。未选择项目时 `projectFormatVersion` 为 `null`。每个命令包括规范 `path`、直接对应的 `shortcuts`、`arguments`/`options`（类型、是否必填、默认值、可重复和互斥）、`effects`、`authorization`、`availability`（`available`/`unavailable`/`unknown` 及原因）、格式和引入版本。不可用的公开子树仍列出，不泄露内部协议、秘密或私有绝对路径。无法确认时报告 `unknown`，不能自行推断能力。

以下仅展示一个命令及与本次修正相关的三个全局选项条目；生产发现结果须包含其余公共全局选项和全部公开命令：

```json
{"schemaVersion":1,"kind":"discovery","runtime":{"version":"1.0.0","distribution":"global","projectFormatVersion":"1"},"objects":["user","host","project"],"globalOptions":[{"name":"--help-scope","type":"enum","takesValue":true,"allowEmpty":false,"values":["user","host","project"],"requires":["--help","--all"],"appliesTo":["help-all"],"exclusiveWith":["--project-copy","--discover"],"purpose":"help_filter","repeatable":false},{"name":"--project-copy","type":"string","takesValue":true,"allowEmpty":false,"valueName":"COPY_ID","appliesTo":["project","discover"],"exclusiveWith":["--help-scope","--help"],"purpose":"copy_selector","repeatable":false},{"name":"--session-set","type":"key-value","takesValue":true,"allowEmpty":false,"valueName":"KEY=VALUE","appliesTo":["project"],"exclusiveWith":[],"repeatable":true,"duplicateKey":"error","lifetime":"invocation","grantsPermission":false}],"commands":[{"path":["project","task","list"],"shortcuts":[["task","list"]],"arguments":[],"options":[{"name":"--status","type":"string","required":false,"default":null,"repeatable":false,"exclusiveWith":[]}],"effects":{"read":["project.tasks"],"write":[]},"authorization":{"required":[]},"availability":{"state":"available","reason":null},"formats":["text","json"],"introduced":"1.0.0"}]}
```

调用方先选择支持的 schema 主版本；v1 可忽略新增字段，未知必需字段或不支持的主版本在副作用前返回 `SCHEMA_UNSUPPORTED`、退出 7。即使请求的主版本不支持，协商失败也使用稳定 v1 错误封套。项目格式和运行时版本分别判断；不兼容时返回 `VERSION_MISMATCH` 或 `CAPABILITY_UNAVAILABLE` 并说明可用版本，不自动升级。没有发现协议的旧运行时不能假定支持 v1；调用方停止或使用明确获准的旧版适配器。

支持 `--json` 的非流式命令成功和失败均在 stdout 输出 **一个** JSON 对象和结尾换行；不混入提示或进度。成功格式：

```json
{"schemaVersion":1,"ok":true,"command":["project","task","list"],"data":{},"warnings":[]}
```

失败格式：

```json
{"schemaVersion":1,"ok":false,"command":["project","task","list"],"error":{"code":"PROJECT_UNAVAILABLE","message":"项目身份不可用。","details":{},"retryable":false},"warnings":[]}
```

`data` 使用各命令声明的类型；`details` 有界且脱敏。普通文本数据走 stdout，安全诊断及提示走 stderr；机器调用应读取封套与退出码，不依赖 stderr。流式命令必须先另行定义版本化帧格式。错误不得输出秘密、原始环境、私有绝对路径或无关配置；规范及快捷两侧都返回规范 `command`。

| 退出码 | 目标含义及错误类 |
| --- | --- |
| 0 | 成功，包括明确报告的空列表；不代表任务清单已具备注入内容。 |
| 1 | 内部或 I/O 失败：`INTERNAL_ERROR` / `IO_ERROR`；如有部分副作用，须说明。 |
| 2 | 参数、键、组合或值无效：`USAGE_ERROR` / `INVALID_VALUE`。 |
| 3 | 功能缺失：`CAPABILITY_UNAVAILABLE`。 |
| 4 | 项目/副本身份缺失、冲突或不安全：`PROJECT_UNAVAILABLE` / `IDENTITY_CONFLICT`。 |
| 5 | 缺少授权、权限或非交互所需确认：`AUTH_REQUIRED` / `PERMISSION_DENIED`。 |
| 6 | 状态或目标冲突、计划已过期：`STATE_CONFLICT`。 |
| 7 | 运行时、项目格式或 schema 不兼容：`VERSION_MISMATCH` / `SCHEMA_UNSUPPORTED`。 |
| 130 | 用户中断；可安全输出时为 `CANCELLED`。 |

无 TTY 或 `--non-interactive` 时不提示、不隐式信任、不自行安装、联网、覆盖、清理或提升权限。缺少具体选择或独立授权时，副作用前返回 5。`--yes` 只确认本次已明确描述的动作和目标，不授予宿主集成、依赖安装、网络、覆盖、项目访问或其他用户决策；`init --private --yes` 不包含 `--install-integrations` 或 `--install-deps` 的授权。`--json` 和命令声明的 JSON stdin 都不是授权。部分失败不能报告为完全成功。

<a id="configuration"></a>
## 6. 零配置、逐键层级与 explain

未设置个人或宿主配置时，内建默认值与明确选择/初始化的项目可支持帮助、发现、状态和任务列表等适用只读流程；初始化仍须明确授权。默认值不是权限。

层级记号：`U` 为个人偏好，`H` 为普通宿主配置，`P` 为项目配置，`T` 为明确任务快照或覆盖，`S` 为 Agent 显式传入的临时覆盖，`M` 为适用的强制规则。**本版建议不存在通用 `host config` 普通配置层，也不提出任何普通宿主配置键。** 因此以下六个项目键和两个个人键均不允许 `H`，`H` 不能覆盖任何层、不能成为有效值来源；企图用宿主层设置这些键时报 `INVALID_VALUE`，`explain` 将 `H` 标为 `unsupported` 并说明原因。`host integration`、项目注册表等已有宿主管理对象不因此消失，但不是这些键的继承层。宿主可以提供适用的强制规则，作为 `M` 的 `mandatory-host` 来源约束允许值；它不是普通 H 值，也不创建操作权限。未来如另提宿主配置键，须单独定义键名、默认值、允许层级、覆盖关系、来源和迁移，不能声称当前已有。

`S` 不需要 Heap 常驻管理器或 Agent 生命周期管理。Agent 按自己的编排，在每次需要的调用中显式传入 `--session-set KEY=VALUE`；该值只存在于该调用进程，调用结束即失效、不持久化、不自动传播。需要同一 Agent 会话的多次调用应用相同覆盖时，Agent 对每一次分别传入；其他 Agent 或项目不会自动继承。只有表中允许 S 的键接受该参数；该选项可为不同键重复，重复同一键、非法键、层级或与 M 冲突的值在副作用前报错。规范入口与快捷使用完全相同的临时参数和结果。本文不设计 session wrapper、不启动或监督 Agent；现有 `project session --title TITLE ...` 仍是项目会话日志操作，其现有必填参数、副作用和分派不因 S 改变（`repo:.heap/scripts/add_session.py:1487`）。

例如，同一 Agent 若希望两个独立调用都采用 `testing_policy=normal`，需分别传值；第二次不会自动继承第一次。两个调用仅读取选定任务和配置，不修改 P/T，也不绑定任务：

```text
heap --project-copy COPY_ID --session-set testing_policy=normal project config explain testing_policy --task TASK
heap --project-copy COPY_ID --session-set testing_policy=normal task testing --task TASK
```

逐键规则如下；每行的普通宿主层 H 均明确不允许。下表是建议，现状差异列单独说明，不能把 U/T/S 新继承机制冒充现状。

| 键、值及内建默认 | H | 建议的允许层级、覆盖和来源 | 现状、差异及迁移理由 |
| --- | --- | --- | --- |
| 项目 `task_mode`：`development\|learning\|discussion\|creative`；`development` | 不允许 | `P` 提供新任务默认；创建时明确 `--mode` 或建议的 `--mode-from-user` 形成 `T` 快照。已有任务只允许规划阶段通过 task mode 改变；不允许 `S`。M 可限制选项。 | 当前创建时保存项目模式快照，`--mode` 和规划阶段 `--set` 已有；U 仅为个人候选。显式复制是新建议，保留旧快照避免改变已有任务。 |
| 项目 `testing_policy`：`normal\|focused\|skip`；`normal` | 不允许 | `P` → 明确的 `T` 覆盖/`inherit`；`S` 可设为 `normal`；仅当当前有效值已是 `focused` 时可显式设为 `focused`，不能设为 `skip`。如需保持其他当前值（包括 `skip`），须省略 S。建议的 `task testing --set-from-user` 显式复制 U 到 T，仍受 M 约束。 | 现有项目和任务覆盖/继承已存在；`skip` 不免除用户明确要求、review、lint、typecheck 或 CI。S 和个人显式复制为新设计。 |
| 项目 `codex.dispatch_mode`：`auto\|inline`；`auto` | 不允许 | `P` → 显式 `S`，只在 M 和宿主能力允许时生效；不允许 U/T。偏好不证明存在 Agent、宿主能力或委派授权。 | 当前为项目偏好；无效显式值回退 `inline` 并警告。S 为新设计，迁移时保留现状回退证据并在 explain 中标出。 |
| 项目 `session_auto_commit`：布尔值；`true` | 不允许 | `P`；`S` 只能设为 `false`，或使用现有单次 `--no-commit`；不允许 U/T。M 及旧 `.private` marker 的禁用约束优先。`true` 也不授予提交权限。 | 当前 Journal 和 archive 使用该设置，Shared/Private 作用范围不同；旧 marker 强制 false。建议明确临时关闭，不赋予新提交权限。 |
| 项目 `session_commit_message`：非空单行字符串；`chore: record journal` | 不允许 | 仅 `P`，不允许 U/T/S；只用于 Journal 自动提交，archive 使用自己的消息。 | 当前为项目范围；保持范围，避免个人文本静默进入共享工作流。 |
| 项目 `max_journal_lines`：正整数；`2000` | 不允许 | 仅 `P`，不允许 U/T/S；下次 Journal 写入检查时生效，不回写旧日志。 | 当前项目行为及无效标量回退 `2000` 在迁移中保留证据，不引入跨机偏好。 |
| 个人 `task_mode`：上述四种模式；默认 **unset** | 不允许 | 仅 `U`；不自动继承到 P/T/S。仅在显式 `task create --mode-from-user` 时复制到新任务 T；U 未设置时按创建命令规定使用显式模式或 P/内建默认。 | 当前个人模式只是候选，`--compare-user` 仅比较；显式复制为新建议，不改变现有项目。 |
| 个人 `testing_policy`：`normal\|focused`；默认 **unset** | 不允许 | 仅 `U`，不允许 `skip`；明确授权的 `task testing --set-from-user` 可复制到 T，仍受 M 限制；不自动继承。 | 当前个人候选只支持 normal/focused，而 P/T 可支持 skip。显式复制为新建议，不能免除强制要求。 |

现有六键和默认值见 `repo:.heap/spec/cli/backend/commands-config.md:1`、`repo:.heap/scripts/heap_config.py:82`；个人候选值见 `repo:packages/cli/src/commands/user-preferences.ts:5`。当前个人存储源码在无法确认所有权的 Windows 环境拒绝操作（`repo:packages/cli/src/commands/user-preferences-store.ts:73`）；实际 Windows 未运行，能力须标为未验证或不可用。配置检查器对损坏配置比部分运行时读取器严格（`repo:.heap/scripts/common/config.py:88`），迁移时须区分：保留无效值及回退警告证据，不泄露无关 YAML。个人偏好变化不自动影响另一台机器，也不赋予 host 或 Agent 权限。

`project config explain KEY [--task EXACT] [--compare-user] --json` 只读返回：键和类型、内建默认、每个层级的允许状态及 set/unset、有效值、获胜来源、未采用原因、适用 M 及其来源、任务快照时间、回退警告。此命令处理六个项目键；H 为 `unsupported`、`set: false`，绝不会是 `source`；宿主强制规则单独列为 `mandatory-host`。当本次 S 生效时，session 层显示 `set: true`，有效来源为 `session_invocation`，不改变持久 P/T。未给 `--task` 时不解析当前活动任务；不创建目录、不改变绑定、不泄露无关数据。两个个人键由 `user config explain KEY --json` 只读解释：U 为有效个人候选或 unset，H 同样为不允许、非来源，不接受 `--task`，也不隐式读取或改变项目；M 的宿主来源仍单列为约束。例如项目键：

```json
{"schemaVersion":1,"ok":true,"command":["project","config","explain"],"data":{"key":"testing_policy","default":"normal","layers":[{"scope":"host","allowed":false,"set":false,"reason":"该键不允许普通宿主层"},{"scope":"project","allowed":true,"set":true,"value":"focused"},{"scope":"task","allowed":true,"set":true,"value":"normal"},{"scope":"session","allowed":true,"set":false}],"effective":"normal","source":"task_override","reason":"明确的任务覆盖；仍受强制规则约束","personalCandidate":{"set":true,"value":"focused","applied":false},"constraints":[{"source":"mandatory-host","description":"不得跳过用户明确要求的验证"}]},"warnings":[]}
```

多 Agent 可看到同一副本的持久项目/任务状态，但每次 S 独立传递、独立校验授权；不同项目和副本隔离。任务快照不因后续 P/U 修改而变化。Shared 规则作用于共享 checkout；Private 知识与每副本状态使用经核验的各自存储。各宿主注册表独立，除用户明确授权的未来传输外不后台同步。

<a id="compatibility"></a>
## 7. 下游迁移、回退及后续阶段

破坏性发布前应识别旧命令和格式、迁移调用方、记录版本；不默认永久保留所有旧别名。如经批准暂留兼容别名，须在适用的整树两侧直接指向同一规范动作，不能形成链或按环境改目标。旧全局/离线 `workflow`、`config --user`、频道 scope 和 `project` 注册表含不兼容语义，不保留有歧义的动态别名。旧客户端应获得明确版本/能力错误及替代路径；内部适配器须版本化。

| 下游 | 影响、验证与回退建议 |
| --- | --- |
| 直接脚本和启动器 | `repo:.heap/scripts/task.py`、`repo:.heap/scripts/get_context.py`、`repo:.heap/scripts/add_session.py`、`repo:.heap/scripts/init_developer.py`、`repo:.heap/scripts/get_developer.py` 等各有解析、cwd、收据和隔离边界；逐调用方核对参数、stdout、错误和副作用，不能当作快捷别名。回退时保留配套的旧脚本与运行时。`repo:.heap/bin/heap.cmd:1` 仅做源码审阅，Windows 未实测。 |
| Skills | 更新 `repo:.agents/skills/heap-meta/references/local-architecture/task-system.md:112`、`repo:.agents/skills/heap-channel/references/command-reference.md:303` 及发行副本中的命令、scope、帮助过滤与副本选择示例；与匹配运行时一起回退。 |
| Hooks | `repo:.codex/hooks/inject-subagent-context.py:498` 消费清单，`repo:.codex/hooks/session-start.py:469` 直接调用脚本；分别核对协议、身份、stdout 和不意外绑定。保留兼容的 hook/运行时组合。 |
| 模板 | `repo:packages/cli/src/templates/copilot/prompts/parallel.prompt.md:114` 仍有已移除的 `init-context`；须迁移并核对 add/list/validate。`repo:packages/cli/src/templates/trellis/scripts`、本地运行时及收据作为版本化整体更新；不能假定已安装编译产物与源码一致。 |
| 工作流 | `repo:.heap/workflow.md:82` 和 `repo:packages/cli/src/templates/trellis/workflow.md:82` 的旧名称及不支持的 `[action]` 须迁移。任务绑定的工作流快照只经授权迁移，保留本地修改。 |
| 文档 | 搜索 `repo:docs-site`、项目和发行文档；把 `.trellis` 例子识别为旧版，提供旧 → 新命令、帮助选项与离线能力说明，并保留版本化旧文档供回退。 |
| 测试 | 在隔离夹具中更新解析、输出、五树快捷、全局选项互斥、逐键 H/S/M、快照、生成模板、Shared/Private、跨版本和迁移测试；核验新旧实际版本，不从帮助文字推断通过。 |
| 旧项目 | 先检测运行时和项目格式，明确报告修改和冲突；仅经授权导出/备份及迁移。新全局遇旧内嵌运行时应报告版本/能力错误；只有验证过且格式兼容的配套备份才能回退，不静默改写快照或用户数据。 |

建议 **P0**：命令注册与五树快捷、帮助/发现、task context、status/probe 区分、版本及非交互错误和兼容诊断；**P1**：逐键 explain、Agent 显式临时覆盖、个人偏好显式复制、workflow 拆分、host projects/channel 归属与下游迁移；**P2**：独立评审的存储/项目清理、恢复、更多宿主集成及跨版本/跨操作系统覆盖。以上只作未来规划，不代表批准或实现。场景验收和证据见 [验收说明](acceptance.md)。
