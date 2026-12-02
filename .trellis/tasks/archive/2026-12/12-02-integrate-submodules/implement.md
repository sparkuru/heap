# Implementation plan

1. Verify both source snapshots, target cleanliness, tracked path/mode manifests, applicable project instructions and rollback materials. Do not alter other active tasks or Git object stores.
2. Start this existing task and materialize both tracked trees in heap. Remove only their gitlinks and `.gitmodules` registrations, preserve marketplace's `.git` pointer for rollback, and compare staged paths/blob IDs/modes against the source manifests before intentional changes.
3. Align root CI/publish/pre-commit with ordinary directories. Retain Git support for external projects' submodules.
4. Correct root-anchored release staging/commit exclusions and add a real-Git regression covering both newly modified and previously staged excluded paths. Scope the subsequent version commit and require release docs to match `HEAD`. Update operator guidance and relevant active specs/docs.
5. Run focused and full validation, including clean-clone verification, test results, and a fresh local CLI init. Record exact results and limitations.
6. Review the entire diff and update task and handoff records. Commit only authorized task paths; do not push. Archive only after successful verification.
