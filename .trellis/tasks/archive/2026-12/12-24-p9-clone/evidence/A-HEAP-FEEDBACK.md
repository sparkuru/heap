# A 阶段反馈
运行 ../bin/heap init --codex -y -u alice 后预期本地 Hook 配置受保护。初始化退出 0，但提示无法验证 Git 忽略规则且跳过 Python 探测。直接执行 python3 --version 成功，git check-ignore -v --no-index .heap/hooks.local.json 退出 1。人工在 .heap/.gitignore 增加 /hooks.local.json 后复验退出 0。建议新项目模板默认包含此精确规则。未验证其他环境。
任务启动时提示 main 同为基线，归档可能受阻。未尝试归档。

MA 观察到接续的决定性信息是设计记录、失败样例、验收条件和人工交接。首次提交前的 unborn 状态与克隆后不同，需结合历史核对。B 无宿主平台文件也完成任务。未验证同一 Agent 宿主自动注入。
