# 扩展点与设计草案

以下以 Heap 0.6.17 当前源码为基线。中列描述今天可用的入口，右列是拟支持的贡献方式。名称用于讨论，尚未定义通用清单格式。

| 扩展点 | 现状与今天可做的事 | 改造后第三方示例 |
| --- | --- | --- |
| Platform | 六个项目宿主使用 AI_TOOLS 和独立配置器，新增内置宿主需改源码。未支持的宿主可自行配合 core-only 使用 | 发布一个仅提供项目指令和 Hook 的宿主包，明确不支持用户级安装 |
| Project Detector | 依据文件、依赖、项目阶段等内置规则分类 | 用 pubspec.yaml 与 Flutter 依赖推荐移动端规范，用户可拒绝 |
| Workspace | 内置 pnpm、npm 系、Cargo、Go、uv、子模块等识别，用户可手工声明 packages | 提供 Maven 多模块发现规则，复用包名和路径检查 |
| Registry | 可在支持的 Git 来源提供模板索引或资源 | 接入企业内网目录或本地离线镜像并声明可用资源种类 |
| Workflow | Native、TDD、Channel 为静态内置列表，作者可发布带索引的外部工作流或保存项目定义 | 独立发布 BDD 工作流，显式接入后自动出现在选择器 |
| Spec | 内置、跳过、自有来源和逐包选择已可用 | 维护版本化 Rust 规范，声明适用范围及推荐条件 |
| Context | 已有固定知识类型及根目录、docs 发现规则 | 注册 ADR 文档集合，按需选择和读取具体决策记录 |
| Policy | 已有测试范围、任务模式及部分提交设置 | 分享独立审查和回归范围预设，显示与项目设置的冲突 |
| Pack | pack.yaml 声明领域流程和资料，官方目录自动枚举，本地可用 heap pack add 显式添加 | 分发 API 设计包，复用其他作者维护的检查能力 |
| Capability | Pack 可引用四个已知工具，版本、校验和安装由内置代码负责 | 通过受限安装器声明工具版本、完整性校验与可用性检查 |
| Agent | Channel 已读取 .heap/agents 下带元数据的 Markdown 角色定义 | 发布可跨项目复用的 Rust 审查员，声明可用执行端 |
| Worker Provider | Channel 的 WorkerAdapter 支持 Claude 和 Codex，运行协议由代码实现 | 作者提供 OpenCode 进程握手、消息转换和中断适配 |
| Session Reader | 本地会话读取覆盖 Claude Code、Codex、OpenCode | 为新宿主提供只读解析器，限制读取范围并按项目过滤 |
| Lifecycle Hook | 项目可配置任务创建、开始、完成、归档后的命令 | 分享归档报告生成规则，由用户审阅并启用具体动作 |

## 复用现有入口

- 以 [frontend-design](../../../../../marketplace/packs/frontend-design/pack.yaml) 为样本。Pack 中的 workflow.md 是领域指导，项目 Workflow 决定任务流程。安装领域包应保留当前工作流及已有任务快照。
- [平台注册表](../../../../../packages/cli/src/types/ai-tools.ts)、[用户级安装](../../../../../packages/cli/src/installer/hosts.ts)、[Worker](../../../../../packages/cli/src/commands/channel/adapters/index.ts) 和[会话读取](../../../../../packages/core/src/mem/adapters/)独立声明支持范围。以 OpenCode 为例，现有项目集成和会话读取不能推导出 Channel 可启动它。
- [Pack 目录](../../../../../packages/cli/src/packs/store.ts)与[依赖适配器](../../../../../packages/cli/src/packs/capabilities.ts)分别处理内容和工具。作者今天可复制并改名一个本地 Pack，引用已有能力。未知依赖仍须拒绝，避免任意安装命令进入清单。

## 提议的职责边界

1. **内容声明**。Workflow、Spec、Pack、Agent、Context 和 Policy 优先用数据及文档表达。发现时仅读必要元数据，普通问答不加载扩展正文。
2. **受限操作**。Detector、Workspace、Registry、Capability 和生命周期事件优先组合 Heap 提供的读取、校验和安装操作。超出内置操作的解析器或命令按可执行代码处理。
3. **可执行适配器**。宿主协议、Worker 和会话解析需要代码时，以清单声明入口和权限。枚举不得执行代码、联网、注册 Hook 或更改全局配置。保留 Agent Hook，不新增 Shell Hook。

