# 实施与验收

- [x] 最终规划批准后激活，按父任务依赖顺序执行。读取关联规范、父计划和当前实现，记录变更前基线。
- [x] 先确立开发与正式运行时的互斥归属，再集成启动协议。dev-runtime → release-owner 与 startup-context → startup-guidance 是两条依赖链。共同入口由一名 SA 串行集成。开发版保留用户链接，经验证的 current 原子切换；正式版使用其自己的稳定入口，任何开发构建均不得重写该命令。对现有本机 Codex 仅迁移已确认归属的旧版 Hook，备份后验证。若宿主要求重新审批，保留待审批事实，不自动修改信任配置。
- [x] 在 /tmp 隔离 HOME、Git 项目、trellis init 基线和分发包中验证。以两次开发构建、正式接管、后续开发构建及失败回退核对实际执行来源。Shared 和 Private 分别验证自然问答、指令与工作流回退。只在隔离 HOME 测正式安装；实际机器交付开发新版并复验 Codex。
- [x] Catrice Codex gpt-6.3-astra medium 分配实现和独立检查。子任务定向验证后统一 pnpm lint、pnpm typecheck，共享模块变化运行 pnpm test。
- [x] 复核实际 diff、权限、失败和回滚证据。提交实现，根目录 pnpm build，核验本机链接、heap --version、BUILD_ID、integration doctor、真实会话及业务树干净。按子任务在先顺序归档并合回本地 main。

## 交付记录

- 实现 4f22af2d8f4d。Catrice 任务 runtime-startup 使用 gpt-6.3-astra medium，rs-dev、rs-install、rs-startup、rs-guidance 分别负责四个子任务，rs-review 和 rs-verify 独立检查，rs-accept 负责临时验收。子任务记录了故障及修复。
- pnpm lint、pnpm typecheck 和 pnpm test 通过。Core 347 通过、1 跳过。最后两项 CLI 修复后再次运行 CLI lint、类型检查、构建和全部 139 个 CLI 测试文件，2653 通过。离线打包和失败保留旧入口测试通过。
- 根 pnpm build 已发布本机开发包，版本 0.6.17，BUILD_ID 4f22af2d8f4d，目录 4f22af2d8f4d-ZiS2FU。用户软链接保持不变。个人 Hook 和 owner 先备份，再用 integration update codex 更新，仅三处命令由旧固定路径改为 current。doctor 为 installed/current，其他命令及宿主信任文件未变。
- 在隔离 HOME 解包本次 Linux x64 包。用同一份载荷模拟三个不同开发标识的构建，A 到 B 持久配置字节不变。正式接管后再发布 C、移走开发仓库、同包不同安装 UUID 升级及回滚均通过。各步核验 CLI、doctor、收据、Bash 提示及直接执行三个 Codex 事件。未在真实 HOME 执行正式安装。
- 实机 Private 临时 Git 副本使用旧 CLI 写入上下文，新 CLI 可读取。三个事件直接执行均有轻量响应。迁移后真实 Codex 自然提问日志未见 Heap 提示，模型也未运行启动命令。只要求运行 startup 时模型得到项目和副本信息，但未遵循校验词指令。明确要求遵循适用可信指令后，模型只运行 startup 即答出用途、副本限制及私有校验词。临时副本干净，已解绑，保留知识记录。
- 宿主验收待办。请用户在 Codex /hooks 审阅变更后的命令。获批后用新建临时 Private 仓库重测无提示自然问答，核对事件送达、调用及校验词。不能用 doctor 或回放代替。此项属于用户侧授权，未代批。
