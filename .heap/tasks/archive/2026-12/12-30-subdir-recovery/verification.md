# 子目录只读恢复验收

功能提交 `51d46e32`。验收通过的范围是诊断和用户明确指定根后的查询。原任务 12-25-codex-subdir 的自动发现仍阻塞。

## 入口和独立审查

catrice 原作业 subdir-recovery-cli 返工后通过。独立作业 subdir-recovery-check 和 MA 核对了根匹配、会话身份及旧提示。已手动读取超限的文件系统规范。

只有安装版普通 startup 在 unmanaged 时追加条件式 stderr，保留空 stdout、退出码 1 和原前缀。覆盖长短选项、等号和紧接参数。probe、minimal、JSON、其他命令、冲突和不可用状态保留原路径。Shared 本地入口和 Private 成功路径、Hook、项目管理脚本及注册逻辑不变。

## 实测

- 在临时 Git 仓库分别初始化 Shared 和 External Private。Linux Codex workspace-write 沙箱仅允许写子目录。安装版在子目录均报 unmanaged，指定根的 probe 均精确匹配，单次 startup 读取各自的 planning 任务。复核原目录、父目录权限、两个指针摘要和 Private 业务树均未变。第二会话无绑定，直接对照无身份时返回 unknown。
- 真实 Codex 会话收到本轮提示后，普通提问未指定根时请求指定一次，补充根后能读到会话状态。限制仅运行原命令时，有一次直接报告无法确认并停止。正确根复测先 probe 再 startup，查询任务状态时还执行了只读 task list。指定普通下级目录时，probe 返回上级根，Agent 停止，未读取上级 startup。
- 同一会话和路径新增真实空 Git 标记后没有新提示。首轮仍追问，收紧指引后只运行原 startup，未追问或复用旧根。集成测试另覆盖真实嵌套 Git、空只读标记、复制、注册冲突和损坏注册表。
- CLI 无法获知 Hook 是否执行，指引依赖 Agent 遵循。实测没有证明模型每次都会显式检查 shell 身份。无身份时应在恢复前停止，既有会话票据回退可能清理过期文件。未更改其行为。未实测其他系统。

## 检查

同步模板后执行完整回归。Core 347 通过、1 跳过，CLI 常规 3320 通过，个人偏好在无 Git 祖先目录 73 通过。合计 3740 通过、1 跳过。lint、typecheck 通过。首轮 SA 环境禁止启动 Git，由 MA 在可用环境执行集成检查。

比对受测源码清单，后续仅诊断文案及对应测试变化。重新构建并比对模板，项目身份测试 18 项通过，单文件 ESLint、CLI 类型检查通过。提交前独立运行 lint-staged 并比对摘要，避免重复整套回归。根目录 pnpm build 通过，开发链接经 current 指向 51d46e32ea70，版本 0.6.17。安装入口复核上述两种模式通过。
