---
description: "Trellis Copilot prompt: before-dev.prompt"
---

Read the relevant development guidelines before starting your task.

Execute these steps:

1. **Read current task artifacts**:
   - `prd.md` for requirements and acceptance criteria
   - `design.md` if present for technical design
   - `implement.md` if present for execution order and validation plan

2. **Discover packages and their spec layers**:
   ```bash
   python3 ./.trellis/scripts/get_context.py --mode packages
   ```

3. **Identify which specs apply** to your task based on:
   - Which package you're modifying (e.g., `cli/`, `docs-site/`)
   - What type of work (backend, frontend, unit-test, docs, etc.)
   - Any spec/research paths referenced by the task artifacts

4. **Read each relevant spec index if present** at `.trellis/spec/<package>/<layer>/index.md`. Follow its **"Pre-Development Checklist"**.

5. **Read the specific guideline files** listed in any available Pre-Development Checklist that are relevant to your task. The index points to the actual coding standards and patterns.

6. **Read shared guides if present**: read `.trellis/spec/guides/index.md` only if it exists. Missing or empty specs are valid; do not recreate them automatically.

7. Understand the coding standards and patterns you need to follow, then proceed with your development plan.

This step is **mandatory** before writing any code.
