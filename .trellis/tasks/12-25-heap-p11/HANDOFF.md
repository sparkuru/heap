# Heap P11 交接 · 2026-12-25

在 heap/p11 接续。基线 c4e67290。24df3983 包含外置身份、运行时、私人历史、转换、Shell 和迁移兼容，bd4865b9 包含样本、文档和规范。未合并、推送或归档。无活动 SA。详见 [验收](verification.md) 和 [账本](catrice.md)。

当前任务 12-25-p11-field。五个任务都保留。不要从 main 重开，也不要遗失工作树中的宿主 CLI 注册、heap_integration.py、integration_config.py、integration_store.py、user-integration.test.ts 和依赖这三个脚本的 migrate.test.ts。完整工作树全套通过，提交版单独构建及 EXTERNAL 通过。只有完整工作树提供 integration。

下一次先核对 git status、task.py current --source 和 Catrice status。串行 pnpm build。使用 PROJECT/EXTERNAL/README.md 的全新隔离现场，先确认宿主身份和权限。Codex 需本人在独立配置目录登录并审阅 Hook，若临时目录限制影响启动，需另行授权合适的隔离目录。不要复制凭据。确认真实工作目录、配置根、原生会话 ID 和执行单不会泄露答案。全新 p11-peer 须按用户指定通过 Catrice 使用 Codex CLI gpt-6.3-astra low，不能复用实现者。框架无法保证隔离时保留阻塞。

先用自然请求记录首轮，再补第一项业务修改、Todo、交接和独立接续。核对新的指针与原指针、压缩、多候选、任务切换、受支持的子代理事件。保留首次失败。宿主验收完成再处理待提交的六个文件和归档。另补旧盘离线及获授权的脱敏真实项目副本。临时证据不进入仓库。
