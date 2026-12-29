# P0 精简 heap init 并对齐 Shared 与 Private

## 目标与现状

让开发者在首次初始化时选择工程方式，开始工作后再完善项目知识。在相同条件下，两种模式对通用能力给出相同的选择、默认值和结果解释。

- Shared 的 Pack 在宿主之前出现，工作流由参数或默认值决定（packages/cli/src/commands/init.ts:1073、2210）。Private 已提供离线工作流选择（packages/cli/src/commands/private-assets.ts:214）。
- 两条路径都会要求勾选知识类别并逐条输入正文（packages/cli/src/commands/init-context.ts:30、init.ts:1223、private-init.ts:339）。现有 Context 已能发现根目录及 docs 下的同名资料（.heap/scripts/common/context_files.py:66）。
- Shared 可按包设置规范（init.ts:1410、1444）。Private 拒绝分包选项（private-init.ts:235），初始化计划尚不接收包配置（.heap/scripts/common/private_init_plan.py:78）。

## 需求与验收

| ID | 需求 | 可观察的通过条件 |
| --- | --- | --- |
| R1 | 初次交互统一决策顺序 | 身份可确定、无额外授权的普通单仓只询问宿主、Workflow、Spec、Pack。支持跳过宿主。已提供的选项不再问。可识别的宿主有推荐提示，未授权不更改用户级配置。 |
| R2 | 共享工程选项 | 两模式均可离线选 Native、TDD、Channel，默认 Native。Spec 默认内置，可选空白和自有来源。Pack 默认跳过，可选官方或本地，第三方依赖单独授权。显式来源和既有安全检查继续生效。 |
| R3 | 知识按需维护 | 不再询问类别和正文，不建空文档、待办或占位状态。结束时提示一次发现入口。已有 ROADMAP.md、docs/ARCHITECTURE.md 可被发现，冲突显示来源，不复制、不覆盖。之后可用 CLI 或 Agent 添加资料。 |
| R4 | 分包按需出现 | 检测到受支持的多包工程才追加分包选择。两模式支持统一规范、按包选择及退出分包，能通过 packages 上下文查到正确范围。Private 配置、规范与历史不进入业务仓库。 |
| R5 | 项目连续性 | 空仓与已有代码首次接入均可用。已有项目保留原生规则与阶段识别。加入团队、重复初始化及明确重新配置均不无故重选或重置工作流、规范、知识和任务。 |
| R6 | 保持自动化与授权边界 | -y 不新增提问、联网或安装授权。已有命令行参数保留语义。取消选择时未发布项目文件。失败时区分未初始化、核心已完成及可重试的附加操作。 |

## 范围外

不实施 P1–P3、变更宿主支持名单、自动启动 Agent、生成或导入正文、新增 Shell Hook、迁移存量项目或推进原有五个规划任务。
