# 执行与验收

- [ ] 经用户批准后复核 startup、1.4、测试策略和相关 spec，在独立分支启动。按 catrice 当前默认配置分派 SA 实施、修复与测试代码。MA 管理边界并独立验收。
- [ ] 对照 P3.2 反例、发行分派、身份和私有生命周期、现有无人值守契约及测试。确认多副本归属、锁、撤销与退出路径后实现，检查模板及生成物同步。
- [ ] R1–R2 在 /tmp 临时 Git 及非 Git 目录执行 heap init --private、heap probe、heap context --mode startup、heap task create、heap unattended 各命令。比较 Shared 和旧 Private。验证依赖阻塞、重试、限权、过期、测试证据、实际提交及归档移动后恢复。通过真实 Codex 核查安装入口与接续判断。
- [ ] R3–R4 核对 git status、索引、业务树、私有 history 和状态文件访问。并发争领、双副本、双项目、嵌套目录、重定位、解绑、转换、卸载、损坏和链接负例。确认拒绝不丢记录，关闭后可重新建批次。
- [ ] R5 使用正式 Linux 发行包、隔离 HOME、源码树外 install.sh 完成接管和升级，检查旧工作流、旧批次与自定义内容。失败保留原安装和数据，不部署到真实业务项目。
- [ ] SA 独立审查，MA 核对变更、关键正反例及测试证据，必要时接续返工。按共享模块规则执行全量回归一次，完成 pnpm lint、pnpm typecheck、根 pnpm build、开发链接和 heap --version 核对。检查 git diff --cached --check 及提交范围，完成本地提交、归档、Journal、合回 main。无远端操作。
