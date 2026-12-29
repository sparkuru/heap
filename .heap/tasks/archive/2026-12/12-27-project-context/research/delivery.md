# 项目上下文交付边界

建议新增显式 `heap context --mode project`，无任务也能列出本副本的项目定位、文档类型、来源、版本及可用性。正文按类型显式读取。启动时只给发现命令，避免把 16 类文档扩散到每轮提示、其他任务和子代理。最终类型表见父 PRD。主控选用 context list 和 show 作为显式入口，避免再增加一个重复模式。

以下源码相对 `packages/cli/src/templates/`，Python 入口相对其下 `trellis/scripts/`。仅静态调研。

## CLI 合约

- `heap.py:18,230-274`、`get_context.py:11-15`、`common/git_context.py:47-117`。分发版先探测身份，Private 绑定外置运行时，Shared 校验版本。本地脚本也要支持新模式。保留默认值、短选项、错误码及仅 phase 可用的 `--task`。
- **default** 见 `common/session_context.py:470-532,548-685,844-856`。文本含当前任务、活跃树、日志与包信息，另有更新提示。JSON 列活跃任务，无独立当前任务字段。列表不能作为绑定依据。新模式独立渲染，避免调用全文和更新检查。
- **record** 见同文件 `:698,767`，聚焦本人任务、当前任务与 Git。**packages** 见 `common/packages_context.py:46-105,159,215`，受包与 spec 范围影响。两者均有文本和 JSON，保留现有结构。
- **phase** 见 `common/git_context.py:97-112`、`common/task_workflow.py:89-141`。显式任务或本会话选择工作流快照，无任务及旧任务用项目工作流，失效绑定或坏快照报错。按 step/platform 提取，传 `--json` 仍输出文本。项目文档版本应独立于任务工作流快照。
- **Private 专用旁路** 见 `heap.py:236-238`、`private_runtime_entry.py:85-132`、`heap_integration.py:95-150`。`--minimal --json --host … --session …` 只回 status/bound/phase，忽略环境覆盖。Hook 复核身份后给命令提示，SubagentStart 只说明父会话范围。保持字段、超时和无正文约束。

## 启动与任务隔离

- Shared 的 `shared-hooks/session-start.py:788-890`、`codex/hooks/session-start.py:474-550`、`copilot/hooks/session-start.py:473-546` 各自拼紧凑摘要。OpenCode 另走 `opencode/plugins/session-start.js:60-114` 与 `opencode/lib/session-utils.js:366`，跳过 Heap 子代理。只改 default 会漏这些入口。OMP 主会话直接调用 default，另注入任务内容，子代理单取任务内容，见 `omp/extensions/trellis/index.ts.txt:260,289-293,974-1018`。无启动 Hook 的 dsh 走技能拉取，见 `dsh/DSH.md:3-5`。
- `common/active_task.py:402-451,546-573` 按显式环境覆盖、事件身份、宿主环境、shell 票据解析，只读匹配指针，不借唯一会话。`shared-hooks/inject-workflow-state.py:432-456` 每轮包括 no_task 提示，避免在此重复读文档。项目发现不得启动、切换任务或推断绑定。
- `shared-hooks/inject-subagent-context.py:489-654,768-818,931-978,1136-1168`。implement/check 按角色 JSONL 再读 PRD、可选设计与实施文档。Codex 原生事件只认父 session_id，无任务即跳过。普通 research 可无任务，但无有效目标不能指定写入目录。路径限制和字节预算见同文件 `:257-399`，仓库内路径限制本身不能隔离兄弟任务。
- OpenCode 优先精确绑定，缺失才尝试显式 Active task 提示，见 `opencode/plugins/inject-subagent-context.js:517-568`。拉取式 implement/check 先用派发首行，再查 current，见 `../configurators/shared.ts:604-637`。保留优先级差异。需要正文时显式选择项目条目，不自动遍历其他任务或把 Private 绝对路径写入 JSONL。

## 副本风险与回归入口

`common/project_identity.py:39-52,76-113` 将 Private knowledge 按项目共享、state 按 copy 隔离，遇内层 Git 边界停止向上查找。建议共享文档版本，按当前 business_root 实时核对原生文件。稀疏缺失标为本副本不可用，不从另一副本补读，不改原文或写业务树。拒绝越界链接，限制正文大小，将内容视为数据。旧安装先确认支持新模式，保留原启动路径。

以下相对 `packages/cli/test/`，仅列建议，未执行。使用临时 HOME 与隔离稀疏检出。

- `scripts/runtime-entry.integration.test.ts`、`scripts/task-workflow.integration.test.ts`、`scripts/task-switch.integration.test.ts` 覆盖旧模式输出、phase 错误、无任务发现及 A/B 切换后不串正文。
- `scripts/project-identity.integration.test.ts`、`scripts/runtime-private.integration.test.ts`、`scripts/user-integration.test.ts` 覆盖同项目两副本同名会话、稀疏差异、业务树零写入及 minimal 不泄露路径或正文。
- `scripts/shared-hooks.integration.test.ts`、`scripts/context-injection-limits.integration.test.ts`、`templates/{codex,opencode,opencode-v2,omp}.test.ts`、`templates/research-guidance.integration.test.ts` 覆盖主会话发现、父子身份冲突、无绑定、提示优先级、超限和越界。
