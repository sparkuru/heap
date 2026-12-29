# Creating a Heap Extension

A content extension is one versioned `manifest.yaml` plus the files it declares. One bundle can provide a workflow, spec, Channel role, read-only context rule, Pack, and project adapters. Registration stores a personal snapshot in Heap home. Each project selects entries explicitly.

The complete example is in [`examples/extensions/heap-rust/`](../examples/extensions/heap-rust/).
The combined platform, detector, workspace, and offline registry example is in [`examples/extensions/heap-tools/`](../examples/extensions/heap-tools/).

## Quick start

From the Heap source root, register the example and create a new empty project with the commands below.

```bash
heap extension register ./examples/extensions/heap-rust
heap extension list
project="$(mktemp -d)"
cd "$project"
git init -q
heap init --core-only -y -u reviewer --empty-spec --workflow ext:heap-rust/review
```

If you copied the examples directory elsewhere, pass that explicit path to `heap extension register` and continue from the project directory.

Registration validates every entry before publishing the personal snapshot. The source directory can be removed after registration. Registration does not apply entries, install dependencies, start agents, or edit host settings.

Optionally apply the other entries to the same project and query the results with the commands below.

```bash
heap extension apply spec ext:heap-rust/backend
heap extension apply agent ext:heap-rust/reviewer
heap extension apply context ext:heap-rust/adr
mkdir -p docs/adr
printf '# 0001 Use typed errors\n' > docs/adr/0001-typed-errors.md
heap context list adr
heap context show adr --source docs/adr/0001-typed-errors.md
heap pack add ext:heap-rust/rust-guide -y
heap pack status
heap context --mode phase
heap context --mode phase --step 2.1
```

`heap extension apply` supports `spec`, `agent`, and `context`. Select a workflow during init or with `heap workflow --template ext:heap-rust/review`. Apply a Pack with `heap pack add ext:heap-rust/rust-guide`. Each command changes only its own entry and leaves other project content alone.

Applying the agent writes only the role definition. To use it, run `heap channel create review` followed by `heap channel spawn review --agent reviewer`. This starts an idle supervisor. The provider receives no task until you send one.

Applying context writes only the descriptor. It does not copy ADR bodies, and normal startup or Q&A does not scan the pattern. Queries discover matching documents only when requested.

## New-project init options

For other new-project selections, use the same empty project setup and replace the init command with one of these commands.

```bash
heap init --core-only -y -u reviewer --template ext:heap-rust/backend
heap init --core-only -y -u reviewer --empty-spec --pack ext:heap-rust/rust-guide
heap init --private -y -u reviewer --empty-spec --workflow ext:heap-rust/review
```

The `--private` layout writes applied entries to the external knowledge root and leaves the business checkout unchanged. Use `heap probe` to inspect the active roots. The same apply commands work in Private projects.

## Manifest and entries

The root `manifest.yaml` declares `schema: 1`, `id`, `version`, `description`, and `entries`. Unknown fields are rejected. Every entry has `kind`, `id`, and a relative `path`. Paths must stay inside the bundle and must not use links or traversal. Entry ids are unique per kind.

| Kind | Path and rules |
| --- | --- |
| workflow | Path to a non-empty Markdown file. The example workflow includes `## Phase Index`, `## Phase 1: Plan`, and loadable `#### 1.1`, `#### 2.1`, `#### 3.1`, and `#### 4.1` sections. |
| spec | Path to a YAML descriptor with `schema: 1` and a non-empty `files` list. The example descriptor lists `backend/index.md` and `backend/api.md` relative to the descriptor. |
| agent | Path to a Markdown role with YAML frontmatter. `name` must equal the entry id. `provider` may be `codex` or `claude`, and `model` is optional. The example uses `provider: codex` with no model. |
| context | Path to a JSON descriptor with `schema: 1`, lowercase `name` equal to the entry id, and repository-relative `paths`. The example uses `{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}`. |
| pack | Path to a contained `pack.yaml` whose `id` equals the entry id. The nested Pack keeps its own valid `version`, while switching the registered extension follows the bundle `version`. Pack workflow and `files` resolve relative to the nested `pack.yaml`. Unknown capabilities are rejected. The example is docs-only with `capabilities: []`. |
| platform | Path to a schema-1 JSON descriptor with a display name, dedicated top-level `configDir`, and Markdown `instructions` filename. The `demo` example writes its managed guidance block to `.demo/RULES.md` in a Shared project. |
| detector | Path to a schema-1 JSON descriptor naming a same-bundle spec id and bounded `all` conditions. The `flutter` example checks `pubspec.yaml` at `dependencies.flutter.sdk` for `flutter` and suggests the `server` spec. |
| workspace | Path to a schema-1 JSON descriptor naming a project file, `xml` format, and exact XML element path. The `modules` example reads direct module paths from the root `pom.xml` without running Maven. |
| registry | Path to a schema-1 JSON resource list. Each item has `kind`, case-sensitive `alias`, same-bundle `entry`, and display `name`. The `offline` example maps workflow alias `review` to `review-flow` and spec alias `backend` to `server`. |

