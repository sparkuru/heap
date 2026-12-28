# Heap Pack contract

## 1. Scope
Use this guide for Pack discovery, configuration, installation, packaging and startup in Shared and External Private. Keep the selected project workflow and all task snapshots intact.

## 2. Commands
- `heap init --pack frontend-design` selects a bundled pack. An explicitly relative or absolute path selects local material.
- `heap pack add ./my-pack` adds a pack to a managed workspace. `heap pack status` reads back its location, guidance and local availability.
- `--install-deps` on init or add authorizes isolated dependencies of the selected pack. Never treat `-y`, project trust or an unrelated integration flag as install consent.

## 3. Data and ownership
A schema 1 pack.yaml declares id, version, description, workflow, capabilities and files. Only relative Markdown documents beneath the package root can be published next to the manifest at knowledge-root/packs/id/. Do not follow links, run pack commands, trust terminal control characters or resolve official ids against the checkout. A bundle includes the catalog from marketplace/packs in dist/packs/catalog. Distribution lookups must be independent of the development checkout.
Use a fixed capability registry with known versions and digests. Show the source, target and prerequisites before installation. Keep executable tools and browser state in a local isolated cache outside versioned knowledge. Installing a pack grants no permission to edit user configuration or register hooks.

## 4. Validation and failure
Reject invalid sources, unsafe paths and conflicting snapshots before publishing. Preserve previously installed dependencies on retry. Distinguish missing tools, failed installation and usable entry points. Missing browser verification must remain visible. No silent escalation to a global install.

## 5. Examples
A new frontend may use the entire package. A button edit can use only relevant design rules and a focused check. A progress question must not run the chain. Startup may advertise installed packs with a fixed hint, without loading untrusted documents or probing dependencies.

## 6. Verification
Run targeted Pack and startup tests. Exercise a copied, renamed pack, same-name shadowing, idempotence, refusal of changed files, partial install recovery and Private isolation in temporary projects. Verify a real browser action before claiming QA. Test the packaged CLI away from the repository.

## 7. Pitfalls
Shared project launchers serve runtime operations. Use the global CLI for pack status. Keep an explicit custom registry separate from Pack sources. Preserve legacy offline frontend guidance without enabling dependency installation.
