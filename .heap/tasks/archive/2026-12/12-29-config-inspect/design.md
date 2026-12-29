# 接口与实现边界

通过 packages/cli/src/cli/runtime.ts 接入项目运行时，补齐帮助分组、模板 scripts/heap.py 和仓库本地入口。按项目已有模板同步规则处理。避免在 TypeScript 重写 Python 配置逻辑。仅按命令加载查询模块，复用项目识别、知识根、common/config.py 的转换和任务策略解析。不得调用有修复、建目录或写指针副作用的路径。旧项目入口缺少新命令时说明更新路径。

## 数据契约
- list 为短表，get 输出单个生效值，explain 展示来源及适用条件。--task 只接受精确任务目录名，沿用安全路径校验。未指定时不读取会话任务。
- JSON 成功返回 schemaVersion、项目模式、可选任务名和 items 数组。每项含 key、default、projectValue、projectSource、value、source。明确区分默认、项目、任务快照或覆盖和回退。保留布尔与数字类型。explain 追加解释。禁止输出整份 YAML、无关键及绝对个人路径。
- 缺失配置使用默认。运行时明确回退时展示警告和实际回退值。无法可靠解析或定位时非零退出，JSON 模式提供单个可解析错误对象。区分模型中的配置值与命令级条件，避免预测实际提交或派工。
- 不更改已有消费方语义。按需补充 CLI spec、作者无关的使用文档和 README Features。回滚只需撤回命令及对应模板、测试与文档，无数据迁移。
