# Release Process

> Release, versioning, and npm publishing rules for the Trellis monorepo.

---

## Overview

Trellis publishes two npm packages from one git tag:

| Package | Role | Published by |
|---|---|---|
| `@mindfoldhq/trellis` | User-facing CLI | GitHub Actions only |
| `@mindfoldhq/trellis-core` | Programmatic core APIs used by the CLI and external integrations | GitHub Actions only |

The package pair is version-locked. Every published version must exist for both packages with the exact same version and npm dist-tag.

---

## Heap local post-build

The opt-in signal is a symlink at `debug/dist/current` in this checkout.
The stable user entry is `~/.local/bin/heap → <repo>/debug/dist/current/bin/heap`.
Only the initial setup creates the user link. Build scripts must never write it.

1. Run root `pnpm build` for a full local delivery. Root `pnpm build:cli`
   uses the existing core build. Both invoke `node debug/pack.mjs --if-current`
   on success. Skip this step in unconfigured checkouts. Core-only builds,
   package-scoped compilation and type checks do not promote a CLI.
2. Stage a self-contained package. Require successful packaging and isolated
   `--version` and `probe` checks before promoting. Use a unique directory
   even for repeated builds at the same Git HEAD. Serialize builds in one checkout.
3. Rename a temporary relative symlink over `current` on the same filesystem.
   Keep prior targets intact for running processes and rollback. On failure
   report the error and leave the previous CLI usable. Never link to mutable
   compiler output, which the next build cleans.
4. Check `readlink -f ~/.local/bin/heap` against the promoted executable and
   run `heap --version` outside the repository. The version and BUILD_ID can
   repeat across builds. Record the resolved directory when diagnosing a mismatch.

This local check does not replace required regressions or authorize publication.
See [the operator guide](../../../../debug/README.md).

## Offline user installer

### User commands and installation discovery

Use the same installation discovery in the archive and installed CLI.
Distinguish the running package, PATH entry, requested link and project
identity. Never run a discovered executable to identify it. Recognition
does not confer ownership. Keep the development current link intact and
offer a different bin directory when an entry belongs to another install.
Only an explicit development takeover may replace the verified user link
and transfer its selected bindings. Never change the checkout's own current
link during takeover.
Only manage an installed prefix through its verified receipt.

### User executable and command link

For a fresh installation the only directory choice is the directory D
containing a regular executable `D/heap`. Default D to `~/.local/bin`.
When D differs, the user command is a direct link to the absolute
`D/heap`. Never create a self-link. The runtime and receipt live under
`~/.heap/runtime`. Do not acquire ownership of the rest of `~/.heap`.
Keep existing managed installations on their recorded paths. Explicit
`--prefix` and `--bin-dir` retain their separate legacy layout.

Keep `--dir` directory-only. Explain the appended filename before prompting.
On a fresh interactive install, if the typed or prefilled directory ends
in a component named `heap`, show both resulting paths. Offer the parent
directory as the default and let the user keep the supplied directory.
Validate the chosen destination and require final confirmation as usual.
Never infer a correction in unattended, JSON or inspection mode.

Verify both entry points after moving the extracted archive. Compare
installation identity, selected integrations and version across upgrades
and rollbacks. Refuse changed launchers and redirected links. Check
`heap uninstall --global` from a project with the media unavailable.
It must act only on the verified running installation and leave project
files and private data intact. A plain `heap uninstall` remains project-scoped.

### Stable runtime ownership

Development builds publish through `debug/dist/current`. A managed installation
publishes through `<prefix>/current`. Persist the verified owner's stable
path for agent hooks. Resolve a concrete version for internal calls
within one event. Never use a command found on PATH as proof of ownership.

| Case | Required result |
| --- | --- |
| Successful development build | The next CLI invocation and newly triggered integrations use the promoted package without rewriting host files. |
| Failed packaging or smoke check | The existing link and integrations still work. |
| Legacy binding from the same checkout | An explicit update can migrate it after ownership and content checks. Preserve unrelated entries. |
| Conflicting, changed or unselected binding | Stop before transfer. Do not use a general confirmation to authorize takeover. |
| Formal takeover or upgrade | Verify the selected bindings and receipt, preserve rollback evidence and switch to the installation's current version. |
| Later development build | Never reclaim a managed executable or redirect a managed hook to the checkout. |

Exercise a fresh installation and a takeover in separate temporary homes.
After takeover, change the development target and make the checkout unavailable.
Invoke the managed CLI and trigger a hook before testing upgrade and rollback.
Compare build IDs, paths, receipts and host configuration. A version string
alone cannot distinguish local builds. Recheck host approval after a command
change. Do not edit host trust settings.

