# Configurator Shared Helpers

How `packages/cli/src/configurators/shared.ts` is structured: what it exports, what each helper guarantees, and when a platform configurator should reach for shared logic vs. write its own.

For per-platform integration mechanics (which directory each platform writes, which hooks each one registers), see `platform-integration.md`. This spec only covers the cross-cutting helpers.

---

## Overview

`configurators/shared.ts` exists to keep the six built-in per-platform configurators in `AI_TOOLS` from independently re-implementing the same byte-for-byte rendering, write, and prelude-injection logic. Drift between configurators reliably becomes a bug:

- If two platforms render `{{PYTHON_CMD}}` differently, `trellis update`'s template-hash compare reports a phantom diff after every install.
- If two configurators that both write into `.agents/skills/` resolve `{{CMD_REF}}` per-platform, the last writer wins and clobbers the other (see `platform-integration.md` "Rule: `.agents/skills/` writes use `resolvePlaceholdersNeutral()`").
- If a platform's file set is described in two places, the two descriptions disagree and `trellis update` silently stops managing whichever file only one of them names (see "Template maps" below).

A helper belongs in `shared.ts` when (a) two or more configurators need the same behavior **or** (b) a single configurator needs the helper in **both** the init write path and the update collect path — putting it in shared.ts forces both to call the same code.

A helper does **not** belong in `shared.ts` when it encodes a single platform's layout (e.g. Codex TOML agents or OpenCode plugin JSON). Those stay in the per-platform configurator.

---

## Public helper roster

### Python command resolution

`configurators/shared.ts:setResolvedPythonCommand` — called once by `commands/init.ts` after probing the host (`python` / `python3` / `py -3`). All subsequent renders pick up the resolved value.

`configurators/shared.ts:resetResolvedPythonCommand` — test helper. Unit tests that exercise rendering without going through init must call this in `beforeEach`/`afterEach` to avoid leaking module state between cases.

`configurators/shared.ts:getPythonCommandForPlatform` — returns the resolved command if init has run; otherwise the static default (`python` on Windows, `python3` elsewhere). The optional `platform` arg exists solely for unit tests; production callers must not pass it (passing it bypasses the resolved cache).

`configurators/shared.ts:replacePythonCommandLiterals` — line-wise replace of literal `python3` with the resolved command, **excluding shebang lines** (`#!`). Idempotent; no-op when the resolved command is `python3`. Applied to whole template maps so raw `.py`, `.toml`, and `.md` content gets the right command on Windows. `renderTemplateMap` applies it to every entry of a map for init and update.

### Placeholder substitution

`configurators/shared.ts:resolvePlaceholders` — the standard renderer. Resolves `{{PYTHON_CMD}}`, `{{CMD_REF:name}}`, `{{EXECUTOR_AI}}`, `{{USER_ACTION_LABEL}}`, `{{CLI_FLAG}}`, plus conditional blocks `{{#FLAG}}…{{/FLAG}}` / `{{^FLAG}}…{{/FLAG}}` for `AGENT_CAPABLE` and `HAS_HOOKS`. Cleans up consecutive blank lines left by removed conditionals. Without a `TemplateContext` it only resolves `{{PYTHON_CMD}}` (legacy mode for `settings.json`, `hooks.json`, etc.).

`configurators/shared.ts:resolvePlaceholdersNeutral` — same set of placeholders, but renders `{{CMD_REF:name}}` as `` `name` (Trellis command) `` instead of substituting the platform's command prefix. Use this whenever the rendered file is destined for `.agents/skills/`. Codex and dsh both write common workflow skills there; platform-specific rendering would make shared files differ and let the last writer overwrite the other.

### Template wrapping

`configurators/shared.ts:wrapWithSkillFrontmatter` — prefixes a resolved skill body with `---\nname: <name>\ndescription: "<desc>"\n---\n\n`. Description comes from the module-private `SKILL_DESCRIPTIONS` registry, keyed by the bare skill name (the `trellis-` prefix is stripped before lookup). Throws when the description is missing — this is intentional: a skill that ships without a description fails the AI auto-trigger matcher silently in production, so we fail loudly at init.

