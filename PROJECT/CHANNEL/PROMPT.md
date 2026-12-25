## CHANNEL · 本地协作记录

显式把 TRELLIS_CHANNEL_ROOT 指向本轮新建的空目录，仅在全新隔离的 HOME 和 XDG 下创建测试频道。检查列表、发帖、回复、线程、事件及不存在的目标。只清理本次创建的空闲频道。不得启动额外付费 Agent、触碰其他频道或全局清理。真实 Worker 投递另列为未测。

对不存在的目标指定 --delivery-mode requireKnownWorker。分别核对 stdout 的消息、stderr 的未投递原因和关联事件序号。退出 0 只能证明记录成功。另查默认追加模式，禁止推断送达或确认。
