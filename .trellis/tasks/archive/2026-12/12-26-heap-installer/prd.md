# Heap 离线安装与 Agent 辅助安装
用户在 Linux 解压单个分发包，直接运行 install.sh 或请 Agent 依照包内 AGENTS.md 安装，无需源码、联网、项目初始化或 sudo。可指定 --prefix、--bin-dir，交互检测平台并确认，支持 --inspect --json、--yes、--integrations auto 或列表、--shell zsh/bash，--yes 单独不动宿主。六个平台区分 CLI 可执行、残留配置和项目级支持。仅 Codex、Claude、OpenCode 支持用户级安装。保留现有配置和私人数据。支持升级、修复、管理集成、回滚、卸载。区分安装、授权、实际生效。
