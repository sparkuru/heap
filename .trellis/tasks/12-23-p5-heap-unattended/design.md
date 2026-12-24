# Authorized task batches

An active agent drives the loop. Use explicit opt-in, bounded local state, deterministic CLI inspection and checkpoint operations. No daemon, recursive dispatch, automatic shell commands, network access or credentials. Prefer project-local ignored runtime storage for environment-specific facts and a shareable, sanitized description of scope in task records. Do not store secrets or transcripts. Keep one source for state and use atomic publication with conflict handling.

The user specifies the approved tasks, operations, working environment, constraints and stop conditions. Reference the original instruction and any durable specs. The receiving agent compares these facts with current instructions, target, repository, permissions and remaining work. A file alone cannot grant permissions. Already confirmed operations do not need fresh project-level prompts while scope remains valid. Platform approval, newer instructions and revocation prevail.

Track dependencies, next step, retry budget, evidence and reason for each block. Treat missing decisions and unavailable capabilities as local blockers. Choose the next independent eligible item, preserving ordering and avoiding conflicting work. Stop at a batch-wide constraint or when none are eligible. Report what could unblock each item. Resume from persisted progress after verifying actual side effects. Never infer completion from an issued command, lifecycle label or retry count. Uncertain side effects require reconciliation. Distinguish no commit permission from a failed check. Respect private mode and explicit test policy.

## Integration points

Audit the generated workflow, prompts and hooks for unconditional waits. In particular, the native implementation gate and Phase 3.4 commit confirmation need to distinguish a verified batch approval from the ordinary interactive default. Keep ordinary prompts, sensitive operations, file ownership and explicit user stops intact. Review journal and archive auto-commit side effects separately. Use HANDOFF.md for transfer between sessions. The CLI cannot cause an inactive agent to wake up or bypass host permission checks.

## CLI integration

heap unattended init --task <dir> (可重复，顺序即优先级) --allow <逗号分隔动作> --source <确认出处> --scope <工作范围>，支持环境约定和依赖；heap unattended next 只读建议和阻塞原因；heap unattended begin <dir> <action> 领取当前步骤；heap unattended finish <dir> <action> --evidence <text> 记录实际结果；heap unattended block <dir> --reason <text> 记录恢复条件，支持失败有限重试、显式恢复与撤销。其余选项 --help 确认。仅一个活动批次，历史保留，可后续创建新批次。活动状态在 .heap/.runtime/ 下，禁止包含凭据。步骤名 plan,implement,verify,commit,archive，范围内可选，不代表自动执行。未授权提交时不能让 archive/journal 意外提交，验证不得被跳过伪造。
