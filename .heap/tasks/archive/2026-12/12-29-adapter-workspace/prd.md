# P4.2c 工作区发现规则

## 目标

发现多模块包，复用安全路径、包名和逐包规范选择。

## 现状

packages/cli/src/utils/project-detector.ts:781 组织内置工作区解析，commands/init.ts:1540、:1576 负责检测与确认，commands/private-packages.ts:16 校验 Private 包配置。以上短路径相对 packages/cli/src。

## 需求

- C1 作者可以提供受限多模块发现规则，用户可检查识别结果并选择是否启用。
- C2 复用现有包名、包路径、默认包和逐包规范逻辑。保留现有手工配置和退出方式。
- C3 未知、不完整或越界布局不得导致部分项目配置或访问项目外文件。

## 验收条件

- [ ] C1 根 pom.xml 直接声明 api 和 web 两个模块，两模式发现结果相同。只给 api 选择规范后 context --mode packages 回读正确。
- [ ] C2 内置与扩展同时命中时不静默合并。跳过、--no-monorepo、已有配置及 Private -y 的原语义保持不变。
- [ ] C3 拒绝父路径、绝对路径、链接、重复名称、模块缺失、外部实体和过深输入。显式来源失败不回退，项目未写入半份配置。
