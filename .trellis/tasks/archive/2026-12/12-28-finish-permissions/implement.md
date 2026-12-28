# 执行顺序

实施和复核时按变更范围读取 .trellis/spec/cli/backend/quality-guidelines.md 相关章节。
涉及宿主模板时按需读取 .trellis/spec/cli/backend/platform-integration.md 中的渲染与安装约定。
1. P0 交付后启动。由 OpenCode 核对工作流、宿主模板及实际渲染入口，调整授权说明和示例，保留批次限制及分支校验。同步适用规范。
2. 针对生成产物和实际 Git 行为验证组合授权、单项授权、配置关闭、Private、无关暂存及无人值守。复用现有脚本测试，避免仅复述提示文案。
3. 在 packages/cli 执行 pnpm exec vitest run test/templates/unattended-prompts.test.ts test/commands/workflow-continuity.test.ts test/scripts/add-session.integration.test.ts 及受影响归档测试。根目录执行 pnpm lint、pnpm typecheck、pnpm build，共享模块变更执行全套测试。
4. MA 在 /tmp 隔离 Git 仓库与 HOME，准备验收 PRD，分别检查 Shared 首次初始化、已有项目更新和 Private。实际启动 Agent 完成收尾，核对 Git 历史、索引、日志引用及业务库隔离。未通过交原 SA 返工，避免覆盖自定义指令。
5. 核对本机入口、debug/dist/current 和 heap --version。验收后提交、归档、记录 journal 并合回本地 main，不推送。若模板更新异常，保留用户内容并回退本次模板改动。
