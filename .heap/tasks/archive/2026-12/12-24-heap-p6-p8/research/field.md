# 2026-12-24 离线记录工具
来源为项目 HEAP-FEEDBACK、ACCEPTANCE、归档任务与已复核 offline-tracker.json。core-only，备用 Git 目录。未覆盖平台 hooks、真实进程交接或完整批次恢复。
- MA 在独立 Git 仓库提交 prd.md，建 upstream-sandbox 分支，核心初始化后执行 heap fork init --base HEAD --upstream upstream-sandbox --version fork-v1，仅输出 0.6.17，退出 0。fork review 提示 Run heap fork init first，退出 1。P4 既有分支测试未排除此问题。
- 报告称 mem search 和 context --grep 命中的 Codex 工具调用计入 user_count。用合成记录检查，禁止采集私人会话。
- blueprint draft --task 12-24-last-time 应保留三步顺序。成品已手工拆分核心持久化、备份、浏览器验收，不能据成品推断自动草稿正确。传归档路径得到泛化错误。
- backup/testing.json 两次 revision 相同。键盘焦点裁剪失败后修复并复验，通过时尚未提交。HEAD 相同不能复用脏输入。
- workflow.md 863 行 58136 字节，文件大小不等于每轮注入。离线列表尝试 registry，频道根目录难发现，批次状态重复，初始化警告缺少复核命令。误删交接头会触发正确拒绝。

MA 将归档父任务复制到隔离核心安装重建草稿。备份拒绝覆盖条件出现三次。原项目保存的草稿和成品均已手改为 1/2/2 条，不作为自动提炼基线。
Codex 新装的 AGENTS.md 1096 字节，trellis-start 3187 字节，phase 10516 字节。hooks.json 注册 UserPromptSubmit 和 SubagentStart，未注册 SessionStart。手工输入 no_task 的 hook JSON 输出 1237 字节，包含批次说明。脚本测量不代表宿主已批准。启动技能要求读状态、phase、packages 和规范，再按步骤读详情，常规动作重复批次与模式说明。
