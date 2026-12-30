# `heap workflow` Command

## Local extension workflows

Follow the [bundle contract](content-extensions.md). A workflow entry points
to a nonempty Markdown file. Use `heap init --workflow ext:heap-rust/review`
or `heap workflow --template ext:heap-rust/review`. Reject an explicit remote
source with a qualified extension reference. Preserve the native default,
offline built-in listing and existing conflict checks. A saved definition
must be usable by `heap task create --workflow` without consulting the personal
catalog. Private destinations belong in external knowledge.

`heap workflow` lists and switches the project's active `.heap/workflow.md`
template. It is the only command that deliberately replaces an existing
workflow variant in-place after init.

## Scenario: workflow marketplace templates and switcher

### 1. Scope / Trigger

Trigger: adding a user-facing command and init flags that change a runtime-parsed
template, marketplace lookup behavior, and `.heap/.template-hashes.json`
ownership.

This spec applies when editing:

- `packages/cli/src/commands/workflow.ts`
- `packages/cli/src/utils/workflow-resolver.ts`
- `packages/cli/src/commands/init.ts` workflow-selection code
- `packages/cli/src/configurators/workflow.ts`
- `marketplace/workflows/**`
- workflow-related tests

### 2. Signatures

CLI signatures:

Heap supports `heap workflow --list --offline` for bundled templates only.
This path must skip registry access entirely. Reject `--offline` without
`--list`. With no source, both list modes and selection resolve native, tdd
and channel-driven-subagent-dispatch from the installed CLI without a
network request. Unknown IDs require an explicit source. With an explicit
source, preserve native and list and resolve the supplied non-native entries,
including a custom tdd. Do not fall back to an implicit remote registry.
The same explicit-source requirement governs remote Spec templates in
Shared, Private and monorepo init. User-selected saved sources remain valid.

```text
heap workflow
heap workflow --list
heap workflow --template <id>
heap workflow --marketplace <source> --template <id>
heap workflow --template <id> --force
heap workflow --template <id> --create-new
heap workflow --template <id> --save-as <name> [--force]

heap init --workflow <id>
heap init --workflow-source <source> --workflow <id>
```

Resolver signatures:

```typescript
export const NATIVE_WORKFLOW_ID = "native";

export interface ResolvedWorkflowTemplate {
  id: string;
  type: "workflow";
  name: string;
  description?: string;
  path: string;
  content: string;
  source: "bundled" | "marketplace";
}

export interface WorkflowTemplateListing {
  id: string;
  type: "workflow";
  name: string;
  description?: string;
  path: string;
  source: "bundled" | "marketplace";
}

export function listWorkflowTemplates(options?: {
  source?: string;
}): Promise<{ templates: WorkflowTemplateListing[]; errorMessage?: string }>;

export function resolveWorkflowTemplate(
  id: string,
  options?: { source?: string },
): Promise<ResolvedWorkflowTemplate>;
```

Configurator signature:

```typescript
export interface WorkflowOptions {
  projectType: ProjectType;
  skipSpecTemplates?: boolean;
  packages?: DetectedPackage[];
  remoteSpecPackages?: Set<string>;
  workflowMdOverride?: string;
}
```

### 3. Contracts

Marketplace entries use `type: "workflow"` and point to one markdown file:

```json
{
  "id": "tdd",
  "type": "workflow",
  "name": "TDD Workflow",
  "description": "Heap workflow variant that drives Phase 2 with one red / green / refactor behavior slice at a time",
  "path": "workflows/tdd/workflow.md",
  "tags": ["workflow", "tdd", "testing"]
}
```

Required built-ins:

- `native`
- `tdd`
- `channel-driven-subagent-dispatch`

Ownership contract:

- `native` is Heap-managed. After writing it, refresh the
  `.heap/workflow.md` hash with `updateHashes`.
- Every non-native workflow is user-managed local content. After writing it,
  remove `.heap/workflow.md` from `.heap/.template-hashes.json` with
  `removeHash`.
- Before replacing the active workflow, preflight the receipt writer without publishing a replacement. If access metadata or the interpreter cannot be validated, leave both workflow and receipt intact. Skip and `--create-new` do not update the receipt and do not require this preflight. A later write failure after successful preflight remains a multi-file transaction limitation.
- Do not add `workflow.variant` or any other long-lived config field to make
  `heap update` chase a selected variant. Switching is an explicit project
  action.

Runtime parser contract:

- Every workflow template must keep `## Phase Index`, `## Phase 1: Plan`,
  `#### X.Y` step headings, platform marker syntax, and all required
  `[workflow-state:*]` blocks.
