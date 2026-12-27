import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import inquirer from "inquirer";
import {
  bindingStatus,
  command,
  displayPath,
  displayValue,
  heading,
  hostName,
  outcome,
  showChanges,
  wrap,
} from "../installer/display.js";
import type { Installation } from "../installer/discovery.js";
import { detect } from "../installer/hosts.js";
import { integrations, load, shells } from "../installer/storage.js";
import { readDiagnostics } from "./debug.js";
import { runningInstallation } from "./environment-report.js";

interface Options {
  integrations?: string;
  shell?: string;
  yes?: boolean;
  json?: boolean;
}

function manage(
  { root, prefix, binDir }: Installation,
  options: Options,
  reviewed?: string[],
): void {
  if (!root || !prefix || !binDir) throw new Error("Missing installer receipt");
  const args = [
    path.join(root, "dist/installer/index.js"),
    "--manage",
    "--prefix",
    prefix,
    "--bin-dir",
    binDir,
  ];
  if (options.integrations !== undefined)
    args.push("--integrations", options.integrations);
  if (options.shell !== undefined) args.push("--shell", options.shell);
  if (options.yes) args.push("--yes");
  if (options.json) args.push("--json");
  const child = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      PATH: "/usr/bin:/bin:" + (process.env.PATH ?? ""),
      HEAP_DEBUG: "0",
      HEAP_SETUP_REVIEWED_CHANGES: reviewed?.slice().sort().join(","),
    },
  });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exitCode = 1;
}

type Inspection = ReturnType<typeof readDiagnostics>;

async function chooseBindings(
  options: Options,
  { details }: Inspection,
): Promise<void> {
  const current = integrations.filter(
    (id) => details.hosts[id].integration === "installed",
  );
  const active = shells.filter((id) => details.shells[id] === "installed");
  const shellLabel = shells.every((id) =>
    ["installed", "absent"].includes(details.shells[id]),
  )
    ? active.join(", ") || "none"
    : "unverified";
  console.log("  These settings apply across projects.");
  console.log("  Uncheck a host to remove it.");
  const { hosts, shell } = await inquirer.prompt<{
    hosts: string[];
    shell: string;
  }>([
    {
      type: "checkbox",
      name: "hosts",
      message: "Which hosts should use Heap?",
      choices: integrations.map((id) => ({
        name: hostName(id),
        value: id,
        checked: current.includes(id),
        disabled:
          !["installed", "absent"].includes(details.hosts[id].integration) &&
          "Check heap doctor",
      })),
    },
    {
      type: "list",
      name: "shell",
      message: "Shell integration",
      default: "keep",
      choices: [
        { name: "Keep current (" + shellLabel + ")", value: "keep" },
        ...shells.map((id) => ({ name: id, value: id })),
        { name: "Remove shell integration", value: "none" },
      ],
    },
  ]);
  if (hosts.join() !== current.join())
    options.integrations = hosts.length ? hosts.join() : "none";
  if (shell !== "keep") options.shell = shell;
}

function plan(
  options: Options,
  installation: Installation,
  { details, diagnostics }: Inspection = readDiagnostics(true),
): string[] {
  if (!diagnostics.python)
    throw new Error("Check Python 3.9+ at /usr/bin/python3.");
  // The installer replaces only receipt-owned bindings. A different baseline
  // would make its actual removals differ from the reviewed changes.
  const prefix = installation.prefix;
  const receipt =
    prefix && installation.kind === "managed"
      ? load(path.join(prefix, ".heap-installer.json"), os.homedir(), prefix)
      : undefined;
  if (installation.kind === "managed" && !receipt)
    throw new Error("Missing installer receipt");
  const changes: string[] = [];
  function select(
    raw: string | undefined,
    group: string[],
    states: Record<string, string>,
  ): void {
    if (raw === undefined) return;
    const desired =
      raw === "none"
        ? []
        : raw === "auto" && group === integrations
          ? detect(os.homedir())
              .filter((p) => p.supported && p.executable)
              .map((p) => p.id)
          : raw.split(",");
    if (
      desired.some((id) => !group.includes(id)) ||
      (group === shells && desired.length > 1)
    )
      throw new Error("Unsupported selection: " + raw);
    for (const id of group) {
      const status = states[id];
      if (
        (status !== "installed" && status !== "absent") ||
        (receipt && Boolean(receipt.managed[id]) !== (status === "installed"))
      )
        throw new Error(
          "Cannot verify ownership for " +
            id +
            " (" +
            status +
            "). Check heap doctor.",
        );
      if (desired.includes(id)) {
        if (status === "installed") continue;
        changes.push("add " + id);
      } else if (status === "installed") changes.push("remove " + id);
    }
  }
  select(
    options.integrations,
    integrations,
    Object.fromEntries(
      Object.entries(details.hosts).map(([id, state]) => [
        id,
        state.integration,
      ]),
    ),
  );
  select(options.shell, shells, details.shells);
  return changes;
}

