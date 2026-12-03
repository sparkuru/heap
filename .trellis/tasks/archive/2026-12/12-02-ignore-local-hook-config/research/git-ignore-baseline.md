# Git ignore baseline and rule precedence

The built CLI initialized `/tmp/heap-local-hook-before-3aYWwt` with Codex inside a fresh Git repository. A synthetic `.trellis/hooks.local.json` was not matched by `git check-ignore -v --no-index` and appeared in `git status --short` as untracked. The project's `prd.md` records the purpose; the temporary project may be removed.

In a separate temporary Git repository, `git check-ignore -v --no-index` returned the effective negated match as a successful result whose pattern begins `!`. A later, deeper `.trellis/.gitignore` ignore rule overrode a parent `.gitignore` negation. Therefore an update cannot blindly append an ignore line after an explicit effective negation. `--no-index` is needed for the ignore query, while `git ls-files --error-unmatch` independently detects already-tracked files, for which ignore rules do not remove tracking.

The template hash code excludes `.gitignore`, while `trellis update` currently collects it for ordinary whole-file conflict resolution. An additive migration must preserve custom content and avoid adding a mixed user-owned file to the uninstall receipt.
