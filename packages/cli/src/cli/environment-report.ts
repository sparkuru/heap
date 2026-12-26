import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  discoverInstallation,
  type Installation,
} from "../installer/discovery.js";
import {
  bindingStatus,
  columns,
  displayPath,
  heading,
  hostName,
  showPlatforms,
  style,
} from "../installer/display.js";
import { detect, findExecutable } from "../installer/hosts.js";
import { readDiagnostics } from "./debug.js";

export function runningInstallation(): Installation {
  const root = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
  const running = discoverInstallation(
    os.homedir(),
    path.join(root, "bin/heap.js"),
  );
  // A redirected launcher is not authority to manage a different package.
  return running.root === root
    ? running
    : { ...running, kind: "broken", root, prefix: null, binDir: null };
}

interface EnvironmentReport {
  installation: Installation;
  pathInstallation: Installation;
  pathMatches: boolean;
  dependencies: {
    node: string;
    python: string | null;
    git: string | null;
    pythonOnPath: string | null;
    gitOnPath: string | null;
  };
  platforms: (ReturnType<typeof detect>[number] & {
    disabled?: boolean | null;
  })[];
  shells: Record<string, string>;
  shellDisabled: boolean;
  dataDir: string;
  project: {
    name: string | null;
    developer: string | null;
    workflow: string;
    mode: string;
    root: string | null;
    location: string;
  };
  session: {
    task: string | null;
    host: string;
    binding: string;
    phase: string;
  };
  issues: string[];
  suggestions: string[];
  ok: boolean;
}

function inspect(json = false): EnvironmentReport {
  const installation = runningInstallation();
  const pathInstallation = discoverInstallation(os.homedir());
  const pathMatches =
    !!installation.root && installation.root === pathInstallation.root;
  const { diagnostics: d, details } = readDiagnostics(true);
  const platforms = detect(os.homedir()).map((p) => ({
    ...p,
    ...details.hosts[p.id],
  }));
  const dependencies = {
    node: d.node,
    python: d.python,
    git: d.git,
    pythonOnPath: findExecutable("python3"),
    gitOnPath: findExecutable("git"),
  };
  const project = {
    name: details.root ? path.basename(details.root) : null,
    developer: details.developer,
    workflow: details.workflow,
    mode: d.mode,
    root: details.root,
    location: d.location,
  };
  const session = {
    task: details.task,
    host: d.host,
    binding: d.binding,
    phase: details.phase,
  };
  const issues: string[] = [];
  const suggestions: string[] = [];
  if (!["managed", "development", "standalone"].includes(installation.kind))
    issues.push("Check the running installation or reinstall Heap.");
  if (!pathMatches) suggestions.push("Check PATH before running heap by name.");
  if (!d.python || !dependencies.pythonOnPath)
    issues.push("Check Python 3.9+ at /usr/bin/python3 and on PATH.");
  if (!d.git || !dependencies.gitOnPath)
    issues.push("Check Git at /usr/bin/git and on PATH.");
  if (["conflict", "unavailable", "unknown"].includes(project.mode))
    issues.push("Cannot verify project identity. Check heap probe.");
  function checkBinding(group: string, id: string, status?: string): void {
    if (!json && status === "needs_update") {
      issues.push(
        `${id} needs an update. Check the owning installation with heap ${group} doctor ${id}.`,
      );
      return;
    }
    if (status === "needs_update") {
      const executable = pathMatches
        ? "heap"
        : shellQuote(installation.executable);
      issues.push(
        id +
          " needs_update. Another installation may own this binding. " +
          (installation.kind === "development" && executable
            ? `Only for a previous build of this checkout, run: (cd "$HOME" && ${executable} ${group} update ${id})`
            : "Review the owning installation before changing it."),
      );
    } else if (status === "conflict") {
      issues.push(
        id +
          " conflict. Check permissions and edited configuration before retrying.",
      );
    }
  }
  for (const p of platforms) {
    if (!p.supported) continue;
    checkBinding("integration", p.id, p.integration);
    if (p.disabled) suggestions.push(p.id + " hooks are disabled.");
  }
  for (const [shell, status] of Object.entries(details.shells))
    checkBinding("shell", shell, status);
  if (
    platforms.some((p) => p.supported && p.integration === "absent") ||
    Object.values(details.shells).every((v) => v === "absent")
  )
    suggestions.push(
      "Optional hosts and shell hints: review selections with heap setup.",
    );
  const shellDisabled = process.env.HEAP_SHELL_DISABLE === "1";
  if (shellDisabled) suggestions.push("Shell hints are disabled.");
  return {
    dataDir: path.join(os.homedir(), ".heap"),
    installation,
    pathInstallation,
    pathMatches,
    dependencies,
    platforms,
    shells: details.shells,
    shellDisabled,
    project,
    session,
    issues,
    suggestions,
    ok: issues.length === 0,
  };
}