- SessionStart, per-turn workflow-state hooks, `heap-start`, and
  `get_context.py --mode phase` read the bound task snapshot when present,
  otherwise the current `.heap/workflow.md`; do not duplicate
  variant-specific behavior in hook scripts or skills.

For built-in development workflows, render 2.1 and 2.2 independently with
`context --mode phase --step <step>`. Before platform branches, expose
`heap task testing --task <task-directory-name>`, evidence reuse and recording,
and preserve mandatory checks under `skip`. Private uses global `heap`. Shared
may use `./.heap/bin/heap`. Native Private rendering rewrites that launcher
to `heap`, so keep the primary command portable across all variants.
TDD requires red then green per slice. Channel briefs and results carry task identity, relevant evidence and
gaps. Keep these rules out of startup logic and user-owned snapshots.
Keep ownership and evidence guidance (2.1) and acceptance and recovery
rules (2.2) outside platform blocks. Render each step from a task snapshot
with both `--platform codex-inline` and `--platform codex-sub-agent`.
Both must retain the common guidance while only the latter shows dispatch
instructions for the delegated branch. Preserve Channel native fallback
limits. No new startup reads, permissions or evidence format.

Render 3.4 and 3.5 separately under both platforms for all three workflows.
2.1 checks live Git placement and ownership before writes. Branch fields never
switch checkouts. 3.4 requires the entire staged diff to match the current approved
batch exactly, excluding later batches. Verify actual commits after hooks.
3.5 reconciles partial effects and checks target content before cleanup
for every strategy. Ancestry alone cannot prove delivery.
Keep finish-work permissions independent and Private metadata out of business Git.

Keep quality-gate guidance independently visible in 2.2, 3.4 and 3.5 in
Shared and Private. Step 3.4 must state that skip omits only optional tests,
retains mandatory project and workflow checks including applicable TDD, and
reports an explicit prohibition of a required check as a conflict. Resolve
checks from the task, user, workflow and project rules at each action's actual
trigger. A pre-commit hook
runs during the commit; a check triggered only after commit remains pending
until then and blocks only later actions that require it. Explicit conflicting
prerequisites are reported, not silently waived. Finish-work follows the same
timing for archive prerequisites and keeps mandatory checks under `skip`.
Failures, unavailable permissions and missing evidence pause only dependent
actions. Evidence must cover final changes, environment, target and artifact;
after changed inputs recheck only the affected scope. Report skipped, pending,
failed and unverified outcomes without calling them passes.

For an applicable deliverable, check build, package, installation and actual
use separately under project requirements, including artifact identity or
version, target and any required isolated use. A build does not prove install
or publication or grant authority. Do not invent build or installation gates
for tasks that do not need them. Review and trust commands before execution.
Do not add gates to Q&A or non-development routes, or change startup reads
or old snapshots.

Main checks actual scope, final diff, verification results and gaps.
A reviewer who edits a change cannot independently approve that edit.
Missing required independence holds only affected acceptance. Label optional
fallbacks. Resume the original job with reproduction and prior evidence.
After interruption verify stoppage and residual edits before recovery.
Limit authorized replacements to remaining scope and recheck affected inputs.

Compare each marketplace entry with its bundled Markdown under
`packages/cli/src/templates/trellis/` (variants in `workflows/<id>.md`).
The CLI reads these files directly. Building copies templates without
regenerating them from marketplace entries.

Native source-of-truth contract:

- `packages/cli/src/templates/trellis/workflow.md` is the source of truth for
  native workflow.
- If `marketplace/workflows/native/workflow.md` exists, tests must enforce byte
  identity with the bundled native template.

### 4. Validation & Error Matrix

| Condition | Behavior |
|---|---|
| `heap workflow --template <id>` and current workflow is modified | Exit 1 with guidance to use `--force` or `--create-new`; do not prompt, even on a TTY |
| Interactive `heap workflow` picker and current workflow is modified | Prompt for overwrite, create-new, or skip |
| `--create-new` | Write a generated `workflow.md.new` file beside the active workflow in Shared `.heap/` or the External Private knowledge root; leave the active workflow and hashes unchanged |
| `--force` | Overwrite active workflow and apply the native/non-native hash contract |
| Missing workflow id | Throw `WorkflowResolveError` / command error; CLI exits non-zero |
| Marketplace index fetch fails | List can still show bundled native with warning; resolve fails with workflow-specific error |
| Workflow entry path is missing, not `.md`, absolute, or contains `..` | Fail with workflow-specific error |
| `init --workflow missing-id` | Reject; do not print and return success |
| `init --workflow tdd` | Write bundled TDD content and remove `.heap/workflow.md` hash |
| `heap update` after switching to non-native | Treat workflow as modified/user-managed; never silently restore native |

