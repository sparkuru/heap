# Source snapshots and investigation

| Directory | Original source | Exact source commit | Initial worktree state |
| --- | --- | --- | --- |
| `marketplace` | `https://github.com/mindfold-ai/marketplace.git` | `06d61db353f76bcb37c1b55c0fade6884489b5bb` | Initialized and clean; 160 tracked files. The local commit contains this session's prior hook documentation correction and has not been pushed by this session. |
| `docs-site` | `https://github.com/mindfold-ai/docs.git` | `587a1c8d5c3f77d0c97f47c7882f598c5f4002cb` | Previously uninitialized and empty. The exact commit was fetched read-only to `/tmp/heap-docs-source-wWHtFNxf` and verified; 645 tracked files. |

Both source trees were inspected with `git ls-tree -r`: neither contains tracked symlinks or nested gitlinks. The docs snapshot is approximately 19 MiB excluding its temporary `.git`. Preserve its `LICENSE` and all tracked source files, including the nested `.trellis` records.

The docs snapshot includes its own MIT `LICENSE`, which is preserved. The selected marketplace tree contains no file named `LICENSE`, `COPYING`, or `NOTICE`; heap's root `LICENSE` is AGPL. This inventory does not determine the marketplace content's license or grant any additional rights; retain the original source URL and commit and verify provenance before redistribution.

Independent review showed the 13 nested docs `.trellis` files form an incomplete historic workspace. With the original path in place, `task.py current --source` from `docs-site` returned no task and the phase loader failed on a missing `docs-site/.trellis/workflow.md`. The 13 records are preserved byte-for-byte under `docs-site/.trellis-history/` to prevent that false root; after the move both commands resolve the heap context.

The existing default marketplace registry in `packages/cli/src/utils/template-fetcher.ts` still fetches `mindfold-ai/marketplace` at runtime; converting repository ownership does not imply an offline registry or a change to user-facing registry defaults.

In `/tmp/heap-release-scope-KgnbCb`, a fresh Git repository with changes under `packages/cli`, `docs-site`, `marketplace` and `.trellis` reproduced the release-scope problem: executing the current `git add -A -- ':!docs-site' ':!marketplace' ':!.trellis'` from `packages/cli` staged all four changes. Repeating with `:(top,exclude)` for each excluded directory staged only `packages/cli/file`. The migration must preserve the intended exclusions after these directories become ordinary tracked files.
