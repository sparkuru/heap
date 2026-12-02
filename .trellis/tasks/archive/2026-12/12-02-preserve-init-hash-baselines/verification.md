# Verification record

## Baseline failures

The real-CLI reproductions and pre-fix regression failures are documented in `research/baseline-reproduction.md`. Before the initial fix, 10 of the added unit/integration cases failed as expected. Three additional monorepo update cases were separately confirmed failing before the configuration-order fix.

## Final results

- Built the final checkout in `/tmp/heap-pnpm-offline-probe-yqjzisg0` with pnpm 10.32.1 and the frozen lockfile; build, lint and typecheck passed.
- The full final suite passed in a network-isolated temporary environment: core 399 passed and 1 skipped, CLI 1925 passed. The pinned `marketplace` submodule was restored only in the temporary checkout because it is uninitialized in the user's checkout. Log: `/tmp/heap-full-tests-verified.log`.
- Real built-CLI tests in independent temporary projects confirmed that add-platform, full `--skip-existing`, and fresh monorepo initialization preserve the complete modified configuration after `update --skip-all`.
- `/tmp/heap-620-final-link-5daqqmr7` contains a task PRD and real CLI logs: a symlink to a `0600` configuration and its contents survived monorepo reinit and non-forced update. `/tmp/heap-620-final-acl-sbg08esg` verifies a `0640` config retains its ACL and hard link during monorepo reinit.
- Registry append, skip, inaccessible skipped directories, and the per-package skip → interactive top-level append transition are covered by integration tests with mocked network downloads; no live registry download was tested.
- Independent review confirmed that the temporarily attempted atomic config writer introduced ACL, mode, link and permission compatibility regressions. That attempt and its shared-helper changes were reverted. `/tmp/heap-atomic-acl-before-en6wsddq` separately demonstrates that the original helper can inherit a named-user ACL; `12-02-preserve-atomic-file-metadata` tracks the existing broader problem.

The default execution sandbox returns `EPERM` from Node's synchronous child-process calls when pipe stdio is used, even when the child exits successfully. Full tests were therefore run inside a separately approved networkless bubblewrap environment with only the temporary checkout and read-only system runtime mounted; the user's home was not mounted. Windows was not tested on a Windows host.
