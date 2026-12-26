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
import { apply, destination, intact } from "./install.js";
import { stat, integrations, shells } from "./storage.js";

const help = `Heap offline installer
install.sh [--inspect|--upgrade|--repair|--rollback|--manage|--uninstall]
  [--prefix PATH] [--bin-dir PATH] [--integrations auto|codex,claude,opencode|none]
  [--shell bash|zsh|none] [--yes] [--json]
Use --yes to confirm non-interactively. Default: CLI only.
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
  if (!json)
    console.log("Package", incoming.version, "BUILD_ID", incoming.buildId);
  report.shell = process.env.SHELL ?? null;
  if (!pythonOk) warnings.push("Python 3.9+ required");
  if (!git) warnings.push("Git missing from PATH");
  const interactive = !json && !values.yes && action !== "inspect";
  const reader = interactive
    ? createInterface({ input: process.stdin, output: process.stdout })
    : undefined;
  const lines = reader?.[Symbol.asyncIterator]();
  async function ask(prompt: string, fallback: string): Promise<string> {
    if (!lines) return fallback;
    process.stdout.write(prompt + " [" + fallback + "]: ");
    const answer = await lines.next();
    if (!answer || answer.done)
      throw new Error(
        "Confirmation required. Use --yes for unattended installation.",
      );
    return answer.value.trim() || fallback;
  }
  try {
    if (!json) {
      for (const p of platforms)
        console.log(
          p.id,
          p.executable ?? "CLI missing",
          p.configured ? "config present" : "no config",
          p.supported ? "user integration" : "project only",
        );
      console.log(
        "Host approval and delivery unknown. Login shell:",
        process.env.SHELL ?? "unknown",
      );
    }
    if (!selected.length && interactive) {
      const choice = await ask(
        actions.map((name, i) => `${i + 1}) ${name}`).join("  "),
        "install",
      );
      action = actions[Number(choice) - 1] ?? choice;
      if (!actions.includes(action)) throw new Error("Unknown action");
    }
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
    const bin = rawBin === undefined ? undefined : absolute(rawBin, home);
    Object.assign(report, {
      action,
      prefix,
      binDir: bin ?? path.join(home, ".local/bin"),
      platforms,
    });
    const loc = destination(payload, home, prefix, bin);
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
      if (prior)
        console.log(
          "Installed",
          prior.version,
          "BUILD_ID",
          previousBuild ?? "unknown",
        );
      else console.log("No existing installation");
      for (const p of platforms)
        if (p.integration) console.log(p.id, "Heap integration", p.integration);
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
    if (action === "inspect") {
      if (!json) console.log(JSON.stringify(report, null, 2));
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
        raw = await ask(
          prompt,
          !loc.old && group === integrations && recommended.length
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
      if (
        ids.some((id) => !group.includes(id)) ||
        (group === shells && ids.length > 1)
      )
        throw new Error("Unsupported selection: " + raw);
      return [...new Set([...(action === "manage" ? [] : existing), ...ids])];
    };
    const desired = [
      ...(await choose(
        integrations,
        values.integrations,
        "Integrations (auto, codex,claude,opencode or none)",
      )),
      ...(await choose(shells, values.shell, "Shell (bash, zsh or none)")),
    ];
    const after = action === "uninstall" ? [] : desired;
    const changes = [...new Set([...managed, ...after])].map((id) => {
      if (!after.includes(id)) return "remove " + id;
      if (!managed.includes(id)) return "add " + id;
      return (
        (["upgrade", "repair", "rollback"].includes(action)
          ? "update "
          : "keep ") + id
      );
    });
    report.changes = changes;
    if (!json) {
      const target =
        action === "rollback"
          ? loc.old?.versions[1]
          : prior && ["manage", "install"].includes(action)
            ? prior
            : incoming;
      console.log("Plan", action, prefix, loc.entry);
      if (action !== "uninstall" && target)
        console.log(
          "Target",
          target.version,
          "BUILD_ID",
          target.buildId ?? "unknown",
        );
      console.log(
        "Host and shell changes",
        changes.join(", ") || "none (CLI only)",
      );
    }
    if (
      interactive &&
      !/^(y|yes)$/i.test(await ask("Confirm changes? y/N", "N"))
    )
      throw new Error("Cancelled");
    if (!pythonOk && action !== "uninstall")
      throw new Error("Python 3.9+ required");
    process.umask(0o077);
    const state = apply(loc, action, desired, warnings);
    summarize(state);
    if (!json)
      for (const step of report.next_steps as string[]) console.log(step);
    report.platforms = detect(home);
    if (!json)
      console.log("Heap", action, "complete", state?.versions[0].version ?? "");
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
  if (!json) console.error(report.error);
}
if (json) console.log(JSON.stringify(report));
else for (const warning of warnings) console.error(warning);
