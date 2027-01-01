# Storage doctor design

## Purpose and boundary

Provide an offline, read-only inspection of current, identifiable Heap storage
rules. The PRD is authoritative. The scan never executes code from a scanned
project, modifies a project or registration, persists a report, infers secrets
from content, or scans history. This is not a general privacy auditor.

Proposed interface: `heap doctor storage [directory] [--recursive] [--json]`.
The default directory is the caller's current directory; without `--recursive`
inspect that exact project boundary, including any independently identified
coexisting team/private boundaries. With `--recursive` inspect the specified
root itself and descendants. Both paths call the same per-copy evaluator.
Keep existing `heap doctor` and `heap doctor --json` behavior and help intact.
The installed CLI must work even when the scan root is not itself a project.

## Existing evidence and architecture

- `packages/cli/src/cli/environment.ts` already owns `doctor`. Register the
  storage subcommand there and describe it in root/help output; do not add a
  competing top-level command. `cli/debug.ts` already excludes doctor from
  debug event persistence; preserve this even under `HEAP_DEBUG=1`.
- Run the **installed, trusted** Python distribution, not a discovered
  `.heap/bin/heap` or other target script. A dedicated read-only distribution
  dispatch can reuse identity primitives while bypassing the normal global
  `probe()`/`checked_write()` gate: a broken registry must not prevent Shared
  inspection. Do not call `private_runtime.bind`, locks, or write helpers.
  Isolate Python (`-IS`, no bytecode) and resolve trusted Python/Git executables
  independently of target-controlled PATH entries and the target directory.
  If executable trust cannot be established, report UNKNOWN; scanning a broad
  root must not itself disqualify an independently trusted system executable.
- Existing `project_identity.resolve` treats any `.heap` directory as Shared
  and treats a local marker plus a registration as conflict; this is not a
  sufficient discovery algorithm here. `identity_registry.load` validates
  schema and duplicate identities and preserves empty projects, but a corrupt
  registry currently fails as a whole. Use the safe read-only primitives and
  preserve independent boundary evidence and gaps instead of weakening the
  existing probe contract.
- External Private can coexist with a team `.trellis` tree (see
  `packages/cli/test/commands/init-private.integration.test.ts`,
  `allows an empty private spec alongside a team after project register`).
  Preserve both boundaries; apply rules only when their implementation/version
  is verifiable. A `.heap`/registration conflict is reported, not silently
  resolved by dropping one side. Shared spec files are not private by name.
- Product Python lives under `packages/cli/src/templates/trellis/scripts/`.
  The repository's `.heap/scripts/` is its own management runtime; do not
  synchronize it for this feature. Fresh installations must contain the shipped
  script set and work with the packaged CLI.

## Discovery and identity

1. Validate the requested directory without following any directory symlink,
   junction, or reparse point. Reject an unsafe root as an incomplete scan.
   Enumerate the root and, only in recursive mode, real directories below it;
   never traverse a directory link. Record unreadable, changed, or skipped
   entries as coverage gaps while continuing accessible siblings. Do not enter
   Git internals, private registry storage, or a Heap metadata tree as ordinary
   discovery subtrees. Still discover nested projects under business directories.
2. A `.heap` or compatible team marker is only a candidate. Validate a real,
   supported combination of Heap markers, version and/or runtime receipt from
   existing initialization/identity rules before counting a project. For a
   current Shared installation, corroborate a supported `.version` with an
   independent initialized Heap artifact such as a valid runtime receipt or
   workflow; for Legacy Private, also validate the `.private` marker format.
   A receipt is identification data, not an authorization to run its code.
   A plain same-name directory is unrelated; partial Heap-specific evidence,
   malformed markers and unsupported/newer versions yield a suspected/UNKNOWN
   boundary, not a pass or a fabricated rule. Never execute candidate files.
3. Read the personal registry once as bounded metadata. Select records by
   component-wise containment in the requested root **before** visiting any
   registered path. Do not traverse or stat other registered projects. Match
   root, copy identity, Git-directory/common-object identity and marker using
   the existing safe identity rules. A registered root that disappeared is
   WARN; an identity mismatch or inaccessible metadata is UNKNOWN; an empty
   project with zero registered copies is valid and does not imply a missing
   directory. A corrupt/unreadable registry yields a registry coverage gap,
   while Shared candidates continue to be checked.
4. Deduplicate sources by validated physical copy/business-root identity, not
   project ID or shared Git objects. Different worktrees retain separate results
   and indexes. Within a copy, keep team and personal boundaries separate.
   Access only in-scope paths plus the exact registry, Git/common-worktree and
   Private knowledge/state metadata needed for a selected copy. Validate every
   component of those exceptions; never enumerate sibling private projects.

## Rule and evidence matrix

