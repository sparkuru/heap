import type { Command } from "commander";
import {
  ancestor,
  changes,
  checkRoot,
  compare,
  digest,
  dirtyPaths,
  resolveCommit,
  reviewContext,
} from "../utils/fork-git.js";
import {
  checkTask,
  decision,
  entry,
  intent,
  ledger,
  type Entry,
} from "../utils/fork-store.js";

type Options = Record<string, string | boolean>;
function parseIntent(options: Options): ReturnType<typeof intent.parse> {
  const data = intent.parse(options);
  if (data.task) checkTask(data.task);
  if (data.category && !data.reason)
    throw new Error("Category requires --reason");
  if (data.category === "temporary" && !data.exitCondition)
    throw new Error("Temporary changes require --exit-condition");
  return data;
}

export function runFork(
  command: string,
  options: Options = {},
  id?: string,
): unknown {
  checkRoot();
  const { history, append } = ledger();
  const origin = history[0];
  const local = resolveCommit("HEAD");
  if (command === "init") {
    if (
      typeof options.base !== "string" ||
      typeof options.upstream !== "string"
    )
      throw new Error("Missing refs");
    const baseRef = String(options.base),
      ref = String(options.upstream);
    const base = resolveCommit(baseRef),
      upstream = resolveCommit(ref);
    ancestor(base, local);
    ancestor(base, upstream);
    if (origin) {
      if (
        origin.type === "init" &&
        origin.base === base &&
        origin.ref === ref &&
        origin.version === options.version
      )
        return origin;
      throw new Error("Fork origin already recorded");
    }
    return append({
      type: "init",
      base,
      baseRef,
      ref,
      local,
      upstream,
      version: options.version as string | undefined,
    });
  }
  if (origin?.type !== "init") throw new Error("Run heap fork init first");
  const upstream = resolveCommit(origin.ref);
  const tips = { local, upstream };
  const reversed = [...history].reverse();
  const latest = reversed[0];
  ancestor(latest.local, local);
  ancestor(latest.upstream, upstream);
  const captures = history.filter((e) => e.type === "capture");
  if (command === "capture") {
    const data = parseIntent(options);
    const last = captures.at(-1)?.local ?? origin.base;
    const annotation = Object.keys(data).length ? data : undefined;
    const dirty = dirtyPaths();
    if (
      last === local &&
      (!annotation ||
        captures.some(
          (e) =>
            e.local === local &&
            digest(e.annotation ?? null) === digest(annotation),
        ))
    )
      return { local, changes: [], dirty };
    return {
      ...append({
        type: "capture",
        ...tips,
        changes: changes(last, local),
        annotation,
      }),
      dirty,
    };
  }
  const sync = reversed.find((e) => e.type === "sync-point");
  const start = sync
    ? { local: sync.local, upstream: sync.upstream }
    : { local: origin.base, upstream: origin.base };
  const decisions = history.filter((e) => e.type === "decide");
  const current = new Map(decisions.map((e) => [e.id, e]));
  const report = reversed.find((e) => e.type === "review");
  const pending = (items: { id: string }[]): string[] =>
    items
      .filter((item) => {
        const result = current.get(item.id)?.decision.result;
        return result !== "verified" && result !== "stopped";
      })
      .map((item) => item.id);
  if (command === "review") {
    const delta = changes(start.upstream, upstream);
    const context = reviewContext(history, delta, origin.base);
    const event: Entry = {
      type: "review",
      ...tips,
      start,
      ...compare(changes(start.local, local), delta, local, context.missing),
      dirty: dirtyPaths(),
    };
    if (!report || digest(report) !== digest(entry.parse(event))) append(event);
    return {
      ...event,
      items: event.items.map((item) => ({
        ...item,
        priorDecisions: decisions.filter(
          (d) =>
            d.id !== item.id && context.byPath.get(item.change.path)?.has(d.id),
        ),
      })),
      origin,
      sync: sync ?? null,
      pending: pending(event.items),
      decisions,
      annotations: captures
        .filter((e) => e.annotation)
        .map((e) => ({ commit: e.local, ...e.annotation })),
      guidance:
        "Manually reassess prior decisions before restoring deleted features. No automatic approval. Candidates sample up to 12 latest local paths per latest upstream path. Missing intent is unknown. Check prior decisions, interfaces, callers and tests even without overlap. Records never grant permission.",
    };
  }
  if (
    command === "sync-point" &&
    options.confirm === true &&
    sync?.local === local &&
    sync.upstream === upstream
  )
    return sync;
  if (
    report?.local !== local ||
    report.upstream !== upstream ||
    digest(report.start) !== digest(start) ||
    digest(report.dirty) !== digest(dirtyPaths())
  )
    throw new Error("Missing or stale report. Run heap fork review");
  const open = pending(report.items);
  if (command === "sync-point") {
    if (options.confirm !== true || open.length)
      throw new Error(
        "Explicit --confirm and resolution of every pending item required",
      );

    return append({ type: "sync-point", ...tips });
  }
  if (
    command !== "decide" ||
    !id ||
    !report.items.some((item) => item.id === id)
  )
    throw new Error("Unknown review item");
  parseIntent(options);
  const data = decision.parse({
    ...options,
    commit: options.commit ? resolveCommit(String(options.commit)) : undefined,
  });
  if (data.commit) ancestor(data.commit, local);
  const prior = current.get(id);
  const phase = data.result
    ? "outcome"
    : options.confirm
      ? "approved"
      : "proposed";
  const event: Entry = { type: "decide", id, ...tips, phase, decision: data };
  if (prior && digest(entry.parse(event)) === digest(prior)) return prior;
  if (!open.includes(id)) throw new Error("Already resolved");
  if (phase === "approved" && !data.scope)
    throw new Error("Approval requires --scope");
  if (phase === "proposed" && data.scope)
    throw new Error("Scope requires --confirm");
  if (phase === "outcome") {
    if (
      options.confirm ||
      prior?.phase !== "approved" ||
      prior.upstream !== upstream ||
      prior.decision.action !== data.action ||
      prior.decision.scope !== data.scope ||
      !data.evidence
    )
      throw new Error(
        "Outcome requires separate prior approval, matching scope and action, and --evidence",
      );
    if (data.action === "defer" && data.result !== "deferred")
      throw new Error("Deferred items must remain open");
    if (
      data.result === "verified" &&
      !["keep", "drop"].includes(data.action) &&
      !data.commit
    )
      throw new Error("Verified integration requires --commit");
  }
  return append(event);
}