export function displayValue(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "?");
}

function shellQuote(file: string | null): string | null {
  if (!file || file !== displayValue(file)) return null;
  return "'" + file.replaceAll("'", `'"'"'`) + "'";
}

function wrap(text: string, width: number): string {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last && last.length + word.length + 1 <= width)
      lines[lines.length - 1] += " " + word;
    else lines.push(word);
  }
  return lines.join("\n    ");
}

function advice(message: string, warning = false): void {
  const mark = warning
    ? style("!", message.includes("conflict") ? "red" : "yellow")
    : "·";
  const text = wrap(message, columns() - 4);
  console.log(
    "  " +
      mark +
      " " +
      text.replace(
        /heap (?:setup|probe|(?:shell|integration) doctor \w+)/g,
        (command) => style(command, "cyan"),
      ),
  );
}

function field(
  label: string,
  value: string,
  tone?: Parameters<typeof style>[1],
): void {
  const text = displayValue(displayPath(value, os.homedir()));
  const prefix = "  " + (label + ":").padEnd(15);
  console.log(
    (prefix.length + text.length <= columns()
      ? prefix
      : prefix.trimEnd() + "\n    ") + (tone ? style(text, tone) : text),
  );
}

function activeProject(mode: string): boolean {
  return ["private", "shared", "legacy-private"].includes(mode);
}

function context(
  { project, session }: EnvironmentReport,
  compact = false,
): void {
  heading("Project");
  const active = activeProject(project.mode);
  if (project.name) field("Name", project.name);
  field(
    "Mode",
    project.mode === "unmanaged"
      ? "Not initialized"
      : project.mode.charAt(0).toUpperCase() +
          project.mode.slice(1).replace("-", " "),
    project.mode === "conflict" ? "red" : active ? "green" : "yellow",
  );
  if (!compact && project.root) field("Root", project.root);
  if (!active) return;
  field("Developer", project.developer ?? "not set");
  if (!compact) {
    field("Workflow", project.workflow);
    if (session.host !== "unknown") field("Host", hostName(session.host));
  }
  field(
    "Task",
    session.task
      ? path.basename(session.task) + " · " + session.phase.replaceAll("_", " ")
      : session.binding === "unbound"
        ? "none"
        : "unknown",
  );
}

function hint(command: string, description: string): void {
  const label = style(command, "cyan");
  const gap = Math.max(2, 22 - command.length);
  const inline = 2 + command.length + gap + description.length <= columns();
  console.log(
    "  " + label + (inline ? " ".repeat(gap) : "\n    ") + description,
  );
}

function summary(
  label: string,
  entries: [string, string | undefined, (boolean | null)?][],
): void {
  const configured = entries.filter(([, status]) => status !== "absent");
  if (!configured.length) {
    field(label, "○ Not configured", "dim");
    return;
  }
  const names = configured.map(([name, status, disabled]) => {
    if (status === "installed") return name + (disabled ? " (disabled)" : "");
    return name + " (" + (status?.replaceAll("_", " ") ?? "unknown") + ")";
  });
  const conflict = configured.some(([, status]) => status === "conflict");
  const ready = configured.every(
    ([, status, disabled]) => status === "installed" && !disabled,
  );
  const tone = conflict ? "red" : ready ? "green" : "yellow";
  if (names.join(", ").length + 4 <= columns())
    field(label, names.join(", "), tone);
  else {
    field(label, names[0], tone);
    for (const name of names.slice(1)) console.log("    " + style(name, tone));
  }
}

