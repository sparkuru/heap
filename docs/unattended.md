# Run and resume an approved task batch

An active agent does the work. Heap recommends the next eligible step and
records claims and results. Closing the agent stops progress.

In an initialized External Private project, run the installed `heap` from
the business directory or a subdirectory. Use `heap probe` to confirm the
project and copy. Older generated guides may say that this command requires
a project-local installation. Check `heap unattended --help` in the project
after upgrading the CLI. Keep any project-specific restrictions in force.
In a Shared project, use the reviewed local launcher
`./.heap/bin/heap` from the root for the commands below.

## Start with a narrow approval

Suppose the user approved verification of one existing, started task. Replace the
task directory and approval reference with the actual ones. Keep secrets
and conversation transcripts out of command arguments and evidence.

```sh
heap unattended init --task 12-30-report --allow verify \
  --source review-42 --scope "Check the report locally only"
heap unattended next --brief
```

Check the original approval, current project rules, task mode, phase and
host permissions before acting. If verification is the recommended step,
claim it and inspect the test policy.

```sh
heap unattended begin 12-30-report verify
heap task testing --task 12-30-report
```

Perform the required checks. Record the actual outcome with
`heap task testing --task 12-30-report --record … --reason …` after the
claim. Keep skipped checks distinct from passes. Only finish verification
after checking the actual results and satisfying all mandatory requirements.
Use `heap unattended finish 12-30-report verify --evidence "…"`, then
check `heap unattended next`. A finished batch covers only its listed
steps. It grants no further permission to commit, archive, merge or publish.

For several tasks, repeat `--task` in priority order and specify each
`--depends task:prerequisite`. All tasks share the same allowed actions.
Use separate batches if their approvals differ.

## Check readiness before delivery

Planning can proceed while a task is in `planning`. For later steps, confirm
that `heap task start` succeeded and the task is `in_progress`. A batch
does not start the task or bind it to your session. Resolve any missing
planning material or approval before starting. Check `next` for other
eligible tasks while one is blocked.

For learning, discussion and creative tasks, use `heap task mode --task
<directory>` to identify the required sections of `MODE.md`. Complete the
evaluation before finishing verification. A test result cannot replace
missing sections. Check the substance of the work yourself. For example,
a discussion should explain the trade-offs behind its conclusion.
Record the review you actually performed, even when no code tests apply.

For Git projects, finish edits before claiming verification. Check both
staged and unstaged content. If the verified inputs change before delivery,
inspect the change and follow the current recommendation. When `next`
recommends verification again, claim `verify` and record fresh evidence.
Reuse the original approval only within its scope and validity period.
Never repeat an earlier commit just to satisfy a new check.

If files change during verification, reconcile the claim. For a confirmed
failed check, record `fail` with the reason and evidence. Use `resume`
and begin verification again only if approval and retries remain. If the
change surfaced after a commit or archive, inspect the actual result
before deciding how to close the claim.

These checks read file contents across the project, including visible
untracked files, project rules and the current task's requirements.
An unrelated edit can require another check. Large repositories may
take longer. Git submodules, partial clones and content conversions
that Heap cannot compare safely can prevent unattended verification.
Use the interactive workflow to review those cases.

Content checks do not cover every dependency. Review ignored files,
external services, tool versions and other relevant inputs separately.
In a non-Git project, compare the actual business files manually. In all
projects, check mandatory reviews, CI and unresolved failures yourself.

## Recover without repeating work

Run `heap unattended next` from the originating copy. Compare any pending
claim with actual files, commits, test records and archive destinations.
If work already succeeded, verify and finish that claim once. If the
outcome is uncertain, stop the affected work and use `block` with a reason.
Only use `fail` for a confirmed failure. After resolving a blocker, use
`resume` with evidence. Check `next` for independent work.

External Private copies attached to one project share a single active
batch. Other copies cannot take over its steps. Finish or revoke the batch
from the originating copy before disconnecting it. Revoking stops future
steps and leaves earlier effects in place. If a claim was outstanding,
verify the effects and include a short `--evidence` summary with the next
approved `init`, even from a different copy.

Private checkpoints live under Heap Home in
`projects/<project-id>/state/unattended/`, outside the checkout and private
knowledge history. Session bindings remain specific to each copy.
Shared and legacy project-local Private checkpoints stay in
`.heap/.runtime/unattended/`. Never copy checkpoints between projects.

Use a current runtime throughout the batch. For projects with a local
launcher, check the project's runtime version before resuming. An installed
CLI upgrade alone may leave the local scripts unchanged. Reading an older
batch preserves its history. A pending delivery with no input baseline
needs fresh verification. A completed batch stays closed. Older runtimes
cannot continue a batch once the new checkpoint format has been written.

## When the project changes

- Before conversion, settle outstanding claims and close the batch.
  Conversion does not transfer approval to another workspace.
- After moving a private checkout, verify the project and copy with
  `heap probe`. If Heap recognizes the moved copy, inspect the batch and
  revoke it there before `heap project relocate`. Start with a new approval
  at the new location.
- If the original copy is missing or the ledger is damaged, preserve the
  state and recover the original copy or a consistent backup. Check actual
  effects before proceeding. Deleting individual records can conceal
  completed work.