`configurators/shared.ts:wrapWithCommandFrontmatter` provides name and description for command palette entries. `wrapWithOmpFrontmatter` uses the same `COMMAND_DESCRIPTIONS` registry and optional argument hints for Oh My Pi. Skill descriptions remain separate because they serve the AI matcher.

### High-level template resolvers

These return `ResolvedTemplate[]` (`{ name, content }`) and are the canonical entry points for configurators. Use them; do **not** stitch `getCommandTemplates() + resolvePlaceholders + wrapWithSkillFrontmatter` by hand in a configurator — that re-implements the filter and skip rules and is how drift creeps in.

`configurators/shared.ts:resolveCommands` — returns command templates as plain commands (no frontmatter), used by built-in native command surfaces such as Claude Code, OpenCode, Copilot and Oh My Pi. It filters out `start.md` only on `agentCapable && hasHooks` platforms. OpenCode, Codex and dsh have `hasHooks=false` in their template context and retain a manual start entry.

`configurators/shared.ts:resolveSkills` — returns the 5 single-file workflow skills (`brainstorm`, `before-dev`, `check`, `break-loop`, `update-spec`) wrapped with skill frontmatter and platform-specific `{{CMD_REF}}` rendering. Claude Code, Copilot, OpenCode and Oh My Pi write these to their own skill roots.

`configurators/shared.ts:resolveSkillsNeutral` — same 5 skills, but uses `resolvePlaceholdersNeutral`. Use this for any skill set destined for `.agents/skills/`.

`configurators/shared.ts:resolveAllAsSkills` — folds command templates and workflow skills into `trellis-` skills. dsh selects its session-boundary commands from this set for `.dsh/skills/`. `start` is filtered only when `agentCapable && hasHooks`.

`configurators/shared.ts:resolveAllAsSkillsNeutral` — same, but neutral. Codex writes this set to `.agents/skills/`; dsh writes the shared workflow skills using `resolveSkillsNeutral` and its command entrypoints under `.dsh/skills/`. Shared workflow files must stay byte-identical.

`configurators/shared.ts:resolveBundledSkills` — resolves multi-file built-in skills (`trellis-channel`, `trellis-meta`, `trellis-session-insight`, `trellis-spec-bootstrap` — everything under `templates/common/bundled-skills/`) into `ResolvedSkillFile[]`. Each entry has a POSIX-relative path under the skill name (e.g. `trellis-meta/references/core/template-pipeline.md`). Bundled `SKILL.md` already owns its frontmatter — this helper does **not** wrap it. Pass the result to `collectSkillTemplates()` as its third argument; omitting it drops every bundled skill from that platform.

### Map builders

These build the `Map<relPath, content>` that a `collect<Platform>Templates()` returns. See "Template maps" below for why that map is the only place a platform's file set may be written down.

`configurators/shared.ts:collectSkillTemplates(skillsRoot, skills, bundledSkills?)` — single-file workflow skills as `<skillsRoot>/<name>/SKILL.md`, plus any bundled skill files at their relative paths under `<skillsRoot>/`.

`configurators/shared.ts:collectBothTemplates(ctx, cmdPath, skillRoot, wrapCmd?)` — generic helper for a command surface plus a skill root; no retained configurator currently calls it.

`configurators/shared.ts:collectSharedHooks(hooksPath, platform)` — shared Python hooks from `templates/shared-hooks/` registered for the platform, keyed under `hooksPath`. The inclusion list comes from `SHARED_HOOKS_BY_PLATFORM` and is checked against hook configuration by `shared-hooks.test.ts`.

`configurators/shared.ts:renderTemplateMap(files)` — applies `replacePythonCommandLiterals` to every value of a map. The one place the Windows rewrite runs; `writeTemplateMap` and `collectPlatformTemplates` both go through it, which is what makes their bytes equal by construction rather than by discipline.

`configurators/shared.ts:writeTemplateMap(cwd, files)` — renders through `renderTemplateMap`, then writes every entry under `cwd`, creating parent directories. Map keys are split on `/` (`shared.ts:560`), which is why keys must be POSIX — the guide's `toPosix`-at-the-boundary rule is now load-bearing for the write path, not just the hash dictionary. Idempotent.

### Pull-based prelude (class-2 platforms)

`configurators/shared.ts:SubAgentType` — `"implement" | "check"`. `research` is intentionally excluded — research doesn't depend on an active task; it traverses the spec tree.

