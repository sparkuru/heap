# Baseline reproduction before the fix

## Environment

On 2026-12-02, built tracked repository HEAD `dfcbb6e7` in `/tmp/heap-pnpm-offline-probe-yqjzisg0` with the pinned pnpm 10.32.1 and locked dependencies. All registry packages were installed into a temporary workspace with install scripts disabled. The CLI invoked was that workspace's `packages/cli/bin/trellis.js`, not the global installation.

Each experiment used an independent temporary project with its own `prd.md`. No existing project configuration was modified.

## Add-platform path

1. Run `node <built-cli> init --codex --yes --user verify`.
2. Append `# heap-test-local-customization` to `.trellis/config.yaml`.
3. Run `node <built-cli> update --dry-run`: config appears as `? .trellis/config.yaml`.
4. Run `node <built-cli> init --opencode --yes`.
5. Run `node <built-cli> update --dry-run`: config appears as `↑ .trellis/config.yaml`; its stored hash now equals the modified file rather than the original template baseline.
6. Run `node <built-cli> update --skip-all`, without `--force`: the customization disappears.

The temporary project and command logs were retained at `/tmp/heap-620-before-fxn1a0ql`. The manifest comparison and resulting file content, not just terminal formatting, establish the failure.

## Full reinitialization path

1. Initialize another temporary project with `init --codex --yes --user verify`.
2. Append `# heap-test-full-reinit` to `.trellis/config.yaml`.
3. Run `init --codex --yes --skip-existing --user verify`.
4. The old baseline differed from the customized file before reinit; afterwards the stored baseline equals the customized file and `update --dry-run` prints `↑ .trellis/config.yaml`.

The temporary project and logs were retained at `/tmp/heap-full-reinit-before-2mxuh51o`.

## Remote spec append

Static inspection also found that the successful top-level remote spec branch records all paths returned by `collectSpecPaths`, while append copies only missing files. This could bless an untouched user spec. The exact append and multi-package scenarios still require the dedicated regression tests and should not be described as end-to-end reproduced yet.

## Fresh monorepo initialization

An independent reviewer reproduced the problem at unchanged HEAD as well as after the initial #620 patch. A second real-CLI reproduction used `/tmp/heap-monorepo-before-jypr1p71`, containing a PRD and two workspace packages. After `init --codex --yes --user verify`, `.trellis/config.yaml` contained both `packages:` and `default_package:`. The dry-run classified that file as `↑`; `update --skip-all` then removed both keys. The cause is recording the config hash after `writeMonorepoConfig` appends project-specific data.

## Atomic-write permission regression

Review of an attempted patch found that the existing `writeFileAtomic` helper creates its temporary file using the process umask. A controlled `0600` file became `0664` after replacement in this environment. Further review found symlink, hard-link, read-only and ACL/ownership differences that a mode-only fix could not resolve. The attempted switch of monorepo configuration to atomic writes was reverted; the existing broader helper issue is now tracked by `12-02-preserve-atomic-file-metadata`.

## Regression tests before the fix

In the isolated checkout, ran the new `test/utils/template-hash.test.ts` and `test/commands/init.integration.test.ts` cases against unchanged production code. Of 108 tests, 98 passed and 10 failed on the intended baseline/ownership assertions. The failures cover add-platform, full reinit, aborted-init recovery, unchanged platform entries on force, registry append/skip, mixed monorepo downloads, merge without recorded writes, and an invalid legacy receipt. These were function-level integration and unit tests; the two real CLI reproductions above establish the end-to-end behavior separately.