async function review(
  options: Options,
  installation: Installation,
  inspection: Inspection,
  terminal: boolean,
): Promise<string[]> {
  heading("Heap setup · " + installation.kind);
  console.log(
    "  Runtime:",
    wrap(
      displayValue(displayPath(installation.root ?? "unknown", os.homedir())),
      11,
    ),
  );
  console.log(
    "  " + wrap("Selections replace this installation's bindings.", 2),
  );
  const selecting =
    options.integrations === undefined && options.shell === undefined;
  if (selecting && terminal) await chooseBindings(options, inspection);
  else if (selecting) console.log("  Leave blank to keep a group.");
  const reader = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal,
  });
  const lines = reader[Symbol.asyncIterator]();
  let cancelled = false;
  reader.on("SIGINT", () => {
    cancelled = true;
    reader.close();
  });
  async function ask(prompt: string): Promise<string> {
    if (terminal) {
      reader.setPrompt(prompt);
      reader.prompt(true);
    } else process.stdout.write(prompt);
    const answer = await lines.next();
    if (cancelled) throw new Error("Cancelled");
    if (answer.done)
      throw new Error(
        "Confirmation required. Use --yes with explicit selections.",
      );
    return answer.value.trim();
  }
  try {
    if (selecting && !terminal) {
      const hosts = await ask(
        "Hosts (codex,claude,opencode / auto / none) [keep]: ",
      );
      const shell = await ask("Shell (bash / zsh / none) [keep]: ");
      if (hosts && hosts !== "keep") options.integrations = hosts;
      if (shell && shell !== "keep") options.shell = shell;
    }
    const changes = plan(options, installation, inspection);
    showChanges(changes, "none");
    if (
      changes.length &&
      !/^(y|yes)$/i.test(await ask("Confirm changes? [y/N]: "))
    )
      throw new Error("Cancelled");
    return changes;
  } finally {
    reader.close();
  }
}

function apply(change: string): void {
  const [action, id] = change.split(" ");
  const group = shells.includes(id) ? "shell" : "integration";
  const entry = fileURLToPath(
    new URL("../templates/trellis/scripts/heap.py", import.meta.url),
  );
  const child = spawnSync(
    "/usr/bin/python3",
    [
      "-ISB",
      entry,
      "--distribution",
      group,
      action === "add" ? "install" : "uninstall",
      id,
    ],
    {
      cwd: os.homedir(),
      encoding: "utf8",
      timeout: 30000,
      env: { ...process.env, PATH: "/usr/bin:/bin" },
    },
  );
  if (child.status !== 0)
    throw new Error(child.stderr?.trim() || "Failed to " + change);
}

export async function setup(options: Options): Promise<void> {
  const applied: string[] = [];
  try {
    if (options.json && !options.yes)
      throw new Error("Use --yes with explicit selections for JSON setup.");
    if (
      options.yes &&
      options.integrations === undefined &&
      options.shell === undefined
    )
      throw new Error("Select --integrations or --shell.");
    const home = process.env.HOME;
    if (!home || !path.isAbsolute(home) || path.resolve(home) !== home)
      throw new Error("Set HOME to an absolute directory.");
    const installation = runningInstallation();
    const terminal = Boolean(
      process.stdin.isTTY &&
      process.stdout.isTTY &&
      process.env.TERM !== "dumb",
    );
    if (installation.kind === "managed" && options.yes)
      return manage(installation, options);
    const inspection = readDiagnostics(true);
    if (!options.yes) {
      const { details } = inspection;
      heading("Current selections");
      for (const [id, host] of Object.entries(details.hosts))
        console.log(
          "  " + hostName(id).padEnd(12),
          bindingStatus(host.integration, host.disabled),
        );
      for (const [id, status] of Object.entries(details.shells))
        console.log("  " + id.padEnd(12), bindingStatus(status));
    }
    if (
      installation.kind === "managed" &&
      (!terminal ||
        options.integrations !== undefined ||
        options.shell !== undefined)
    )
      return manage(installation, options);
    if (!["development", "standalone", "managed"].includes(installation.kind))
      throw new Error("Cannot verify installation. Check heap doctor.");
    const changes = options.yes
      ? plan(options, installation, inspection)
      : await review(options, installation, inspection, terminal);
    // A user may have changed a receipt while reviewing the prompt.
    if (!options.yes && plan(options, installation).join() !== changes.join())
      throw new Error("Configuration changed. Retry heap setup.");
    if (installation.kind === "managed" && changes.length)
      return manage(installation, { ...options, yes: true }, changes);
    for (const change of changes) {
      apply(change);
      applied.push(change);
    }
    if (options.json)
      console.log(
        JSON.stringify({ success: true, installation, changes: applied }),
      );
    else {
      heading("Heap setup complete");
      if (options.yes) showChanges(changes, "none");
      console.log(
        "  Run " + command("heap status") + " to check your settings.",
      );
      if (
        changes.some(
          (change) =>
            change.startsWith("add ") && integrations.includes(change.slice(4)),
        )
      )
        console.log("  Review permissions in the selected hosts.");
    }
  } catch (cause) {
    process.exitCode = 1;
    const error = cause instanceof Error ? cause.message : String(cause);
    if (options.json)
      console.log(JSON.stringify({ success: false, error, changes: applied }));
    else {
      if (applied.length) console.error("Already applied:", applied.join(", "));
      console.error(
        outcome(
          error === "Cancelled" ? "optional" : "error",
          displayValue(error),
        ),
      );
    }
  }
}
