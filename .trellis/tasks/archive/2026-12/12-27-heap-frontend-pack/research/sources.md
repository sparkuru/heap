# 规划调研（2026-12-27）
静态核对本仓库及上游文件，未安装或执行上游工具。

## 旧目录
git 80dda3a5 将原子模块纳入仓库。marketplace/index.json 列出 3 个 spec、3 个 skill、3 个 workflow。目录中的 mem-recall 未列入该索引。旧 marketplace/README.md 不能作为当前 CLI 契约。
packages/cli/src/utils/template-fetcher.ts 默认访问 https://github.com/mindfold-ai/marketplace/blob/main/index.json ，核对远端 spec 为 electron-fullstack、nextjs-fullstack、cf-workers-fullstack。commands/init.ts 的多包和普通选择、commands/private-assets.ts 的私有下载都需检查。删除本地副本无法关闭远端入口。
utils/workflow-resolver.ts 将 native 作为内置项，其他默认查询共享索引。移除默认来源需明确 tdd 和 channel-driven-subagent-dispatch 的去向，避免只改 URL。核查 cli/index.ts 帮助、既有项目刷新、显式 --registry 和 --workflow-source。回归参考 test/commands/init.integration.test.ts、private-assets.test.ts、test/utils/workflow-resolver.test.ts 和 test/scripts/startup-context.integration.test.ts（相对 packages/cli）。
旧 spec 与 Pack 类型不同，但选入后可能重复规定前端规范。建议将旧在线案例退出默认发现，保留明确指定来源，现有用户文件不自动清理。

## 四个上游项目
- https://github.com/VoltAgent/awesome-design-md 提供 DESIGN.md 参考集合。选择单条，已有文件优先，记录来源和许可。
- https://github.com/nextlevelbuilder/ui-ux-pro-max-skill 的搜索需要 Python 3，--persist 另写 design-system/<project>/MASTER.md。先用非持久查询，避免双份规范。
- https://github.com/pbakaus/impeccable 的 init、document、hook 分别涉及 PRODUCT.md、DESIGN.md、编辑扫描，另有 .impeccable 产物。避免默认整套安装，需测试无额外写入的调用路径。
- https://github.com/garrytan/gstack/blob/main/docs/install.md 的 Codex setup 会启用核心能力，browser 为可选，--pack 会替换已保存选择。不能把选择 browse 等同于安装时只有一个技能。验收前检查宿主、运行环境、浏览器及实际写入。
2026-12-28 已决定复用已有能力，预览后经授权自动补齐所选依赖。需要实证隔离和宿主发现能力后才能宣布 Private 可用。

## 2026-12-28 本地隔离实测，供适配器实现
通过 codeload.github.com/<owner>/<repo>/tar.gz/<commit> 获取上游，以下为本次验证的提交和归档 SHA256。下载须核对，解压只选固定路径，避免解压任意链接、执行 setup 或注入仓库配置。保留 LICENSE。
- awesome-design-md 990a5dcc995de6690a4af28ad65c2cad0b2eb475 94646e0f330f67cc4d02c16cbcc3b4ae27eb88f152a6719f2bd3e1ae238a2a5a
- impeccable 4216d6b1d942f86182a098b63badabaff4019138 d0244b6d58d38f0e0a12f6cc129d6d879946c78084bea8ccc268a1b60f670349
- ui-ux-pro-max-skill 336a501bafa5d34c3d91f39b45d35636d410252b 584ffa2f57106cabd1446591efe4961daf6c9f8f977ad7c52148e9dd306d5fb4
- gstack 09b19ebef0fdc27fa24251459a1b30035416491e b0d960cd707ce380b1481d923ff2af4841330da606f517158fe50fee1ffb3b65
- awesome-design-md 有 134 个 design-md/<name> 条目，按需读 DESIGN.md。Impeccable 的 .agents/skills/impeccable/SKILL.md 及 reference 可按需使用。ui-ux-pro-max-skill 的 src/ui-ux-pro-max/scripts/search.py dashboard --design-system 已输出设计建议。用独立受控工作目录，避免 --persist。
- gstack 在临时 HOME 配合 Bun 1.5.0 和已有 Chromium 实测 bun install --frozen-lockfile --ignore-scripts，再通过 bun browse/src/cli.ts goto about:blank、text、stop 成功。GSTACK_CHROMIUM_PATH 指向可用 Chrome，BROWSE_STATE_FILE 指向隔离位置。无需运行全局 setup。Linux x64 可在预览中列出 @oven/bun-linux-x64@1.5.0，npm dist.integrity 为 sha512-D42dKQKqEJGGJ7ECSHkF8BV2M/nTP6ZJPr1p1ph3LHo79R4WPicLRDewd9O7yLRnExExNmr033YebWE8INHAPg==。无适配条件须报告缺项。验证浏览器需要操作本地页面，--help 不足以证明。
- 已有 --frontend-tools 仅写离线指引，保留其行为。不可由此推断 Pack 安装授权。