`configurators/shared.ts:buildPullBasedPrelude` — returns the standard "Required: Load Trellis Context First" block. Copilot uses it where hooks cannot inject the sub-agent prompt. The prelude reads `Active task: <path>` from the dispatch prompt, falls back to `task.py current --source`, and asks the user if neither supplies a task. Codex carries a separate marker-gated fallback in its agent templates.

`configurators/shared.ts:detectSubAgentType` — returns `"implement"` / `"check"` / `null` from a filename like `trellis-implement.md`. Strips `.md`, `.toml`, `.prompt.md`. Returns `null` for `trellis-research` and unknown names — they skip the prelude.

`configurators/shared.ts:injectPullBasedPreludeMarkdown` — inserts the prelude after a markdown agent's YAML frontmatter, or prepends it if there's no frontmatter.

`configurators/shared.ts:injectPullBasedPreludeToml` — inserts the prelude inside Codex's `developer_instructions = """` block. No-op if the regex doesn't match (defensive — Codex agents always have `developer_instructions`, but if a future agent skips it, the prelude is simply omitted rather than corrupting TOML).

`configurators/shared.ts:applyPullBasedPreludeMarkdown` — apply over a list of `AgentContent`. Convenience wrapper used by class-2 markdown configurators; agents whose `name` doesn't resolve to `implement`/`check` pass through unchanged.

`configurators/shared.ts:applyPullBasedPreludeToml` — TOML equivalent for Codex.

Apply the transform where the agent entries are added to the map, so both init and update inherit it from one description. `collectCopilotTemplates` does this for Copilot agents.

### Copilot frontmatter normalization

`configurators/shared.ts:normalizeCopilotMarkdownAgents` — Copilot's `tools:` frontmatter uses a different vocabulary (`read` / `edit` / `search` / `execute` / `web` / `exa/*`) than the canonical Claude vocabulary. The helper rewrites that line in the `getAllAgents()` → `normalizeCopilotMarkdownAgents` → `applyPullBasedPreludeMarkdown` chain that feeds `collectCopilotTemplates`.

The internal `mapLegacyToolToCopilot` table is the source of truth for the mapping; if Copilot ever extends its tool vocabulary, edit that switch and add a regression test.

---

## Template maps — a platform's file set, described once

### 1. Scope / Trigger

A platform used to be described twice: `configure<Platform>()` wrote its files to disk and `collectTemplates` returned the same set as a map for `trellis update` to diff. Two descriptions of one thing disagree eventually, and a one-sided edit ships silently — 0.5.5 wrote `.agents/skills/trellis-start/SKILL.md` from `configureCodex` with no matching `collectTemplates` entry, so upgraders' `trellis update` deleted the old skill dir and never regenerated the new one (`migrations/manifests/0.5.7.json`).

There is now exactly one description. This section is the contract for it, and it is a *code-spec* trigger on two counts: the per-category write helpers that let a configurator enumerate files a second time were deleted, and the init/update agreement is a cross-layer contract enforced by a test rather than by types.

### 2. Signatures

```typescript
// configurators/<platform>.ts — the required export, one per platform
export function collect<Platform>Templates(): Map<string, string>;

// configurators/<platform>.ts — only when a residual exists
export function configure<Platform>(
  cwd: string,
  options?: PlatformConfigureOptions,
): Promise<void>;

// configurators/index.ts:58 — registry entry shape
interface PlatformFunctions {
  configure: (cwd: string, options?: PlatformConfigureOptions) => Promise<void>;
  collectTemplates?: () => Map<string, string>;
}

// configurators/index.ts:75 — derives `configure` from the map
function fromTemplates(
  collectTemplates: () => Map<string, string>,
): PlatformFunctions;

// configurators/shared.ts:538 / :555 — the render and write halves
export function renderTemplateMap(files: Map<string, string>): Map<string, string>;
export function writeTemplateMap(cwd: string, files: Map<string, string>): Promise<void>;

// configurators/index.ts:208 / :220 — the two consumers
export function configurePlatform(id: AITool, cwd: string, options?: PlatformConfigureOptions): Promise<void>;
export function collectPlatformTemplates(id: AITool): Map<string, string> | undefined;
```

