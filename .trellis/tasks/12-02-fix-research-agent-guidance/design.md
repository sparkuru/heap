# Align research agent guidance

## Boundary and design

Align the shared research hook with the agent's requirement to persist under the resolved task's `research/` directory. Do not grant a broader write instruction; without task context, require the output location to be resolved rather than inventing one. Prompt text is an agent contract, not a filesystem security boundary.

Remove OpenCode's assumption that named Exa tools exist while retaining access to other configured tools. Check the OpenCode agent permissions and injected prompt, shared-hook runtime twin and all consumers of the shared prompt. Reuse the existing configurator registry.

## Validation

Generate a project without Exa and verify task-local research guidance and missing-task behavior. Check for unintended permission narrowing and run shared-hook/OpenCode tests; use a real agent when available.
