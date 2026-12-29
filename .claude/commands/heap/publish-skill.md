# Publish Skill to Docs Site

Sync a bundled skill to the historical documentation site. Creates skill detail pages (EN/ZH), updates the marketplace index, and updates docs.json navigation.

> Historical snapshot: `docs-site/` is tracked in heap as a preserved snapshot, not a routine release or maintenance target. Only run this workflow when docs-site changes are explicitly requested. `docs-site/` is an ordinary tracked directory in the same Git repository, not a submodule or separate repo.

## Arguments

- `$ARGUMENTS` — Skill directory name under `packages/cli/src/templates/common/bundled-skills/` (e.g., `trellis-meta`). If omitted, list available skills and ask.

## Steps

### Step 1: Identify the Skill

```bash
# If no argument, list available skills
ls packages/cli/src/templates/common/bundled-skills/
```

Read the skill's `SKILL.md` to extract:
- **name** (from frontmatter)
- **description** (from frontmatter)
- What the skill does (from body)
- Prerequisites / tools needed
- What files are included

```bash
cat packages/cli/src/templates/common/bundled-skills/<skill-name>/SKILL.md
```

### Step 2: Check Existing Docs

Verify the skill doesn't already have docs pages:

```bash
ls docs-site/skills-market/<skill-name>.mdx 2>/dev/null
```

If pages already exist, ask user if they want to update them.

### Step 3: Create EN Detail Page

Create `docs-site/skills-market/<skill-name>.mdx`.

Follow the format of existing skill pages (see `docs-site/skills-market/trellis-meta.mdx` as a historical reference):

```markdown
---
title: '<skill-name>'
description: '<one-line description>'
---

<what the skill does - 1-2 paragraphs>

## Install

Bundled Heap skills are installed by `heap init` and refreshed by `heap update`:

```bash
heap init --claude
heap update
```

Use the platform flag for the target agent (for example `--codex`, `--opencode`, or `--copilot`). Do not point install instructions at the upstream Trellis marketplace.

## Verify Installation

...

## Usage

<example prompts>

## What's Included

<table of directories/files>
```

### Step 4: Create ZH Detail Page

Create `docs-site/zh/skills-market/<skill-name>.mdx` with Chinese translation of the EN page.

### Step 5: Update Index Pages

Add the skill to the Official Skills table in both:
- `docs-site/skills-market/index.mdx`
- `docs-site/zh/skills-market/index.mdx`

### Step 6: Update docs.json

Add the new page to both EN and ZH Skills navigation groups in `docs-site/docs.json`:

- EN: `"skills-market/<skill-name>"` in the Skills pages array
- ZH: `"zh/skills-market/<skill-name>"` in the ZH Skills pages array

### Step 7: Commit Docs in the Heap Repo

`docs-site/` is an ordinary tracked directory in the heap repository. From the repository root, review and commit only the changed docs-site paths; do not run Git from inside `docs-site/` and do not use a blanket `git add`.

```bash
git add -- docs-site/skills-market/<skill-name>.mdx \
  docs-site/zh/skills-market/<skill-name>.mdx \
  docs-site/skills-market/index.mdx \
  docs-site/zh/skills-market/index.mdx \
  docs-site/docs.json
git status --short -- docs-site
git commit -m "docs: add <skill-name> skill to marketplace" -- \
  docs-site/skills-market/<skill-name>.mdx \
  docs-site/zh/skills-market/<skill-name>.mdx \
  docs-site/skills-market/index.mdx \
  docs-site/zh/skills-market/index.mdx \
  docs-site/docs.json
```

Commit only when authorized. Push only when explicitly requested, using the current heap repository remote and branch; never push to an upstream Trellis repository.

### Step 8: Check Same-Repo Consistency

Skill source (`packages/cli/src/templates/common/bundled-skills/`) and docs-site pages live in the same heap repository. No submodule pointer or separate docs repository update is needed.

If the user asks whether the change is on `main`, check the current history without modifying the worktree:

```bash
git log main --oneline -- packages/cli/src/templates/common/bundled-skills/<skill-name>/ | head -1
git log main --oneline -- docs-site/skills-market/<skill-name>.mdx | head -1
```

Do not switch branches, stash, cherry-pick, or push from this command unless the user explicitly requests that integration.

### Step 9: Confirm

Report:
- Docs-site pages created (EN + ZH)
- Index pages updated
- docs.json updated
- Docs-site changes committed in heap (if authorized)
- Skill source/docs consistency checked; no upstream publication or separate docs-site push