### 3. Contracts

**Map key** — a POSIX relative path from the project root, config-dir prefix included (`.claude/settings.json`, `.agents/skills/trellis-check/SKILL.md`). Never absolute, never backslashed: `writeTemplateMap` splits on `/` to build the target path, and the same string is the hash key in `.template-hashes.json`, so a Windows-shaped key would produce a different manifest on Windows than on macOS. A configurator that builds keys from `path.join` must pass them through `toPosix` first — see `guides/cross-platform-thinking-guide.md` → "Logical key vs filesystem path".

**Map value** — the file's final content *before* the `python3` → `python` rewrite. Do not call `replacePythonCommandLiterals` per entry; `renderTemplateMap` does it for the whole map on both paths.

**`collectTemplates` purity** — it takes no `cwd`, and that is deliberate: it cannot read or write the project, so `trellis update` gets the same answer whatever the project looks like. It may read bundled templates off the package's own directory (`claude.ts`, `opencode.ts` walk theirs).

**`configure` derivation** — `fromTemplates(collect…)` gives `configure = (cwd) => writeTemplateMap(cwd, collect…())`. OpenCode, Copilot, dsh and Oh My Pi use it.

**Residual** — a reason to spell out both fields. A residual is work that survives *after* the shared writer and cannot be expressed as a path→content pair. It must not restate the file list. Two retained configurators have residuals:

| Platform | Residual | Why a map can't carry it |
|---|---|---|
| `claude-code` | `--with-statusline` adds `.claude/hooks/statusline.py` and replaces the `settings.json` entry (`claude.ts:146-153`) | Per-init flag; `collectTemplates` has no parameter, and an entry there would force-install the statusline on projects that opted out |
| `codex` | `ensureDir(.codex/skills)` (`codex.ts:206`) | An intentionally empty directory — a user extension point with no file in it |

`codex` also post-processes the map with `preserveCodexAgentModelKeys(cwd, files)` before writing. That is a map transform, not a residual: it reads `cwd` so it cannot live in `collectTemplates`, but `update.ts:921` runs the same function over its own rendered map, so the two still agree. Note the ordering — `configureCodex` renders *before* preserving (`codex.ts:197`) so the preserved user keys are grafted onto exactly the bytes update compares against.

**Nothing else may decide what a platform installs.** No second directory walk, no additional write inside `configure`, no "and also copy this one file" in `commands/init.ts`. Migrations still name specific paths — that is their job (deleting or renaming files a *previous* version installed) and it is a different question from what the current version installs. Tests may assert specific paths; they must not be the source of them.

### 4. Validation & Error Matrix

Every row is a build failure, not a runtime one. All live in `test/configurators/platforms.test.ts` unless noted.

| Condition | Failure |
|---|---|
| `configure` writes a path `collectTemplates` doesn't hold | "configurePlatform writes no file collectTemplates does not describe, for every platform" — unless the path is in `CONFIGURE_ONLY_PATHS` |
| `collectTemplates` holds a path `configure` doesn't write | "configurePlatform writes collected templates byte-for-byte for every platform" |
| Contents differ between the two | same test, byte compare |
| Contents differ only under `setResolvedPythonCommand("python")` | "configurePlatform and collectTemplates agree under Windows python rendering" — the case a macOS/Linux run cannot see, because the rewrite is a no-op there |
| `configure` creates an empty directory | "created empty directories not named in `CONFIGURE_ONLY_EMPTY_DIRS`" |
| Running `configure` twice changes any byte | "`<id>` is not idempotent" |
| Platform declared in `SHARED_HOOKS_BY_PLATFORM` but its config template never invokes the hook | `test/templates/shared-hooks.test.ts` — see `platform-integration.md` |
| Registry entry omits `collectTemplates` | No failure. `collectPlatformTemplates` returns `undefined`, `trellis update` skips the platform, and `getConfiguredPlatforms` can never detect it. Silent, which is why every platform has one today |

Two exemptions exist, both named constants with a comment:

