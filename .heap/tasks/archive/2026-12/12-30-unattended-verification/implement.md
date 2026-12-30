# 执行计划

- [x] 经用户批准后复核 startup、模式、1.4、测试策略及 spec，独立本地分支启动；按 catrice 当时默认配置派发运行时和测试工作，原作业返工，MA 独立核验。
- [x] 先重现 P3.2 三个反例。梳理 Shared、旧 Private、External Private 的入口、动作表、旧检查点与已有测试夹具。冻结兼容和恢复行为，核对版本拒绝与写入位置。
- [x] R1、R2 对照 task mode、task start、task testing、task archive 和 unattended next/begin/finish。覆盖规划、启动失败、成功、状态变动、归档中断、四模式及三种策略，验证独立任务可继续。
- [x] R3、R4 在 /tmp 临时 Git 仓库验证脏树、暂存差异、同长度改写、未跟踪文件、删除、改名、策略改回、正常提交及归档。检查项目脚本不执行、链接与损坏拒绝、非 Git 诚实提示、重验不重放、权限过期与跨会话恢复。
- [x] R5 从正式 Linux 发行包在源码树外隔离 HOME 验证 install.sh 接管与升级、新旧批次、新旧项目、两种模式及旧 Private。用真实 Codex 验证阻塞解释和恢复决策。检查 startup 文件访问、Git 状态和私有历史。
- [x] 更新指南、模板及 spec。SA 独立审查，MA 核实差异和实机结果。按共享模块规则运行完整回归、pnpm lint、pnpm typecheck、根 pnpm build，核对开发链接与 heap --version。避免旧构建导致脚本一致性误报，偏好测试使用没有 Git 祖先的隔离目录。
- [x] 核对 git diff --cached --check 与实际提交范围。通过后提交、归档、Journal、合回本地 main，不操作远端，不推进后续阶段。
- [x] 实施和独立审查前手动完整读取 .heap/spec/cli/backend/filesystem-safety.md。文件超过自动注入上限，不能只用截断内容。
