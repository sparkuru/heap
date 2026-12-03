# 修复 Codex 与共享子代理 hook 的根目录解析

## 目标与优先级

P1：从仓库子目录启动或在 polyrepo 中分发子代理时，准确找到安装 Trellis 的目录和任务上下文。

## 来源与本地证据

- 上游：[Codex issue #667](https://github.com/mindfold-ai/Trellis/issues/667)、[PR #677](https://github.com/mindfold-ai/Trellis/pull/677)；[共享 hook issue #635](https://github.com/mindfold-ai/Trellis/issues/635)、[PR #650](https://github.com/mindfold-ai/Trellis/pull/650)。
- `packages/cli/src/templates/codex/hooks.json` 使用相对路径；在本仓库 `packages/cli` 内原样运行命令因脚本不存在而失败。
- `packages/cli/src/templates/shared-hooks/inject-subagent-context.py:75` 搜索最近的 `.git`，与按 `.trellis` 查找的任务脚本不同。
- #677 的审查指出单纯使用 Git 根目录可能漏掉安装在 monorepo 子目录的 Trellis；该风险尚需用 heap 的安装场景验证，不能直接当作上游补丁已解决。

## 验收标准

- [x] 两类 Codex hook 在根目录、嵌套子目录和有空格的路径均可执行，保留 stdin、输出和退出码；覆盖 POSIX、Windows 命令生成与 worktree。
- [x] 共享子代理 hook 在顶层 `.trellis`、子目录自身是 Git 仓库的 polyrepo 及普通仓库中解析正确任务；合理处理缺失根目录。
- [x] 覆盖 Trellis 安装位于较大 Git 仓库子目录的情形，评估 hook 变更导致的 Codex 信任复审及 uninstall/update 的兼容性。
- [x] 在 `/tmp` 使用 `trellis init` 并按需运行 Codex/Claude，执行生成模板与本地 hook 回归测试。原生命令和事件 payload 已实测；未实际启动交互式 Codex/Claude。
