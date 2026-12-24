Separate package identity from project layout. Keep version-locked workspace imports. Disable network self-upgrade and version probes until a trusted distribution channel exists. Keep explicit project template updates. Preserve configuration keys, environment variables, external platform IDs, licenses and historical records.

Use .heap as the only new project root. Detect legacy and mixed roots before writes and direct users to explicit migration. Preserve the source checkout management tree until migration is independently verified. Keep the six integrations, user customizations and session isolation.
全局频道 ~/.trellis/channels/ 和恢复目录 ~/.trellis/ablations/v1/ 保持原路径，防止旧记录和备份失联。仅项目目录切换。

This checkout continues using its original Trellis workflow, scripts and session bindings until Heap is ready to replace it. Installation parity is measured against the output of a fresh Heap project. Keep the repository task directory unchanged during migration testing.
