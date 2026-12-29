# P4.2d 离线资源目录 · 设计

遵循父任务 12-29-declarative-adapters 的公共契约。以下为待审批方案。

## 本地索引

依赖 a 和 P4.1，组合验收依赖 b、c。registry 描述符列出资源 kind、目录内别名、展示信息及同包 workflow 或 spec 的条目引用。只接收明确资源列表，禁止递归索引、可执行加载器、隐式网络和用户目录动态引用。复用个人快照，以显式 --replace 刷新镜像，不引入第二份缓存。

heap extension list 展示索引来源。拟以 heap extension list --registry ext:tools/offline 查看资源。复用 heap init --registry ext:tools/offline --template backend 与 --workflow-source ext:tools/offline --workflow review。限定来源先解析别名再进入已有内容读取器，禁止将 ext: 送入远程下载器。直接条目与额外来源互斥。初始化菜单只展示适用类别。项目内保存已解析内容，保留原有远程注册配置。
