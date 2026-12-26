# 执行
- heap-convert-main 负责 CLI、转换事务、帮助、回归测试。遵循 filesystem-safety 及 script conventions。
- 独立审查和原作业返工。主控在 /tmp 隔离 HOME 真实 Git 走双向、冲突、恢复和 docs sparse 场景。
- 相关测试、lint、typecheck、pnpm build 和 current 检查。记录证据、限制，提交前确认。

## 验收记录
- Catrice heap-convert-main 实施，heap-convert-check 独立审查。两者均确认 Codex gpt-6.3-astra medium。返工处理跟踪属性文件、工作流、用户数据、多副本恢复和 update 清单幂等性。
- 主控隔离现场 /tmp/heap-convert.WR6oIduH。旧版 init 生成的 118 项模板哈希与参考项目一致。仅 docs 检出和已跟踪属性纯追加两种布局均可往返。验证 HEAD、索引、属性字节、保留个人说明、spec、可执行入口、全新 Private 导出、缺少确认时拒绝和回滚。真实项目未转换。
- pnpm lint、typecheck、build、test 串行通过。core 347 通过、1 跳过，CLI 2537 通过。PROJECT/EXTERNAL/verify.py 五组通过。PROJECT/MIGRATE/accept 暴露旧版不含新增转换模块，需要列入运行时新增文件清单。
- 限制为同文件系统 POSIX Git、普通本地 core/Codex 场景。每次转入 private 创建独立历史。自定义 workflow 不重写，修改过的运行时仅保留在备份。已跟踪的 Heap 根及不支持的集成提前拒绝。
- 8de147cf 补齐新增模块映射。53 项迁移回归、相关 lint 和类型检查通过。重新构建后 PROJECT/MIGRATE/accept 通过，证据 /tmp/heap-p10-f-q1opzn8r。
