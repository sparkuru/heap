# 初始化交互与边界

## 一条决策流程，两种写入方式

一次 init 的选项、取消和重入必须共同验证。用一个任务交付完整路径，按模块分工。先解析模式与现有安装、身份、显式参数、TTY、项目阶段和包结构，再收集尚未决定的选项。新项目与首次接入已有工程共用选择器。已安装项目先走现有加入、补装、重配分支。识别不完整或冲突状态时沿用现有保护。

普通交互示例，文字以英文 CLI 为准。顶部说明写入范围。身份缺失时才补问，主流程如下。

    Heap · Shared · Project files in .heap/
    ? AI tools       Codex (detected), OpenCode
    ? Workflow       Native — plan, implement, verify, wrap up
    ? Spec           Built-in guidelines
    ? Pack           Skip
    ✓ Shared project ready
    Explore project documents with heap context list

    Heap · Private · Stored outside this checkout
    ? AI tools       Codex (detected)
    ? Install user-level hooks for Codex across projects? (y/N)
    ? Workflow       TDD — one failing behavior at a time
    ? Spec           Built-in guidelines
    ? Pack           Skip
    ✓ Private project ready
    Explore project documents with heap context list

## 选择规则

- 工具检测仅使用本地可执行文件可见性和已识别的项目集成标记，不运行外部 CLI，不扫描用户目录，不将探测结果当作授权。保留各模式支持列表及既有自动化默认值。Shared 写项目集成，Claude 状态栏单独选择。Private 可跳过，拒绝跨项目安装仍完成核心初始化。保留 --core-only、显式宿主和 --install-integrations 边界。
- 显式参数优先于交互。已有配置优先于首次默认。复用工作流解析器与内置目录，显示简短行为说明，Channel 说明使用 Heap Channel 派工。仅显式指定或选择来源后解析远程资源。保留已配置 Registry 和 --workflow-source 的已有契约。Shared 非 Native 保留用户所有权。
- 在 Spec 一步内处理分包。识别后显示包数和范围，可按既有检测默认启用或选择单仓。启用后默认所有包共用内置方案，可统一选空白、自定义模板或进入逐包设置。仅最后一种逐包询问。沿用名称规范化与冲突检查，禁止路径越界。Shared 保留逐包来源和实际写入文件的基线，不把不同来源合成单一 Registry。
- Private 复用包识别和选择结果。扩展 CLI 与 Python 初始化计划，使用受限的相对包路径、名称和默认包字段，兼容旧计划并拒绝不支持的组合。复用私有知识目录的 config.yaml 和 spec 读取路径，在既有事务中写入。拒绝任意配置片段及不安全路径。保持原有 -y 行为，显式 --monorepo 和 --no-monorepo 可控制范围，未检测到包时不伪造结构。
- Pack 最后选择，先预览，依赖安装仍另行授权。保留 --frontend-tools 的已有适用边界和互斥规则。取消向导前不得发布项目变更。下载放在准备阶段的临时目录，完成选择后交由各模式原有写入机制。已完成的核心初始化与可重试的 Pack 或宿主安装分别报告。
- 删除 init 独有的 Context 收集与保存流程。只提供一次简短入口，不执行额外仓库扫描，不改变 context list/show/add、WORKSPACE 作用域或启动注入。使用已有资料由用户或 Agent 按需发起，遇到多来源不自动裁决。

## 兼容与恢复

不新增持久化偏好层，不强制更新已初始化项目。验证普通非 TTY 调用不会因新增问题挂起。取消或失败清理临时资源，保留用户文件与原有恢复记录。若两端计划协议、回执归属或隔离检查不一致，停止发布并修复。回退按同一提交还原选择器与计划读写端，禁止删除已创建的用户知识。
