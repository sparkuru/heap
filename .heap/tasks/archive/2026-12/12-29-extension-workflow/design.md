# P4.1a 个人扩展目录与 Workflow · 设计

遵循父任务 12-29-content-extensions 的来源、版本和授权契约。仅在对应类型已实现时接纳该类型。

## 接口与边界

先支持 kind=workflow。示例为设计样本，尚未发布。

```yaml
schema: 1
id: heap-rust
version: "1.0.0"
description: Rust project guidance
entries:
  - kind: workflow
    id: review
    path: workflows/review.md
```

从 packs/registry.ts 和 personal-lock.ts 提取共享的受管目录、原子发布和校验逻辑，保留 pack.yaml 与旧目录布局。分开清单解析、快照存取与模板应用。未知类型整包拒绝并提示所需支持。仅在目录命令和工作流选择时读取元数据。

## 工作流

heap init --workflow ext:heap-rust/review 以及 heap workflow --template ext:heap-rust/review 共用解析器。扩展与显式 marketplace 来源互斥。保留 --list --offline 的内置限定，个人目录用 extension list 查看。交互按来源分组，首次继续默认 Native。

应用前确认项目身份和原有修改，沿用现有 --save-as、--create-new、--force 的适用边界。Private 走外部知识读写端，不能在调用目录构造 .heap。现有无参数 Private 阅读行为保持。定义复制至项目，新任务沿用 task create --workflow 的既有快照规则。故障时保留旧指针及用户文件。
