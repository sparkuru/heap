# Project TODO inbox

## Goal

Let people quickly capture and review project-wide ideas while working, including during an unrelated active task, without interrupting the current workflow or creating another task.

## Confirmed requirements

- Provide a `trellis todo` entry point for adding and viewing ideas in one project-level inbox. It must work whether or not the caller has an active Trellis task.
- Include a `done` operation in the first version to mark an entry handled while retaining it. Handled means the inbox entry has been addressed, which may include implementation, transfer to another task, or a decision not to proceed; it does not itself assert that a feature was implemented.
- Store inbox contents as project data intended to be shared through Git. Writing an idea does not itself stage, commit, or push the file; normal branch and worktree synchronization rules apply.
- An agent records an idea only when the user explicitly asks it to do so. The agent may mention a possible idea in conversation, but must not add it on its own.
- When the user refers to an idea in conversation, the agent condenses the relevant context into an independently understandable entry while preserving the user's meaning. It must not present an unresolved proposal as an established decision.
- After a successful write, the agent shows the user the actual saved content. If the intended idea cannot be identified without a consequential guess, the agent asks for clarification.
- Adding an idea must not create or activate a Trellis task, alter the current task, or execute the idea.
- Keep the inbox usable by both people and agents, including in projects initialized before this feature exists.

## Acceptance criteria

- [ ] In an initialized project with no active task, a person can add an idea with `trellis todo add "..."` and see it with `trellis todo`; the same commands work while a task is active and do not alter that task.
- [ ] A person can mark a specific entry handled with `trellis todo done <id>`. The entry remains available in the full list, while the default view shows pending entries; an unknown or ambiguous identifier does not change an entry.
- [ ] Added ideas persist across CLI invocations as project-owned, Git-shareable data; the command performs no automatic Git staging, commit, or push.
- [ ] Given an explicit request to record a discussion, an agent saves a concise, self-contained entry and reports the saved text. Merely discussing a possible idea does not cause a write.
- [ ] Empty or failed writes report an error rather than success and do not silently damage existing entries.
- [ ] Concurrent CLI writes in the same worktree do not silently lose entries or state changes. Conflicts with external editors are detected where possible and never knowingly overwritten.
- [ ] An update does not overwrite or migrate away inbox data as managed template content. Uninstall identifies the inbox as user data and includes uncommitted inbox changes in its existing warning and noninteractive guard; uninstall's existing whole-directory deletion behavior remains explicit.
- [ ] The solution preserves existing task/session isolation and does not require current-task resolution for ordinary inbox operations.

## Out of scope

- Automatically mining conversations for ideas or executing inbox entries.
- Creating, starting, or promoting a Trellis task as a side effect of recording an idea.
- A task-management suite with assignment, priorities, due dates, or a separate service or database.
- Automatic injection of the complete inbox into every agent session, or real-time synchronization across branches or worktrees.
- Implementing the `.trellis/` to `.heap/` migration as part of this feature.

## Planning status

The user requested a planning task and a commit of its artifacts and confirmed inclusion of `done`; implementation has not been authorized. The Markdown storage layout, stable identifier format, and remaining command details in `design.md` are proposed technical choices, not additional user-confirmed requirements.
