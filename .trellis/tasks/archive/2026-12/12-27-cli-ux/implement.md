# Verification plan
Use temporary HOME and projects. No dry-run executions. Exercise confirmation, cancellation, noninteractive errors, command help, narrow and plain output. Lint, typecheck, build and shared CLI regression suite. No actual user configuration changes.

# Acceptance
Catrice cli-ux-ui and cli-ux-maint passed round 2. cli-ux-ops passed round 1. Removed the user option from channel prune (not rm), task rename and five maintenance commands. Added rm confirmation too. Unattended update --yes preserves user edits by default. Existing batch policies remain explicit consent.
The full suite found a duplicate sparse warning and an outdated built script. Corrected the warning, rebuilt, then verified 165 maintenance tests, 59 script parity tests and 51 terminal / installer tests. Lint and typecheck passed. In isolated HOME checked Enter cancellation, noninteractive refusals, task and channel changes, update --yes versus --force, project identity, grouped help, status/doctor JSON parity excluding changed build paths, 40-column plain output and offline package. No preview commands run. Historical upstream manifests and npm examples untouched. No real user setup changes.

Implementation commit: 3fd2c045
