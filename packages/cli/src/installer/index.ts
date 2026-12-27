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
  showChanges,
  showPlatforms,
  showWarning,
} from "./display.js";
import { discoverInstallation, type Installation } from "./discovery.js";
import { developmentBindings } from "./takeover.js";
import { apply, destination, intact, replacementFor } from "./install.js";
import { stat, integrations, shells } from "./storage.js";

const help = `Heap offline installer
install.sh [--inspect|--upgrade|--repair|--rollback|--manage|--uninstall]
  [--prefix PATH] [--bin-dir PATH] [--integrations auto|codex,claude,opencode|none]
  [--shell bash|zsh|bash,zsh|none] [--takeover-dev] [--yes] [--json]
Use --yes to confirm non-interactively. Default: CLI only.
--takeover-dev transfers a verified development link and selected bindings.
--manage replaces only the specified integration or shell selection.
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
      prefix: option,
      "bin-dir": option,
      integrations: option,
      shell: option,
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
  if (!json) console.log(command("Heap offline installer"), incoming.version);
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
    if (target !== null) console.log("    →", shortPath(target));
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
  showSource("Heap on PATH", onPath);
  const defaultBin = path.join(home, ".local/bin");
  const initial = discoverInstallation(
    home,
    path.join(absolute(values["bin-dir"] ?? defaultBin, home), "heap"),
  );
  if (initial.executable !== onPath.executable)
    showSource("Existing entry", initial);
  report.shell = process.env.SHELL ?? null;
  if (!pythonOk) warnings.push("Python 3.9+ required");
  if (!git) warnings.push("Git missing from PATH");
  const interactive = !json && !values.yes && action !== "inspect";
  // Node's dumb-terminal raw mode passes DEL through as a path character.
  // Leave erase and echo to the terminal driver in canonical mode instead.
  const tty = process.stdin.isTTY && process.stdout.isTTY;
  const terminal = !!tty && process.env.TERM !== "dumb";
  const reader = interactive
    ? createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal,
      })
    : undefined;
  let interrupted = false;
  reader?.on("SIGINT", () => {
    interrupted = true;
    console.log();
    reader.close();
  });
  // Keep one iterator for answers arriving together (paste or pipe).
  const lines = reader?.[Symbol.asyncIterator]();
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
  try {
    if (!selected.length && interactive && !takeover) {
      showActions(actions);
      const choice = await ask("Choose", "install");
      action = actions[Number(choice) - 1] ?? choice;
      if (!actions.includes(action)) throw new Error("Unknown action");
    }
    if (
      interactive &&
      (values.prefix === undefined || values["bin-dir"] === undefined)
    )
      heading("Directories");
    const prefix = absolute(
      values.prefix ??
        (await ask("Program directory", path.join(home, ".local/opt/heap"))),
      home,
    );
    const rawBin =
      values["bin-dir"] ??
      (interactive
        ? await ask("Executable directory", path.join(home, ".local/bin"))
        : undefined);
    let bin = rawBin === undefined ? undefined : absolute(rawBin, home);
    Object.assign(report, {
      action,
      prefix,
      binDir: bin ?? path.join(home, ".local/bin"),
      platforms,
    });
    let loc = destination(payload, home, prefix, bin, action);

    while (true) {
      const source = discoverInstallation(home, loc.entry);
      Object.assign(report, {
        binDir: loc.binDir,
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
      const advice = loc.old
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
            ? "Managed link conflict"
            : "Command already exists · " + source.kind,
        );
        if (loc.old)
          console.log("  The links differ from the installation receipt.");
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
      if (!interactive || action !== "install")
        throw new Error(json ? loc.conflict + ". " + advice : advice);
      const candidate = replacementFor(loc);
      if (loc.old) {
        console.log("  For a parallel install, choose a new");
        console.log("  program and executable directory.");
      }
      console.log("  Press Enter to keep the existing command.");
      if (!loc.old) console.log("  Type change to install alongside it.");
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
      if (!["change", "change directory"].includes(choice) || loc.old)
        throw new Error("No changes made. " + advice);
      bin = absolute(
        await ask("Executable directory", path.join(home, ".local/heap-bin")),
        home,
      );
      loc = destination(payload, home, prefix, bin, action);
    }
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
    if (action === "inspect" || interactive) checkHosts(loc.old);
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
      showPlatforms(platforms);
      heading("Installation");
      console.log(
        "  Login shell:",
        path
          .basename(process.env.SHELL ?? "unknown")
          .replace(/[\p{Cc}\p{Cf}]/gu, "?"),
      );
      if (prior)
        console.log(
          "  Installed:",
          prior.version,
          previousBuild ?? "unknown build",
        );
      else console.log("  No managed installation at this prefix");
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
        next_steps: [
          ...(!pythonOk ? ["Install Python 3.9+"] : []),
          ...(!git ? ["Install Git and put it on PATH"] : []),
          ...(action === "uninstall"
            ? ["Keep ~/.heap for private knowledge."]
            : [
                ...(!(process.env.PATH ?? "").split(":").includes(loc.binDir)
                  ? ["Add " + loc.binDir + " to PATH"]
                  : []),
                ...(state
                  ? [
                      "Run heap --version and heap probe in your project.",
                      ...ids.map(
                        (id) =>
                          "Run heap " +
                          (shells.includes(id) ? "shell" : "integration") +
                          " doctor " +
                          id,
                      ),
                      ...(ids.includes("codex")
                        ? [
                            "Review and approve Codex hooks in /hooks, then start a fresh session.",
                          ]
                        : []),
                      ...(ids.some((id) => shells.includes(id))
                        ? ["Open a new terminal."]
                        : []),
                    ]
                  : ["Run install.sh and confirm the selected changes."]),
              ]),
        ],
        installed: !!state,
        version: state?.versions[0].version ?? null,
        current: state?.versions[0].id ?? null,
        binDir: loc.binDir,
        executable: loc.entry,
        integrations: ids.filter((id) => integrations.includes(id)),
        shells: ids.filter((id) => shells.includes(id)),
      });
    };
    summarize(loc.old);
    if (inspectionAdvice) report.next_steps = inspectionAdvice;
    const showPaths = (): void => {
      console.log("  Program:   ", shortPath(prefix));
      showEntry(
        "Executable:",
        loc.entry,
        action === "inspect" || action === "uninstall"
          ? linkTarget(loc.entry)
          : loc.target,
      );
    };
    if (action === "inspect") {
      if (!json) {
        heading("Installation");
        showPaths();
        console.log("  Package build:", incoming.buildId);
        console.log(
          "  Node:",
          process.versions.node,
          " Python:",
          version ?? "missing",
          " Git:",
          git ? "found" : "missing",
        );
        console.log("  Managed:", managed.join(", ") || "none");
        console.log("  Use --inspect --json for details.");
      }
      return;
    }
    if (json && !values.yes) throw new Error("Use --yes to confirm changes");
    if (
      action === "uninstall" &&
      (values.integrations !== undefined || values.shell !== undefined)
    )
      throw new Error("Uninstall removes all managed integrations");
    const choose = async (
      group: string[],
      raw: string | undefined,
      prompt: string,
    ): Promise<string[]> => {
      const existing = managed.filter((id) => group.includes(id));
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
        if (group === integrations) {
          heading("Integrations");
          console.log("  Separate hosts with commas:");
          console.log("  " + integrations.join(", "));
          console.log("  Or enter auto, none or keep.");
        } else {
          heading("Shell");
          console.log("  Separate shells with commas:");
          console.log("  " + shells.join(", ") + ", none or keep");
        }
        raw = await ask(
          prompt,
          !takeover && !loc.old && group === integrations && recommended.length
            ? recommended.join(",")
            : "keep",
        );
        if (raw === "keep") return existing;
      }
      if (raw === undefined) return existing;
      const ids =
        raw === "none"
          ? []
          : raw === "auto" && group === integrations
            ? platforms
                .filter((p) => p.supported && p.executable)
                .map((p) => p.id)
            : raw.split(",");
      if (ids.some((id) => !group.includes(id)))
        throw new Error("Unsupported selection: " + raw);
      return [...new Set([...(action === "manage" ? [] : existing), ...ids])];
    };
    const desired = [
      ...(await choose(integrations, values.integrations, "Hosts")),
      ...(await choose(shells, values.shell, "Shell")),
    ];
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
      showPaths();
      if (action !== "uninstall" && target)
        console.log(
          "  Target:    ",
          target.version,
          "BUILD_ID",
          target.buildId ?? "unknown",
        );
      showChanges(
        changes.map(displayValue),
        action === "install" ? "none (CLI only)" : "no host or shell changes",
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
    if (
      state &&
      onPath.executable &&
      onPath.executable !== loc.entry &&
      findExecutable("heap") !== loc.entry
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
                /heap (?:--version|probe|(?:integration|shell) doctor \w+)|\/hooks/g,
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
