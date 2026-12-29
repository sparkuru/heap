# P11.3 稀疏检出下的初始化与更新保护

## Goal
在只检出 docs 的上游仓库中使用 Heap 时，未展开的跟踪文件保持原样。

## Evidence
在 /tmp/heap-p113.Uf1k15/repo 使用 909c2780 构建、隔离 HOME 和真实 Git。git sparse-checkout set --no-cone /docs/ 后三个根文件均为 S。heap init --codex -y -u demo --empty-spec 后 git diff --stat 显示 .gitattributes 与 AGENTS.md 共 36 行新增、2 行删除，根 .gitignore 未改。update 待验证。

## Requirements and acceptance
- 共享 init、update 不把受影响的未展开跟踪路径当作新文件，覆盖选项也不能绕过。保留索引内容、稀疏规则和工作树缺席状态，提示受影响路径和恢复方式。
- 仅缺席可选 .gitattributes 时提示并继续。必要文件冲突时写入前退出。无关的未展开源码不阻塞。
- 验证根 AGENTS.md、.gitattributes、.gitignore 及 Heap 和所选平台管理路径。完整检出保留原规则，普通非 Git 初始化和 private 行为不退化。
- 不修改 29-myterm-docs，不自动恢复已有覆盖，不改变共享文件的提交策略。
