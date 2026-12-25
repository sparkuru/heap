# Heap P11 交接 · 2026-12-25

## 归档结论 · heap-p11-complete

P11 按已验证范围收尾。下面各轮的临时指令和未提交状态仅作历史记录。新会话先读[体验与反馈入口](../../../../../debug/README.md)、[验收记录](verification.md)和对应的后续任务。不要恢复旧快照或在真实业务仓复跑现场。

外置 Private、独立 Git 历史、团队 Trellis 共存及用户级适配已交付。Codex、Claude Code、OpenCode 在隔离样本中验证真实会话，Luna 完整副本验证本机 CLI。两类证据分开计算。未承诺全部宿主事件、强制询问或任意沙箱目录下自动发现。

- P1 [Codex 可写子目录](../../../12-25-codex-subdir/prd.md) · [两套 Hook 共存](../../../12-25-dual-hook/prd.md)
- P2 [强制确认](../../../12-25-explicit-choice/prd.md) · [剩余宿主事件](../../../12-25-host-events/prd.md) · [旧盘离线](../../../12-25-offline-volume/prd.md)

## 历次现场记录

在 heap/p11 接续。基线 c4e67290。24df3983 包含外置身份、运行时、私人历史、转换、Shell 和迁移兼容，bd4865b9 包含样本、文档和规范。未合并、推送或归档。无活动 SA。详见 [验收](verification.md) 和 [账本](catrice.md)。

当前任务 12-25-p11-field。五个任务都保留。不要从 main 重开，也不要遗失工作树中的宿主 CLI 注册、heap_integration.py、integration_config.py、integration_store.py、user-integration.test.ts 和依赖这三个脚本的 migrate.test.ts。完整工作树全套通过，提交版单独构建及 EXTERNAL 通过。只有完整工作树提供 integration。

下一次先核对 git status、task.py current --source 和 Catrice status。串行 pnpm build。使用 PROJECT/EXTERNAL/README.md 的全新隔离现场，先确认宿主身份和权限。Codex 需本人在独立配置目录登录并审阅 Hook，若临时目录限制影响启动，需另行授权合适的隔离目录。不要复制凭据。确认真实工作目录、配置根、原生会话 ID 和执行单不会泄露答案。全新 p11-peer 须按用户指定通过 Catrice 使用 Codex CLI gpt-6.3-astra low，不能复用实现者。框架无法保证隔离时保留阻塞。

先用自然请求记录首轮，再补第一项业务修改、Todo、交接和独立接续。核对新的指针与原指针、压缩、多候选、任务切换、受支持的子代理事件。保留首次失败。宿主验收完成再处理待提交的六个文件和归档。另补旧盘离线及获授权的脱敏真实项目副本。临时证据不进入仓库。

## 最新接续 · OpenCode v2.6.7

本节取代上方下一步。仍在 heap/p11，本次绑定 12-25-p11-field。Catrice p11-oc 已 end。无需重做 A/B 或重新派发上述作业。见 verification.md 末尾矩阵、首次失败与逐文件边界，catrice.md 末尾有 3 单 10 轮记录。六个未提交文件现已包含 OpenCode，不要用 25c7b8cc 恢复覆盖。仅完整工作树可运行 integration。若换机或换工作树，先保全六文件及未跟踪内容。

OpenCode 双会话自然接续首次失败，修订后全新会话先问再做，实际切换、压缩恢复、探索子代理隔离与卸载通过。提示不能保证强制授权。真实用户目录未安装。证据 /tmp/p11oc.5FyDBgAn、/tmp/heap-external-cchwnyk7 和 /tmp/p11-review.sxEE9RL8。不要复制其中的用户目录。后续仍须独立解决 Codex 登录与审批，Claude Code 完整接续也未通过。不得用 OpenCode 替代。真实业务副本需另获授权。保留全部任务和历史，不归档、不并入 main。

隔离启动器和说明已提交为 5ca54f04。真实验收所需的 CLI 改动仍在工作树。

## 最新接续 · Codex profile 和 Claude Code

Claude Code 合成双会话接续、询问候选、显式切换、手动压缩恢复通过，已撤销临时 Claude 适配。首次超时与复验见 verification.md。未测试 Claude 原生子代理。OpenCode 保留上轮结论。启动器已提交 40de52c5。六个宿主文件仍在 heap/p11 工作树，本轮修订了 heap_integration.py 的未绑定提示及 user-integration.test.ts。仅源码临时备份 /tmp/heap-p11-host-src.mTDRWm6h/host.tar 已对照六文件，不能替代提交。不要重置工作树。

Codex 无需另行登录。临时现场已安装，等待本人检查项目与 Hook 信任。仓库根目录执行

```sh
PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin" python3 -I PROJECT/EXTERNAL/field.py /tmp/heap-external-fv0ljuuv A/src -- codex --profile opencode
```

本人核对 /hooks 后退出，不提前输入业务消息。后续先确认真实触发和命令执行权限，首轮 read-only exec 另报 socket 目录错误，不能仅凭批准推断修复。不要更改真实配置、放宽沙箱或继承宿主会话。现场失效时按 README 重建并重新核查权限。保留 C/D，待真实 Codex 验收后再处理六文件及任务归档。

## 最新状态 · Codex 审批后

本节取代上方待审批与待提交说明。本人已审阅临时项目与 Hook。Codex 根目录双会话、选择、交接、切换、未注册和禁用对照通过。已卸载临时 Hook。OpenCode、Claude Code、Codex 实现与测试已提交 435cd9d2。无需再次恢复六文件。详情见 verification.md 末节及 PROJECT/EXTERNAL/README.md。

保留 C/D 开放。Codex 子目录只读发现通过，workspace-write 子目录受沙箱 .git 占位影响，写入请用 -C 指定业务根。不能把该限制计为通过，也不要放宽真实嵌套仓库隔离。仍有真实宿主压缩与子代理覆盖缺口、旧盘离线和另需授权的真实业务副本。未合并、推送、发布或归档。

## 最新状态 · Luna 副本验收

原结构 Luna 检查了显式拒绝和零改动，不能直接初始化 Private。排除 .trellis 的 410 文件独立业务快照完成本机 CLI 启动、任务、双指针、历史恢复、移动、归档和独立 Clone 验收。7d6e1317 干净副本构建及 EXTERNAL 五组通过。详细边界见 verification.md 末节。没有对 Luna 执行迁移，也没有向外部模型发送真实业务内容。

P11 维持有条件通过。上一节“真实业务副本”已完成本地隔离部分。不要把模拟会话计入真实模型证据。旧 Trellis 共存是否纳入产品范围需要单独决策。Codex 可写子目录、剩余宿主事件和旧盘离线仍按前述边界处理。

## 最新状态 · 共存已实现

上一节的产品决策已明确。已有普通 .trellis 目录、没有 .heap 的团队项目可显式使用 heap init --private，无需迁移。完整 Luna 真实副本本机 CLI 共存验收通过，证据见 verification.md 末节。用户项目规则与团队 Hook 保留，未验证两套真实 Hook 同时工作。Codex 可写子目录、旧盘离线等其余覆盖缺口不变。
