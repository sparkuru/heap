# Heap P11.2 验收记录 · 2026-12-26

## 安装边界

- 新建 Shared 使用 HEAP 标记、heap 前缀技能/角色和宿主命令，显式会话变量优先 HEAP_CONTEXT_ID。旧名称用于兼容读取、原始源码路径、来源及历史记录。当前仓库自己的 Trellis 管理文件不迁移。见[手册](../../../../../debug/README.md)和[迁移说明](../../../../../MIGRATION.md)。
- 旧 Shared 先备份，运行 heap update，按提示审核保留的定制文件。原 Trellis 0.6.17 由用户明确执行 heap migrate，验收并决定是否回滚后，再用 heap update 升级平台目录。外置 Private 不改团队配置，已有知识不批量改写。

## 真实 CLI 与临时仓

Linux，隔离 HOME。保留 P11.1 提交 5cd009fb 的真实 CLI 和原 Trellis 0.6.17 作为基线。在 /tmp 下创建合成项目。未更改真实业务项目或全局宿主配置。

- 新安装开启 Codex、Claude Code、OpenCode、Copilot、dsh、OMP。AGENTS.md 无旧词，只有一对 HEAP 标记。确认技能、Agent、命令、Copilot 文件和 OpenCode 引用一致。追加用户文字后强制重入，AGENTS.md 逐字节保持。检查范围为 CLI 生成结果和自动化 Hook 测试，未逐一启动真实宿主。
- 旧六平台项目 update --skip-all 新增 248 项并自动更新 31 项，核对旧路径清理与 Copilot 单块。再次 update 显示最新，git status 不变。升级前后 platforms --json 均识别六平台。保留冲突目标、手工修改的 Codex Agent 及技能目录附加文件，强制更新后散列一致。
- 用真实团队原始块、区块外自写文字和旧 Heap 块合成混合文件，升级后仅替换旧 Heap 块。卸载后原团队块和区块外文字保留。手改旧块升级和卸载均保留。
- 真实 trellis init 生成的 Codex 项目显式 migrate 后可读取任务，继续 update 后平台技能和 Agent 改名。独立现场 migrate --rollback 与原树相同。PROJECT/MIGRATE/accept 在 0.6.17 基线通过，含中断、回滚、Clone 和共享分发。首次命中系统 0.5.19 被版本检查拦截，已用用户安装的 0.6.17 重跑。
- 团队 Trellis 旁初始化外置 Private、创建任务、写日志后，仓库与 Git 元数据文件列表和散列保持不变。两个环境变量并存时新值胜出，空白回退旧值，debug 报告绑定正确。新日志使用 heap-session v2。新渠道 HOME 查询无写入，创建后 .heap 为 0700，旧渠道目录原地使用。
- 首轮审查和回归发现 Copilot 重复块、缺少 P11.1 脚本迁移、旧平台回执漏识别、OpenCode 引用、init 重入、镜像工作流和开发者变量旧断言问题，已修复并复验。

## 派工

Catrice heap-p112，MA 与 SA 使用 Codex gpt-6.3-astra medium。platform 四轮负责平台及工作流，markers 两轮负责区块和迁移，runtime 两轮负责宿主与会话，upgrade 三轮负责同版本升级和识别，env 两轮负责渠道和环境变量。MA 负责实际构建、旧版及冲突现场、回归、文档与交付。

## 最终检查

构建、lint、typecheck、git diff --check 通过。Core 347 通过、1 跳过。首次 CLI 全量发现两项失败，修复旧回执识别与工作树身份提示断言后重建，CLI 128 个测试文件、2508 项通过。合计 2855 项通过、1 项跳过。五个作业全部 review pass 并结束。