Run `heap`, `heap status --json` and `heap doctor --json` in an unmanaged
directory and in Shared and Private workspaces. Use the installed runtime
for read-only project discovery. Never dispatch checkout code for the
overview. An optional unconfigured host is a suggestion. Verify user setup
in an isolated HOME, including cancellation and configuration ownership.
Keep update reminders out of JSON and help output.

For terminal acceptance, use an unmanaged Git checkout, a detached Private
project and an active project. Verify home separates name from mode and
suggests how to start or reconnect without guessing which identity to use.
Check project-first status, the user and project help filters, plain output
with NO_COLOR, narrow columns and redirected output. Do not report host
approval as unknown when no integration is configured. Compare machine
reports to the same fixture before changing human labels.

For maintenance commands, verify Enter cancels without writing. A removed
option must fail parsing before any automatic confirmation can take effect.
Check the distributed runtime and newly generated task scripts together.

Classify new commands in the top-level help. Check `heap --help --user`,
`heap --help --project`, `heap help project` and forwarded subcommand flags.
User and project scope describe what a command acts on. The current
directory alone cannot establish whether the CLI is installed.

### Package contract

Keep the release archive separate from the developer's local current link.
Package the standalone runtime under `heap/payload/` with the launchers,
checksums and dedicated documents from `debug/installer/`. Never include
the development repository's AGENTS.md as the installer guide. Test the
extracted package outside a repository with an isolated HOME and PATH.

The inspection contract is `./install.sh --inspect --json`. It must leave
the filesystem unchanged and must not execute discovered host binaries.
Keep machine output parseable on failure. Only explicit user selections
can modify host configuration. Reuse the installed integration
commands and check their runtime paths when switching builds. User approval
and actual event delivery require separate evidence.

Check custom paths, unmanaged link conflicts, preservation of private data,
rollback, damaged payloads and uninstall. Preserve the previous working
entry if verification fails. Never initialize the distribution as a project.

For interactive installer changes, let readline own the entire editable
prompt. Writing the label directly to stdout leaves the default prompt in
the editor, so Backspace can replace the label with `> `. Check redraws in
a real PTY after long lines wrap. Preserve piped answers and keep JSON,
non-terminal output, `NO_COLOR` and `TERM=dumb` free of color sequences.

## CI-only publishing

Official npm publishing must happen through `.github/workflows/publish.yml`.

Do not run `npm publish` or `pnpm publish` locally for official Trellis packages. Local machines may run `pnpm pack`, `release-preflight`, tests, lint, typecheck, and dry-run checks, but not package publication.

If a CI publish looks partial or inconsistent:

1. Inspect the GitHub Actions publish run.
2. Verify public npm visibility:
   ```bash
   npm view @mindfoldhq/trellis@<version> version dist-tags --json --registry=https://registry.npmjs.org/
   npm view @mindfoldhq/trellis-core@<version> version dist-tags --json --registry=https://registry.npmjs.org/
   ```
3. Fix the workflow or release scripts.
4. Re-run the CI path or move the tag after the fix when the same version is still the intended release artifact.

Do not compensate by publishing one missing package locally. That creates a release artifact without CI provenance and hides the workflow failure from the next release.

The publish workflow must verify both packages after publish with:

```bash
node packages/cli/scripts/release-preflight.js verify-npm --package all
```

---

## Version invariants

| Invariant | Rule |
|---|---|
| Shared version | `packages/cli/package.json` and `packages/core/package.json` must have the same `version`. |
| Shared tag | Git tag `v<version>` must match both package versions. |
| Shared npm dist-tag | `beta` for `-beta.N`, `rc` for `-rc.N`, `alpha` for `-alpha.N`, `latest` for GA. |
| Source dependency | CLI source depends on core with `workspace:*`. |
| Packed dependency | Published CLI package must depend on `@mindfoldhq/trellis-core` with the exact release version. |

`packages/cli/scripts/release-preflight.js` is the source of truth for these checks.

Required gates:

```bash
node packages/cli/scripts/release-preflight.js check-versions
node packages/cli/scripts/release-preflight.js verify-packed-cli
node packages/cli/scripts/release-preflight.js publish-plan
```

---

## Branch and release tracks

| Track | Branch pattern | Version pattern | npm tag | Notes |
|---|---|---|---|---|
| Stable | `main` | `X.Y.Z` | `latest` | Patch/minor/major GA releases. |
| Beta | `feat/vX.Y.Z-beta` or equivalent long-lived beta branch | `X.Y.Z-beta.N` | `beta` | Feature incubation. CLI and core both publish beta versions. |
| RC | release candidate branch or the stabilized beta branch | `X.Y.Z-rc.N` | `rc` | Pre-GA validation. CLI and core both publish rc versions. |
| GA promotion | stable release branch / `main` | `X.Y.Z` | `latest` | Promote the release candidate to the latest npm tag. |