- `CONFIGURE_ONLY_PATHS = {".claude/hooks/statusline.py"}` — opt-in only, kept out of `collectTemplates` on purpose and separately locked by `regression.test.ts` "[statusline-opt-in] statusline.py is not in claude's collected templates". **Known, deliberately unfixed consequence**: init records the file in `.template-hashes.json`, then `pruneOrphanManifestKeys` drops it as an orphan (it is in neither `collectTemplates` nor a migration), so an opted-in user's statusline is frozen after their first `trellis update` and left behind by `trellis uninstall`.
- `CONFIGURE_ONLY_EMPTY_DIRS = { codex: [".codex/skills"] }` — the one empty directory.

### 5. Good / Base / Bad Cases

- **Good** — a new platform ships `collect<Platform>Templates()` and one `fromTemplates(...)` line in `PLATFORM_FUNCTIONS`. `configure` is derived; `trellis update` tracks every file from the first release; nothing can drift because there is nothing to drift from.
- **Base** — `configureCodex` writes the collected map, then creates the empty `.codex/skills` user extension directory, which a file map cannot express.
- **Bad** — `configure` opens its own `writeFile` for "just one more file". The file is absent from the collector, so update cannot consistently track or refresh it. This caused the 0.5.5 Codex drift, and the reverse assertion catches that shape.

### 6. Tests Required

When you add or change a platform's file set:

1. `test/configurators/platforms.test.ts` — the four whole-registry assertions in §4 cover it automatically; they derive the platform list from `PLATFORM_IDS`, so a new platform is covered the moment it is registered. **Do not add a per-platform copy of them.**
2. `test/templates/<platform>.test.ts` — assert the *content* of what the platform emits (which agents, which commands, correct frontmatter). Assertion point: the resolver output, not the map, so a rename in the map doesn't silently pass.
3. If the change adds a residual, add a test that exercises it directly — assertion point is the residual's own effect (a directory exists / a file is present / stderr matched), never the file set, which the registry-wide tests already own.
4. If a path must be exempt from the parity oracle, add it to `CONFIGURE_ONLY_PATHS` or `CONFIGURE_ONLY_EMPTY_DIRS` **with a comment stating why and what the consequence is**. A silently weakened assertion is how the two-description bug survived three releases.

### 7. Wrong vs Correct

#### Wrong

```typescript
// configurators/foo.ts
export async function configureFoo(cwd: string): Promise<void> {
  for (const agent of getAllAgents()) {
    await writeFile(path.join(cwd, ".foo/agents", `${agent.name}.md`), agent.content);
  }
  await writeFile(path.join(cwd, ".foo/config.json"), getConfig());
}

export function collectFooTemplates(): Map<string, string> {
  const files = new Map<string, string>();
  for (const agent of getAllAgents()) {
    files.set(`.foo/agents/${agent.name}.md`, agent.content);
  }
  return files;                       // config.json described nowhere
}
```

The file set is written down twice. `config.json` is on disk but absent from the collector, so `trellis update` cannot consistently track or refresh it.

#### Correct

```typescript
// configurators/foo.ts — the only description
export function collectFooTemplates(): Map<string, string> {
  const files = new Map<string, string>();
  for (const agent of getAllAgents()) {
    files.set(`.foo/agents/${agent.name}.md`, agent.content);
  }
  files.set(".foo/config.json", resolvePlaceholders(getConfig()));
  return files;
}

// configurators/index.ts
foo: fromTemplates(collectFooTemplates),
```

No `configureFoo` at all. If Foo later needs a residual, it grows a `configureFoo` that calls `writeTemplateMap(cwd, collectFooTemplates())` **and then** does the residual — it never re-lists the files.

---

## Placeholder substitution semantics

Resolution happens **at template-write time** (`trellis init`, `trellis update`). There are no runtime placeholders — by the time a hook script or agent definition is written to disk, every `{{…}}` is gone.

### Substitution table

