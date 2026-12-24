# Stage-aware project setup

Keep init deterministic and local. Detect an empty project, a planning project with a root PRD, or an existing codebase using files present before installation. Ignore Heap and generated platform artifacts. Capture only local source paths and known validation commands from manifests. Do not execute commands, copy secrets, infer approval, rewrite requirements or create implementation tasks. Record project direction in a small .heap/mainline.md when evidence exists. Preserve existing content across repeated runs.

The creator normally has no 00 task. A specific actionable ambiguity, such as multiple competing PRDs or conflicting package-manager signals, may produce one short 00 task with evidence and next steps. Missing code or tests is normal for new and planning projects. Never bind the task to a session, recreate a closed guide or require completion before other work. Preserve joiner handling for an existing installation.

## Private setup

Persist a local private-mode marker under .heap. Reapply it on init and update. Disable archive and journal auto-commit using their shared configuration boundary even if project defaults differ. Keep all new private work records under .heap. Exclude project-local outputs through Git's local exclude file only. Never change the user's project .gitignore, stage files or hide unrelated content such as all of .github. Skip unnecessary .gitattributes writes for private journals. Before changing a Git project, identify tracked and conflicting user files, including platform setup and AGENTS.md. If privacy cannot be guaranteed, list affected paths and stop before modifying the project or excludes. Protect local exclude metadata and preserve user rules. Git worktrees may share excludes, so reject unsafe layouts with guidance.

Normal mode retains the existing sharing and custom platform contracts. An explicit private request outside Git must disclose that future Git tracking cannot yet be controlled. Never imply that ignore rules erase existing history.