### 5. Good/Base/Bad Cases

- Good: `heap workflow --template tdd` replaces a pristine native workflow,
  removes the workflow hash, and later `heap update` leaves TDD content in
  place.
- Base: `heap init --workflow native` writes bundled native workflow and
  keeps `.heap/workflow.md` hash-tracked.
- Bad: `heap workflow --template tdd` writes TDD content and records the TDD
  hash. The next `heap update` sees a pristine file and overwrites it with
  native workflow.

### 6. Tests Required

Unit tests:

- `resolveWorkflowTemplate("native")` returns bundled content without fetch.
- Explicit marketplace workflow resolution fetches `index.json` and one markdown file.
- Missing id errors mention workflow templates, not spec templates.
- Invalid / escaping workflow paths fail before fetch or file read.

Integration tests:

- `init --workflow native` keeps `.heap/workflow.md` hash-tracked.
- `init --workflow tdd` writes bundled TDD content and removes the hash.
- `init --workflow-source <source> --workflow custom-id` writes custom content.
- `init --workflow missing-id` rejects.
- `heap workflow --template tdd` writes bundled TDD content and removes the
  hash.
- Explicit `--template` with modified workflow fails even when `stdin.isTTY` is
  true.
- `--create-new` writes a generated `workflow.md.new` file in Shared `.heap/` or
  the External Private knowledge root. Preserve the active workflow and hashes.
  External Private must leave the business repository untouched.
- `heap update` after switching to non-native does not restore native.
- Marketplace native mirror matches bundled native workflow when the mirror file
  exists.
- Real `marketplace/workflows/tdd/workflow.md` planning breadcrumbs include the
  TDD gates: observable behavior slices, public interface under test, and mock
  boundaries.
- Isolated phase rendering exposes applicable gate timing and delivery guidance
  for each built-in and supported dispatch mode, without losing the existing
  TDD, Channel, independent review and Git authorization contracts. Exercise
  snapshot preservation and finish-work's archive prerequisites without
  asserting a verbatim copy of the prose.

Runtime parsing validation:

```bash
python3 ./.heap/scripts/get_context.py --mode phase
python3 ./.heap/scripts/get_context.py --mode phase --step 2.1
python3 ./.heap/scripts/get_context.py --mode phase --step 2.2 --platform codex
python3 ./.heap/scripts/get_context.py --mode phase --step 2.1 --platform codex-sub-agent
python3 ./.heap/scripts/get_context.py --mode phase --step 2.1 --platform claude
```

### 7. Wrong vs Correct

#### Wrong

```typescript
// Records non-native content as the pristine template hash.
fs.writeFileSync(".heap/workflow.md", tddContent);
updateHashes(cwd, new Map([[PATHS.WORKFLOW_GUIDE_FILE, tddContent]]));
```

This makes `heap update` auto-replace TDD with bundled native workflow later.

#### Correct

```typescript
fs.writeFileSync(".heap/workflow.md", tddContent);
removeHash(cwd, PATHS.WORKFLOW_GUIDE_FILE);
```

Missing hash means update conservatively treats the workflow as user-managed and
routes it through the normal modified-file decision path.

#### Wrong

```typescript
if (isInteractive()) {
  await promptForOverwrite();
}
```

An explicit `heap workflow --template tdd` can hang in a TTY even though it is
a scriptable command path.

#### Correct

```typescript
const explicitTemplate = Boolean(options.template);
if (explicitTemplate || !isInteractive()) {
  throw new WorkflowCommandError("... use --force or --create-new ...");
}
```

Only the no-argument interactive picker may prompt for conflict resolution.

## Scenario: reusable task-specific workflows

### 1. Scope / trigger

Task creation can bind one reusable workflow while other tasks and the project default continue independently. This affects the Python task/phase scripts and every platform's SessionStart or per-turn workflow injection.

### 2. Signatures

```text
heap workflow --template <id> --save-as <name> [--marketplace <source>] [--force]
python3 .heap/scripts/task.py create <title> --description <description> --workflow <name>
python3 .heap/scripts/get_context.py --mode phase [--task <task-path>] [--step <X.Y>]
```

Python's `common.task_workflow.resolve_workflow_path(repo_root, task_ref=None, platform_input=None, platform=None)` resolves the selected file. Platform-native consumers must honor the same on-disk contract.

### 3. Contracts

