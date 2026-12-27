# 实施

1. Catrice 并行拆分 CLI、installer、Python 分发与迁移，各自同步测试。主控维护规范与文档，保留会话先前 README 的排版和功能清单。
2. 独立检查调用链和打包残留。构建 CLI，执行 lint、typecheck 和共享模块全套回归。
3. 临时 HOME、Git 和离线包验收。验证拒绝无效命令、深层目录、宿主接管与启动文件不变。提交、根构建、核对用户链接与版本、归档并合回本地 main，不推送。

## Acceptance

- Implementation 45beaf108b23. Catrice ran Codex gpt-6.3-astra medium for nosh-cli, nosh-installer, nosh-runtime, nosh-review and nosh-accept. Independent review passed. The CLI worker removed one unused import after lint feedback.
- Core and CLI lint, typecheck, CLI build and pnpm test passed. Core 347 passed, 1 skipped. CLI 2638 passed across 138 files. Python runtime tests 4 passed.
- Root pnpm build promoted 0.6.17 in 45beaf108b23-OlvDBb. User link still resolves through current. No changes to the user's Bash, Zsh or Codex files or host receipt. Earlier README formatting remains in the working tree with the setup description adjusted.
- Temporary Git and HOME acceptance used a Trellis baseline, Shared and Private repositories, nested directories and independent Git boundaries. Checked both packaged trees, CLI output, JSON, installer, invalid commands without writes, development takeover, upgrade and rollback. Bash and Zsh fixtures retained bytes and inodes. Direct invocation of the configured Codex SessionStart command succeeded at each stage. This does not verify live host approval or model delivery.
