开发与验收记录见父任务 catrice.tsv。统一入口、版本清单、全局隔离、分发及迁移由 p9-entry、global、ship、guide 完成，p9-py-* 移植五组业务，legacy 将 P8 兼容对照移至 test/fixtures。两入口复用相同 Python 命令，维护命令与宿主服务留在发行包。
MA 实装 /tmp/p9-ma.pENBHI 下带中文、空格和 & 的目录，从子目录用两个入口交叉操作 Todo、任务、文件交接。旧 core-only 同版本 update --skip-all 增加 11 项、自动更新 9 项，原 PRD 和任务摘要一致，launcher 可执行。旧 Codex 实装也升级。首次 CLI 回归 2263 通过 7 失败。原作业修正离线超时、版本提示与清单测试及 workflow 镜像，重建消除并发编辑造成的脚本漂移。最终 CLI 112 文件 2288 通过。Core 344 通过 1 跳过，CLI 类型检查和两包 lint 通过。Linux Python 3.13.5，未实机运行 macOS、Windows 或 Python 3.9。

产品提交 0e89ef4d。
