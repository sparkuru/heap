# Local content extensions

## Scope and ownership

Use the installed CLI for catalog operations. A bundle is a versioned collection
of content. Registration reads an explicit local directory and publishes a
personal snapshot under `~/.heap/extensions/bundles`. Keep the existing
[personal Pack catalog](commands-pack.md) and its `user:` namespace independent.
Never write project files, install tools, run a worker or edit host settings
as part of registration or discovery.

## Commands

- `heap extension register ./heap-rust` validates the entire bundle before publication.
- `heap extension list` lists available entries outside or inside a project.
- `heap extension register ./heap-rust --replace` explicitly changes the registered version.
- `heap extension unregister heap-rust` removes only the owned personal registration.

## Format and lookup

The root manifest.yaml declares schema 1, id, version, description and entries.
An entry declares kind, id and a contained relative path. Resolve a typed
reference such as `ext:heap-rust/review` within the requested kind. Reject
ambiguous identities, unsupported kinds and invalid paths. Qualified references
must never silently fall back to bundled, remote, project or personal Pack data.

Read metadata for discovery and verify selected material before use. Keep
catalog enumeration out of ordinary startup. Do not copy unrelated files,
follow links or store personal absolute paths in applied content. Store project
copies in the selected knowledge root. Preserve native project rules, existing
edits and the Private business checkout.

## Errors and regression checks

| Scenario | Required behavior |
| --- | --- |
| Source removed after registration | Registered entries remain usable offline |
| Same version, different content | Refuse replacement even with explicit replacement consent |
| New version, broken input or interrupted publication | Preserve the last complete registration |
| Unknown or edited managed files | Protect them from removal or replacement |
| Selection changes during preview | Stop before publishing changed content |
| Personal registration replaced or removed | Applied project copies and existing task snapshots remain unchanged |

Use isolated homes, temporary Git projects and the installed distribution.
Check no-registration defaults, id collisions, stale sources, re-entry,
team clones and Private file and index isolation.

## Spec and Channel roles

A spec entry points to a schema 1 YAML descriptor. List the Markdown
files relative to that descriptor in `files`, for example
`[backend/index.md, backend/api.md]`. The initial directory is the layer.
Reject traversal, aliases, links, duplicate paths and case collisions.
Keep unrelated siblings out of the snapshot.

Use `heap init --template ext:heap-rust/backend` or select guidelines during
setup. For unattended multi-package Private initialization pass
`--monorepo`. On an existing project use
`heap extension apply spec ext:heap-rust/backend --package api`.
Resolve configured packages before writing. A single-project Private root
can omit config.yaml. Treat identical files as unchanged and report differing
files before adding any. Recheck with `heap context --mode packages`.

An agent entry points to a Channel role with matching name and a nonempty
Markdown body. Require safe, unambiguous metadata. Keep the validated provider
and model consistent with Channel's flat frontmatter reader. Reject unsupported
providers and option-like model values. Apply with
`heap extension apply agent ext:heap-rust/reviewer`. Only explicit
`--agent reviewer` selects the resulting role. Preserve caller overrides.

For both entry types, validate the project identity and destination before
publication. Roll back only unchanged files created by this operation.
Check an existing Shared clone and a Private copy after unregistering the
source. Confirm that unrelated packages, host settings and the business
checkout are unchanged.

## Read-only context rules

A `context` entry points to a UTF-8 JSON object such as
`{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}`. Match the lowercase
name to the entry id. Reject additional fields, duplicate keys, built-in
names and native instruction sources. Use repository-relative paths with
explicit Markdown filenames or a final `*.md` in a fixed directory.
No recursive patterns, hidden paths or links are allowed.

`heap extension apply context ext:heap-rust/adr` saves the descriptor
at `context-types/adr.json` under the knowledge root. A Private copy tracks
this exact file in external history. Do not add optional context rules to the
initial history commit. Keep the descriptor under 16 KiB or equal, at most
16 paths per type, 256 ASCII characters per path and 32 path rules per project.
Limit a glob to 512 directory entries and 32 matches. Limit each document to
1 MiB. Report invalid rules without deleting files.

