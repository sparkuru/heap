# Ignore machine-local hook configuration

## Boundary and design

Add `hooks.local.json` to the generated `.trellis/.gitignore`. Existing projects need an idempotent update path that preserves customized ignore content instead of replacing the file wholesale; review [PR #648](https://github.com/mindfold-ai/Trellis/pull/648) and existing migration infrastructure.

An explicit user negation and an already-tracked file have different Git semantics from an untracked file. Preserve explicit choices and report any case that cannot be automatically protected. The current repository already ignores the path at its root, so validate generated projects separately. Do not make the file a new source of executable shell hooks.

## Validation

Use `git check-ignore -v` in fresh/upgraded temporary Git repositories with custom rules, repeated updates, explicit negation and already-tracked files. Assert unrelated ignore behavior survives.
