# 10 验收 · fc897cfc

catrice p3-testing-policy 与 p3-testing-guidance 各两轮。MA 在 /tmp/heap-p2-ma.pvIw4a/testing 用六平台真实安装、更新及归档验证 normal、focused、skip、恢复继承、无会话写入限制、最近失败提示和记录历史。跳过未给理由被拒绝，模拟结果未作为实际验证证据。

构建、lint、typecheck 通过。Core 343 通过 1 跳过，CLI 2108 通过 1 项 Copilot 旧字节基线失败。核对两份策略文本后仅更新对应基线，保留所有断言，单项复验通过。Ruff 仍报告原有 task.py 的 F541，未改无关行。实际宿主遵循程度与耗时节省未量化。写入意外中断可能留下 .testing.lock，排除活跃写入后再处理。
