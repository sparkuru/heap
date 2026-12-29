# 独立验收

四项子任务已验收归档。平台指令 5ce8c681，项目识别 702a155e 与 a3cb81b4，工作区 e8ad75ee，离线目录 35f5481a。各阶段的异常路径与返工见相应 verification.md。

- R1 使用根目录 pnpm build 生成的 Linux x64 发行包，校验后在隔离用户目录接管旧开发链接。注册 heap-tools 和 heap-rust，移走来源后仍能枚举全部条目。Shared 单选工作流不带入平台和分包，Private 单选规范保留原工作流及单项目布局。
- R2 原有直接引用仍可用。独立破坏另一份同名资源索引后，健康来源和已启用平台仍能查询。两模式 startup 文件访问跟踪均未读取个人扩展快照、pom.xml 或 pubspec.yaml。
- R3 两个相同布局的 Git 项目仅识别根模块 api 和 web，默认 api。两者均应用 Review 工作流和 server 规范，内容字节匹配。项目识别建议的选中与跳过见 b。Shared 项目指令可枚举，Private 外置知识，业务工作树、暂存和忽略项无变化。
- R4 Shared 与 Private 选择期间替换快照均被拒绝。注销来源后，Shared 新克隆能列出 demo 并通过项目启动器读取分包与工作流步骤，Private 已应用内容同样可用。

最终工作提交通过类型检查、lint 与全套回归（3586 通过，1 跳过），本地开发入口经 current 命中新构建，版本保持 0.6.17。
