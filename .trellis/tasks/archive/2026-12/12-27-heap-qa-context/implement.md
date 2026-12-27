# 审阅通过后的实施顺序

- [x] 在临时 Git 项目、独立 HOME 建立 Shared、Private 与未注册对照，记录现有提示。检查默认工作流及宿主适配器生成来源。
- [x] 建立核心信息逐项对照表。区分完整可信结果、仅阶段、无注入、来源异常和过期结果。先写缺失与错误路径回归，核实只发提示的宿主仍要求 startup。
- [x] 先调整通用问答分流、AGENTS 与工作流，再调整 Codex 及其他实际发出同类提示的宿主。保留自定义工作流、旧项目更新保护与委派边界。
- [x] 对照 Private 最小消息与启动指令，验证压缩、任务变更、指令截断、指针错误。同步规范与用户说明。
- [x] 核对堆叠请求、模糊同意、未绑定恢复、唯一候选、过期指针、压缩和切换任务。对照现有 CLI 规则检查非法状态转换与失败前后数据。确认无越权写入、无重复审批。
- [x] 更新依赖旧文案的测试，加入行为断言。运行 pnpm --filter @sparkuru/heap exec vitest run test/templates/codex-start.integration.test.ts test/scripts/shared-hooks.integration.test.ts test/scripts/startup-context.integration.test.ts test/scripts/user-integration.test.ts test/commands/workflow-continuity.test.ts，补充受影响宿主和更新路径。运行 pnpm lint、pnpm typecheck；共享模板变动执行 pnpm test。
- [x] 用本地真实 Codex 在隔离项目分别验证 Hook 有效、无注入、Private 规则读取与同会话从查询转向行动。区分指令送达、工具调用、文件变化，核对无越权写入；不可用的宿主明确注明未实测。
- [x] 独立审查后按授权提交、根目录 pnpm build，核对 current、用户链接、heap --version，再归档。只记录本地通用验收。
