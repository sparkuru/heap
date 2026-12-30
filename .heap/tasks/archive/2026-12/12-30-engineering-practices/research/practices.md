# 工程实践决策清单

基线 281b4b13。以下是调研与建议，不改变当前指令。路径 W 指 marketplace/workflows 下相应模板的 workflow.md，S 指 .heap/scripts。当前项目的 AGENTS.md、发布规范和 Git 钩子是实例，不能当成所有 Heap 项目的默认要求。

## 一次任务中需要做的选择

|场景|现有依据与负责方|建议归属、缺口与生效时间|约束、授权与失败处理|
|---|---|---|---|
|咨询现有命令，随后要求改一个提示|W/native Request Triage、.agents/skills/heap-brainstorm。主 Agent 判断意图与复杂度|保留 Workflow 的轻量 PRD 和完整三件套。暂缓规划深度开关，先收集误判案例|咨询不建任务。小改动按适用流程处理。复杂需求分开记录建任务同意与方案批准，需求变更时只重新确认超出授权的部分|
|已有任务期间修改默认模式|S/common/task_store.py 创建时读取 task_mode，显式 --workflow 可写入任务 workflow.md|继续使用 task_mode。任务模式和工作流是两个维度，未绑定专属工作流时按项目流程解析|以 task mode 与 context --mode phase 核实，不能从今天的项目默认推断昨天的选择。绑定矛盾时暂停受影响步骤|
|TDD 新行为与一次文案调整|W/tdd Phase 2 要求逐行为先红后绿再重构，W/native 由检查步骤验证|保留开发方法在 Workflow。TDD 的首个行为验证与额外回归范围分开解释，见下节|测试授权与实际执行分开。必要验证被明确禁止时先报告冲突，不能声称已完成红绿循环|
|委派实施、独立检查、返工|W/native 2.1–2.2、W/channel-driven-subagent-dispatch 约 292–345 行、S/common/config.py 的 Codex 设置|codex.dispatch_mode 是宿主偏好。将来可讨论独立检查为建议或必需，执行器、提供方与强度由宿主管理|按文件所有权拆分。先核对宿主可用性和用户授权。强制独立审查不可用时标为待审，不能把自审算作独立验收。带复现证据优先接续原作业，复核最终差异|
|并行开发时希望独立分支或 worktree|W/native 分支说明与 S/task.py 的任务元数据。Git 执行真实切换|暂缓自动建分支。先定义当前分支、独立分支、隔离工作树的推荐条件。命名与目录留在项目规范|记录分支不代表已切换。检查工作树、目标分支、脏文件归属与实际 HEAD。重叠写入串行化，不擅自删除已有工作树|
|本地提交并合并，禁止推送|W/native 3.4、.heap/workflow.md Unattended execution、S/heap_unattended.py|提交粒度与合并方式可作项目建议。工作提交、归档、Journal、合并、清理和远端操作分别核对范围|原授权覆盖的动作可连续完成。验证暂存路径、提交号与合并后 HEAD。冲突时保留现场。允许本地合并不授权推送、发布或覆盖远端|
|任务要求少跑回归，但项目有必过检查|S/task.py:435 起、.agents/skills/heap-check、.heap/workflow.md Testing policy|testing_policy 逐次求值，任务 override 优先，inherit 恢复项目值。P2.1 优先解释它对当前工作流的影响|保留显式请求、静态检查、审查和 CI。记录覆盖范围、变更输入、结果或跳过原因。未验证、失败、已跳过均不可报通过|
|增加 CLI 参数后更新文档、归档与 Journal|W/native 3.3–3.5、S/add_session.py、S/common/task_store.py:1696、1751–1763|Spec 描述项目契约，Context 保存资料，Workflow 提醒复核。沿用 session_auto_commit、session_commit_message、max_journal_lines。独立提交开关留待真实分开需求|核对文档与帮助、归档位置和 Git 差异。提交关闭仍可写记录。归档移动成功但提交失败时先检查实际结果，不重复移动|
|打包 CLI、安装验证与发布|项目 AGENTS.md、.heap/spec/cli/backend/release-process.md、.husky/pre-commit|环境、命令和支持矩阵属于项目 Spec 或 CI。Workflow 说明触发时机。暂不从偏好自动执行 shell|检查本地授权与依赖，资格不足仅停相应步骤。记录构建产物、版本和安装目标。构建成功不等于安装成功，更不包含对外发布权|

## 如何处理冲突

1. 先确定项目、任务、阶段和适用的原生指令。区分当前用户指令、明确的强制要求、能被覆盖的默认值。尊重宿主指令顺序，不将任意文档提升为授权。
2. 按每个设置自己的读取时机求值。新建任务才读模式默认，任务显式工作流按快照，测试按执行时覆盖。无统一的“最后一个文件获胜”规则。
3. 对本次动作分别检查能力与授权。主 Agent 能给出计划不代表有可用执行器。能够运行 Git 也不代表可以推送。文件、配置、扩展和历史记录都不能扩大授权。
4. 只在冲突影响当前动作时处理。能共同满足就直接执行，不能满足时说明冲突双方、受阻动作和仍可完成的工作。把实际完成证据与建议分开。

## Shared 与 Private

业务代码的检查要求和动作授权相同。Shared 的项目配置在业务仓库内，编辑本身不自动提交。External Private 写独立知识库并维护私有历史，业务代码提交仍然需要业务仓库的单独授权。Shared 非开发任务归档通常只移动文件，Private 知识历史另行处理。不能用私有历史提交证明业务代码已提交。普通启动不应新增项目扫描，只有进入有关阶段时才加载解释。