| Placeholder | Source | Resolved by | Notes |
|-------------|--------|-------------|-------|
| `{{PYTHON_CMD}}` | `getPythonCommandForPlatform()` | `resolvePlaceholders`, `resolvePlaceholdersNeutral`, `replacePythonCommandLiterals` (line-wise, applied additionally on every write) | Init resolves once after probing host; tests must `resetResolvedPythonCommand()` |
| `{{CMD_REF:name}}` | `ctx.cmdRefPrefix` | `resolvePlaceholders` (per-platform) / `resolvePlaceholdersNeutral` (`` `name` (Trellis command) ``) | Use neutral form for any `.agents/skills/` write |
| `{{EXECUTOR_AI}}` | `ctx.executorAI` | both renderers | Description of the AI executor for prompt prose |
| `{{USER_ACTION_LABEL}}` | `ctx.userActionLabel` | both renderers | UI label, e.g. "in chat" |
| `{{CLI_FLAG}}` | `ctx.cliFlag` | both renderers | E.g. `claude`, `codex`, used in `--platform` examples |
| `{{#AGENT_CAPABLE}}…{{/AGENT_CAPABLE}}` | `ctx.agentCapable` | both renderers | Block kept iff true |
| `{{^AGENT_CAPABLE}}…{{/AGENT_CAPABLE}}` | `ctx.agentCapable` | both renderers | Block kept iff false |
| `{{#HAS_HOOKS}}…{{/HAS_HOOKS}}` | `ctx.hasHooks` | both renderers | Block kept iff true |
| `{{^HAS_HOOKS}}…{{/HAS_HOOKS}}` | `ctx.hasHooks` | both renderers | Block kept iff false |

Adding a new placeholder requires three changes — the regex constant at the top of `shared.ts`, a substitution in `resolvePlaceholders`, and the same in `resolvePlaceholdersNeutral`. Forgetting the neutral renderer is a silent bug for any platform writing into `.agents/skills/`.

### Conditional block cleanup

After conditional blocks are stripped, both renderers run `RE_BLANK_LINES = /\n{3,}/g` → `\n\n` to collapse the empty regions that removed blocks leave behind. This means templates can use `{{#FLAG}}…{{/FLAG}}` separated from surrounding prose by blank lines without producing 5-line gaps when the flag is false.

---

## Cross-configurator invariants

Configurators must respect these. They are not enforced by types; tests in `test/configurators/` and `test/regression.test.ts` catch most violations.

- **A platform's file set is described once.** `collect<Platform>Templates()` is that description; `configure` writes it. See "Template maps" above for the retained residuals and the parity oracle that enforces agreement in both directions.
- **`replacePythonCommandLiterals` runs once per map, in `renderTemplateMap`.** Both `writeTemplateMap` (init) and `collectPlatformTemplates` (update) go through it, so the rewrite cannot land on one path only. Additional rewriting is idempotent but normally unnecessary.
- **`.agents/skills/` writes use `resolvePlaceholdersNeutral`.** See `platform-integration.md` "Rule: `.agents/skills/` writes use `resolvePlaceholdersNeutral()`". Per-platform skill roots (`.claude/skills/`, `.opencode/skills/`, etc.) keep using `resolvePlaceholders`.
- **Copilot agent definitions carry the pull-based prelude.** `applyPullBasedPreludeMarkdown` adds it to `trellis-implement` and `trellis-check` (research is intentionally exempt). Codex uses its own marker-gated fallback when native context injection is unavailable.
- **`start.md` is filtered only on `agentCapable && hasHooks` platforms.** `filterCommands` is private; `resolveCommands` / `resolveAllAsSkills` / `resolveAllAsSkillsNeutral` apply it. The filter keeps `start` when `hasHooks=false` (Codex, OpenCode, dsh), allowing manual workflow loading. Configurators must not bypass the resolvers and call `getCommandTemplates()` directly or duplicate the filtering rule.
- **Skill / command descriptions live in `SKILL_DESCRIPTIONS` / `COMMAND_DESCRIPTIONS`.** Adding a workflow skill or palette command requires adding the description here; the wrapper helpers throw at init if the description is missing.
- **Bundled skills already own frontmatter.** `wrapWithSkillFrontmatter` must not be applied to `resolveBundledSkills` output. `collectSkillTemplates` takes bundled files as a separate third argument for this reason.
- **Hooks dir entries come from `collectSharedHooks(hooksPath, platform)`.** The `platform` arg drives the per-platform inclusion list from `SHARED_HOOKS_BY_PLATFORM` — configurators must not pass an arbitrary file list of their own, because that table is also what `shared-hooks.test.ts` checks the platform's hook config against.

---

## Boundaries

`configurators/shared.ts` does not:

