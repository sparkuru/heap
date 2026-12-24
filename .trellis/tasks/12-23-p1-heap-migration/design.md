# Explicit, reversible project migration

Run only on an explicit heap migrate command in a project root. Accept the two confirmed 0.6.17 layouts with a valid v2 receipt. Refuse ambiguous roots, unsafe paths, unsupported versions and unresolved prior operations before writes. Leave global state and the source checkout alone.

Build a plan from the intersection of the receipt and recognized Heap templates. Receipt keys alone do not authorize arbitrary file access. Refresh unmodified managed scripts and supported platform assets, preserve user changes, report conflicts and protect unmanaged files. Keep historical text intact. Translate operational paths in task context records and session bindings where necessary. Preserve the existing configuration keys. Do not invoke project lifecycle hooks or Git staging.

Keep recoverable state outside the project, private to the user and keyed by canonical project root. Record the original project tree and affected external project files before mutation. Preserve modes and avoid following links. Fail closed on unverified files or conflicts. Persist a restoration plan before mutation, prevent overlapping migrations, recover after interruption, and refuse to overwrite post-migration edits. Make repeat invocation harmless. Document manual conflict handling and rollback.
