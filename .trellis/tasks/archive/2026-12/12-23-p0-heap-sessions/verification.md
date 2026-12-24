# 16 · 会话隔离 implemented，原生宿主覆盖有限

2026-12-24 在 /tmp/heap-session.a2d6Mc 放入 PRD，用当前 CLI 六平台 init。显式 alpha/beta 分别 create 和 current，只有 alpha 和同时存在两条记录时无身份 current 均返回 none。alpha finish 后无身份 finish 不清理 beta，beta 字节不变。当前 Codex 会话使用真实 codex_… 指针。

| 宿主 | 身份证据和行为 |
| --- | --- |
| Codex | 当前 CLI 的线程身份与任务指针一致。原生子钩子必须匹配父会话，忽略环境覆盖。 |
| Claude | 08-05 研究实测 CLAUDE_CODE_SESSION_ID。此次回放 implement/check，无身份不再借用其他任务。 |
| OpenCode | 插件 sessionID 和 shell 上下文传递。支持明确任务提示，旧插件调用兼容方法只会得到 null。保留 v1/v2。 |
| OMP | 运行扩展测试，显式 ID 优先，其次宿主 session ID 和文件，缺失时不注入唯一任务。 |
| Copilot | 保留两种已有变量兼容读取。按 08-05-purge-fake-env-names Group C，需原生 help environment 和 shell 探针确认。 |
| DSH | DSH_SESSION_ID 优先于外层 Codex 的测试通过。 |

Python 仍接受旧钩子的回退参数但不执行推断。Copilot、dsh、omp 在本机不可用。除当前 Codex 外不声称本轮原生宿主验证。旧任务依据见父任务的旧任务去向及 08-05-session-identity-propagation/research/platform-session-identity.md。

完整 pnpm test 在中文 Git 下有 3 项依赖英文诊断的失败（missing ref 和两项 gitignore 提示），单独切换 C locale 均通过。复核后添加旧 OpenCode 插件兼容方法并运行 LC_ALL=C LANGUAGE=C pnpm test，core 342 通过 1 跳过，CLI 1993 通过。定向 lint、tsc 和 diff 检查通过。未改变 Git 错误分类。
