# A 阶段验收
- 通过。git init -b main、../bin/heap --help、../bin/heap init --codex -y -u alice 均退出 0。Python 3.13.5，入口 0755。隔离 HOME 和 XDG，未批准 Hook。
- 通过。.heap/bin/heap task validate 12-24-ledger 与 start 成功。任务 in_progress，设计、检查清单、测试记录和人工 Handoff 在 .heap/tasks/12-24-ledger/。Todo 见 .heap/todo/。
- 通过。python3 -m unittest -v test_ledger 三项通过。重复借出退出 1，原文件哈希不变。
- 待完成。python3 ledger.py ../alice.json return saw 退出 2，list 仍为 saw 和 Ada。原始命令与输出见 ../alice.log。
- MA 负责暂存与首次提交。未执行 clone 或 B，路径及长期接续结果待独立验证。

## MA 双会话验收
A 本地 5424e58，B 独立 clone 后 36 个脚本摘要一致，环境见 ../probe.log。B 另一个全新 Catrice 会话在 /work 恢复 12-24-ledger，先复现 return 退出 2 再完成实现。MA 独立运行 6 项跨进程测试全部通过，核对保留 Todo 原文并增加完成标志、Handoff 人工追加、测试记录更新。无远程 PR，使用 --no-commit --skip-branch-validation 显式归档后检查暂存并提交 eed6fee。主线只剩两份未跟踪验收报告，无活动任务，未追踪本机身份或指针。详见 ../B/ACCEPTANCE.md。
