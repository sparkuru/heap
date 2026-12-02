# 评估生命周期 hook 的信任边界

## 目标与优先级

P1：评估任务生命周期命令执行仓库声明的 shell hook 时，现有信任模型与自动化、第三方仓库及 agent 可修改配置之间的安全边界，并提出兼容性明确的选择。

## 来源与本地证据

- 上游：[issue #525](https://github.com/mindfold-ai/Trellis/issues/525)，截至 2026-12-02 开放且无关联 PR。
- `.trellis/scripts/common/task_utils.py:381` 从仓库配置读取生命周期 hook，以 shell 和继承的调用方环境执行；实际风险取决于仓库配置是否被不可信方或意外修改，以及用户何时运行相关命令。
- `.trellis/spec/cli/backend/script-conventions.md:1432` 已明确把 `.trellis/config.yaml` 当作需要代码审查的可执行配置，并定义当前无提示、无 allow-list 的行为；这是有记录的既有契约，不是缺失文档。
- 初始筛查仅静态核对上述机制；本任务已使用合成变量与无害 canary 动态验证触发路径，未验证提示注入链，也未证明当前仓库配置已被恶意修改。

## 验收标准

- [x] 梳理触发事件、配置来源、继承的环境以及 agent 可写路径，区分明确授权的项目 hook 和来自不可信来源的配置变更。
- [x] 在 `/tmp` 初始化的隔离项目中使用无害 canary 验证报告的具体命令执行路径；不读取、打印或传输用户凭据。
- [x] 对兼容现有用户和自动化的可选保护、局限及迁移方式进行比较；评估需不需要修改现有信任契约，不预先规定审批交互或禁用现有 hook。
- [x] 在形成实施范围前列出需用户决策的行为及验收标准；任何方案若进入实现须另行完成规划和回归测试。

## 结果

风险模型、候选方案和需要决定的兼容性问题见 [research/threat-model.md](research/threat-model.md)；隔离复现及其限制见 [research/hook-canary.md](research/hook-canary.md) 和 [verification.md](verification.md)。修正了内置及 marketplace 工作流把 hook 写入 `task.json` 的错误说明，并明确环境继承和平台 hook 开关的范围。现有运行时未加入执行保护；要限制不可信配置或项目代码，须另行设计由受信任主体控制的外部执行边界。

## 边界

本任务先完成证据和设计评估，不假设调用方环境中存在可访问的敏感信息，也不将 issue 的攻击推断当作本地已发生的事件。
