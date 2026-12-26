# P11.1 验收 · 2026-12-26

## 交付

在已配置的本机从仓库根运行 pnpm build 后，使用 heap init --private。首次双 TTY 提供开发者、宿主、规范、工作流选择。非交互或 -y 默认离线，无宿主安装。详见[手册](../../../../../debug/README.md)。Shared 与旧 Private 保留原路径。

## 复验

- Linux x64，隔离 HOME。编译 CLI 后真实 PTY 选择 Alice、Codex、拒绝用户级安装、内置规范和原生工作流。模拟冲突的 package-lock.json 与 pnpm-lock.yaml 产生可选核对任务和 mainline.md，均进入私人 HEAD。未执行 package.json 脚本。Ctrl-C 退出 130，probe 保持 unmanaged。
- 预登记后首次初始化曾误判已有知识，修订后再次在 PTY 验证可选 Codex 和空规范，拒绝安装不再出现项目技能或卸载提示。重复初始化保留空规范。临时 HOME 的显式安装、doctor 及撤销已验证 Codex，未代批宿主或连接真实账号。
- Git 自定义市场使用 file 协议和临时 URL 重写，实际检出 spec 与 workflow。首版拒绝 Git workflow，改为校验检出路径与链接。首版继承 GIT_DIR，下载失败仍改动业务仓 core.autocrlf。修订后同时设置 GIT_DIR、GIT_WORK_TREE、GIT_INDEX_FILE，两种模板加载成功，工作树及 .git 文件列表和散列不变。含 Phase Index 的工作流可用 phase 查询，纯正文只能读取全文。公网 HTTP 市场使用模拟响应。
- Luna 7e82ce9 独立副本 1200 个跟踪文件。保留团队 .trellis 和已有指引，加入暂存、未暂存、未跟踪改动。初始化和重复初始化前后 1231 个文件（含 Git 元数据）散列及列表一致，私人任务未导入团队内容。未将真实项目上传或交给宿主。PROJECT/EXTERNAL/verify.py 的 private、unregistered、snapshot A/B、clone 均通过。Shared --core-only 实机初始化成功。
- 原先目录非空就判定完成，已改为保存初始化待办和验证历史。缺失 workflow 且无待办的残缺现场明确拒绝。测试进程中断覆盖首次、追加、历史重试与手工冲突。新副本附加只提交新日志与索引，保留原规范修改。重复指定不同开发者明确提示不切换。
- core 和 CLI 构建、pnpm typecheck、pnpm lint、pnpm test 通过。Core 344 通过及 SQLite 占位用例 1 跳过，CLI 2456 通过。共 2800 通过。未覆盖非 Linux 实机、线上市场可达性或真实模型行为。

## 分工

Catrice heap-p111 已结束，MA 与 SA 均为 Codex gpt-6.3-astra medium。p111-audit 和 p111-review 各一轮，p111-b 两轮，p111-c1 三轮，p111-c2 两轮，全部复验通过。MA 独立执行临时仓、PTY、编译、回归和归档。保留 P11 的宿主事件限制。外置 Private 仅支持已具备用户级适配的三种宿主，不启用项目内前端配置、按包初始化或覆盖旧规范。
