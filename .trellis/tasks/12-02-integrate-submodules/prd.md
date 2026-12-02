# Integrate the existing submodules into heap

## Goal

Move both `marketplace` and `docs-site` into the heap Git repository as ordinary directories. A fresh clone of the resulting main-repository commit should contain their tracked content without fetching either independent repository or initializing submodules.

## Confirmed scope

- The user explicitly selected both existing submodules and authorized creating this task and continuing the migration.
- At task start, `marketplace` was initialized at local commit `06d61db353f76bcb37c1b55c0fade6884489b5bb`, which includes the locally committed lifecycle-hook documentation correction and has not been pushed by this session.
- `docs-site` was not checked out; the parent pins commit `587a1c8d5c3f77d0c97f47c7882f598c5f4002cb`. This exact snapshot has been fetched to a temporary source repository and verified before replacing its gitlink.
- Preserve every tracked file and executable bit from the two selected snapshots, including the marketplace change already committed locally. Move the docs snapshot's 13 historical `.trellis` files to `docs-site/.trellis-history/`: the old directory is an incomplete Trellis root and otherwise causes commands launched from docs-site to resolve the wrong project. Do not discard untracked or modified files.
- Update heap-specific CI, hooks, release tooling, instructions and specs that assume these particular paths are independent repositories. Preserve generic Trellis features supporting users' own submodules.
- Keep the existing project history and provenance. Importing each submodule's complete independent Git history is not required for this snapshot migration; record the original repository URLs and exact source commits so future archaeology remains possible.
- This is a local change. Do not push, publish or access credentials as part of the migration.

## Acceptance criteria

- [ ] Both directories are tracked as normal heap files rather than mode `160000` gitlinks, `.gitmodules` no longer registers either path, and no nested `.git` metadata becomes part of the committed tree.
- [x] Installing the docs-site package continues to use its own lockfile and dependencies after it is placed under the root pnpm workspace.
- [x] The root pre-commit hook does not run the nested docs package's auto-formatters implicitly; docs-site retains its own independently runnable lint check in CI.
- [x] Contents and executable/symlink metadata match both exact source snapshots, apart from deliberate, reviewed edits needed to make the merged repository's workflows function.
- [x] Running the main Trellis context and task commands from `docs-site` resolves the heap task; all 13 historic docs-site Trellis files remain available under the recorded history path.
- [ ] A fresh clone of the resulting commit has both directories without `git submodule update`, and CI, hooks, release checks and docs do not require publishing either old submodule first.
- [x] Automatic pre-release staging and commits do not sweep unrelated changes under the now-ordinary `docs-site`, `marketplace` or `.trellis` paths, including changes staged before the release command.
- [x] Beta/RC/promotion release checks reject target changelogs or navigation that are absent from, or differ from, the commit being tagged; the later version commit leaves unrelated staged work intact.
- [x] Marketplace template parity and relevant docs, build, lint, typecheck and test checks pass; limitations and any unavailable validations are recorded.
- [x] Task records describe source revisions, preservation checks, migration/rollback procedure and residual compatibility risks.

## Boundaries

Do not remove or weaken support for submodules in projects that use Trellis, rewrite unrelated historical changelogs, publish artifacts, or delete the existing local Git object stores as cleanup.
