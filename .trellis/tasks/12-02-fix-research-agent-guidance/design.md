# Align research agent guidance

## Boundary and design

Align both shared and OpenCode research prompts with their agent definitions: permit research artifacts only under the resolved task's `research/` directory, and forbid other writes. Without a validated task, ask the caller to resolve or explicitly authorize an output location before writing. This is an instruction contract, not a filesystem-enforced sandbox.

Never derive a research-write destination from the single-session fallback: an unmatched session could otherwise write to another session's task. Preserve exact-session lookup, explicit context-key overrides, and OpenCode's validated `Active task:` dispatch hint. Require the selected directory to exist inside the actual `.trellis/tasks` tree, including when `.trellis` is a symlink; reject stale or escaping paths and an existing research path that is a symlink or is not a directory. Existing implement/check fallback behavior is outside this change.

Use available configured search or documentation tools without naming a provider. Remove the obsolete Exa-specific OpenCode permission entries but retain all other permissions and respect user policy rather than adding a broad MCP allow rule. OpenCode defaults and permission behavior can vary by version; do not promise a tool denied by the user's configuration will be usable. Keep the generated shared-hook and dogfood copies aligned. The repository's live OpenCode plugin intentionally has a v2 adapter absent from the shipped template, so mirror only the relevant prompt and resolution edits and preserve that adapter.

## Validation

Generate a project without Exa and verify task-local research guidance and missing-task behavior. Check for unintended permission narrowing and run shared-hook/OpenCode tests; use a real agent when available.