- Definitions are user-managed `.heap/workflows/<name>.md` files. Names match `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`. Saving a marketplace template does not touch project workflow bytes or its hash receipt. An existing definition requires `--force`; symlinked destination directories/leaves and unsafe replacement targets fail.
- `task.py create --workflow <name>` reads a regular, non-symlink definition and creates the fixed task-local `workflow.md` exclusively. `task.json.meta.trellis_workflow` contains `{ "version": 1, "name": "...", "sha256": "..." }`; the digest records initial provenance and does not prohibit a deliberate snapshot edit. This key is reserved and generic `--meta` / `set-meta` cannot overwrite it. Source edits/deletion and `heap update` affect no existing snapshot. Rename/archive carry it with the task.
- Missing binding metadata means the live project default, for both new and legacy tasks. A malformed marker, missing/unreadable/empty/non-UTF-8 or symlinked snapshot, or unreadable bound task record must be visible as an error; never substitute a different task's workflow. Explicit invalid source/name and conflicting metadata fail before task creation. Workflow-bound creation rejects a symlinked tasks or task directory but supports a symlinked `.heap` root; forced recreation may not overwrite an existing snapshot or silently discard its binding.
- Resolve main-session workflows from the exact calling session; no single-session inference for workflow injection. If shell identity is unavailable, `--task` accepts an explicit contained task reference. Shared Python hooks, Codex/Copilot SessionStart, OpenCode, and OMP must agree on binding and error behavior. Existing pull-based sub-agent task-context compatibility fallbacks remain separate.
- A same-session task switch must invalidate OMP's workflow cache immediately. Shared per-turn hooks identify the active workflow and supersede earlier summaries.
- The default workflow remains hash-managed under the existing native/non-native rules. Definitions and snapshots are user-owned; do not register their contents as bundled pristine files. The task-local copy is not refreshed or deleted by update. Guarded file creation does not eliminate hostile concurrent directory replacement races.

### 4. Validation & error matrix

| Situation | Required result |
| --- | --- |
| Two sessions select distinct definitions | Each phase/step and platform breadcrumb reflects its own task. |
| A source definition is edited or deleted | Existing task snapshots remain unchanged. |
| Task created with no workflow or old metadata | Read the live project default. |
| Missing, malformed, or unsafe explicit definition | Refuse creation before creating a task. |
| Bound snapshot missing, invalid, or unreadable | Phase CLI exits nonzero; hooks surface a diagnostic without unrelated instructions. |
| No identity or a nonmatching session | Do not borrow another session's workflow; explicit `--task` works for a known task. |
| Save definition over an existing name without `--force` | Refuse without changing definition, project workflow, or receipt. |

### 5. Good / base / bad cases

Good: save `tdd` as `test-driven`, create a task with that name, then change the reusable file; the task still uses its own copy. Base: create without `--workflow` and continue following the project default. Bad: rewrite `.heap/workflow.md` when switching tasks or quietly fall back to it when a bound copy is missing.

### 6. Tests required

Exercise real Python task creation and phase scripts, exact and unmatched sessions, explicit `--task`, forced recreation and path/symlink failures; cover all generated hook and extension consumers. Run a heap-built CLI in a temporary Git project with two selected workflows, switching, restart, update and archive, plus complete regression suites. Python dogfood scripts must match their generated copies.

### 7. Wrong vs correct

Wrong: select a task workflow by replacing the shared `.heap/workflow.md` or by guessing from a sole unrelated session. Correct: snapshot the selected named definition inside the task and resolve it from that session's validated task reference.

## Opt-in Heap fork review

The product workflow checks for .heap/fork/ only after opt-in. Capture after each confirmed work commit. An annotation belongs to HEAD alone. Users may keep manual notes alongside the numbered event files. Never rewrite events or interpret them as permission. Review inspects complete local Git history and refs without fetching, integrating or advancing the synchronized pair. Preserve prior removals and associated decisions across review cycles. Identifier overlap is a review hint only. Recheck actual behavior, tests and earlier vetoes. Require separate approval and evidence for each result. Keep open items visible and reject premature or stale sync points.

Protect fork records as user data during update and uninstall, including ignored private records. Test repeated review, dirty and staged files, divergent branches, partial decisions, binary changes and a second review of a previously rejected feature.

## Offline registry workflow aliases

Use `heap workflow --marketplace ext:tools/offline --list` in a project and
`heap workflow --marketplace ext:tools/offline --template review` to select
an alias. List workflows only. A qualified offline source uses exact
same-bundle lookup even for aliases named native or tdd. The native hash
contract applies only to bundled native content. A registry alias must
never make an extension file eligible for silent updates.

Check explicit and interactive selections, changing the snapshot between
preview and apply, saving a definition and reusing it after unregistration.
Keep the current Git marketplace and bundled-only offline modes independent.
