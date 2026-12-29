# P6
- p6-fork-entry 首轮。Commander 根版本选项提前消费子命令参数，改为按命令位置解析。未发现第二处显式冲突。SA 构建、Fork 10 和根命令 13 项通过。MA 同一临时项目修复后 init 返回 fork-v1，另起 review 成功，根版本保留，缺标签退出 1。子命令后的版本选项现在由子命令处理。
- Testing 评估。现有 history 保存时间、revision、policy、result 和 reason，且明确提示匹配 HEAD 不足以复用。文件名和数量不足以区分同一文件的连续修改，全树哈希会扫描无关或私有输入。暂不新增扫描或自动复用。用 reason 记录命令、范围和变化，复用须确认相关输入未变，无法确认时仅重验受影响部分。
- p6-mem-role 首轮 131 项。MA 隔离 HOME 用真实 CLI search/context 读取合成 Codex user、工具包装、代理信封、工具结果，用户和助手各一次，工具未进对话。未重放私人历史，无法确认原始事件结构。
- p6-blue-scope 首轮 24 项。MA 重建归档项目草稿，备份条件出现次数从 3 降为 1，三步均未误配，未复核导出退出 1。可按唯一里程碑原文显式标注。v1 包不变，线性依赖须人工复核。
- pnpm build 成功。共享模块全套回归合并到 P7 后执行。
最终回归见 P8 verification.md。P6 提交 beebe792、10fddee0。
