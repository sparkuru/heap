# Platform File Map

Trellis bundles integrations for six AI tools. A project's platform directories depend on the choices made during `trellis init`; users can also maintain their own integrations in project-local files.

| Platform | CLI flag | Main directory | Skill directory | Agent directory | Hooks/extensions |
| --- | --- | --- | --- | --- | --- |
| Claude Code | `--claude` | `.claude/` | `.claude/skills/` | `.claude/agents/` | `.claude/hooks/` and `.claude/settings.json` |
| Codex | `--codex` | `.codex/` | `.agents/skills/` | `.codex/agents/` | `.codex/hooks/` and `.codex/hooks.json` |
| GitHub Copilot | `--copilot` | `.github/` | `.github/skills/` | `.github/agents/` | `.github/copilot/hooks/` and prompts |
| OpenCode | `--opencode` | `.opencode/` | `.opencode/skills/` | `.opencode/agents/` | `.opencode/plugins/` |
| DeepSeek Harness | `--dsh` | `.dsh/` | `.agents/skills/` and `.dsh/skills/` | None; workflow skills run inline | Pull-based |
| Oh My Pi | `--omp` | `.omp/` | `.omp/skills/` | `.omp/agents/` | `.omp/extensions/trellis/` |

Claude Code, Codex, GitHub Copilot, OpenCode, and Oh My Pi have Trellis sub-agent definitions. DeepSeek Harness uses workflow skills without separate agent files. Codex and DeepSeek Harness write the shared `.agents/skills/` layer; other tools may read it according to their own configuration.

When changing platform files, inspect the actual project files first. Synchronize equivalent entry points when the change is intended for multiple built-in platforms. Use `.trellis/spec/` or a project-local skill for project rules, and `.trellis/workflow.md` plus the relevant hooks, agents, skills, or commands for workflow changes. Do not delete user-created files just because they are absent from this map.
