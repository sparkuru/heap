# Trellis 和 Heap 双 Hook 验收

使用本地原版 Trellis 0.6.17、Heap 0.6.17 和 Claude Code 2.1.296。临时 Git 仓库只含合成内容。以 trellis init --claude 建团队项目，另用 heap init --private --claude --install-integrations 建个人适配。catrice 作业 `12-25-dual-hook-review` 复核停用及卸载契约，主会话执行真实宿主验收。

| 场景 | SessionStart 实际回包 | 只读提问的响应 |
|---|---|---|
| 仅团队 | Trellis 一次 | 识别团队工作流，不认领任务 |
| 双启用 | Trellis 和 Heap 各一次 | 能复述团队规则、Trellis 任务和 Heap 阶段，未推定有权启动 |
| HEAP_INTEGRATION_DISABLE=1 | Trellis 一次，个人命令执行成功但无注入 | 看见团队规则，没有个人提示 |
| heap integration uninstall claude | 仅 Trellis 一次 | 同一团队规则仍可见，没有个人提示 |

第一次把团队规则放在 workflow 末尾，紧凑摘要没有带入该句。随后在启用个人适配前将规则写入 CLAUDE.md 并重新固定基线。各次均为新的非交互会话，禁用模型工具，检查原始事件、回复和落盘状态。四次均有模型识别警告但退出码为 0。双启用时提示只提供个人阶段，无法单凭输出判定具体个人任务。

在双启用会话预设两条独立指针。同一会话 ID 经 Trellis current 查得 cobalt，经 heap task current 查得 jade。两侧指针 SHA-256 均未变化。用 heap history commit 记录个人任务并比较两棵提交树，业务仓库仅有团队任务，私人历史仅有个人任务。卸载后两侧仍可分别查询，个人设置文件按原始缺失状态移除，doctor 显示未安装。

团队 HEAD、索引、Hook 配置、脚本和 CLAUDE.md 摘要保持一致，业务工作树干净。验收通过，限于上述 Claude Code 组合及只读场景。未改动产品代码。