A new beta cycle starts from the current stable/release baseline and uses the next minor or major version, for example `0.6.0-beta.0` after `0.5.x`. It does not continue an older beta line after that line has moved to RC or GA.

Stable fixes normally flow from `main` to beta/rc by cherry-pick. Beta-only features do not flow back to `main` by cherry-pick; rewrite them as stable-ready commits when needed.

---

## Docs-site snapshot

`docs-site/` is retained as a historical snapshot. Package releases do not require site lifecycle scripts, changelog pages, navigation updates, or site deployment. Only work on the site when explicitly requested.

---

## Repository ownership and pre-release commit scope

`docs-site/` and `marketplace/` are ordinary tracked directories in heap. Their changes are reviewed and committed in the main repository; no independent submodule push or pointer bump is needed. The CLI's default remote marketplace registry is a separate product behavior and is unchanged by repository ownership.

### Contract: preserve unrelated work when preparing a release

`stageAndCommitPreRelease(cwd)` in `packages/cli/scripts/pre-release-stage.js` stages eligible repository changes and creates the pre-release commit only when eligible staged changes exist. It uses root-anchored Git exclusions for `docs-site/`, `marketplace/`, and `.trellis/` both when adding files and when checking and committing them. This also preserves already-staged changes in the excluded paths. `commitVersionFiles(cwd, version)` scopes the later version commit to the CLI and core `package.json` files, so it cannot sweep those staged changes afterward. Both helpers run with `cwd=packages/cli`; unanchored `:!docs-site` patterns apply relative to that directory and do not protect the root path.

| Condition | Required result |
| --- | --- |
| Eligible CLI/core change plus dirty or staged excluded files | Commit only eligible changes; preserve excluded index and worktree changes. |
| Only excluded paths are dirty or staged | Create no pre-release commit. |
| Unrelated files remain staged during the version bump | Commit only the two package version files and leave unrelated staged changes intact. |
| The docs-site snapshot or release-specific pages are missing or stale | Package release gates do not inspect or require docs-site content. |

Use `test/scripts/pre-release-stage.integration.test.ts` with temporary Git repositories to cover the CLI subdirectory cwd, prior staged and unstaged excluded changes, untracked files, and no-op behavior. `test/scripts/release-without-docs.integration.test.ts` exercises the release gates without a docs-site directory or external effects.

```sh
# Wrong when called from packages/cli: exclusions are relative to that directory.
git add -A -- ':!docs-site' ':!marketplace' ':!.trellis'

# Correct: anchor exclusions at the Git worktree root and scope the commit too.
git add -A -- ':(top,exclude)docs-site' ':(top,exclude)marketplace' ':(top,exclude).trellis'
git commit -m 'chore: pre-release updates' -- ':(top,exclude)docs-site' ':(top,exclude)marketplace' ':(top,exclude).trellis'
```

Before the 2026-12 migration these paths were submodules; historical commits can still contain their old Git links and may require the original submodule objects when checking out those commits. The current tree does not. A v0.6.4 release previously failed because its marketplace gitlink referred to an unpushed submodule commit.

### Contract: the pre-release sweep MUST exclude `.trellis/`

The pre-release `git add` in `release.js` (the `chore: pre-release updates`
commit) **must** exclude `.trellis/` from its pathspec, alongside `docs-site`
and `marketplace`:

```js
stageAndCommitPreRelease(CLI_DIR);
```

`.trellis/tasks/` is not gitignored, so a blanket `git add -A` sweeps in any
dirty in-progress task dirs, workspace journal drafts, and runtime artifacts
that happen to be present in the release session. Staging `.trellis/` is only
ever allowed through `common/safe_commit.py`'s precise allowlist (see the
"unscoped `.trellis` staging" bug class in `script-conventions.md`) — never
through a release-time blanket stage.

