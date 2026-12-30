# 可写子目录中的项目身份

## 决策建议

用户已接受以下恢复方案。原任务的自动发现失败记录继续保留，单次只读查询成功不计作自动发现通过。实施前按调整后的范围复审。

保持最近边界检查。优先改善冲突诊断，由用户明确指定已知项目根后，只在该根运行单次只读查询。无需新增 CLI 参数、持久缓存、Shell Hook 或后台服务。暂不自动恢复，不解除原验收阻塞。

应分清两个问题。用户明确要求查看哪个项目，可以通过在指定目录运行 Heap 表达。当前目录究竟属于哪个项目，仍须验证最近边界。成功读取父项目不能证明子目录归属。

## 复现与反例

Linux Codex CLI 0.180.0，Heap 0.6.17，两个临时 Git 仓库。使用 codex sandbox，设置 sandbox_mode 为 workspace-write，并开启 sandbox_workspace_write.exclude_slash_tmp 及 exclude_tmpdir_env_var，避免整个临时目录可写。沿用先前原生会话的样例 ID 做指针查询，未使用真实用户凭据。以下是实际沙箱加直接调用 Hook 处理器的对照，未声称新模型会话自动恢复。

| 宿主上的同一子目录 | Private UserPromptSubmit 处理器 | 沙箱中 .git | 安装版 heap probe |
|---|---|---|---|
| 无 .git | 返回 Private 提示 | 只读 tmpfs，inode 1，0555 | unmanaged |
| 在原地创建空 0555 .git | 无输出 | 只读 tmpfs，inode 1，0555 | unmanaged |

两次实测的沙箱设备号也相同。第二次宿主可见的标记有独立 inode。git rev-parse --show-toplevel 对空标记仍返回父仓库。真正初始化的嵌套仓库可见 HEAD，probe 返回该独立边界，不能继承上层身份。复制副本、空标记及嵌套 Git 上，直接调用私人处理器均无注入。

在无标记子目录中，Shared 和 External Private 的安装版探测均为 unmanaged。原沙箱内只把一次查询的工作目录切换至已知根，两个样例分别读到正确的 planning 任务。父目录仍不可写，子目录仍可写，原工作目录和两份指针 SHA-256 未变。无会话标识时两者均返回 unknown。Shared 还验证了从子目录显式调用已审查的项目本地入口可找到 .heap。

反例成立于同一会话、同一路径。创建真实空标记后，若沿用第一次的根目录提示，切到父目录仍能读取父任务。根目录、项目 ID、会话 ID 都可以继续有效，失效的是两目录之间的归属关系。即便缓存有过期时间，变化也能在有效期内发生。仅比较挂载属性、权限、空目录、Git 顶层路径或环境变量均不充分。

## 当前契约

catrice 作业 `subdir-host-contract` 核对宿主模板，主会话独立检查源码并执行上述对照。源码路径相对 packages/cli/src/templates/。

Shared 的 codex/hooks.json 注册 UserPromptSubmit 和 SubagentStart，没有注册 SessionStart。Claude 的 shared-hooks/session-start.py 使用 CLAUDE_PROJECT_DIR 等目录来源。OpenCode 的 opencode/plugins/session-start.js 分别读取 v1 directory 和 v2 location.directory。

- trellis/scripts/common/identity_files.py 的 git_directory 及 common/project_identity.py 的 resolve、probe、checked_write 负责最近边界、标记、副本和写入时重验。保留 conflict、unavailable 和无身份的拒绝规则，不能用旧提示补全。
- trellis/scripts/heap_integration.py 的 hook 在宿主以事件 cwd 探测，在读取最小状态后再次核对身份。_hook_message 传递阶段和约束。Codex 的 session_id 可属于父会话，不能据此授予子代理绑定权。
- shared-hooks/inject-workflow-state.py 的 find_trellis_root 向上寻找 .heap，并对 .trellis 停止。trellis/scripts/heap.py 的 project_root 也会向上找 .heap。二者与安装版最近 Git 边界判定不同。不可把找到上级脚本当作已确认的跨边界访问许可。
- Claude Code 的 CLAUDE_ENV_FILE 可把变量带给部分后续命令。OpenCode 的 common/integration_config.py 使用 ctx.location.directory 和事件目录调用处理器。可共用提示与失败语义，各宿主传递机制不同。此次没有实测它们会生成同一种挂载。

## 最小方案与验证条件

1. 正常发现路径不变。只有当前事件确有项目提示，随后同一工作目录 startup 报 unmanaged 时，才说明宿主与命令的视图可能不同。无新提示不能沿用上轮提示。禁止枚举父项目、猜根、自动 init、自动关联或回显注册表路径。
2. 若用户已明确指定要查询的项目根，直接复用这个选择。否则只问一次目标。仅在用户指定且已核验的目录执行只读 startup，核对项目、会话和副本。Shared 先审查本地入口。只把结果用于该目标，不把原子目录标记成已识别。无权限或身份冲突时停止，不扩大可写目录。
3. 若继续研究自动化，优先评估宿主在当次请求中直接完成限定只读查询，避免把历史提示传回 CLI 作为凭证。必须解决命令实际 cwd、会话角色、输出泄露、规则完整性、宿主审批、事件重放和目录替换，并测量常规启动开销。未证实前不注入完整 startup，不引入通用执行器。
4. 回归应覆盖同路径新增真实空标记、嵌套 Git、复制和冲突、无身份、切换会话、压缩、父子代理及无 Hook。明确指定根的读取成功与从子目录自动识别须分别验收。

## 依据

- [Codex Hook 输入与输出](https://learn.chatgpt.com/docs/hooks)
- [Codex 可写根受保护路径](https://learn.chatgpt.com/docs/agent-approvals-security)
- [Claude Code Hook 环境传递](https://code.claude.com/docs/en/hooks)
- [OpenCode 服务端插件](https://opencode.ai/docs/build/plugins/server/)
- 仓库规范见 .heap/spec/cli/backend/filesystem-safety.md、platform-integration.md、workflow-state-contract.md。原始验收见关联任务 12-25-codex-subdir 的 ma-evidence.md。
