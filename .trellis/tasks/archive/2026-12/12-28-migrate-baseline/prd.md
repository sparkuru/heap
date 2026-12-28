# 修复 Trellis 迁移与回滚兼容性

## Goal
让原版 Trellis 0.6.17 项目直接迁入 Heap，必要时能用正式 CLI 完整恢复。

## Requirements
- M1 · P0。原版缺少 Heap 新增的六个上下文模块，现有迁移器将其视为遗失文件（packages/cli/src/utils/migrate-plan.ts:47,287）。应自动补齐合法新增运行文件，继续支持改名前的分支。
- M2 · P0。恢复校验也依赖新增文件分类（packages/cli/src/commands/migrate.ts:177）。合法的新建记录应可回滚，同时保护用户已有内容。
- M3 · P0。现有测试用当前模板模拟原版（packages/cli/test/commands/migrate.test.ts:35）。回归依据须独立于当前模板。

## Acceptance Criteria
- [ ] M1/M3。未手工补文件的原版项目迁移成功，六个模块可加载，本地 CLI 可用，重复执行不重建备份。
- [ ] M2。正常迁移与等价的历史六模块新增记录均能恢复。原有文件内容与权限、Git HEAD 和索引保持一致，新增文件按记录撤销。
- [ ] M1/M2。原版必需文件缺失、回执中已登记的脚本丢失、同名未托管脚本、非法恢复条目或迁移后冲突均安全拒绝，不覆盖用户修改。

## Out of Scope
不扩展来源版本，不修复历史引用或仓库忽略规则，不操作实际业务项目及其备份。