> **Incident note (2026-06, #303).** A `release.js` pre-release `git add -A`
> that excluded only `docs-site`/`marketplace` swept 6 unrelated in-progress
> community-governance task files into the pre-release commit twice
> (`5ee43ecc`, `ec123deb`). The maintainer had to `git rm --cached` three
> times (`d66405d9`, `81960120`, `3c3219cf`) before finally tracking the
> drafts to stop the bleed (`e83233c9`). The same staging-scope defect also
> lives in `add_session.py` (the #303 body) and in ad-hoc human/AI
> `git add -A`. This contract exists so the release route can never re-open
> that escape hatch. See `script-conventions.md` → "Absolute prohibition:
> never blanket-stage" for the full bug-class writeup.

---

## Manifest continuity across branches

Each release branch maintains its own `packages/cli/src/migrations/manifests/<version>.json`. The CLI update logic walks the manifest chain between `fromVersion` and `toVersion`, so every published version that a user can upgrade through must have a local manifest on the release branch.

When a stable patch manifest is missing from a beta branch:

```bash
git show main:packages/cli/src/migrations/manifests/<version>.json \
  > packages/cli/src/migrations/manifests/<version>.json
git add packages/cli/src/migrations/manifests/<version>.json
git commit -m "chore: restore manifest <version> from main"
```

Restore published manifests deliberately. Do not auto-merge whole manifest directories across release branches, because branch-specific manifests can mention files that do not exist on the other branch.

---

## Release command sequence

The root release scripts delegate to the CLI package:

```bash
pnpm release
pnpm release:beta
pnpm release:rc
pnpm release:promote
```

`packages/cli/scripts/release.js` runs:

1. `check-manifest-continuity`
2. core tests
3. CLI tests
4. pre-release commit excluding `docs-site`, `marketplace`, and `.trellis`
5. `bump-versions.js <type>` to update both package versions together
6. `release-preflight check-versions`
7. version commit with the version string as the commit message
8. git tag `v<version>`
9. push branch and tags
10. GitHub Actions publish workflow builds, tests, packs, publishes, and verifies both packages

The release script does not publish locally. The pushed tag is what starts official npm publication.

---

## Publish workflow sequence

`.github/workflows/publish.yml` runs on `v*` tag push and GitHub Release publication. It is idempotent for reruns on the same tag.

Required order:

1. install dependencies
2. `release-preflight check-versions --require-tag`
3. `pnpm typecheck`
4. `pnpm test`
5. `pnpm build`
6. `release-preflight verify-packed-cli`
7. `release-preflight publish-plan --github`
8. publish `@mindfoldhq/trellis-core` if missing
9. publish `@mindfoldhq/trellis` if missing
10. `release-preflight verify-npm --package all`

Core publishes first because the CLI package depends on the exact core version in the packed artifact.

---

## Artifact verification for release-claimed assets

Any changelog, docs page, or marketplace entry that says a feature is "bundled",
"installed automatically", or "included with Trellis" must be verified against
the built package artifact, not only against the source tree.

Before tagging a release that adds or changes a bundled template, skill,
workflow, hook, script, or generated platform asset:

1. Run the CLI build.
2. Run `npm pack --dry-run --json` from `packages/cli/` and check the expected
   `dist/templates/**` paths are present.
3. Use the built binary (`node packages/cli/bin/trellis.js`) in a fresh temp
   git repository and run the user-facing command that should install the
   asset.
4. Check both the generated files and `.trellis/.template-hashes.json` for the
   expected paths.
5. Run `heap update --yes` from the temp repository and confirm it
   reports the project is already up to date.

This gate is required when docs are updated before or separately from the code
branch that actually adds the distributable files. A source file existing on
another branch, in `marketplace/`, or in `docs-site/` is not evidence that
the npm package contains it.

Example for a built-in multi-file skill:

```bash
pnpm --filter @mindfoldhq/trellis build

cd packages/cli
npm pack --dry-run --json | grep 'dist/templates/common/bundled-skills/<skill>/SKILL.md'
cd ../..

tmpdir=$(mktemp -d /tmp/trellis-release-smoke-XXXXXX)
printf '{"name":"trellis-smoke","version":"0.0.0"}\n' > "$tmpdir/package.json"
git -C "$tmpdir" init -q
(
  cd "$tmpdir"
  node /path/to/Trellis/packages/cli/bin/trellis.js init -u smoke --yes --claude --codex
  test -f .claude/skills/<skill>/SKILL.md
  test -f .agents/skills/<skill>/SKILL.md
  grep -q '<skill>' .trellis/.template-hashes.json
  heap update --yes
)
```

---

## Pre-release checklist

- [ ] Worktree is clean except intentional release changes.
- [ ] Relevant coding specs have been read.
- [ ] Manifest exists for the target version.
- [ ] `node packages/cli/scripts/release-preflight.js check-versions` passes.
- [ ] `node packages/cli/scripts/release-preflight.js verify-packed-cli` passes.
- [ ] Release-claimed bundled assets are verified in `npm pack --dry-run --json` and a fresh temp-directory `trellis init` / `heap update --yes` smoke test.
- [ ] `pnpm lint && pnpm typecheck && pnpm test` pass or the blocker is recorded.
- [ ] Breaking releases include `migrationGuide` and `aiInstructions` in the manifest.
- [ ] Official package publication is left to CI.

---

## Cross-references

- Core/CLI code ownership and package boundaries: `trellis-core-sdk.md`
- Manifest format and migration types: `migrations.md`
- Native dependency policy: `quality-guidelines.md`
