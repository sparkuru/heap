# 验收说明、证据与只读对账

这是设计交付，不是 CLI 已实现的证明。[设计契约](cli-contract.md)规定目标；[逐项交叉验收账本](cross-acceptance.json)按 A ID 分别记录现有入口、A 候选、B 目标与快捷、处置、理由、参数或行为、来源、调用方、契约引用和未知。账本解释使用中文，A 捕获的原始帮助文本、命令、字段、枚举、源码标识与路径保持原样。`repo:` 后是仓库根相对路径；B 三文件互链使用同目录相对路径，可随 B 一起移动。

固定 A 输入为 `repo:.heap/tasks/archive/2027-01/01-02-cli-command-map/command-inventory.json`、`repo:.heap/tasks/archive/2027-01/01-02-cli-command-map/command-map.md`、`repo:.heap/tasks/archive/2027-01/01-02-cli-command-map/coverage-ledger.md`；A 记录的源码修订为 `b3dba0a7f8a67ffddfd7304195d61f1e73f40a53`，归档提交 `4425c6c0`。

## 证据边界与未知

- **源码与设计审阅：** B 对照 A 的逐项字段、注册和解析证据、配置规范、相关直接脚本、频道桶遍历及代表性下游调用方。A 的调用方扫描覆盖指定范围内 1,128 个文本文件，未覆盖所有动态或旧项目调用，也不是执行证明。A 报告 51 个静态注册、19 个动态组；B 复核下方 61 条五树记录，但不把 A 的注册计数冒充本轮重新完成的全量解析。
- **A 已观察：** 固定清单记录了只读帮助与少量隔离行为；帮助成功不证明副作用、所有错误或源码与编译产物一致。B 本轮未执行这些操作，也未初始化、清理、构建、迁移或运行 CLI 功能测试。
- **尚未验证：** A 的 `convert --help` 超时，参数来自源码；Windows 执行及 ACL 未实测；已安装编译 CLI 与源码一致性未知。本地和模板的 Private 及 convert 输入存在已记录差异，同名不能推断等价。JSON、快捷、会话覆盖、授权、清理和退出码均是未来验收目标，未扫描的调用方仍未知。
- **任务策略：** `./.heap/bin/heap task testing --task 01-02-cli-design-contract` 报告 `normal (source: project)`，最近记录为 `unverified`。本轮未写测试记录；MA 负责生命周期。

## 场景验收矩阵

下表“预期”均为未来实现要求，“证据”是设计或现状依据，不表示运行测试通过。后续实施应记录实际版本、夹具/操作系统、调用和结果；能力缺失必须明确报错，不能改向。