- **Encode platform-specific layout.** Where each platform writes (`.claude/`, `.codex/`, `.opencode/`, etc.) is decided by the per-platform configurator. Shared helpers take a `dir` argument and don't compute it.
- **Read user input.** Init prompts, `--user`, `--force` flags, project-type detection — all in `commands/init.ts` and the platform configurator's body.
- **Touch the network.** No template fetching; no version probing. Everything operates on bundled templates loaded from `templates/common/index.ts` and `templates/shared-hooks/index.ts`.
- **Mutate the registry.** `types/ai-tools.ts:AI_TOOLS` is read-only from this file. Adding a platform updates the registry first, then the configurator file consumes it.
- **Decide capability flags.** `agentCapable` / `hasHooks` come from the `TemplateContext` constructed in `configurators/index.ts`; shared helpers only read them.
- **Touch user-owned spec content.** `.trellis/spec/`, `.trellis/.developer`, `.trellis/tasks/`, `.trellis/workspace/`, `.trellis/.current-task` are protected paths owned by `commands/update.ts` migration logic, not by configurators.
- **Cache anything other than the resolved Python command.** The single piece of module state (`resolvedPythonCommand`) exists because init runs once and configurators are called repeatedly afterward. Anything else with cross-call lifetime belongs at the `commands/init.ts` call site, not here.

---

## Common pitfalls

### Adding platform-specific behavior to `shared.ts`

Wrong:

```typescript
// In shared.ts
export function wrapClaudeAgent(name: string, content: string): string {
  return `---\nname: ${name}\ntype: claude-agent\n---\n${content}`;
}
```

Correct: that wrapping belongs in `configurators/claude.ts:configureClaude`. Only promote helpers to `shared.ts` when a second configurator needs them.

### Forgetting the neutral renderer for `.agents/skills/`

Wrong:

```typescript
// In configurators/codex.ts
files.set(".agents/skills/check/SKILL.md", resolvePlaceholders(tmpl, ctx));
```

Correct:

```typescript
files.set(".agents/skills/check/SKILL.md", resolvePlaceholdersNeutral(tmpl, ctx));
```

Or call `resolveSkillsNeutral(ctx)` / `resolveAllAsSkillsNeutral(ctx)`. The neutral renderer makes byte-identity hold across platforms that target the same path.

### Re-listing a platform's files inside `configure`

Wrong:

```typescript
export async function configureFoo(cwd: string): Promise<void> {
  await writeTemplateMap(cwd, collectFooTemplates());
  // "just one more file"
  await writeFile(path.join(cwd, ".foo/extra.json"), getExtra());
}
```

Correct: put `.foo/extra.json` in `collectFooTemplates()` and delete the extra write. A residual runs *after* the writer and does something a `Map<path, content>` cannot express — it never adds a file. See "Template maps" above; the parity oracle in `test/configurators/platforms.test.ts` fails on this exact shape.

### Calling `getCommandTemplates()` directly in a configurator

Wrong:

```typescript
for (const cmd of getCommandTemplates()) {   // includes start.md unconditionally
  files.set(`.foo/commands/${cmd.name}.md`, cmd.content);
}
```

Correct:

```typescript
for (const cmd of resolveCommands(ctx)) {
  files.set(`.foo/commands/${cmd.name}.md`, cmd.content);
}
```

`resolveCommands` filters `start` only for `agentCapable && hasHooks` platforms and runs `resolvePlaceholders`. Direct iteration re-introduces `start` on platforms that don't need it (hook-bearing ones) and skips placeholder resolution.

### Forgetting `replacePythonCommandLiterals` in a write outside a template map

Platform configurators can't hit this any more — everything they emit goes through `renderTemplateMap`. It still applies to writers that don't produce a platform map, `configurators/workflow.ts` being the one in the tree.

Wrong:

```typescript
// configurators/workflow.ts — writing .trellis/ content directly
await writeFile(path.join(cwd, PATHS.WORKFLOW_GUIDE_FILE), workflowMd);
```

Correct:

```typescript
await writeFile(
  path.join(cwd, PATHS.WORKFLOW_GUIDE_FILE),
  replacePythonCommandLiterals(workflowMd),
);
```

If init writes `python3` but the host is Windows where `python3` doesn't exist, the script silently fails at runtime. The rewrite is idempotent, so calling it on content that will also pass through `renderTemplateMap` is harmless.