function userSummary(state: EnvironmentReport): void {
  heading("User");
  const broken = !["managed", "development", "standalone"].includes(
    state.installation.kind,
  );
  if (broken) field("CLI", "✗ Check installation", "red");
  else if (!state.pathMatches)
    field(
      "CLI",
      state.pathInstallation.kind === "missing"
        ? "! Not on PATH"
        : "! PATH mismatch",
      "yellow",
    );
  else field("CLI", "✓ Ready", "green");
  summary(
    "Integrations",
    state.platforms
      .filter((p) => p.supported)
      .map((p) => [hostName(p.id), p.integration, p.disabled]),
  );
  summary(
    "Shell",
    Object.entries(state.shells).map(([name, status]) => [
      name,
      status,
      state.shellDisabled,
    ]),
  );
}

export function showHome(): void {
  const state = inspect();
  const { installation, project } = state;
  heading("Heap " + (installation.version ?? "unknown"));
  context(state, true);
  userSummary(state);
  heading("Next steps");
  if (!state.ok) hint("heap doctor", "Check your environment");
  if (
    state.ok &&
    (state.platforms.every((p) => !p.supported || p.integration === "absent") ||
      Object.values(state.shells).every((status) => status === "absent"))
  )
    hint("heap setup", "Set up hosts and shell");
  if (project.mode === "unmanaged") {
    hint("heap init", "Start a shared project");
    hint("heap init --private", "Start a private project");
    heading("Existing private project?");
    hint("heap project list", "Find the project ID");
    hint("heap project attach <project_id>", "Attach this checkout");
  } else if (activeProject(project.mode)) {
    hint("heap context", "Read project context");
    hint(
      state.session.task ? "heap task current" : "heap task list",
      state.session.task ? "View the current task" : "Find a task",
    );
  } else hint("heap probe", "Check project identity");
  console.log();
  console.log(
    "  " +
      style("heap status", "cyan") +
      "   ·   " +
      style("heap --help", "cyan"),
  );
}

function installationInfo(i: Installation): void {
  const kinds = {
    development: "Development build",
    managed: "Managed installation",
    standalone: "Standalone installation",
    broken: "Broken installation",
    missing: "Missing",
    foreign: "Other installation",
  };
  field("Installation", kinds[i.kind], i.kind === "broken" ? "red" : undefined);
}

export function report(command: "doctor" | "status", json: boolean): void {
  const state = inspect(json);
  const { installation: i, dependencies: d, shells } = state;
  if (command === "doctor" && !state.ok) process.exitCode = 1;
  if (json) {
    console.log(JSON.stringify(state));
    return;
  }
  if (command === "doctor") {
    console.log(
      style(
        state.ok ? "✓ Checks passed" : "! Needs attention",
        state.ok ? "green" : "yellow",
      ),
    );
    context(state, true);
    userSummary(state);
    installationInfo(i);
    heading("Runtime");
    field("Python", d.python ?? "unknown");
    field("Git", d.git ?? "unknown");
    for (const issue of state.issues) advice(issue, true);
    if (state.suggestions.length) heading("Suggestions");
    for (const suggestion of state.suggestions) advice(suggestion);
    return;
  }
  context(state);
  heading("User");
  installationInfo(i);
  field("Data", state.dataDir);
  const executable = state.pathInstallation.executable;
  const short = executable && displayPath(executable, os.homedir());
  field(
    "Executable",
    short
      ? short.includes("/dist/") || short.length + 17 > columns()
        ? "…/" + path.basename(short)
        : short
      : "Not on PATH",
    executable ? undefined : "yellow",
  );
  if (executable && !state.pathMatches)
    field("PATH", "! Different installation", "yellow");
  showPlatforms(state.platforms);
  heading("Shell");
  field("Login", path.basename(process.env.SHELL ?? "unknown"));
  for (const [shell, status] of Object.entries(shells))
    console.log("  " + (shell + ":").padEnd(15) + bindingStatus(status));
  if (state.shellDisabled) field("Hints", "disabled");
  heading("Runtime");
  field("Heap", i.version ?? "unknown");
  if (i.buildId) field("Build", i.buildId);
  field("Node", d.node);
  field("Python", d.python ?? "unknown");
  field("Git", d.git ?? "unknown");
  if (!state.ok) {
    heading("Needs attention");
    for (const message of state.issues) advice(message, true);
  }
}