## 待评审

- 以类型和 ID 标识扩展，区分清单版本、内容版本和 Heap 兼容范围。明确哪些来源可枚举，同名时如何显示来源、防止本地遮蔽官方 ID。
- 社区 Rust 包可组合规范、角色与 Pack。作者声明所需能力，用户确认来源和选择，Heap 预览写入位置及依赖。拒绝安装依赖后保留可用文档并报告缺失能力。讨论是否允许一个清单组合多个独立版本。
- 约定更新前如何核对已安装版本、用户改动与所有权，失败时如何保留可用版本。讨论团队共享锁定信息与个人工具缓存的分界。Private 不向业务仓库写入扩展文件、回执或历史。
- 明确 P1–P3 偏好合并与来源展示规则。扩展推荐、项目默认值和已有信任均不得授予执行、对外发送、提交或发布权限。

## P4.0 推荐方案（待批准）

### 从现有行为出发

[store.ts](../../../../../packages/cli/src/packs/store.ts) 已区分清单枚举、内容读取和项目写入。[pack.ts](../../../../../packages/cli/src/commands/pack.ts) 的选择器列出官方包和本地路径，裸 ID 仅解析官方来源。保留这些契约。扩展目录提供类型、来源、ID、版本、描述和按需读取入口。Pack 负责解释自身清单、文档及能力。首期只实现这一个类型，不预建 14 套接口。

### 拟议 CLI

| 命令 | 语义 |
| --- | --- |
| `heap pack register ./rust-engineering` | 从显式本地目录校验并保存个人快照，源目录移动后仍可用 |
| `heap pack list` | 离线列举可选来源，和查看当前项目已应用状况的 `heap pack status` 分开 |
| `heap init --pack user:rust-engineering` | 以个人快照初始化，支持叠加 `--private` |
| `heap pack add user:rust-engineering` | 复用现有预览、确认、项目保存和依赖授权流程 |
| `heap pack register ./rust-engineering --replace` | 显式切换个人目录中该 ID 的版本，项目保持原样 |
| `heap pack unregister user:rust-engineering` | 移除个人注册及其未修改的受管副本，拒绝越界、未知文件和被修改的副本 |

### 身份与恢复

- 以类型、来源和 ID 定位条目。保留 `frontend-design` 指向官方、`./frontend-design` 指向当前目录，新增 `user:frontend-design` 指向个人快照。相同 ID 的不同来源仍共用项目内目标，沿用现有文件冲突检查。
- 个人目录放在 HEAP HOME 下，建议相对位置为 `extensions/packs/<id>/`。直接枚举受管目录，无额外全局索引。只接收现有 schema 1 的清单及其明确列举的 Markdown 文件，禁止复制无关文件和链接。禁止将个人来源绝对路径写入项目。
- 用清单 schema 判断格式支持，沿用包版本字符串做等值比较，不改变旧包格式，不推断版本高低。一个 ID 保留一个当前版本。内容指纹覆盖清单和全部声明文档，用来发现漂移，不证明作者身份。
- 在临时位置校验新内容，按 ID 协调并发写入。发布失败或中断后能恢复上次完整版本。注销与替换只操作可确认归属的内容。个人包损坏时列举给出可定位的诊断，其他有效包和默认跳过仍可用。
- 发现阶段只读受限元数据。选择后校验完整内容，预览和发布使用同一份已验证快照。注册、更新和注销都不触发依赖安装。项目中的文档由原有 Pack 路径独立保存，用户目录不会成为团队运行时依赖。

### 后续能力推演

Rust 作者首期可分发领域指导和参考文档。独立 Spec、Agent 声明留到 P4.1。对于仅实现项目集成的宿主，P4.2 应只在对应宿主列表出现，用户级安装、Worker 和会话读取各自按真实支持情况展示。任何宿主注册都不能推导出对其他能力的授权。
