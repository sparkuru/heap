# Task-specific workflow design

## User model

Reusable definitions live at `.trellis/workflows/<name>.md`. Users may create them directly or save an existing marketplace template there without replacing `.trellis/workflow.md`:

```sh
trellis workflow --template tdd --save-as test-driven
python3 ./.trellis/scripts/task.py create "Add feature" --description "..." --workflow test-driven
```

`--workflow` copies the selected definition into the new task directory as `workflow.md` and records versioned provenance in `task.json.meta.trellis_workflow`. The copy is the task's workflow; subsequent changes or deletion of the reusable source and ordinary `trellis update` do not change it. Deliberate edits to the task copy remain possible. Creation without the flag, legacy tasks, and sessions without a current task continue to use the project `.trellis/workflow.md` dynamically. This is an explicit snapshot choice, not a new global switch or a marketplace dependency at resume time.

`--save-as` resolves content with the existing TypeScript marketplace resolver and writes a named, user-managed local definition; it does not touch the active project workflow or its receipt. Existing definitions require explicit `--force`; conflicting `--list` / `--create-new` combinations fail. Names are single safe identifiers, never paths. This provides a discoverable way to reuse marketplace content while accepting hand-authored local definitions. Source workflows use the existing Phase Index, step-heading, platform-marker and breadcrumb syntax.

## Binding and errors

- Task provenance contains a format version, definition name, and content digest for diagnosis. The task-local filename is fixed rather than being a caller-controlled path. A task-local copy may be edited intentionally; the digest records the original selection and is not an integrity or signature claim.
- Validate the name and read a regular, non-symlink source before creating a task. Refuse missing, unreadable or empty definitions and incompatible metadata; do not create a partially bound task. Do not overwrite a pre-existing task-local workflow when forcing recreation.
- Absence of the binding marker means legacy/project default. A present but malformed marker, unreadable task record, or missing/unreadable bound copy is an error: never silently substitute another task's or the project workflow. CLI phase extraction exits nonzero with a useful diagnostic; best-effort hook injections emit an explicit generic diagnostic, not instructions from a different workflow.
- Existing task-path containment and session identity rules apply. Do not infer ownership from another session merely because it is the only runtime record. Where a shell process cannot inherit session identity, `get_context.py --mode phase --task <task>` supplies an explicit, validated task reference.
- A task rename or archive moves the copy along with the task. There is no automatic refresh/rebind or independent deletion command in this change; an existing task may deliberately edit its copy. Updating or deleting the reusable source affects only future selections.

## Runtime integration

One Python resolver in the generated scripts owns marker validation, exact task selection and project fallback. It serves `get_context.py --mode phase` and Python SessionStart/per-turn hooks using their own hook input and platform identity. Non-Python consumers follow the same on-disk contract using their existing task/session resolvers: OpenCode SessionStart and per-turn plugin, Pi breadcrumb, OMP breadcrumb and Snow overview. OpenCode/OMP compatibility fallback for unrelated legacy features must not assign another session's workflow. Update the Kiro static resource and generated start/continue guidance so the project default is not presented as the authoritative workflow for a bound task.

No persistent project configuration or remote resolution is needed after creation. Python dogfood scripts and generated templates must remain byte-identical; platform copies and template collectors must follow their existing project-specific sync rules.

## Verification and limitations

Use two distinct named workflows and two session identities in a heap-initialized `/tmp` project. Verify creation, switching and restart, Phase Index and step extraction, SessionStart and per-turn breadcrumbs, snapshot durability after definition changes/deletion and update, project-default behavior for legacy tasks, and visible errors for malformed/missing bindings. Exercise relevant platform payloads and their isolated test harnesses, including session identity absence/mismatch. Also validate source/name/symlink and overwrite failure behavior without destroying existing task data. Native platform hosts and live marketplaces remain unverified unless actually exercised.
