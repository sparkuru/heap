# Execution plan

## Change boundary

- Behavior gap: replacing a file currently changes mode, ACLs, ownership and link identity, can bypass file write permissions, and uses an unsafe predictable temp path.
- Chokepoint: `packages/cli/src/utils/atomic-write.ts`, plus an internal bundled descriptor-based Linux xattr helper; tests cover the actual filesystem contract.
- Necessary callers: `file-writer.ts` and `commands/ablate.ts` must not apply a later chmod to an existing file; `commands/init.ts` can migrate the monorepo config writer once failure semantics are explicit. Add focused tests for those callers and CLI integration as required.
- `utils/ablation-store.ts` also needs the narrow immediate mixed-file rollback correction in the design: the new refusal guard otherwise triggers a demonstrated ACL-widening rollback. This does not implement metadata-complete backups or general `trellis restore`.
- `commands/update.ts` needs receipt-write preflight and precise safe-delete error handling: otherwise the new helper can reject metadata operations after a migration has already moved or deleted files. Add focused migration/update regressions and describe the remaining non-transactional failure window.
- `commands/workflow.ts` must run the same receipt preflight before replacing `workflow.md`; its create-new and skip branches do not write a receipt and should remain independent.
- `commands/init.ts` needs the same protection before existing-project paths install platform files and then refresh the receipt. Keep fresh-init and genuine no-op behavior distinct.
- Do not modify or claim to repair the separate Python `common.io.write_text_atomic` implementation, task archive, or unrelated update writers in this change. Record the newly identified Python follow-up.
- Do not add native dependencies, depend on external ACL utilities, or silently fall back to metadata-destructive replacement.

## Steps

1. Record the before-fix caller inventory and reproductions, including the missing cross-user/group evidence.
2. Add filesystem regression coverage, including real ACL checks when available, then implement the fail-closed contract in `design.md` and retain original targets on failure.
3. Remove permission-changing caller behavior for existing targets; migrate monorepo config only under the documented link/access refusal contract.
4. Run focused filesystem and init/update tests, build and pack the current checkout, then run a real built CLI in a `/tmp` project containing a purpose-written `prd.md`.
5. Run lint, typecheck and applicable regressions; update filesystem spec, verification record and parent handoff with actual results and platform limitations. Do not use `task.py archive` before #630 is fixed and independently verified.

## Status

Completed on 2026-12-02. The final verification record, real CLI projects, overlay2 probe and remaining limitations are in `verification.md`. The separate Python `common.io.write_text_atomic`, metadata-complete general ablation restore, and replacement on unverified platforms remain follow-ups; they are not claimed as fixed.