## Adapter entry usage and limits

Register the combined example and inspect its explicitly selected offline index with these commands.

```bash
heap extension register ./examples/extensions/heap-tools
heap extension list --registry ext:tools/offline
```

### Start a new project

Run the following command in a new project with existing `api/` and `web/` directories and a root `pom.xml` containing `<project><modules><module>api</module><module>web</module></modules></project>`. It applies the server spec to both packages and selects the review workflow.

```bash
heap init --workspace ext:tools/modules \
  --registry ext:tools/offline --template backend \
  --workflow-source ext:tools/offline --workflow review
heap context --mode packages
```

Add `--private` to store project knowledge outside the checkout. To configure only one package, omit the registry and template flags and choose a source for each package in the Spec menu.

To try the detector separately, run `heap init` in a fresh project with the following `pubspec.yaml`. The first interactive Spec menu suggests `ext:tools/server`. You can ignore the suggestion or skip guidelines entirely.

```yaml
dependencies:
  flutter:
    sdk: flutter
```

### Connect an existing project

In a Shared project, add the demo host's guidance to `.demo/RULES.md`. This entry provides project instructions only. It cannot install a host, a worker or a hook. Private projects omit this option because it writes to the business checkout.

```bash
heap platforms --available
heap extension apply platform ext:tools/demo
heap platforms --json
```

To save the review workflow for later tasks in either mode, use `heap workflow --marketplace ext:tools/offline --template review --save-as review`.

### Selection and compatibility

An explicit offline source restricts selection to its own resource kind. Omit the corresponding alias to open the scoped interactive menu. In unattended runs, supply the alias. Matching is case-sensitive. Missing aliases, duplicate aliases, cross-kind targets, recursive indexes, missing files and changed snapshots fail without selecting a similarly named built-in or Git resource. Use a direct `ext:<bundle>/<entry>` reference on its own.

Detector conditions use bounded local file and key checks. Workspace discovery follows an exact XML element path in one manifest. Heap skips property expansion, refuses linked modules and never invokes the build tool. Use a CLI that recognizes every declared kind when registering a bundle.

## Upgrade, conflicts, and unregister

Content changes require a new bundle `version`. From the Heap source root, validate and switch the personal snapshot after updating the example.

```bash
heap extension register ./examples/extensions/heap-rust --replace
```

Changing content with the same version is refused even with `--replace`. A broken replacement leaves the previous snapshot registered. Project copies do not update automatically, and `heap update` does not refresh applied extension copies. Reapply the entry explicitly after registering the new version.

`heap extension apply` preserves differing project files. Resolve conflicts manually before reapplying. Identical files are reported as unchanged. Existing symlinks, hard links, and case collisions are refused. For workflows, review local edits and use the explicit `--create-new` or `--force` option when appropriate.

Remove the personal snapshot with the command below.

```bash
heap extension unregister heap-rust
heap extension unregister tools
```

Unregistering removes only the personal snapshot. Source files, applied project copies, saved definitions, task workflow snapshots and managed platform guidance remain in place. Reapplying an existing project platform requires its original snapshot and an unchanged managed section. Back up project data before uninstalling Heap. Project uninstall removes verified platform guidance and preserves surrounding user text.

## Project copies and compatibility

Personal registration lives in Heap home. Applied copies live in the project knowledge root, under `.heap/` for Shared and under the external root for Private. A clean Shared checkout can use committed copies without the author's personal registration. A Private project keeps business files, the Git index, and ignored paths unchanged.

Older CLIs can still read applied Markdown. They cannot register or resolve extension kinds they do not know and report an unsupported entry or unknown reference instead of falling back to another source. Use an updated CLI for extension commands. Older project scripts may ignore `context-types/` descriptors and explicit context queries.

In a monorepo, configure `packages:` and optional `default_package:` in `.heap/config.yaml`. Apply a spec to one package with `heap extension apply spec ext:heap-rust/backend --package api`. In a single-repository project omit `--package`. Unattended monorepo init with `--monorepo --template ext:heap-rust/backend` applies the spec to each discovered package.

## Explicit authorization

Registration, listing, and apply never install dependencies, start agents, edit host configuration, or modify unrelated files.

Pack `capabilities` are declarations. Installing dependencies requires explicit authorization. An interactive Pack flow can authorize a dependency install when prompted. The `-y` flag skips prompts and is not install consent. Use `--install-deps` to authorize dependency installation non-interactively. The example Pack declares `capabilities: []` and needs no install.

Selecting `--agent reviewer` is an explicit runtime choice. Applying context writes only a descriptor, and reading matching documents requires an explicit query.

## Related

- [Creating a Heap Pack](creating-a-pack.md)
- [Rust extension example](../examples/extensions/heap-rust/manifest.yaml)