export function registerForkCommand(program: Command): void {
  const fork = program
    .command("fork")
    .description("Review local fork history without integrating changes");
  function execute(command: string, options: Options, id?: string): void {
    try {
      console.log(JSON.stringify(runFork(command, options, id), null, 2));
    } catch (error) {
      program.error(
        error instanceof Error && error.name === "Error"
          ? error.message
          : "Invalid fork input or storage. Check options and ledger.",
      );
    }
  }
  function annotate(cmd: Command): Command {
    return cmd
      .option("--task <dir>", "Task under .heap/tasks")
      .option("--category <kind>", "long-term, temporary or rejected")
      .option(
        "--exit-condition <text>",
        "When a temporary change can be removed",
      );
  }
  fork
    .command("init")
    .requiredOption("--base <ref>")
    .requiredOption("--upstream <local-ref>")
    .option("--version <label>", "Original fork version")
    .action((opts: Options) => execute("init", opts));
  annotate(
    fork
      .command("capture")
      .description("Capture history and annotate HEAD only")
      .option("--reason <text>"),
  ).action((opts: Options) => execute("capture", opts));
  fork.command("review").action(() => execute("review", {}));
  annotate(
    fork
      .command("decide <id>")
      .requiredOption(
        "--action <choice>",
        "merge, keep, adapt, replace, rewrite, drop or defer",
      )
      .requiredOption("--reason <text>"),
  )
    .option("--confirm", "Record explicit approval for this item")
    .option("--scope <text>", "Approved scope, repeat for outcome")
    .option("--result <status>", "verified, failed, deferred or stopped")
    .option("--commit <ref>", "Local integration commit")
    .option("--evidence <text>")
    .option("--alternative <text>")
    .action((item: string, opts: Options) => execute("decide", opts, item));
  fork
    .command("sync-point")
    .option("--confirm", "Confirm reviewed tips")
    .action((opts: Options) => execute("sync-point", opts));
}
