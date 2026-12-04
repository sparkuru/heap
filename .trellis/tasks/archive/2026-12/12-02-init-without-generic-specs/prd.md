# Initialize without generic specs

## Goal and background

P2: allow projects whose conventions do not fit the bundled frontend/backend guidance to initialize Trellis without generic spec files. [Issue #658](https://github.com/mindfold-ai/Trellis/issues/658) and [PR #659](https://github.com/mindfold-ai/Trellis/pull/659) provide the upstream motivation and proposed interface; heap-specific evidence is in [research/upstream.md](research/upstream.md).

## Requirements

- Offer explicit `--empty-spec` and interactive empty-spec choices for single repositories and monorepos, including a configured registry. Plain `--yes` and the existing “from scratch” choice retain their current defaults.
- Empty mode skips generic spec files and registry downloads, leaves an existing spec tree untouched even on forced reinitialization, and does not require an otherwise absent `.trellis/spec` directory. Reject `--empty-spec` combined with an explicit remote template or its `--append` / `--overwrite` strategies before project writes; allow `--registry` but do not query or persist it for this initialization.
- Preserve the rest of the Trellis runtime and package configuration. First-run task guidance must be domain-neutral and make later project-specific spec bootstrap optional. Generated start/before-dev guidance must accept missing spec indexes.
- Do not automatically add skipped generic specs on a later update. Existing independently managed registry configuration and user-authored spec files remain governed by their existing update rules.

## Acceptance criteria

- [x] Fresh and existing single-repo and monorepo projects preserve runtime files and existing specs while empty mode adds no generic files or remote receipt entries.
- [x] Interactive selection works with normal, configured, unavailable and direct registries; explicit empty mode performs no registry lookup. Existing defaults, remote selection and skip/append/overwrite behavior remain covered.
- [x] Contradictory explicit options fail before modifying the project. Bootstrap task metadata and guidance do not invent backend/frontend spec paths.
- [x] Session context, generated AI entry guidance, optional later bootstrap, re-init and update handle missing specs without automatically rebuilding generic files.
- [x] A task-specific PRD and heap-built CLI exercise empty initialization in `/tmp`, followed by focused and full regression tests. Record native-platform and live-registry limits.

## Out of scope

This task does not remove existing specs, disable a registry already stored by a previous initialization, choose a project's future spec taxonomy, or change the default initialization behavior.
