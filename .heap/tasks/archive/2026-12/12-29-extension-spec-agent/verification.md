# 独立验收

- catrice 分工为 formats 负责格式与校验，init 负责首次选择，apply 负责已有项目，roles 负责 Channel 及私有历史，sync 同步脚本。格式作业中断后核对原进程已停止再接续。
- 真实 Shared、Private 首次初始化验证单仓、统一分包和逐包选择。只给 api 选择 backend，跳过 web，context --mode packages 两种模式结果一致。Private 无人值守分包使用显式 --monorepo。
- 注册整包拒绝不支持的执行端、选项式模型和越界规范路径。未声明 Markdown 未进快照。YAML 引号与行尾注释规范化为 Channel 可读的元数据。
- 旧 Private 单仓无 config.yaml 的应用错误已修复。两个模式均实测多文件冲突不新增其他文件，解决后可应用。重复运行显示文件未变，角色和规范在 Private 历史可见，业务仓库无改动。
- 注销后从 Shared 新克隆和既有 Private 项目显式选择 reviewer 注册空闲 Channel Worker，未发送消息，未调用提供商。Private 目录未因角色而开放给 --file。完成后已移除测试频道。
- 对照全新初始化核对运行脚本和两层哈希。
