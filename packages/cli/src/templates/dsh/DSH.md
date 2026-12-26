# heap on DeepSeek Harness (dsh)

dsh is a **class-2 pull-based** heap host: no session-start hook auto-injects
workflow context, so the agent loads the heap skills on demand through its
skill-loader tool.

| Capability | Status |
| --- | --- |
| Skills (`.agents/skills/heap-*/SKILL.md`) | Works — dsh discovers this shared root natively |
| Entry skills (`.dsh/skills/heap-*/SKILL.md`) | Works — dsh's own project skill root (highest rank) |
| Context hooks | None — pull-based: skills read `.heap/` files directly |
| Sub-agents | None shipped — implement/check/research run inline via the workflow skills |

## Quick start

```bash
heap init --dsh -u your-name
dsh web        # or: dsh --profile headless "start a heap task for ..."
```

In dsh:

1. Open a session in the project root and describe the work in natural
   language. For a new task the agent should load the `heap-start` skill,
   which reads the current task state from `.heap/` and routes to
   `heap-brainstorm` (unclear requirements), `heap-before-dev` (about to
   write code), `heap-check` (done coding), or `heap-update-spec`
   (learned something worth capturing).
2. Entry skills are `heap-start` / `heap-continue` / `heap-finish-work`
   in `.dsh/skills/`. You can also ask for them by name at any time.
3. Type `/heap:finish-work` is a slash-command convention from other hosts —
   dsh has no slash palette, so say "finish the heap task" instead, and the
   agent loads `heap-finish-work`.

## File map

- `.agents/skills/` — auto-triggered workflow skills (`heap-before-dev`,
  `heap-brainstorm`, `heap-check`, `heap-break-loop`,
  `heap-update-spec`) plus the bundled `heap-meta` /
  `heap-spec-bootstrap` / `heap-session-insight` skills. Byte-identical
  to Codex writes into the same shared root.
- `.dsh/skills/` — dsh-private entry skills (`heap-start` /
  `heap-continue` / `heap-finish-work`).
- `.heap/` — specs, tasks, workspace memory, and the shared scripts the
  skills invoke (`get_context.py`, `task.py`, ...).

## Notes

- Skill scripts pass `--platform dsh` to `get_context.py`; the value is used
  as a platform-scoped context key.
- The shipped `minimal` agent preset composes only `bash` +
  `str_replace_editor`; the default presets include `web_search` and the
  filesystem/terminal tools the skills assume.
- dsh has no project-level sub-agent definition surface, so heap ships no
  `heap-implement` / `heap-check` / `heap-research` agent prompts
  here — the workflow skills run those phases inline in the main session.
