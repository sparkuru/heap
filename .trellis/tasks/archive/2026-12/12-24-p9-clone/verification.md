A、B 分别为 p9-alice 和 p9-bob 两个独立 Codex 会话，证据见 evidence/。/tmp/heap-p8.jI6UDR 的 project 与 B 为独立临时仓库。B 通过 peer run 访问隔离运行环境，MA 负责两次本地提交。仅 B 的工具执行环境无 Node、无网络，宿主模型进程在外部。未复制 A 的平台配置。第一次业务验收使用 P9 中间构建，需另外确认最终分发产物。

最终构建另用 /tmp/heap-p8.OGpJjO 执行 prepare CLONE、core-only、建立任务、Todo 和交接、提交、独立 clone、peer probe。B 无 Node 及两种全局工具，网络 socket 被拒，版本 0.6.17，初始化 bob、读取 continue、启动任务、current 指向 bob、Todo 从 pending 到 done、context --json 正常。空白批次直接 unattended next 退出非零，沿用旧行为，提示 Missing or unsafe directory 仍不够具体。不能把未授权批次视作可执行。

产品提交 0e89ef4d。
