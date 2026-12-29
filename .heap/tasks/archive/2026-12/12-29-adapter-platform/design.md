# P4.2a 项目级平台适配器 · 设计

遵循父任务 12-29-declarative-adapters 的公共契约。以下为待审批方案。

## 接口

为现有扩展维护按 kind 分派的校验和发现入口，分离平台可用清单与已配置查询。内置平台沿用原配置器。新增 heap platforms --available 和 heap init --platform ext:tools/demo，已有 Shared 项目使用 heap extension apply platform ext:tools/demo。限定引用与内置参数冲突时在写入前报错。--core-only 继续跳过宿主。

## 写入与生命周期

示例声明 schema、展示名、专属配置目录和一个 Markdown 项目指令入口。目录限安全的宿主专属一级目录，禁用版本控制、Heap 自身、现有宿主目录及任意非文档目标。由 Heap 生成最小启动指引，已有文档仅按明确标记追加，保留其余字节。预览展示相对位置。记录相对路径、来源和受管段摘要，复核归属后才能更新或移除，失败撤回本次未被修改的写入。

对接 init、platforms、update、ablate/restore 和 uninstall，验证有无个人注册两种情况。Private 不显示要求业务仓库写入的项目选项。保留内置 Agent Hook，本阶段不开放自定义可执行入口。
