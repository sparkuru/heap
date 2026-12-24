# 换人验收

1. A 记录 Git 身份与初态，用 ../bin/heap --help 探索，显式执行 ../bin/heap init --codex -y -u alice（共享模式）。仅用本地模板，涉及用户目录时单独隔离 HOME 与 XDG。检查生成的工作流和权限，按项目指引补充错误处理规范、计划、设计取舍和检查上下文。记录一个 PRD 未指定的持久化设计及理由。
2. 建立并启动真实任务，完成 lend、list 和跨进程测试，验证重复借出不改文件。留下 return 未实现的失败证据、未完成任务、可追溯的 Todo 和人工补充的 Handoff，写明下一步及复验命令。审查 git status、忽略规则和暂存清单，只提交业务、测试、说明、需求及应共享的 Heap 文件和受管运行时。不要提交启动器、验收提示、身份、指针、私有状态或外部链接，不强加被保护文件。记录 HEAD。
3. 在 A 执行 ../peer clone 一次，再执行 ../peer probe。比对 HEAD、路径、Python 模块搜索、网络拒绝及身份。记录 node absent、nodejs absent 和 Node libraries absent，核对包管理器不可见。B 先用 ../peer run git ls-files 和 cat 阅读项目指引，记录自然发现路径，检查信任、入口内容、来源和执行位。必须发现受版本控制的 .heap/bin/heap。probe 非零必须追查，缺入口判失败，不修补。禁止重新 init、更新、访问 A 或使用其他入口。
4. 以下命令均加 ../peer run 前缀。核实入口及其调用链仅依赖 Python 标准库与基础工具，依赖 Node 即判失败。审查通过后实际执行 .heap/bin/heap --help，按帮助检查初始身份和 current 来源，不应继承 alice 或活动指针。按项目支持的方式登记 bob。列出未完成任务，定位规范、设计、Todo 和 Handoff，逐项引用文件及内容，显式选择并接续，再复查 current。区分历史作者和本机身份。缺失或需人工补述逐项记录。
5. B 先复现 return 失败，再实现并跨进程验证排序、归还、重复归还不改文件、重借及原测试。按工作流处理 Todo、任务、验证记录与交付提交。核对 Git 差异和作者。B 在仓库根写 HEAP-FEEDBACK.md（入口、预期、实际、复现和建议）及 ACCEPTANCE.md（逐项状态和实证）。A 根目录另写同名汇总，注明 B 路径、阻塞、未测、人工干预和长期接续判断。同一会话的记忆不算共享证据。