Each row yields independently attributable evidence with a rule ID, mode,
logical location, observed state, expected rule and review advice. Treat absent
optional files as absent, not automatically as failures. Do not promote an
unverifiable observation to PASS or FAIL.

| Rule | Scope and expected state | Authoritative evidence |
| --- | --- | --- |
| `workspace.shared` | Shared `.heap/.runtime/context/WORKSPACE.md` is copy-local, ignored **and** untracked; inspect the slot even when the working-tree file is missing. | `.heap/spec/cli/backend/project-context.md`; `common/context_files.py:_slots,_workspace_safe` |
| `legacy.private` | Legacy Private `.heap/` and exact validated generated outputs named in `.heap/.private` are ignored and absent from the business index. Do not extend the marker's path allowlist or mistake a receipt for proof of ownership. | `utils/private-init.ts:preparePrivateInit`; `configurators/private.ts:protectPrivateOutputs`; filesystem-safety Legacy section |
| `workspace.private` | In External Private, WORKSPACE belongs in the selected copy's `state/context/WORKSPACE.md`; a recognized `knowledge/context/WORKSPACE.md` is misplaced even if ignored. Existing valid state files are allowed. | project-context; `common/private_runtime.py`; `context_files.py:_slots`; context-files integration |
| `identity.private` | Check the selected registry copy, identity, marker and its exact managed knowledge/state components without following forbidden links or special files. A registration alone need not have initialized knowledge. | `identity_registry.py`, `identity_files.py`, `project_identity.py`, `private_runtime.py` |

For an initialized selected External Private copy, inspect its managed
knowledge and copy-state trees under `private_runtime.check_tree` semantics,
without reading document bodies or traversing the knowledge Git internals.
A proven forbidden link or special object in a managed tree is FAIL; an
unreadable or changed object is UNKNOWN. A directory link encountered during
ordinary discovery instead creates a coverage gap and is never traversed.

Only add a prohibition when the current product rules identify both the object
and forbidden location. In particular, do not label all `.heap/spec`, team
files, local `.developer`, or arbitrary filenames as leaked private data.
Unsupported variants, unclear provenance, unsupported versions and link races
remain UNKNOWN. Permission or metadata problems are coverage gaps. Inspect
recognized names and metadata, never document bodies or raw configuration
values for semantic classification.

For Git checks, `ls-files --cached` with exact literal pathspecs supplies index
evidence, including forced staging, already committed-and-tracked paths and
paths deleted only from the working tree. Separately obtain ignore evidence
with `check-ignore --no-index` so tracking cannot suppress an ignore match;
never equate ignore with untracked. Capture return codes, distinguish
not-ignored from command failure and suppress raw stderr. Use only trusted Git,
noninteractive/no-network environment, no optional locks, no hooks, no
fsmonitor, no external helpers or target-supplied commands, and bounded input
and timeouts. Audit Git config/include and exclude sources before trusting an
answer; if the effective ignore inputs cannot be safely established inside the
allowed metadata boundary, report UNKNOWN rather than claiming unignored or
ignored. Evidence for an independently tracked file remains FAIL.

## Reporting and risk controls

Use one report model for text and JSON: schema version, explicit single/tree
scope, discovery and checked counts, per-project/boundary rule findings,
coverage gaps and separate PASS/FAIL/WARN/UNKNOWN totals. A checked project has
at least one conclusive rule evaluation; a candidate or coverage gap alone is
not a pass. A project is PASS only if its applicable checks are all verified
and its coverage is complete. Do not collapse a FAIL and UNKNOWN into one
finding. Empty scope is UNKNOWN/incomplete, not successful compliance. Sort
deterministically and preserve results from healthy siblings after local errors.

Default output uses stable-in-report project aliases and redacted scope-relative
locations, retaining only known managed path components; do not print absolute
home/registry paths, arbitrary private names, IDs, source text, raw Git
diagnostics, escape sequences, or exception data. Provide review guidance using
the supplied scan root, project alias and rule. Use exit 0 only for a nonempty,
fully verified clean scan; 1 when a definite FAIL exists; 2 for otherwise
incomplete, warning-only, empty or invalid scans. JSON and text expose the same
findings; no automatic repair or implied proof of past safety.

Filesystem checks should use `lstat`/no-follow, bounded metadata reads and
revalidation to avoid link replacement; if a safe result cannot be established
on a platform, report a gap. Report observed platform/test limitations rather
than claiming complete coverage. These controls do not grant new access.

## Compatibility and rollback

This is additive: keep environment doctor, `probe`, initialization, registry
schema and project-local runtime behavior unchanged. Do not migrate older
projects or write `.heap` data. Removing the new command and its new standalone
implementation restores the prior interface; user data requires no rollback.
Changes to common dispatch code must be limited to the new entry and reviewed
against existing callers. Cross-platform behavior must either be verified or
explicitly reported as UNKNOWN where safe inspection is unavailable.
