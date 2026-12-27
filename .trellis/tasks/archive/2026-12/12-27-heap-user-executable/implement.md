# 执行计划

- [x] 修改 CLI installer/index.ts 的路径输入和预览，更新分发包 README 与 Agent 指引。
- [x] 在 installer/storage.ts、install.ts、discovery.ts 内处理新旧回执、路径安全、启动文件发布、检查与撤销。核对 setup 和运行时发现。
- [x] 通过 pnpm test 执行 test/installer，覆盖冲突、维护和兼容性。
- [x] 运行 pnpm build，检查本地 current 链接与 heap --version。使用 /tmp 下独立 HOME 和 PATH 解压真实离线包，走交互安装，移走介质，检查文件清单、直接链接、两个入口、status 和 doctor。
- [x] 验证升级、回滚、卸载及用户数据保留。发布失败时检查旧入口仍可用。
- [x] 验收未安装、拒绝确认、默认无自链接、移走介质后全局卸载、项目卸载隔离、宿主集成和个人数据保留。

## 本地验收 2026-12-27

- 产品提交 a44cd861。pnpm lint、pnpm typecheck、CLI 构建和打包测试通过。pnpm test 核心通过 347 项、跳过 1 项，CLI 通过 2660 项，含安装器 50 项与全局卸载集成 2 项。
- 审查后修正文件关闭失败时的接管恢复、宿主锁目录冲突及 PATH 对自定义入口的误报。补测缺失启动文件修复、拒绝被修改的文件及故障恢复。
- 根目录 pnpm build 成功。用户命令经 debug/dist/current/bin/heap 指向构建 a44cd861e0f6，在 /tmp 返回 0.6.17。
- Linux x64 离线包在三个独立临时 HOME 实测。PTY 选择 ~/cargo/bin、默认安装及带空格路径的文件清单符合预期。移走介质后检查版本、status、doctor 与 Codex 绑定。同一包升级到新版本目录并回滚至原目录。
- 拒绝 --purge，确认时回车取消无改动。无介质全局卸载清除受管文件和绑定，保留项目、私有数据与其他宿主配置。未在本人 HOME 安装正式版。
