# 清理旧 Marketplace 并内置三个工作流
## 目标
在首个 Pack 引入前，用户无需连接 Trellis 上游即可使用 Heap 的基础规范和全部三个工作流。依赖本任务的后续交付为 12-27-heap-pack-loader。

## 范围和验收
- [x] 移除 marketplace 下 electron-fullstack、nextjs-fullstack、cf-workers-fullstack，以及 trellis-meta、trellis-spec-bootstarp、frontend-fullchain-optimization、mem-recall。同步索引、文档、帮助与交互选项。
- [x] 普通、Private、monorepo 均不隐式访问上游，保留基础规范、空目录及自定义来源。仅指定旧模板名时说明如何指定来源，不静默下载。
- [x] 在断网的已打包 CLI 中列出、初始化和切换 native、tdd、channel-driven-subagent-dispatch，解析阶段正确，已有任务快照不变。
- [x] 显式 registry、workflow source 和用户已保存的自定义来源继续工作。保留已安装项目文件、用户修改与开发仓库的 Trellis 管理工具。

## 非目标
不清理用户机器上的旧内容，不改远端，不删除同名宿主内置技能，不改变默认 native 执行策略。