Use the installed CLI or a project launcher with the updated runtime.
Only explicit list, show and doctor queries discover custom types.
Use `heap context show adr --source docs/adr/001.md` when multiple documents
match. Changes to the source are live. Keep the built-in write, memory,
hook and startup paths independent of this discovery mechanism.

## Nested Packs

A `pack` entry names a contained pack.yaml. The entry and Pack ids must
match. Resolve the workflow and file list relative to the nested manifest.
Validate the audited capability list at registration. A broken declaration
rejects the entire replacement and leaves the old snapshot available.

Use `heap pack add ext:heap-rust/rust-guide` or the Pack selector during
initialization. Keep the [Pack consent rules](commands-pack.md#resolution-and-consent)
and verify the selected snapshot before publishing. Do not write a second
personal Pack registration. The project receives only the selected Pack.
Test replacement while a preview is open and reuse after unregistering.

See the [author guide](../../../../docs/creating-an-extension.md) and
[combined example](../../../../examples/extensions/heap-rust/).

## Project suggestions

A `detector` entry points to a JSON descriptor. For example,
`{"schema":1,"all":[{"file":"pubspec.yaml","key":["dependencies","flutter","sdk"],"equals":"flutter"}],"spec":"backend"}`
suggests the same bundle's backend spec when the parsed value matches.
A condition with only a file requires a regular project file. Each condition
must pass. Reject missing references, executable expressions and paths
outside the allowed project scope.

Evaluate rules only for the initial interactive Spec choice. Keep the
default focus and explicit selections. Display the qualified source and
relative evidence without printing values. Group matches for one target
and check the selected snapshot before publishing. Keep reads bounded
and local to this operation. Invalid or missing evidence must leave the
ordinary menu usable.

Compare Shared and Private with an actual SDK dependency, a comment,
an external link and invalid data. Check that startup and explicit or
unattended choices skip detector evaluation.

## Workspace sources

Register a `workspace` entry with a schema 1 document such as
`{"schema":1,"file":"pom.xml","format":"xml","path":["project","modules","module"]}`.
Resolve exact child elements in the root manifest. Use bounded input and
an isolated standard-library parser. Refuse DTDs, entity declarations,
property expansion and linked or out-of-tree modules. Never run the build
tool or recursively import child manifests.

For explicit selection use `heap init --workspace ext:tools/modules`.
Reject `--no-monorepo` in combination and never fall back on failure.
Keep built-in and personal candidates separate and let the user skip.
Verify the selected source and package paths before writing. Store ordinary
package configuration so that context queries work after unregistration.

Test an XML default namespace and two modules, per-package Spec selection,
a conflicting built-in layout, Private isolation, malformed documents and
a module replaced during the preview.

## Offline resource indexes

A `registry` entry points to a schema 1 JSON object with a resources array.
Each item declares kind (workflow or spec), alias, entry and name.
Validate the target within the same bundle and kind before registration.
Reject duplicate aliases, recursive references and unsupported fields.
A malformed replacement must preserve the last valid snapshot.

Use `heap extension list --registry ext:tools/offline` to inspect the index.
Select individual aliases with `heap init --registry ext:tools/offline --template backend`
and `heap init --workflow-source ext:tools/offline --workflow review`.
A qualified index selects only its own resources. Never pass it to a remote
loader, save it as Git configuration or mix it with a direct entry reference.
Recheck the original snapshot before publishing an interactive choice.
Do not silently replace a missing alias with a built-in of the same name.

Test from a packaged installation with the source directory moved aside.
Compare Shared and Private, and check existing project workflows, invalid
aliases, replacement while a selector is open, unregister and fresh clones.
The [combined adapter example](../../../../examples/extensions/heap-tools/)
also exercises [project instruction platforms](commands-platforms.md).
