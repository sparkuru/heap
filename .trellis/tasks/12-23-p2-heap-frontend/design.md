# Optional frontend guidance

Expose explicit tool selection through heap init --frontend-tools <names>. Accept comma-separated names. List supported choices in help. Explain design reference (awesome-design-md), critique (impeccable), UX guidance (uiux-pro-max), review (gstack) and browser validation (browseros-neo, playwright). A project can combine tools. Identify overlaps only where selected, let existing project conventions win, and advise a single browser session.

Use local project evidence, such as a skill file or a declared dependency. A declaration alone cannot prove a live browser connection. Tell the agent how to check its available browser at run time and reuse it before starting another. Do not read credentials, run dependencies or scripts, contact a service, install anything, or assert runtime availability from weak evidence.

Generate only selected guidance under .heap/ with concrete steps, evidence and missing capabilities. Keep user edits, report conflicts, and make identical reruns idempotent. Never change project or host tool configuration. Support existing projects and private init. Validate selection before any writes. Omission skips the feature on all projects.
