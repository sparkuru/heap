# 宿主实机验收

Linux，Heap 0.6.17，临时 Git 仓库，独立 Shared 和 External Private 知识。catrice 作业 `12-25-host-events-review` 核对事件契约，主会话独立运行宿主并检查原始事件及指针。保留以下首次结果。

## Codex CLI 0.180.0

- 首次未信任的 Shared 会话禁用项目配置。确有原生 spawn 和子代理返回，但仅使用默认角色，子代理明确报告无直接注入。只可降级为手动读取 startup。
- 另起只读会话，将自动压缩阈值设为 26000。第一次 startup 无绑定，读取工作流后原始会话流出现 compacted。随后在同一会话等待窗口由外部操作员创建并绑定 amber，提示中未透露名称。模型再次运行 startup，正确报告 amber、planning、bound=true。全程未 resume，证明被提示核对时能刷新，未证明无提示时一定主动刷新。
- 用户在隔离配置内信任两个项目、三条用户 Hook 和两条项目 Hook。首次连接的默认派发报 unsupported call，切换宿主原生 v2 后仍报调用不支持，未产生子代理。两次均未改变父指针。此类失败应保留原指针，在支持原生调用的宿主中复核。

## Claude Code 2.1.296

隔离用户设置，非交互只读请求。分别预建父任务，启动指定会话，检查实际 Agent 调用、子代理原始回报、父指针 SHA-256、task current 和 startup。宿主报告模型识别警告，两个进程均正常结束。

- Shared 使用 PreToolUse 匹配 Agent，heap-research 子代理能复述未在委派提示中出现的父任务名和 research 目录，未声称收到具体阶段。它遵守本轮不写入、不领取限制。父任务仍为 parent-shared，planning。
- External Private 使用 SubagentStart。通用子代理复述 Parent session only、禁止认领及忽略主会话路由的限制。父任务仍为 parent-A，planning。两侧指针内容均未改变。
- 子代理被要求只报告直接注入且不用工具，本组不能证明子代理独立执行 startup。没有以模拟事件或仅凭配置文件判定通过。

## Codex 获批复验

同一隔离目录保留用户审批，使用支持原生派发的连接和 multi_agent_v2。两次均在创建会话后由操作员设置独立父任务，再由父会话执行 startup。派发提示未提供任务名，原生 spawn 和 wait 成功，检查子会话原始记录和返回值。

- Shared 的 heap-research 收到 actual-shared 和限定的 research 目录，子会话自己的 startup 无绑定。
- External Private 通用子代理收到父会话 planning 提示和禁止认领限制，无任务 ID。自身 startup 无绑定。
- 两个父指针前后 SHA-256 一致，task current 和 startup 分别确认原任务及 planning 阶段。临时登录链接已移除。
- 验收通过。压缩为 Shared 实测，两种模式均覆盖原生子代理。此结论只覆盖上述版本、事件和实际连接。未修改产品代码。