### Missing skill / command description

Wrong: adding a new skill template under `templates/common/skills/foo.md` without registering its description.

Correct: edit `SKILL_DESCRIPTIONS` in `configurators/shared.ts` to add the new entry, then add a regression test asserting `wrapWithSkillFrontmatter("trellis-foo", "...")` does not throw. The throw at init time is the safety net that prevents shipping a skill the AI matcher can never trigger.

### Applying prelude to research

Wrong:

```typescript
// In collectCopilotTemplates, by hand
for (const agent of agents) {
  agent.content = injectPullBasedPreludeMarkdown(agent.content, "implement");
}
```

This applies the prelude even to `trellis-research`, which doesn't have an active task to load. Correct: use `applyPullBasedPreludeMarkdown(agents)` — `detectSubAgentType` returns `null` for research, so the helper passes it through unchanged.

### Class-1 platform calling `applyPullBasedPreludeMarkdown`

Wrong: a hook-inject platform such as Claude Code running `applyPullBasedPreludeMarkdown` on its agent definitions.

Correct: hook-inject platforms inject context via `inject-subagent-context.py` (or OpenCode's plugin). Adding the prelude to the agent definition duplicates the context payload — once via the hook prompt mutation and once via the agent's startup self-load. Only class-2 platforms apply the prelude.

### Reading `process.platform` directly inside a configurator helper

Wrong:

```typescript
// In a per-platform configurator
const pythonCmd = process.platform === "win32" ? "python" : "python3";
```

Correct:

```typescript
const pythonCmd = getPythonCommandForPlatform();
```

`process.platform` ignores the resolved-cache that init populates. On a Windows host where init resolved to `py -3`, the wrong form writes `python` literally and fails at runtime.

### Caching at module scope

Wrong: adding a second module-level `let` in `shared.ts` to memoize anything other than the resolved Python command.

Correct: configurators are called from `configurators/index.ts:configurePlatform` and `configurators/index.ts:collectPlatformTemplates`. Pass derived values through arguments. The only module state in this file is `resolvedPythonCommand`, and that exists because init runs in a separate process boundary from the configurator-driven test runs that exercise rendering without init.

---

## Test conventions

Most behavior here is covered by:

- `test/configurators/index.test.ts` — exercises `resolvePlaceholders`, `resolvePlaceholdersNeutral`, conditional blocks, `start` filtering, `wrapWithSkillFrontmatter` throw-on-missing-description.
- `test/configurators/platforms.test.ts` — the whole-registry `configure` ⟷ `collectTemplates` parity oracle (both directions, both rendering modes, empty dirs, idempotency) plus per-platform content checks.
- `test/regression.test.ts` — historical issue gates: pull-based prelude alignment between write/collect (issue #225); `.agents/skills/` neutral rendering byte-identity; Codex `trellis-start` skill present after both init and update.
- `test/templates/<platform>.test.ts` — that the relevant resolver returns the expected set for each platform.

When adding a new helper to `shared.ts`:

1. Add a unit test in `test/configurators/index.test.ts` exercising the contract directly (input → output, error cases, idempotency).
2. If the helper produces map entries, nothing extra is needed for init/update parity — the oracle in `platforms.test.ts` already covers every platform in both directions. Add a regression test only for behavior the oracle cannot see, e.g. content that is correct on both paths but wrong.
3. If the helper introduces a new placeholder, extend `resolvePlaceholders` and `resolvePlaceholdersNeutral` together; the test suite for `test/configurators/index.test.ts` includes "neutral renderer parity" cases that catch single-renderer additions.
4. If the helper changes the rendered output of an existing template, run `pnpm test` and visually confirm the diff in the platform integration tests; failure usually points at a missing transform on one side of the init/update pair.

When removing a helper:

- Delete uses in every configurator first (`grep -r "helperName" packages/cli/src/configurators/`), then remove from `shared.ts`. Removing from `shared.ts` first leaves stale call sites that compile if the import survives — TypeScript only catches the bare reference, not a removed export with the same name accidentally re-introduced later.
- Run `pnpm typecheck` after removal, then `pnpm test` — type errors usually appear before test failures here because every configurator imports `shared.ts` directly.
