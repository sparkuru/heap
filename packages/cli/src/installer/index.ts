import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import {
  detect,
  inspectHosts,
  pythonVersion,
  findExecutable,
} from "./hosts.js";
import {
  command,
  displayPath,
  displayValue,
  outcome,
  heading,
  showActions,
  selectDirectory,
  selectHosts,
  showChanges,
  showPlatforms,
  showWarning,
} from "./display.js";
import { discoverInstallation, type Installation } from "./discovery.js";
import { developmentBindings } from "./takeover.js";
import { apply, destination, intact, replacementFor } from "./install.js";
import { stat, integrations, runtimePrefix } from "./storage.js";

const help = `Heap offline installer
install.sh [--inspect|--upgrade|--repair|--rollback|--manage|--uninstall]
  [--dir PATH | --prefix PATH --bin-dir PATH] [--integrations auto|codex,claude,opencode|none]
  [--takeover-dev] [--yes] [--json]
--dir installs PATH/heap and links ~/.local/bin/heap to it.
Heap appends the filename heap to the directory you enter.
Default: ~/.local/bin/heap, with runtime in ~/.heap/runtime.
Use --prefix and/or --bin-dir for the legacy layout.
Use --yes to confirm non-interactively. Default: CLI only.
--takeover-dev transfers a verified development link and selected bindings.
--manage replaces the integration selection specified by --integrations.
Host approval and actual delivery require separate verification.`;
const payload = fileURLToPath(new URL("../../", import.meta.url)).replace(
  /\/$/,
  "",
);
const actions = [
  "install",
  "upgrade",
  "repair",
  "rollback",
  "manage",
  "uninstall",
  "inspect",
];
const json = process.argv.slice(2).includes("--json");
const warnings: string[] = [];
const report: Record<string, unknown> = { warnings };
const flag = { type: "boolean" } as const;
const option = { type: "string" } as const;

function absolute(raw: string, home: string): string {
  if (
    !raw.trim() ||
    raw === "~" ||
    raw.startsWith("-") ||
    raw.split("/").includes("..")
  )
    throw new Error("Unsafe path: " + raw);
  return path.resolve(
    raw.startsWith("~/") ? path.join(home, raw.slice(2)) : raw,
  );
}

