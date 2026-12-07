# Platform Compatibility Reference

Heap provides built-in integrations for six platforms. The workflow, tasks,
specifications, and workspace are files under `.trellis/`, so other tools can
use them through their own project-local instructions or integrations.

| Platform | Init flag | Main project files |
| --- | --- | --- |
| Claude Code | `--claude` | `.claude/` |
| Codex | `--codex` | `.codex/`, `.agents/skills/` |
| GitHub Copilot | `--copilot` | `.github/copilot/`, `.github/agents/`, `.github/prompts/`, `.github/skills/` |
| OpenCode | `--opencode` | `.opencode/` |
| DeepSeek Harness (dsh) | `--dsh` | `.dsh/skills/`, `.agents/skills/` |
| Oh My Pi | `--omp` | `.omp/` |

Use `trellis init --help` for the current options. `trellis init --core-only`
creates the shared workflow without selecting a built-in platform. Additional
platforms can be configured using their native files in the project.

Claude Code uses native hooks and sub-agent definitions. Codex uses shared
skills and TOML sub-agent definitions; its hooks require explicit activation
in the user's Codex configuration. Copilot uses prompts, skills, agents, and
hooks under `.github/`. OpenCode uses commands, skills, and agents. dsh loads
skills from its own and the shared skill roots and runs the workflow inline.
Oh My Pi uses commands, skills, agents, and a native extension.

Built-in files can be refreshed by `trellis update`; locally created platform
files are managed by their owner. If a project already contains an integration
that is no longer built in, update preserves its files and tracking records.
`trellis uninstall` removes the `.trellis/` directory and the managed block in
`AGENTS.md`, leaving platform files for the user to manage.
