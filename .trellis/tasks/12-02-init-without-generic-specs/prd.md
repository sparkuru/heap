# 初始化时允许跳过通用 spec

## 目标与优先级

P2：为不适用通用前后端模板的项目提供真正空白的 spec 初始化选项，降低手工清理成本。

## 来源与本地证据

- 上游：[issue #658](https://github.com/mindfold-ai/Trellis/issues/658)、[PR #659](https://github.com/mindfold-ai/Trellis/pull/659)。
- `packages/cli/src/commands/init.ts:1581` 的自定义 registry 选择与默认选择不同；`:1919` 的 `skipSpecTemplates` 取决于成功下载远程模板，当前“from scratch”不等于不创建通用 spec。

## 验收标准

- [ ] 用户在普通及指定 registry 的初始化流程中都能明确选择不生成通用 spec，同时保留 Trellis 基础运行结构。
- [ ] 单项目、monorepo、交互和非交互入口行为清晰；已有默认及远程模板选择保持兼容。
- [ ] 无通用 spec 时启动、后续 spec bootstrap 和 update 不崩溃或无意回填已跳过内容；验证现有用户文件得到保留。
- [ ] 在 `/tmp` 新项目准备 PRD，运行 heap 的 `trellis init` 和更新回归，并补充 CLI 自动测试。

## 待细化

入口名称、默认值、非交互参数和空 spec 中是否保留最小索引需在实施规划时确定。
