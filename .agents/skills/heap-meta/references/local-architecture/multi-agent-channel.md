# Local Multi-Agent Channel Runtime

`heap channel` is the local multi-agent collaboration runtime shipped with the Heap CLI. It lets the main AI session spawn peer workers (Claude Code, Codex, or any agent definition under `.heap/agents/`), exchange durable messages through an event log, and coordinate review or brainstorm loops without hand-stitching shell pipelines.

This reference covers how channels are wired into the user project so an AI customizing the project knows what to edit. For runtime usage (commands, forum/thread patterns, worker spawn flags), defer to the bundled `heap-channel` capability skill.

## Local System Model

The channel runtime spans three local surfaces:

1. **Storage layer** in the user's home directory: durable event logs and worker state files.
2. **Agent definitions** inside the project at `.heap/agents/`: platform-agnostic role cards consumed by `heap channel spawn --agent <name>`.
3. **Project configuration** in `.heap/config.yaml`: worker guard thresholds and other channel knobs.

## Core Paths

New installations use `~/.heap/channels/`. Without a root override, Heap falls back to an existing legacy channel directory under `~/.trellis/` only when the new path is absent.

| Path | Purpose |
| --- | --- |
| `~/.heap/channels/<project>/<channel>/events.jsonl` | Per-channel append-only event log. Sequence-locked, replay-safe. |
| `~/.heap/channels/<project>/<channel>/<channel>.lock` | Channel-level write lock. |
| `~/.heap/channels/<project>/<channel>/<worker>.spawnlock` | Per-worker spawn lock used by the OOM guard. |
| `~/.heap/channels/<project>/<channel>/.seq` | Sequence sidecar for ordered event assignment. |
| `~/.heap/channels/_global/<channel>/...` | Channels created with `--scope global`. The project bucket is replaced by a shared key. |
| `.heap/agents/check.md` | Default Check Agent role definition consumed by `--agent check`. |
| `.heap/agents/implement.md` | Default Implement Agent role definition consumed by `--agent implement`. |
| `.heap/config.yaml` (`channel.*` block) | Worker guard thresholds and channel defaults. |

The project bucket name is derived from the absolute project path (slashes flattened, non-alphanumerics replaced with `-`), matching Claude Code's `~/.claude/projects/<sanitized-cwd>/` convention. Override with `HEAP_CHANNEL_ROOT` (root directory) or `HEAP_CHANNEL_PROJECT` (bucket name) for testing or sandboxing.

## When To Reach For The Channel Runtime

Channels are heavier than a single Bash call or a one-shot sub-agent dispatch. Use them only when at least one of these conditions holds:

- The work needs **two or more agents to converse** through more than one turn (cross-AI brainstorm, peer review, dispatcher + worker).
- A worker should run as a **peer process** that the main session can interrupt, watch progress on, or wait for asynchronously.
- The conversation must be **durable and inspectable** later (forum/thread channels, issue boards, decision trails).
- Multiple workers must **share an event log** so each can see what the others reported.

Prefer cheaper primitives when:

- A single-shot Bash command or single Agent tool call is enough -> do that directly.
- The user just needs a static review against a file -> read the file and reply inline.
- The need is "remember what we discussed last week" -> use `heap mem` instead of a channel.

## Customization Points

| Need | Edit location |
| --- | --- |
| Change default channel worker idle timeout | `channel.worker_guard.idle_timeout` in `.heap/config.yaml`. Accepts `5m`, `30s`, etc. Set `0` to disable idle cleanup. |
| Change live worker budget | `channel.worker_guard.max_live_workers` in `.heap/config.yaml`. Set `0` to disable the spawn-time budget check. |
| Override worker guard per spawn | Pass `--idle-timeout` / `--max-live-workers` on `heap channel spawn`, or set `HEAP_CHANNEL_WORKER_IDLE_TIMEOUT` / `HEAP_CHANNEL_MAX_LIVE_WORKERS` in the environment. |
| Change what the default Check or Implement worker does | Edit `.heap/agents/check.md` or `.heap/agents/implement.md`. These are platform-agnostic role cards; the channel runtime injects them when `--agent check|implement` is passed. |
| Add a new role card | Drop `<name>.md` into `.heap/agents/`. `heap channel spawn --agent <name>` will pick it up. |
| Relocate channel storage (CI sandbox, ephemeral runs) | Set `HEAP_CHANNEL_ROOT=/path/to/dir`. Channel events move with it; existing channels stay at the old root. |
| Switch storage scope | Pass `--scope project` (default) or `--scope global` on every channel subcommand. The bucket directory changes; nothing else does. |

Precedence for the worker guard is: CLI flag > environment variable > `.heap/config.yaml` > built-in default. Built-in defaults are `idle_timeout: 5m` and `max_live_workers: 6`.

## Relationship To Other Local Layers

- **Workflow layer**: workflows that use channel dispatch (such as `channel-driven-subagent-dispatch`) instruct the main agent to call `heap channel spawn --agent check` or `--agent implement` instead of a platform sub-agent. If `.heap/agents/check.md` or `implement.md` is missing, `heap workflow --template <id>` prints a non-blocking warning at install time. Restore them with `heap update` if they are deleted by accident.
- **Task layer**: channel workers do not own task state. The supervising main session passes the active task path through the worker inbox; the worker resolves task artifacts from disk.
- **Spec layer**: workers read `.heap/spec/` the same way the main session does. Channel runtime does not bypass spec context loading.
- **Platform integration layer**: channel runtime is platform-neutral. It does not depend on `.claude/`, `.codex/`, or any other platform directory. The adapters that normalize provider output (Claude `stream-json`, Codex `app-server`) live inside the Heap CLI binary, not in the project.
- **Platform sub-agent files vs. channel workers**: editing `.claude/agents/heap-implement.md` (and its peers in other platform `.X/agents/` directories) does NOT change channel-runtime worker behavior — channel workers load `.heap/agents/<name>.md`. The platform-specific agent files are for direct sub-agent dispatch from the main AI session, not for channel-spawned workers. See `platform-files/agents.md` for the per-platform agent surface, and the `heap-meta/SKILL.md` rule that codifies this split.

## Runtime Usage

For command syntax, forum/thread patterns, worker handles, progress inspection, and the `--kind done` / `--kind turn_finished` dispatcher wait pattern, load the bundled `heap-channel` skill (auto-installed under each platform's skills directory after `heap init` / `heap update`). This reference only covers the local file layout and customization knobs; it does not duplicate command syntax that may change between releases.
