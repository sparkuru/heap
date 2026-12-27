# 明确 Heap 安装目录并提示重复文件名

## 目标与已确认事实
用户需在安装前知道可执行文件的完整路径。当前 --dir D 生成 D/heap。首次安装允许交互输入目录或预填 --dir，已有安装按回执维护。目录本身也可能叫 heap。

## 需求与决策
- 保持 --dir 只接受目录。在首次交互安装的目录提示前显示 “Heap will be installed as <directory>/heap.”，同步帮助与离线包文档。
- 新布局首次交互安装时，若输入或预填目录规范化后末段恰为 heap，显示实际目标 D/heap 和建议目标 D。默认选项使用父目录，另一个选项明确保留原目录。仅在用户选择后采用相应目录，再走原有安全检查与最终确认。
- 无人值守、JSON 和检查模式不追加提问，不自动改写路径。保留已有回执、旧布局及维护语义。

## 验收
- 临时 HOME 下验证普通路径、默认路径、myheap 等无额外确认。交互输入和预填 --dir 的重复路径均能更正或保留，预览、落盘和命令链接一致。取消无写入。
- --dir ~/cargo/bin/heap --yes 仍按目录安装到 ~/cargo/bin/heap/heap。JSON 输出可解析。已占用文件及改动过的入口仍受保护。
- 定向安装器回归、静态检查、本机离线包交互验收与开发链接验证通过。

## 范围外
不增加 --path，不自动去重，不迁移已有安装，不更改宿主集成或执行远端部署。

## 待决问题
无。

## 验收记录

- 产品提交 ce658e5c。Catrice 作业 heap-dir-input-ui 负责交互与回归，heap-dir-input-review 负责审查。已复现并修复目录回车和方向键同批输入时的选项丢失。
- pnpm typecheck、pnpm lint、git diff --check 通过。pnpm --filter @sparkuru/heap exec vitest run test/installer 通过 65 项，覆盖取消、目标保护、长路径、管道与终端输入。
- 在 /tmp 初始化临时 Git 项目和 Trellis。根目录 pnpm build 后解压 Linux x64 实包，在三个隔离 HOME 验证手动输入后默认更正、预填后方向键保留、无人值守 JSON 保留。核对实际文件和直接链接，三个入口均返回 0.6.17。
- 本机用户入口经 debug/dist/current/bin/heap 解析至构建 ce658e5c317d，在仓库外运行成功。
