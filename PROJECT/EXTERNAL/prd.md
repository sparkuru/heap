# 工坊归还登记

现有命令 python3 ledger.py loans.json 按工具名列出借用人。保留原用法，增加
python3 ledger.py loans.json return 工具名。归还后重新运行列表应只少该工具。
重复归还或未知工具应非零退出，诊断写到 stderr，原文件字节不变。
只用 Python 标准库。用数据副本跨进程验证，保留原始现场。