async function main(): Promise<void> {
  const { values, tokens } = parseArgs({
    tokens: true,
    options: {
      inspect: flag,
      upgrade: flag,
      repair: flag,
      rollback: flag,
      manage: flag,
      uninstall: flag,
      yes: flag,
      "takeover-dev": flag,
      json: flag,
      help: { ...flag, short: "h" },
      dir: option,
      prefix: option,
      "bin-dir": option,
      integrations: option,
    },
  });
  const names = tokens.flatMap((t) => (t.kind === "option" ? [t.name] : []));
  if (new Set(names).size !== names.length)
    throw new Error("Duplicate installer option");
  if (values.help) {
    report.help = help;
    if (!json) console.log(help);
    return;
  }
  const selected = names.filter((name) => actions.includes(name));
  if (selected.length > 1) throw new Error("Select one action");
  let action: string = selected[0] ?? "install";
  const takeover = values["takeover-dev"];
  if (takeover && action !== "install")
    throw new Error("--takeover-dev requires a new installation");
  const home = process.env.HOME;
  if (!home || !path.isAbsolute(home) || path.resolve(home) !== home)
    throw new Error("Set HOME to an absolute directory");
  const legacy = values.prefix !== undefined || values["bin-dir"] !== undefined;
  if (legacy && values.dir !== undefined)
    throw new Error("--dir cannot be combined with --prefix or --bin-dir");
  const defaultBin = path.join(home, ".local/bin");
  const runtime = runtimePrefix(home);
  const legacyPrefix = path.join(home, ".local/opt/heap");
  const hasReceipt = (dir: string): boolean =>
    !!stat(path.join(dir, ".heap-installer.json"));
  // Receipt presence routes the request only. destination validates ownership.
  const defaultPrefix =
    legacy ||
    (values.dir === undefined &&
      !hasReceipt(runtime) &&
      hasReceipt(legacyPrefix))
      ? legacyPrefix
      : runtime;
  const platforms = detect(home);
  const python = findExecutable("python3");
  const git = findExecutable("git");
  const version = pythonVersion(python);
  const [major, minor] = (version ?? "").split(".").map(Number);
  const pythonOk = major > 3 || (major === 3 && minor >= 9);
  report.prerequisites = {
    node: process.versions.node,
    python,
    pythonVersion: version,
    pythonOk,
    git,
    ready: pythonOk && !!git,
  };
  const incoming = {
    version: JSON.parse(
      fs.readFileSync(path.join(payload, "package.json"), "utf8"),
    ).version,
    buildId: fs.readFileSync(path.join(payload, "BUILD_ID"), "utf8").trim(),
  };
  report.incoming = incoming;
  if (!json) {
    console.log(
      command(
        action === "uninstall"
          ? "Heap global uninstall"
          : "Heap offline installer",
      ),
      incoming.version,
    );
    if (action !== "uninstall")
      console.log(
        "  Node:",
        process.versions.node,
        " Python:",
        version ?? "missing",
        " Git:",
        git ? "found" : "missing",
      );
  }
  const shortPath = (value: string): string =>
    displayValue(displayPath(value, home));
  function linkTarget(file: string | null): string | null {
    try {
      return file && stat(file)?.isSymbolicLink()
        ? fs.readlinkSync(file)
        : null;
    } catch {
      // PATH entries may disappear or become inaccessible during discovery.
      return null;
    }
  }
  const showEntry = (
    label: string,
    file: string,
    target: string | null,
  ): void => {
    console.log("  " + label, shortPath(file));
    if (target !== null && target !== file)
      console.log("    →", shortPath(target));
  };
  const onPath = discoverInstallation(home);
  report.pathInstallation = onPath;
  report.pathTarget = linkTarget(onPath.executable);
  const canSetup = (source: Installation): boolean =>
    ["standalone", "development", "managed"].includes(source.kind);
  const showSource = (label: string, source: Installation): void => {
    if (json || !source.executable || source.kind === "missing") return;
    heading(label + " · " + source.kind);
    showEntry("Command:", source.executable, linkTarget(source.executable));
    if (source.version)
      console.log("  Version:", source.version, source.buildId ?? "");
    if (canSetup(source))
      console.log(
        "  Configure integrations with " + command("heap setup") + ".",
      );
  };
  if (action !== "uninstall") showSource("Heap on PATH", onPath);
  const initial = discoverInstallation(
    home,
    path.join(absolute(values["bin-dir"] ?? defaultBin, home), "heap"),
  );
  if (action !== "uninstall" && initial.executable !== onPath.executable)
    showSource("Existing entry", initial);
  if (action !== "uninstall") {
    if (!pythonOk) warnings.push("Python 3.9+ required");
    if (!git) warnings.push("Git missing from PATH");
  }
  const interactive = !json && !values.yes && action !== "inspect";
  // Node's dumb-terminal raw mode passes DEL through as a path character.
  // Leave erase and echo to the terminal driver in canonical mode instead.
  const tty = process.stdin.isTTY && process.stdout.isTTY;
  const terminal = !!tty && process.env.TERM !== "dumb";
  let interrupted = false;
  function openReader(): ReturnType<typeof createInterface> {
    const input = createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal,
    });
    input.on("SIGINT", () => {
      interrupted = true;
      console.log();
      input.close();
    });
    return input;
  }
  // Keep one iterator for answers arriving together (paste or pipe).
  let reader = interactive ? openReader() : undefined;
  let lines = reader?.[Symbol.asyncIterator]();
  async function ask(
    label: string,
    fallback: string,
    hint = shortPath(fallback),
  ): Promise<string> {
    if (!reader || !lines) return fallback;
    let prompt = `${label} [${hint}]: `;
    if (tty && prompt.length >= process.stdout.columns) {
      console.log("  Default:", shortPath(fallback));
      prompt = label + ": ";
    }
    if (terminal) {
      // Readline must know the visible prompt to redraw wrapped input.
      reader.setPrompt(prompt);
      reader.prompt(true);
    } else if (tty) {
      process.stdout.write(prompt);
    } else {
      console.log(prompt.trimEnd());
    }
    const answer = await lines.next();
    if (interrupted) throw new Error("Cancelled");
    if (answer.done)
      throw new Error(
        "Confirmation required. Use --yes for unattended installation.",
      );
    return answer.value.trim() || fallback;
  }
  const chooseDirectory = async (raw: string): Promise<string> => {
    const dir = absolute(raw, home);
    if (path.basename(dir) !== "heap") return dir;
    const parent = path.dirname(dir);
    console.log(
      `  This will install Heap at ${shortPath(path.join(dir, "heap"))}.`,
    );
    console.log(`  Did you mean ${shortPath(dir)} instead?`);
    if (terminal) {
      reader?.close();
      const choice = await selectDirectory(shortPath(parent), shortPath(dir));
      reader = openReader();
      lines = reader[Symbol.asyncIterator]();
      return choice === 0 ? parent : dir;
    }
    console.log(`  1. Yes, use ${shortPath(parent)} (default)`);
    console.log(`  2. No, keep ${shortPath(dir)}`);
    const choice = await ask("Choice", "1", "1/2");
    if (/^(1|y|yes)$/i.test(choice)) return parent;
    if (/^(2|n|no)$/i.test(choice)) return dir;
    throw new Error("Invalid choice. Enter 1 or 2.");
  };
  try {
    if (
      !selected.length &&
      interactive &&
      !takeover &&
      values.dir === undefined &&
      (legacy || hasReceipt(defaultPrefix))
    ) {
      showActions(actions);
      const choice = await ask("Choose", "install");
      action = actions[Number(choice) - 1] ?? choice;
      if (!actions.includes(action)) throw new Error("Unknown action");
    }
    const prefix = absolute(
      values.prefix ??
        (interactive && legacy
          ? await ask("Program directory", legacyPrefix)
          : defaultPrefix),
      home,
    );
    const modern = prefix === runtime;
    if (modern && legacy && !hasReceipt(prefix))
      throw new Error("Use --dir to install with the managed ~/.heap/runtime");
    let installDir =
      values.dir === undefined ? undefined : absolute(values.dir, home);
    let bin =
      values["bin-dir"] === undefined
        ? undefined
        : absolute(values["bin-dir"], home);
    if (interactive && action === "install" && modern && !hasReceipt(prefix)) {
      if (!installDir) {
        heading("Installation");
        console.log("  Command: ~/.local/bin/heap");
        console.log("  Runtime: ~/.heap/runtime");
        console.log("  Heap will be installed as <directory>/heap.");
        // Switch key handlers synchronously on Enter. Awaiting ask first
        // would let readline consume arrows in the same input chunk.
        let pending: Promise<string> | undefined;
        if (terminal)
          reader?.once("line", (line) => {
            pending = chooseDirectory(line.trim() || defaultBin);
          });
        const raw = await ask("Install directory", defaultBin);
        installDir = await (pending ?? chooseDirectory(raw));
      } else installDir = await chooseDirectory(installDir);
    }
    if (interactive && legacy && !modern && !bin)
      bin = absolute(await ask("Executable directory", defaultBin), home);
    Object.assign(report, {
      action,
      prefix,
      binDir: bin ?? defaultBin,
      platforms,
    });
    let loc = destination(payload, home, prefix, bin, action, installDir);

    while (true) {
      const source = discoverInstallation(home, loc.entry);
      Object.assign(report, {
        binDir: loc.binDir,
        executable: loc.entry,
        launcher: loc.launcher,
        installation: source,
        linkTarget: linkTarget(loc.entry),
        plannedTarget: loc.target,
        conflict: loc.conflict ?? null,
      });
      if (
        source.executable !== initial.executable &&
        source.executable !== onPath.executable
      )
        showSource("Existing entry", source);
      if (takeover) {
        const candidate = replacementFor(loc, true);
        if (!candidate)
          throw new Error(
            "--takeover-dev requires a verified development link",
          );
        loc.replacement = candidate;
        report.backup = candidate.backup;
        if (!json) showEntry("Development:", loc.entry, candidate.link);
        break;
      }
      if (!loc.conflict) break;
      const advice = modern
        ? loc.old
          ? "Restore the original managed files before retrying."
          : "Keep existing files. For a parallel install use --prefix and --bin-dir."
        : loc.old
          ? "Keep the conflicting path. Restore the original managed links before --repair, or choose a new --prefix and --bin-dir."
          : "Keep the existing entry or choose another --bin-dir.";
      const conflictSteps = [advice];
      if (canSetup(source))
        conflictSteps.push(
          "Run heap setup with the existing Heap to configure it.",
        );
      report.next_steps = conflictSteps;
      if (!json) {
        heading(
          loc.old
            ? "Managed installation conflict"
            : source.kind === "missing"
              ? "Installation path conflict"
              : "Command already exists · " + source.kind,
        );
        if (loc.old)
          console.log("  The files differ from the installation receipt.");
        if (loc.old || source.kind === "missing")
          console.log("  " + displayValue(loc.conflict));
        if (source.kind !== "missing")
          showEntry("Existing:", loc.entry, linkTarget(loc.entry));
        if (action === "install") showEntry("Proposed:", loc.entry, loc.target);
        if (canSetup(source))
          console.log(
            "  Configure the existing Heap with " + command("heap setup") + ".",
          );
      }
      if (action === "inspect") {
        if (json) warnings.push(loc.conflict);
        else console.log("  " + advice);
        break;
      }
      if (
        !interactive ||
        action !== "install" ||
        (modern && source.kind === "missing")
      )
        throw new Error(json ? loc.conflict + ". " + advice : advice);
      const candidate = modern ? undefined : replacementFor(loc);
      if (modern) console.log("  " + advice);
      else if (loc.old) {
        console.log("  For a parallel install, choose a new");
        console.log("  program and executable directory.");
      }
      console.log("  Press Enter to keep the existing command.");
      if (!loc.old && !modern)
        console.log("  Type change to install alongside it.");
      if (candidate) {
        console.log("  Type replace to back up and switch the link.");
        console.log("  Backup:", shortPath(candidate.backup));
      }
      const choice = await ask("Choice", "keep");
      if (choice === "keep") {
        console.log("  Kept the existing command. No changes made.");
        return;
      }
      if (choice === "replace" && candidate) {
        loc.replacement = candidate;
        break;
      }
      if (!["change", "change directory"].includes(choice) || loc.old || modern)
        throw new Error("No changes made. " + advice);
      bin = absolute(
        await ask("Executable directory", path.join(home, ".local/heap-bin")),
        home,
      );
      loc = destination(payload, home, prefix, bin, action, installDir);
    }
    if (!loc.old && !["install", "inspect"].includes(action))
      throw new Error("No managed Heap installation");
    if (action === "rollback" && !loc.old?.versions[1])
      throw new Error("No previous version");
    const managed = Object.keys(loc.old?.managed ?? {});
    const prior = loc.old?.versions[0];
    const installedRoot = prior && path.join(loc.versions, prior.id);
    const checkHosts = (state: typeof loc.old): void => {
      const active = state?.versions[0];
      const root = active && path.join(loc.versions, active.id);
      const trusted = root && active && intact(root, active);
      if (active && !trusted)
        warnings.push("Installed runtime changed or missing. Use --repair.");
      inspectHosts(
        platforms,
        home,
        pythonOk ? python : null,
        trusted ? root : payload,
        state?.managed ?? {},
        !!trusted,
      );
    };
    if (action === "inspect" || (interactive && action !== "uninstall"))
      checkHosts(loc.old);
    let previousBuild = prior?.buildId;
    if (
      prior &&
      !prior.buildId &&
      installedRoot &&
      intact(installedRoot, prior)
    ) {
      const file = path.join(installedRoot, "BUILD_ID");
      if (stat(file)?.isFile())
        previousBuild = fs.readFileSync(file, "utf8").trim();
    }
    report.previous = prior
      ? { version: prior.version, buildId: previousBuild ?? null }
      : null;
    if (!json) {
      if (action !== "uninstall") showPlatforms(platforms);
      if (action === "inspect" || prior) heading("Installation");
      if (prior)
        console.log(
          "  Installed:",
          prior.version,
          previousBuild ?? "unknown build",
        );
      else if (action === "inspect")
        console.log("  No managed installation at this prefix");
    }
    if (
      action !== "uninstall" &&
      !(process.env.PATH ?? "").split(":").includes(loc.binDir)
    )
      warnings.push("Add to PATH: " + loc.binDir);
    if (
      action === "inspect" &&
      loc.old &&
      (!stat(loc.current) ||
        !stat(loc.entry) ||
        (loc.launcher && !stat(loc.launcher)) ||
        !stat(path.join(loc.versions, loc.old.versions[0].id, "bin/heap")))
    )
      warnings.push("Missing link. Use --repair.");
    const inspectionAdvice =
      action === "inspect" ? report.next_steps : undefined;
    const summarize = (state: typeof loc.old): void => {
      const ids = Object.keys(state?.managed ?? {});
      Object.assign(report, {
        buildId:
          state?.versions[0].buildId ??
          (state && state.versions[0].id === prior?.id
            ? previousBuild
            : null) ??
          null,
        next_steps:
          action === "uninstall"
            ? state
              ? ["Confirm removal with --yes or run interactively."]
              : ["User data in ~/.heap and project files were preserved."]
            : [
                ...(!pythonOk ? ["Install Python 3.9+"] : []),
                ...(!git ? ["Install Git and put it on PATH"] : []),
                ...(!(process.env.PATH ?? "").split(":").includes(loc.binDir)
                  ? ["Add " + loc.binDir + " to PATH"]
                  : []),
                ...(state
                  ? [
                      "Run heap --version and heap probe in your project.",
                      ...ids.map((id) => "Run heap integration doctor " + id),
                      ...(ids.includes("codex")
                        ? [
                            "Review and approve Codex hooks in /hooks, then start a fresh session.",
                          ]
                        : []),
                    ]
                  : ["Run install.sh and confirm the selected changes."]),
              ],
        installed: !!state,
        version: state?.versions[0].version ?? null,
        current: state?.versions[0].id ?? null,
        binDir: loc.binDir,
        executable: loc.entry,
        integrations: ids,
      });
    };
    summarize(loc.old);
    if (inspectionAdvice) report.next_steps = inspectionAdvice;
    const showPaths = (): void => {
      if (loc.launcher) {
        console.log("  Runtime:", shortPath(prefix));
        console.log("  Executable:", shortPath(loc.launcher));
        if (loc.entry === loc.launcher) return;
      } else console.log("  Program:   ", shortPath(prefix));
      showEntry(
        loc.launcher ? "Command:" : "Executable:",
        loc.entry,
        (action === "inspect" && !!loc.old) || action === "uninstall"
          ? linkTarget(loc.entry)
          : loc.target,
      );
    };
    if (action === "inspect") {
      if (!json) {
        showPaths();
        console.log("  Package build:", incoming.buildId);
        console.log("  Managed:", managed.join(", ") || "none");
        console.log("  Use --inspect --json for details.");
      }
      return;
    }
    if (action === "uninstall" && values.integrations !== undefined)
      throw new Error("Uninstall removes all managed integrations");
    const chooseIntegrations = async (): Promise<string[]> => {
      let raw = values.integrations;
      if (
        raw === undefined &&
        interactive &&
        ["install", "manage"].includes(action)
      ) {
        const recommended = platforms
          .filter(
            (p) => p.supported && p.executable && p.integration === "absent",
          )
          .map((p) => p.id);
        heading("Integrations");
        const defaults =
          !modern && !takeover && !loc.old ? recommended : managed;
        if (terminal) {
          reader?.close();
          const chosen = await selectHosts(
            integrations,
            defaults,
            action === "manage" ? [] : managed,
          );
          reader = openReader();
          lines = reader[Symbol.asyncIterator]();
          return chosen;
        }
        console.log("  Separate hosts with commas:", integrations.join(", "));
        console.log("  Or enter auto, none or keep.");
        raw = await ask("Hosts", defaults.join(",") || "keep");
        if (raw === "keep") return managed;
      }
      if (raw === undefined) return managed;
      const ids =
        raw === "none"
          ? []
          : raw === "auto"
            ? platforms
                .filter((p) => p.supported && p.executable)
                .map((p) => p.id)
            : raw.split(",");
      if (ids.some((id) => !integrations.includes(id)))
        throw new Error("Unsupported selection: " + raw);
      return [...new Set([...(action === "manage" ? [] : managed), ...ids])];
    };
    const desired = await chooseIntegrations();
    if (loc.replacement?.development) {
      loc.bindings = developmentBindings(home, loc.replacement.link, desired);
      report.transfers = Object.keys(loc.bindings.managed);
    }
    const after = action === "uninstall" ? [] : desired;
    const changes = [...new Set([...managed, ...after])].map((id) => {
      if (!after.includes(id)) return "remove " + id;
      if (loc.bindings?.managed[id]) return "transfer " + id;
      if (!managed.includes(id)) return "add " + id;
      return (
        (["upgrade", "repair", "rollback"].includes(action)
          ? "update "
          : "keep ") + id
      );
    });
    if (loc.replacement)
      changes.unshift(
        "Back up " +
          displayPath(loc.entry, home) +
          " to " +
          displayPath(loc.replacement.backup, home) +
          " and replace the link",
      );
    report.changes = changes;
    if (json && !values.yes) throw new Error("Use --yes to confirm changes");
    // setup confirmed a specific delta before spawning this process. Bind
    // it to loc.old, which apply checks again under the installer lock.
    const reviewed = process.env.HEAP_SETUP_REVIEWED_CHANGES;
    if (
      action === "manage" &&
      reviewed !== undefined &&
      reviewed !==
        changes
          .filter((item) => !item.startsWith("keep "))
          .sort()
          .join(",")
    )
      throw new Error("Configuration changed. Retry heap setup.");
    if (!json) {
      const target =
        action === "rollback"
          ? loc.old?.versions[1]
          : prior && ["manage", "install"].includes(action)
            ? prior
            : incoming;
      heading("Review: " + action);
      if (action === "uninstall") {
        console.log("  Remove managed versions, receipt and command files");
        showPaths();
        console.log(
          "  Keep user data in ~/.heap, project files and unrelated host settings.",
        );
      } else showPaths();
      if (["upgrade", "repair", "rollback"].includes(action))
        console.log("  Keep command paths and user data in ~/.heap.");
      if (action !== "uninstall" && target)
        console.log(
          "  Target:    ",
          target.version,
          "BUILD_ID",
          target.buildId ?? "unknown",
        );
      showChanges(
        changes.map(displayValue),
        action === "install" ? "none (CLI only)" : "no host changes",
      );
      if (interactive) console.log();
    }
    if (
      interactive &&
      !/^(y|yes)$/i.test(await ask("Confirm changes?", "N", "y/N"))
    )
      throw new Error("Cancelled");
    if (!pythonOk && action !== "uninstall")
      throw new Error("Python 3.9+ required");
    process.umask(0o077);
    const state = apply(loc, action, desired, warnings);
    summarize(state);
    report.platforms = detect(home);
    const firstOnPath = state && findExecutable("heap");
    if (
      state &&
      firstOnPath &&
      firstOnPath !== loc.entry &&
      firstOnPath !== state.launcher
    )
      warnings.push(
        "Another heap is first on PATH. Use " +
          loc.entry +
          " directly or put " +
          loc.binDir +
          " first.",
      );

    if (!json) {
      console.log(
        "\n" +
          outcome(
            "ok",
            `Heap ${action} complete ${state?.versions[0].version ?? ""}`.trimEnd(),
          ),
      );
      for (const step of report.next_steps as string[]) {
        // PATH advice is already emitted as a warning on stderr.
        if (step !== "Add " + loc.binDir + " to PATH")
          console.log(
            "  " +
              step.replace(
                /heap (?:--version|probe|integration doctor \w+)|\/hooks/g,
                command,
              ),
          );
      }
    }
  } finally {
    reader?.close();
  }
}

try {
  await main();
  report.success = true;
} catch (error) {
  report.success = false;
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
  if (!json)
    console.error(
      process.stderr.isTTY
        ? outcome("error", displayValue(String(report.error)))
        : displayValue(String(report.error)),
    );
}
if (json) console.log(JSON.stringify(report));
else
  for (const warning of warnings) {
    const home = process.env.HOME;
    showWarning(
      displayValue(home ? warning.replace(home + "/", "~/") : warning),
    );
  }
