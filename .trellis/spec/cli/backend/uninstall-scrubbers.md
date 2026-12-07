# Structured-file scrubbers for ablation

`packages/cli/src/utils/uninstall-scrubbers.ts` contains pure functions used
by `buildManagedRemovalPlan` in `utils/managed-removal.ts` to plan reversible
`trellis ablate` operations. The historical filename does not imply that
`trellis uninstall` calls these functions: uninstall removes the framework
directory and its `AGENTS.md` managed blocks through its own byte-preserving
path. See [commands-uninstall.md](./commands-uninstall.md).

## Ownership and planning

Before ablation, `pruneOrphanManifestKeys` removes unsupported or unowned
receipt entries. Retired-platform receipt entries cannot authorize deletions,
and ambiguous shared skills are kept only when a currently configured
platform's template collector owns them. The remaining manifest is the input
to `buildManagedRemovalPlan`; a path outside it is not scrubbed. Ablation uses
strict path validation, rejects unsafe parent traversal, and handles leaf
symlinks as opaque entries rather than reading through them. A structured
regular file that is unchanged and nonempty after scrubbing causes strict
planning to fail before mutation.

`buildStructuredFileSpecs` maps these owned paths to scrubbers:

| Paths | Scrubber |
| --- | --- |
| `.claude/settings.json`, `.codex/hooks.json` | `scrubHooksJson` with nested hooks |
| `.github/copilot/hooks.json` | `scrubHooksJson` with flat hooks |
| `.opencode/package.json` | `scrubOpencodePackageJson` |
| `.codex/config.toml` | `scrubCodexConfigToml` |
| `.github/copilot-instructions.md`, `AGENTS.md` | `scrubManagedMarkdownBlock` with the relevant markers |

Other manifest-owned files are planned as whole-file deletions. Ablation
snapshots affected objects and applies or restores the resulting plan through
its transaction; see [commands-ablate.md](./commands-ablate.md).

## Scrubber contract

Each scrubber takes text and returns `{ content, fullyEmpty }`. The caller
chooses whether to replace the file with `content` or delete it when
`fullyEmpty` is true. The functions do not read, write, or log. They are not
individually hash-gated: the caller establishes the ownership boundary.

- `scrubHooksJson(content, deletedPaths, mode)` removes hook entries only when
  the trailing command token equals a deleted path or ends in `/<deletedPath>`.
  It accepts `command`, `bash`, or `powershell`, removes empty containers, and
  removes the Claude status line only when its exact script is in the delete
  set. It preserves unrelated fields.
- `scrubOpencodePackageJson(content)` removes the Trellis plugin dependency and
  deletes an empty `dependencies` object.
- `scrubCodexConfigToml(content)` uses line-based matching for the fallback
  filename assignment, current and legacy template comments, and the exact
  `[agents].max_depth = 1` setting. Other user assignments remain.
- `scrubManagedMarkdownBlock(content, start, end)` removes the first complete
  marked block and normalizes excess surrounding newlines and the final
  newline. An absent or incomplete block is returned unchanged with
  `fullyEmpty: false`. Unlike uninstall's `AGENTS.md` path, this function is
  not byte-preserving outside the block.

JSON scrubbers return malformed or unexpected root shapes unchanged with
`fullyEmpty: false`. Valid JSON is reserialized with two-space indentation and
a trailing newline, including when no semantic change was needed. Keep that
behavior in mind when reviewing mixed user-owned configuration.

## Required tests

Pure-function coverage should include malformed and unexpected JSON, empty
and mixed content, idempotence, both hook shapes, user hooks which mention a
path but do not execute it, exact Claude status line matching, Codex user keys,
and missing or incomplete Markdown markers. Verify ablation with a real
receipt covers each structured file, a poisoned and a retired-platform entry,
a symlink, and a successful restore of exact original bytes. Verify uninstall
separately; its contract does not use these scrubbers or the receipt.
