# Python 持久命令接口

安装器调用版本目录内 bin/heap 的 integration 或 shell 配置命令时，子进程环境传 HEAP_MANAGED_PREFIX=<规范绝对 prefix>，包括回滚、撤销和切换前的检查。沿用原有 install、uninstall、doctor 等参数及输出。不要给开发版进程传此变量。

- Python 核对实际脚本为 prefix/versions/heap-<小写 UUID>/dist/templates/trellis/scripts/heap.py，版本目录及包内脚本、package.json、BUILD_ID、bin/heap.js 均为真实路径。包名 @sparkuru/heap，version 和 BUILD_ID 非空，bin/heap 直接链接 heap.js 且可执行。
- 有上述安装器参数时允许 current 缺失或仍指旧版本。安装器负责锁、验证旧 current、收据、包摘要、配置指纹及确认接管，Python 仍检查原配置与 owner 或 Shell 签名一致。可直接 install 覆盖已由安装器确认的开发绑定。
- 持久命令写 prefix/current/dist/templates/trellis/scripts/heap.py。无参数的日常调用核对 .heap-installer.json 的 format、home、prefix、versions[0].id、可选 buildId 以及 current 直接指向 versions/<id>。不要求 managed 已含该宿主。内部子调用固定真实版本。
- 开发版使用 checkout/debug/dist/current，校验 checkout、BUILD_ID、包结构和用户 ~/.local/bin/heap 链接。仅显式 update 迁移同一 checkout 的合法旧版绑定。开发版不接管正式绑定。
