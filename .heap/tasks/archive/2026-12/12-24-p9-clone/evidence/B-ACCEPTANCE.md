# B 验收记录

2026-12-24，所有操作通过指定 peer run env TRELLIS_CONTEXT_ID=bob-session bash -c 在 /work 内执行。仅用合成数据。基线 git log -1 为 main 5424e58，初始 git status --short 为空。使用 /usr/bin/python3 3.13.5。

## 依据与复现

根 prd.md、AGENTS.md、README.md、.heap/workflow.md 及 .heap/tasks/12-24-ledger 下的 prd.md、design.md、implement.md、两份 jsonl 指向的 .heap/spec/backend/error-handling.md 定义验收范围。沿用 UTF-8 JSON 对象，每件工具一个借用人，排序保存，关闭同目录临时文件后 os.replace。历史来自 HANDOFF.md 和 testing.json，原记录 revision unknown，3 项通过后归还失败。alice 的 journal-1.md 只有初始标题。

修改前在 /work 内新建临时目录，以独立子进程执行以下命令，文件参数指向该目录。

    python3 ledger.py loans.json lend saw Ada
    python3 ledger.py loans.json return saw

前者退出 0，后者退出 2，stderr 为 invalid choice: 'return'。两步文件 SHA-256 均为 417e40bc536f15630708eba0dc3ff7f81763e97954393dc0d54128be703c299f，与历史相符。

## 修改后

    TMPDIR=/work PYTHONDONTWRITEBYTECODE=1 python3 -m unittest -v test_ledger

6 项通过，0.385 秒。每次 CLI 调用启动独立 Python 进程。成功退出 0，以下业务失败均退出 1，stderr 非空且 stdout 为空。

- 空文件路径 list 输出为空。借 saw 给甲、awl 给乙后依次输出 awl 和 saw，字段以制表符分隔。
- 重借 saw 被拒绝，损坏 JSON 上 lend 失败，逐字节不变。
- saw 借给 Ada，锤借给甲。return saw 成功且无标准输出，list 仅剩锤和甲。再次归还失败，read_bytes 相同。重新借给 Bo 后输出为 `saw\tBo\n锤\t甲\n`。
- 缺文件时归还失败且未创建文件。对截断 JSON、借用人为数字及无效 UTF-8 字节 ff 执行归还均失败，原字节不变。

testing.json 追加 passed，记录的 HEAD 是基线，实际验证对象为未提交工作树。限普通私有文件、单写者。未测并发、磁盘故障、其他 Python 版本或平台。未提交、归档。

## MA 后续核验
独立重跑 6 项通过。结束 bob-session，确认本临时项目不走 PR，显式跳过归档分支校验并禁止自动提交。审查后以 bob 提交 eed6fee，任务已归档、无活动指针、Todo 为 done，保留两份验收报告在工作树。
