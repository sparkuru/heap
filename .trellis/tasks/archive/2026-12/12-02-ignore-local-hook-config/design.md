# Ignore machine-local hook configuration

## Boundary and design

Add the anchored `/hooks.local.json` rule to the generated `.trellis/.gitignore`, so unrelated nested files with the same basename remain trackable. Before creating that file during init, respect a Git-effective negation or already-tracked local config and warn rather than overriding the choice.

Existing `.trellis/.gitignore` files are mixed user-owned content and deliberately excluded from the template hash receipt. Remove this path from generic whole-file update handling and use a dedicated idempotent append plan instead. Preserve the file's existing bytes and line endings; do not add it to the uninstall ownership receipt. Honor `update.skip` and dry-run. Before appending, ask Git about tracking and the effective ignore rule, including parent and global rules. If the effective match is a negation or the file is tracked, leave the ignore file unchanged and warn. If Git cannot establish repository state, avoid changing an existing project's rules and report the limitation. A positive existing rule can be strengthened with the canonical anchored rule.

Use the metadata-preserving atomic writer, with preflight and a captured identity for existing files, instead of truncating the ignore file. A symlink, hard link, unsupported replacement filesystem or changed identity must fail without modifying it. Re-check the Git choice before publishing; no cross-file transaction can eliminate every concurrent change to a parent ignore file. Do not make the file a new source of executable shell hooks.

## Validation

Use `git check-ignore -v` in fresh/upgraded temporary Git repositories with custom rules, repeated updates, explicit negation and already-tracked files. Assert unrelated ignore behavior survives.
