# 实施与验收
- [x] 对照截图、12-27-cli-ux 归档、私有初始化实现与现有环境测试确认边界。
- [x] 批准后 start，Catrice Codex gpt-6.3-astra medium。先定共享渲染接口和首页、status、doctor，再分工私有初始化和 setup。各自负责对应测试，避免同时编辑公共文件。独立 check 审查条件、机器输出和副作用。
- [x] 在 /tmp 建 prd 和隔离 HOME、Git 项目，使用真实 PTY 初始化，检查业务 Git 状态、安装成功与拒绝、已有配置的保留和清空、取消、非交互选项及错误。核对 40/80 列、NO_COLOR、管道、首页四种状态与 JSON 输出。
- [x] 跑环境、私有初始化、安装器和相关回归、lint、typecheck。依共享模块影响执行必要套件。主控复核差异，更新终端规范。按仓库规约确认后提交、归档、记日志，清理已合并的本任务分支。
- [x] 根目录 pnpm build，验证 current、~/.local/bin/heap 解析目标、BUILD_ID 与 heap --version。保留上一可用包。无推送，无真实用户配置变更。

## Acceptance on 2026-12-27

- Implementation 7bc12723. Catrice Codex gpt-6.3-astra medium confirmed for cli-ux-polish-report (rendering and reports, round 2 after an ESLint correction), cli-ux-polish-init (private setup), cli-ux-polish-setup (selectors), and cli-ux-polish-check (independent review and fixes).
- Review bound managed changes to the confirmed delta and sanitized private terminal paths. Core 347 passed, one skipped. CLI 2600 passed across 134 files after rerunning with normal directory ownership because the sandbox mapped /tmp to UID 65534. Lint and typecheck passed.
- Isolated /tmp Git and HOME fixtures with a separate trellis init baseline. PTY covered 40/80 columns, NO_COLOR, Codex opt-in, Claude decline, repeat setup, active task, no-op, default refusal and managed Codex/Bash removal. Private Git checkouts remained clean. Status and doctor JSON matched the previous package after normalizing only build paths and IDs.
- Root pnpm build promoted 7bc12723a1c8-Quecbk. Verified current and user executable, BUILD_ID, version 0.6.17 and retained previous package. Linux only. No live host approval or event delivery tested. No push.