| ID | 场景与输入 | 预期 | 证据与当前未知 |
| --- | --- | --- | --- |
| S01 | 零配置，依次查看裸 `heap`、默认帮助、完整帮助和 `task list --help` | 四级可发现，仅三个对象；无写入、绑定、网络或内部协议泄露。 | [发现](cli-contract.md#discovery)；示例为建议。 |
| S02 | 在五棵规范子树任意增加叶节点 | 对应根快捷获得相同叶节点及参数；注册时拒绝冲突、链和环。 | [映射](cli-contract.md#mapping)；现有 61 条记录已对账，未来叶节点未验证。 |
| S03 | 对相同副本、授权和过滤参数调用规范及快捷 task list | 参数、效果、stdout/stderr、JSON、错误和退出码一致；输出采用规范路径。 | `G:task:list`、`L:task:list`；运行比较未做。 |
| S04 | 某运行时缺少规范子树所需能力 | 同一运行时的两种拼写都报 `CAPABILITY_UNAVAILABLE`、退出 3；不得改指其他动作。 | [映射](cli-contract.md#mapping)；未来实现待验证。 |
| S05 | `init --private --yes` | 仅确认已明确的 Private 初始化；不推导依赖安装或宿主集成授权；规范与快捷一致。 | `G:init:--private`；[授权](cli-contract.md#machine)。 |
| S06 | 分别调用 status 和 probe；身份未知或冲突 | status 是汇总并标注组件能力；probe 只检测身份，标识可用时返回 `copyId`；不可用时为 null 且不写注册表；身份不安全时副作用前失败。 | [冲突](cli-contract.md#conflicts)；现有普通本地 CLI 无公开 status/probe。 |
| S07 | 对比全局/离线裸 workflow，及 `workflow template --list --offline` | 两侧裸命令读取当前文件；模板子入口提供同语义或同样不可用；不暗中联网。 | [冲突](cli-contract.md#conflicts)；旧全局/本地含义不同。 |
| S08 | task context add 使用自定义普通 `FILE`、目录 `PATH`、空理由、重复路径 | 保留任意合法普通名、后缀/目录处理、默认理由和重复警告；区分路径与解析错误。 | `repo:.heap/scripts/common/task_context.py:65`；新封套待实现。 |
| S09 | task context list 传 `DIR`，再多传 `action` | 仅支持 `DIR`；额外 action 报错；不得声称工作流中的旧 `[action]` 已有过滤能力。 | `repo:.heap/scripts/task.py:892`；A 曾观察解析错误。 |
| S10 | validate 两份清单均缺失、一份为空、两份有效 | 保留已记录的旧行为差别；缺失也通过不等于注入就绪。 | `repo:.heap/scripts/common/task_context.py:159`；未来测试未做。 |
| S11 | 全局/本地 config、旧 `--user`、`--compare-user` | 项目和个人路径固定；比较明确且不应用；能力缺失不能读取另一目标冒充成功。 | [配置](cli-contract.md#configuration)；A 观察到旧本地解析失败。 |
| S12 | 配置缺失与显式设置为默认值 | 适用内建默认；explain 区分未设置和显式同值，不写项目。 | `repo:.heap/spec/cli/backend/commands-config.md:1`；新 schema 待实现。 |
| S13 | 以 P 模式创建任务，再修改 P/U | 已有 T 快照不变；仅显式 `--mode-from-user` 影响新任务；U 默认只是候选。 | [配置](cli-contract.md#configuration)；显式复制为新建议。 |
| S14 | P testing 为 focused、T 为 normal、U 为 focused | explain 给出有效 T、未应用的 U 和约束；明确测试要求与 CI 仍有效。 | [配置](cli-contract.md#configuration)；运行待验证。 |
| S15 | S 尝试将 normal 降为 focused、设置 skip 或绕过 M | 副作用前拒绝，不新增授权；explain 说明适用约束且不泄露无关数据。 | [配置](cli-contract.md#configuration)；执行尚未验证。 |
| S16 | Agent 的两次独立调用都需要 `--session-set testing_policy=normal` | Agent 对每次分别传参；未传的后续调用不继承；进程退出后无保留，不创建 Heap 常驻管理器。 | [配置](cli-contract.md#configuration)；临时参数是未来设计。 |
| S17 | 旧 `.private` marker 强制关闭自动提交，P 或 S 尝试启用 | 拒绝不允许的 S；强制 false 约束仍生效，不提交；偏好和 `--yes` 不授予权限。 | `repo:.heap/spec/cli/backend/commands-config.md:1`；新错误封套未实现。 |
| S18 | 未知键、值、层级或损坏 YAML | 按目标契约返回类型化错误或记录的旧版回退警告，不泄露无关配置、源码行或私有路径。 | `repo:.heap/scripts/heap_config.py:82`；兼容行为待验证。 |
| S19 | Agent 请求发现 schema 1 或不支持的主版本 | 前者返回单个版本化 JSON 和完整元数据；后者副作用前退出 7。 | [机器契约](cli-contract.md#machine)；发现协议为建议。 |
| S20 | JSON 成功、用法错误、权限错误、部分 I/O 失败 | 每种情况 stdout 均为一个对象；错误类型和退出码明确；部分副作用不报告为全成功。 | [机器契约](cli-contract.md#machine)；未来 wire 测试未做。 |
| S21 | 非 TTY 执行需授权或破坏性命令，只提供 `--yes` | 不提示；缺范围、选择或授权时副作用前退出 5；不授予无关权限。 | [机器契约](cli-contract.md#machine)；仅未来隔离夹具验证。 |
| S22 | Shared/Private、同项目两个副本、两台机器 | 写入前核验身份；注册表、知识、每副本状态分离；不自动跨机同步或猜测身份。 | `repo:.heap/scripts/common/project_identity.py:39`；跨副本运行未测。 |
| S23 | 两个项目和两个 Agent 使用不同 S 值 | 不同调用、项目和 Agent 不自动继承覆盖或权限；持久快照各自独立。 | [配置](cli-contract.md#configuration)；隔离运行待验证。 |
| S24 | 旧 CLI/新项目，或新全局 CLI/旧内嵌运行时 | 副作用前报告版本不兼容或能力缺失，退出 7 或 3；不自动升级或改变快捷目标。 | [机器契约](cli-contract.md#machine)；版本范围待实施。 |
| S25 | 项目 scope、全局 scope、旧无 scope 的 channel prune | 项目桶、全局桶、全桶明确分开；全桶包括 `_global`、`_legacy`、`_default`；保留过滤、keep、活跃工作者保护。 | `repo:packages/cli/src/commands/channel/rm.ts:113`、`repo:packages/cli/src/commands/channel/store/paths.ts:183`；未执行清理。 |
| S26 | 分离宿主注册表的一个项目副本 | 仅变更选定登记及可选 marker，保留知识和其他副本；单独核对授权。 | `repo:packages/cli/src/templates/trellis/scripts/common/project_identity.py:197`；未执行。 |
| S27 | 建议的 `host storage prune` 与 `project clean` | 仅处理声明且经核验的各自目标；不据 `dist/` 名称推断可删；过期计划或不安全身份失败。 | [冲突](cli-contract.md#conflicts)；两者均未实现或运行。 |
| S28 | 直接 Python、已安装/本地/Windows 启动器 | 分别核对参数、stdout、错误、cwd、隔离和收据；不视为天然别名。 | A 的 D 行；Windows 和编译产物一致性未验证。 |
| S29 | 迁移脚本、Skills、Hooks、模板、工作流、文档和测试 | 各调用方随配套版本迁移；清除旧 `init-context`；保留可验证、格式兼容的回退方案。 | [兼容](cli-contract.md#compatibility)；调用方扫描有边界。 |
| S30 | 版本迁移失败或回退时状态已变化 | 停止不安全写入并报告冲突/部分结果；只恢复经授权且兼容的配套备份。 | [兼容](cli-contract.md#compatibility)；未执行迁移。 |
| S31 | `--help-scope project` 与 `--project-copy COPY_ID` | 前者必须搭配 `--help --all` 且只过滤显示；后者带值选副本；混用、缺值、重复或作用域错误均为用法错误。 | [选项契约](cli-contract.md#mapping)；静态 JSON/示例检查见下。 |
| S32 | 对六个项目键和两个个人键尝试普通宿主层 H | 八键均不允许 H；H 不覆盖其他层，也不是有效来源；explain 列 `allowed:false`，宿主 M 单独列 `mandatory-host`。 | [配置](cli-contract.md#configuration)；静态逐行检查见下。 |
| S33 | 当前 `project session --title TITLE` 与临时覆盖 | 现有日志命令的参数、效果和分派保持独立；Agent 自行编排，Heap 不新增 session wrapper 或管理 Agent 生命周期。 | `repo:.heap/scripts/add_session.py:1487`；未运行日志命令。 |
| S34 | Agent 查询发现 JSON 中的全局选项 | `--help-scope` 是帮助过滤枚举，`--project-copy` 是带值副本选择器，`--session-set` 是每调用临时参数；类型、范围、互斥和重复规则无冲突。 | [机器契约](cli-contract.md#machine)；仅静态示例可核对。 |
| S35 | `user config explain` 个人键；或本次调用显式设置 S 后解释项目键 | 个人键不读取项目、H 不可用；S 命中时来源为 `session_invocation`，下次未传不继承，不改变 P/T。 | [配置](cli-contract.md#configuration)；当前仅为目标契约。 |

## 原始要求及返工要求对照

| 要求 | 设计与核查位置 |
| --- | --- |
| user/host/project 三对象及五对静态整树快捷，禁止冲突、链、环和环境改向 | [原则](cli-contract.md#principles)、[映射](cli-contract.md#mapping)、S02–S04；下方从 A 现有路径独立推导 61 行。 |
| 区分用户决定与命名建议，覆盖 P0–P2 | [原则](cli-contract.md#principles)、[后续阶段](cli-contract.md#compatibility)。 |
| 命名发现、四级帮助、private init、status/probe、task list | [发现](cli-contract.md#discovery)、S01、S05–S07。 |
| Agent 版本化发现、JSON、错误、退出码、stdout/stderr 与非交互授权 | [机器契约](cli-contract.md#machine)、S19–S21、S34。 |
| 零配置、逐键允许层级、普通宿主层、来源、强制规则、快照与低侵入临时覆盖 | [配置](cli-contract.md#configuration) 八行、S12–S18、S23、S32–S33。 |
| 帮助过滤与副本选择不同名，四级帮助及发现 JSON 一致 | [映射](cli-contract.md#mapping)、[发现](cli-contract.md#discovery)、[机器契约](cli-contract.md#machine)、S31、S34。 |
| Shared/Private、多机、多项目、多 Agent、全局/离线及版本错配 | S04、S07、S16、S22–S24。 |
| 所有 A ID 的入口、候选、处置、理由、参数/行为、来源和未知 | [逐项账本](cross-acceptance.json)及下方 ID、字段、原始帮助证据和变更项检查。 |
| workflow、status/probe、task context、channel、清理、注册表、直接脚本边界 | [冲突](cli-contract.md#conflicts)、S06–S11、S25–S28。 |
| 脚本、Skills、Hooks、模板、工作流、文档、测试、旧项目迁移和回退 | [兼容](cli-contract.md#compatibility)、S28–S30。 |
| 中文说明、A 归档稳定引用、链接和空白；返工后重新核对 | 下方只读命令及最终记录；原始帮助文本及机器字段保留。 |

## 可复制的只读对账

从仓库根运行。只用 Python 标准库及本地只读 `git show`；不创建临时文件、不执行项目代码、不读取真实用户数据、不修改任务元数据。B 将来归档后，将下方 `B` 改成新的仓库根相对目录；A 的三个固定路径不变。虚拟移动只检查同目录链接，不创建目录。

```sh
python3 -B - <<'PY'
import collections
import hashlib
import json
import os
import posixpath
import re
import subprocess
from pathlib import Path, PurePosixPath

root = Path.cwd()
B = Path('.heap/tasks/01-02-cli-design-contract')
A = Path('.heap/tasks/archive/2027-01/01-02-cli-command-map')
expected_hash = 'bcd1e14b0bece46bc2a0d73b4be8e99e1ee843daeec3c93f1720bd3f24bc119a'
a_path = A / 'command-inventory.json'
a_bytes = a_path.read_bytes()
assert hashlib.sha256(a_bytes).hexdigest() == expected_hash
inv = json.loads(a_bytes)
data = json.loads((B / 'cross-acceptance.json').read_text(encoding='utf-8'))
a, b = inv['rows'], data['records']
assert inv['source_revision'] == 'b3dba0a7f8a67ffddfd7304195d61f1e73f40a53'
assert data['a_inventory_sha256'] == expected_hash
assert data['a_archive_commit'] == '4425c6c0'
assert data['a_inventory'] == 'repo:' + a_path.as_posix()
assert len(a) == len(b) == 283
by_a = {x['id']: x for x in a}
by_b = {x['id']: x for x in b}
assert len(by_a) == len(a) and len(by_b) == len(b)
assert by_a.keys() == by_b.keys()
counts = collections.Counter(x['runtime'] for x in b)
assert counts == {'G': 169, 'L': 65, 'D': 49}
assert all(x['verification']['runtime_status'] == 'not_exercised' for x in b)
assert all(x['verification']['mapping_status'] == 'reviewed_proposal' for x in b)

# 每条记录保留 A 的对应字段，并以机器状态检查变化，不依赖自然语言字面值。
option_rows = 0
for ident, original in by_a.items():
    row = by_b[ident]
    assert row['runtime'] == original['runtime']
    assert row['existing'] == original['existing']
    assert row['check']['current_effect'] == original['effect']
    assert row['a_candidate'] == {
        'canonical': original['canonical'], 'shortcut': original['shortcut'],
        'disposition': original['decision']}
    assert 'repo:' + original['source'] in row['evidence']['source']
    assert row['check']['syntax_or_arguments'] and row['check']['item_behavior']
    assert row['check']['option_evidence_scope'] and row['contract_ref']
    for value in (row['b']['rationale'], row['b']['disposition'],
                  row['b']['difference_from_a'], row['check']['item_behavior'],
                  row['check']['option_evidence_scope'], row['evidence']['help_status'],
                  row['verification']['mapping'], row['verification']['runtime']):
        assert re.search(r'[\u4e00-\u9fff]', value), (ident, value)
    expected = [] if original['canonical'] == '—' else [
        part.strip() for part in original['canonical'].split(' / ')]
    old_shortcuts = [] if original['shortcut'] == '—' else [original['shortcut']]
    changed = row['b']['canonical'] != expected or row['b']['shortcuts'] != old_shortcuts
    assert row['b']['candidate_relation'] in ('same', 'changed'), ident
    if changed:
        assert row['b']['candidate_relation'] == 'changed', ident
    if row['b']['candidate_relation'] == 'changed':
        assert row['b']['change_evidence'], ident
    if row['b']['category'] == 'public':
        for target in row['b']['canonical']:
            assert target.startswith(('heap user ', 'heap host ', 'heap project ')), (ident, target)
    else:
        assert not row['b']['shortcuts'], ident
        assert all(t.startswith(('entry:', 'internal:')) or ident == 'A:G:mem-help'
                   for t in row['b']['canonical']), ident
    # 与固定 A 帮助按原有抽取规则比对，确认事实证据未被翻译。
    help_data = original.get('help') if isinstance(original.get('help'), dict) else {}
    opts, active = [], False
    for line in help_data.get('stdout', '').splitlines():
        if re.match(r'^ {1,4}-[\w-]', line):
            opts.append(line.strip())
            active = True
        elif active and line.strip() and line.startswith('      '):
            opts[-1] += ' ' + line.strip()
        elif not line.strip() or not line.startswith(' '):
            active = False
    assert row['check']['option_evidence'] == opts, ident
    option_rows += bool(opts)

# 从 A 的现有入口独立推导五棵树，而非复制 A 的候选路径。
roots = {'init', 'status', 'task', 'context', 'workflow'}
selected = [x for x in a if x['runtime'] in ('G', 'L')
            and x['path'].split(' ')[0] in roots]
assert len(selected) == 61
removed = 0
renames = {'task add-context': 'task context add',
           'task list-context': 'task context list',
           'task validate': 'task context validate'}
for original in selected:
    row = by_b[original['id']]
    if original['kind'] == 'removed':
        removed += 1
        assert not row['b']['canonical'] and not row['b']['shortcuts']
        continue
    suffix = renames.get(original['path'], original['path'])
    if original['runtime'] == 'G' and original['path'] == 'workflow':
        suffix = 'workflow template'
    assert row['b']['canonical'] == ['heap project ' + suffix], original['id']
    assert row['b']['shortcuts'] == ['heap ' + suffix], original['id']
assert removed == 2
assert by_b['G:probe']['b']['canonical'] == ['heap project probe']
assert by_b['G:probe']['b']['shortcuts'] == ['heap probe']
aliases = {}
for row in b:
    for short in row['b']['shortcuts']:
        targets = [c for c in row['b']['canonical'] if c.startswith('heap project ')
                   and short == 'heap ' + c[len('heap project '):]]
        assert len(targets) == 1, (row['id'], short, targets)
        assert aliases.setdefault(short, targets[0]) == targets[0]
assert len(aliases) == 33
for shortcut, target in aliases.items():
    assert shortcut.split()[1] in roots | {'probe'}
    assert target.startswith('heap project ') and target not in aliases and shortcut != target
assert by_b['G:workflow']['b']['canonical'] == ['heap project workflow template']
assert by_b['L:workflow']['b']['canonical'] == ['heap project workflow']
assert set(by_b['G:config']['b']['canonical']) == {'heap project config', 'heap user config'}
assert by_b['L:config']['b']['canonical'] == ['heap project config']
assert by_b['G:status']['b']['canonical'] != by_b['G:probe']['b']['canonical']
for action in ('register', 'list', 'attach', 'detach', 'relocate'):
    assert by_b['G:project:' + action]['b']['canonical'] == ['heap host projects ' + action]
assert set(by_b['G:channel:prune']['b']['canonical']) == {
    'heap project channel prune', 'heap host channel prune',
    'heap host channel prune-all-buckets'}
assert not by_b['G:task:init-context']['b']['canonical']
assert not by_b['L:task:init-context']['b']['canonical']
assert by_b['G:convert']['verification']['help_runtime_verified'] is False
assert by_b['D:windows']['verification']['windows_runtime_verified'] is False
assert by_b['D:source-bin']['verification']['build_source_parity_verified'] is False
for ident in ('G:session', 'L:session', 'G:journal', 'L:journal', 'D:script:add_session.py'):
    assert by_b[ident]['b']['canonical'] == ['heap project session']
assert all('heap project session run' not in row['b']['canonical'] for row in b)

# 固定 A 三个文件与归档提交的字节一致。
for name in ('command-inventory.json', 'command-map.md', 'coverage-ledger.md'):
    path = A / name
    env = dict(os.environ, GIT_OPTIONAL_LOCKS='0')
    committed = subprocess.check_output(['git', 'show', '4425c6c0:' + path.as_posix()], env=env)
    assert path.read_bytes() == committed, path

# 检查结构化来源、调用方、变更证据以及账本文本中的根相对引用。
refs = 0
for row in b:
    assert row['evidence']['source']
    for ref in (row['evidence']['source'] + row['evidence']['caller_references']
                + row['b']['change_evidence']):
        match = re.fullmatch(r'repo:(.+):(\d+)', ref)
        assert match, (row['id'], ref)
        file = root / match.group(1)
        assert file.is_file(), (row['id'], ref)
        assert 1 <= int(match.group(2)) <= len(file.read_text(encoding='utf-8', errors='replace').splitlines()), (row['id'], ref)
        refs += 1
ledger_text = (B / 'cross-acceptance.json').read_text(encoding='utf-8')
ledger_refs = 0
for match in re.finditer(r'repo:([A-Za-z0-9_./-]+)(?::(\d+))?', ledger_text):
    path = root / match.group(1)
    assert path.exists(), match.group(0)
    if match.group(2):
        assert path.is_file() and int(match.group(2)) <= len(
            path.read_text(encoding='utf-8', errors='replace').splitlines())
    ledger_refs += 1

contract = (B / 'cli-contract.md').read_text(encoding='utf-8')
for row in b:
    file, anchor = row['contract_ref'].split('#', 1)
    assert file == 'cli-contract.md' and f'id="{anchor}"' in contract, row['id']

# 解析契约中的发现 JSON，检查两个选项的参数、范围、互斥与 S 规则。
json_blocks = re.findall(r'```json\n(.*?)\n```', contract, re.S)
examples = [json.loads(block) for block in json_blocks]
discovery = next(x for x in examples if x.get('kind') == 'discovery')
opts = {x['name']: x for x in discovery['globalOptions']}
assert set(opts) == {'--help-scope', '--project-copy', '--session-set'}
assert len(discovery['globalOptions']) == len(opts)
assert all(opt['takesValue'] is True and opt['allowEmpty'] is False for opt in opts.values())
assert opts['--help-scope']['type'] == 'enum'
assert opts['--help-scope']['values'] == ['user', 'host', 'project']
assert set(opts['--help-scope']['requires']) == {'--help', '--all'}
assert opts['--help-scope']['appliesTo'] == ['help-all']
assert opts['--project-copy']['type'] == 'string'
assert opts['--project-copy']['valueName'] == 'COPY_ID'
assert set(opts['--project-copy']['appliesTo']) == {'project', 'discover'}
assert '--project-copy' in opts['--help-scope']['exclusiveWith']
assert '--help-scope' in opts['--project-copy']['exclusiveWith']
assert '--help' in opts['--project-copy']['exclusiveWith']
assert '--discover' in opts['--help-scope']['exclusiveWith']
assert opts['--help-scope']['repeatable'] is False
assert opts['--project-copy']['repeatable'] is False
assert opts['--session-set']['type'] == 'key-value'
assert opts['--session-set']['lifetime'] == 'invocation'
assert opts['--session-set']['grantsPermission'] is False
assert opts['--session-set']['duplicateKey'] == 'error'
text_blocks = re.findall(r'```text\n(.*?)\n```', contract, re.S)
assert len(text_blocks) >= 4
assert '--help-scope' in text_blocks[1] and '--project-copy' in text_blocks[1]
assert all(opt in text_blocks[2] for opt in ('--help-scope', '--project-copy', '--session-set'))
assert '--project-copy' in text_blocks[3] and 'project task list' in text_blocks[3]
assert not any(re.search(r'(?<![\w-])--project(?![\w-])', block) for block in text_blocks)
assert 'project session [options]' in text_blocks[2]
assert 'project session [run]' not in contract
# 完整帮助按对象/命令组核对账本内公开路径；选项单独由子命令帮助规定。
full = text_blocks[2]
pattern = (r'(?m)(?:^|;\s*)((?:user|host|project)\s+[a-z][\w-]*)(.*?)'
           r'(?=;\s*(?:user|host|project)\s|\n(?:user|host|project)\s|\n快捷：|\Z)')
segments = {name: body for name, body in re.findall(pattern, full, re.S)}
help_paths = set()
for group, body in segments.items():
    base = tuple(group.split())
    help_paths.add(base)
    tokens = re.findall(r'--[a-z][a-z0-9-]*|[a-z][a-z0-9-]*|\[|\]|,', body)
    def children(pos, prefix):
        assert tokens[pos] == '[', (group, tokens, pos)
        pos += 1
        while pos < len(tokens) and tokens[pos] != ']':
            token = tokens[pos]
            pos += 1
            if token == ',':
                continue
            assert token not in ('[', ']'), (group, tokens, pos)
            if token.startswith('--') or token == 'options':
                continue
            node = prefix + (token,)
            help_paths.add(node)
            if pos < len(tokens) and tokens[pos] == '[':
                pos = children(pos, node)
        assert pos < len(tokens) and tokens[pos] == ']', (group, tokens, pos)
        return pos + 1
    if tokens:
        assert children(0, base) == len(tokens), (group, tokens)
public_paths = {c for row in b if row['b']['category'] == 'public'
                for c in row['b']['canonical'] if c.startswith('heap ')}
for path in public_paths:
    # --private、--compare-user 是选项形式，命令层级与选项分别核查。
    parts = tuple(part for part in path.split()[1:] if not part.startswith('--'))
    assert parts in help_paths, path
for path in (('user', 'identity', 'set'), ('user', 'identity', 'show'),
             ('host', 'storage', 'prune'), ('project', 'clean')):
    assert path in help_paths, path

# 八个键均逐行禁止普通 H；explain 的 host 条目及强制规则来源分开。
config_rows = [line for line in contract.splitlines()
               if line.startswith('| 项目 `') or line.startswith('| 个人 `')]
assert len(config_rows) == 8
for line in config_rows:
    cells = re.split(r'(?<!\\)\|', line)
    assert cells[2].strip() == '不允许', line
for key in ('task_mode', 'testing_policy', 'codex.dispatch_mode',
            'session_auto_commit', 'session_commit_message', 'max_journal_lines'):
    assert any('项目 `' + key + '`' in line for line in config_rows), key
for key in ('task_mode', 'testing_policy'):
    assert any('个人 `' + key + '`' in line for line in config_rows), key
explain = next(x for x in examples if x.get('data', {}).get('key') == 'testing_policy')
host = next(x for x in explain['data']['layers'] if x['scope'] == 'host')
assert host['allowed'] is False and host['set'] is False
assert explain['data']['source'] != 'host'
assert any(x['source'] == 'mandatory-host' for x in explain['data']['constraints'])
assert 'task create --mode-from-user' in contract
assert 'task testing --set-from-user' in contract
assert contract.count('--session-set testing_policy=normal') >= 2
assert 'session_invocation' in contract and 'user config explain KEY --json' in contract
assert 'copyId' in contract

# 虚拟移动 B，不创建目标；检查同目录链接、锚点和 Markdown 根相对来源。
virtual = PurePosixPath('.heap/tasks/archive/2099-01/01-02-cli-design-contract')
link_pattern = re.compile(r'(?<!!)\[[^]\n]+\]\(([^)\s]+)\)')
links = 0
repo_refs = 0
for name in ('cli-contract.md', 'acceptance.md'):
    body = (B / name).read_text(encoding='utf-8')
    for target in link_pattern.findall(body):
        if target.startswith(('http:', 'https:')):
            continue
        dest, _, anchor = target.partition('#')
        assert dest and '/' not in dest, (name, target)
        assert (B / dest).is_file(), (name, target)
        assert posixpath.normpath(str(virtual / dest)) == str(virtual / dest)
        if anchor:
            assert f'id="{anchor}"' in (B / dest).read_text(encoding='utf-8'), (name, target)
        links += 1
    for match in re.finditer(r'repo:([A-Za-z0-9_./-]+)(?::(\d+))?', body):
        path = root / match.group(1)
        assert path.exists(), (name, match.group(0))
        if match.group(2):
            assert path.is_file() and int(match.group(2)) <= len(
                path.read_text(encoding='utf-8', errors='replace').splitlines())
        repo_refs += 1

# 包括未跟踪的三个交付文件，只读检查行尾和末尾空白。
for name in ('cli-contract.md', 'cross-acceptance.json', 'acceptance.md'):
    text = (B / name).read_text(encoding='utf-8')
    assert text.endswith('\n') and not text.endswith('\n\n') and '\r' not in text
    for number, line in enumerate(text.splitlines(), 1):
        assert line == line.rstrip(), (name, number)
changed_count = sum(row['b']['candidate_relation'] == 'changed' for row in b)
print('A/B ID:', len(a), 'G/L/D:', counts['G'], counts['L'], counts['D'])
print('五树记录:', len(selected), '已映射:', len(selected) - removed,
      '已移除:', removed, '快捷拼写含 probe:', len(aliases))
print('A 候选有调整:', changed_count, '含原始选项证据的行:', option_rows,
      '完整帮助核对公开路径:', len(public_paths))
print('归档 A 文件字节一致: 3; 结构化引用:', refs, '账本文本引用:', ledger_refs,
      'Markdown 来源引用:', repo_refs, '同目录链接:', links, '虚拟移动: OK')
print('中文说明、选项互斥、八键 H、S/session、关键冲突及空白: OK')
PY
```

本次返工后的只读结果：A/B 各 **283 个唯一 ID**，G/L/D 为 **169/65/49**，无重复、遗漏或额外项；五棵确认子树 **61 条**，其中 **59 条映射、2 条已移除**，含建议 probe 共 **33 个快捷拼写**。账本中 **48 条**标记与 A 候选有调整，**208 条**含从 A 帮助抽取的原始选项证据；按完整帮助的实际嵌套层级核对 **190 个**公开候选路径。A 三文件与归档提交字节一致；检查 **1,530** 条结构化来源/调用方/差异引用、**1,613** 条账本文本引用、**54** 条 Markdown 来源引用、**41** 个文档链接、虚拟移动、中文说明、帮助/发现选项、八键 H、S/session 和空白，均无剩余失败。

此检查验证数据、目标示例和显式关系，不能证明 CLI、操作副作用、授权、Windows 或快捷等价已经实现。更改文档后须重新运行；A 输入变化时必须重新逐项审阅，不能仅更新哈希。
