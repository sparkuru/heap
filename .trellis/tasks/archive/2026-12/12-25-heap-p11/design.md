# P11 方案与边界

下列路径、命令拼写和配置格式为拟议接口。产品语义以 [PRD](prd.md) 为准。

## 1. 分开处理位置、知识与会话

```text
$HOME/.heap/
  config.toml
  registry.json
  shell/                    # 按需安装的启动脚本
  integrations/             # 内建及用户明确注册的适配模板
  runtime/<version>/        # 用户安装的可信运行时
  projects/<uuid>/
    project.json            # 本机位置、注册方式及身份线索
    state/                  # 本地身份、指针、锁、诊断与临时文件
    knowledge/              # 独立工作树
      .git/
      workflow.md
      spec/ tasks/ workspace/ todo/
```

业务根用于读源码和业务 Git 状态。知识根用于工程记录与独立 Git。状态根按工作副本和宿主会话隔离。逻辑任务路径相对知识根解析，业务文件相对业务根解析。不可把外部知识根设成业务进程的工作目录。私人记录默认仅当前用户可读写，敏感路径拒绝不可信链接。Registry 使用版本化数据、并发保护和原子更新，损坏时保留原件，不覆盖成空表。

## 2. 一个解析器供 CLI、Shell、宿主共用

输入为实际工作目录、宿主及会话身份。输出区分未管理、Shared、旧 Private、新 Private、身份冲突和暂不可用。只有确认关联才允许读取私人知识。先找最近的项目边界，遇到独立嵌套仓库不得向上继承。已有 Shared、旧标记与外部注册冲突时禁用重复注入并要求选择。每次写入前重新解析，环境变量仅为提示。

| 场景 | 行为 |
|---|---|
| 首次注册 | 生成随机 UUID，写入本地登记。普通 Git 可通过 Git 解析本地元数据位置，在其 heap/project-id 仅写 ID。兼容 .git 文件、独立 Git 目录与 Worktree；不假定 .git 是目录。 |
| 同盘改名或移动 | 结合登记、目录及 Git 元数据身份确认连续性，更新位置，历史不变。 |
| 跨盘移动 | 标记随完整目录移动时作为候选，核对旧位置和连续性。旧盘未挂载、证据不足时需显式 attach。 |
| 完整复制、Worktree | 原位置仍有效或 UUID 发生冲突时停止自动关联。显式选择独立历史、共享知识或解除当前关联。共享时隔离会话指针，序列化历史写入。 |
| 重新 Clone、路径复用 | 路径、Remote、历史提交仅辅助候选匹配。不得以相同地址、名称或可复制的 UUID 单独授权。显式关联前不注入历史。 |
| 无 Git、只读、拒绝元数据写入 | 使用外部登记，设备和 inode 仅作线索。目录重建或身份不明时由用户确认。 |

注册与重定位由可信管理入口持久化。Probe 默认只读，可返回待更新的位置。禁止在陌生目录执行仓库脚本、读取提示正文用于身份匹配或基于标记拼接任意路径。识别失败时不回退到上一个项目。

## 3. 私人 Git 的提交边界

知识仓默认无 remote。对明确属于 Heap 的变更按路径提交，记录操作、任务和可选业务 HEAD。业务无 Git、尚无提交或工作树有修改时明确标识，不能把 HEAD 当成全部输入证明。不得采集业务源码、凭据、完整提示、个人配置或会话缓存。用户手工修改可显式提交。

历史操作使用独立工作目录、索引和对象库，清除继承的 Git 重定向变量，不向子进程全局导出 GIT_DIR 等设置。与业务 Git 操作交替测试。写入成功但提交失败时保留文件和待处理状态，报告原因并支持幂等重试。恢复前显示范围，保护未提交修改，禁止还原业务文件。解除注册、卸载集成和删除知识是独立操作，前两者保留历史。

旧版 .heap/.private 继续按原有隐私策略识别。显式迁移须核对知识文件、保留备份、验证独立仓后切换登记，失败可恢复。不得自动清理用户改动、原排除规则或平台配置。Shared 延续 P9 项目 Runtime 分发和 P10 迁移保护。

## 4. Agent 如何在没有项目 AGENTS.md 时发现工作流

参考本地 42-herdr 的 src/integration/targets.rs、config_edit.rs 与 claude_settings.rs，借鉴按宿主安装和撤销受管条目的方式。Heap 自行设计适配契约。参考 [Codex 指令](https://developers.openai.com/codex/guides/agents-md/)、[Codex Hooks](https://developers.openai.com/codex/hooks/) 和 [Claude Code Hooks](https://code.claude.com/docs/en/hooks)。版本支持以实测记录为准。

1. 用户主动安装适配，识别实际宿主根目录及覆盖设置，如 CODEX_HOME。Codex 关注 hooks.json、AGENTS.md，Claude Code 关注 settings.json、CLAUDE.md。只合并受管条目，保留原 Hook、注释与用户段落；冲突先报告，更新可回滚。不得代批信任。
2. 用户级 Hook 调用固定的可信程序，以事件中的 cwd 和会话 ID 调用解析器。未注册时静默退出。仅向已确认项目返回短上下文，按宿主约定使用 additionalContext。指引说明管理模式、工作流入口、阶段、绑定状态和下一步命令。不可将自由文本、历史内容或不可信路径提升为宿主指令。
3. 首次启动、恢复、压缩后重建必要入口；用户提交时核对任务与项目变化，只追加必要差异；子代理启动按角色提供最小上下文。独立 CLI Worker 走新会话路径。宿主不支持某事件时分别降级。跨项目时停止输出旧信息，已进入会话的上下文无法撤回，必要时要求新开会话。
4. 可选用户指引只保留探测约定，可选单个 Heap Skill 负责显式入口。只安装 Hook 时不写全局指引。Hook 与兜底均不可用时给出手动命令。项目规范、用户要求和宿主授权照常有效，关键写入保护由 Runtime 执行。
5. 适配模板声明目标宿主、配置定位、支持事件、合并方式与卸载归属。显式注册及审阅，拒绝越界路径，不加载项目自带未授权代码。诊断分别呈现配置、批准、事件观测、模型收到和行为验收，未知不得显示为通过。

## 5. 可选 Shell 与拟议交互

Shell 安装仅追加可撤销的受管入口，脚本在用户目录。启动和目录变化时轻量探测，离开即清空激活提示。不联网、不常驻、不启动模型、不提交历史、不扫描完整 Git 历史、不执行目录内 RC。CLI 在非交互进程中可独立解析。

```sh
heap integration install codex
heap integration install claude
heap integration register ./my-agent-template
heap integration doctor codex
heap shell install
heap init --private
heap probe
heap project list
heap project attach <uuid>
heap context
heap history log
heap history diff
heap history restore <revision>
```

探测、历史、注册和诊断的具体参数在实现前核对现有 CLI，避免与已有 Fork、Session、Continue 命令混淆。

OpenCode 使用独立用户插件和可信分发入口，按实际工作目录与原生会话解析。仅 Private 提供最小临时上下文，命令沿用同一指针。禁用或冲突时静默。
