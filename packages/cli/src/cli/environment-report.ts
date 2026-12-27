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
  command,
  outcome,
  showHookChecks,
  showSuggestions,
  type Suggestion,
  textWidth,
  wrap,
  displayPath,
  displayValue,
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
    json &&
    (platforms.some((p) => p.supported && p.integration === "absent") ||
      Object.values(details.shells).every((v) => v === "absent"))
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

function shellQuote(file: string | null): string | null {
  if (!file || file !== displayValue(file)) return null;
  return "'" + file.replaceAll("'", `'"'"'`) + "'";
}

function advice(message: string, warning = false): void {
  const text = wrap(message).replace(
    /heap (?:probe|(?:shell|integration) doctor \w+)/g,
    command,
  );
  const result = warning
    ? outcome(message.includes("conflict") ? "error" : "warning", text)
    : "· " + text;
  console.log("  " + result);
}

function field(
  label: string,
  value: string,
  tone?: Parameters<typeof style>[1] | Parameters<typeof outcome>[0],
): void {
  const text = displayValue(displayPath(value, os.homedir()));
  const prefix = "  " + (label + ":").padEnd(15);
  const state =
    tone === "ok" ||
    tone === "optional" ||
    tone === "warning" ||
    tone === "error";
  const inline = prefix.length + textWidth(text) + (state ? 2 : 0) <= columns();
  const valueText = inline ? text : wrap(text, state ? 6 : 4);
  const rendered = state
    ? outcome(tone, valueText)
    : tone
      ? style(valueText, tone)
      : valueText;
  console.log((inline ? prefix : prefix.trimEnd() + "\n    ") + rendered);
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

function summary(
  label: string,
  entries: [string, string | undefined, (boolean | null)?][],
): void {
  const configured = entries.filter(([, status]) => status !== "absent");
  if (!configured.length) {
    field(label, "Not configured", "optional");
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
  field(label, names.join(", "), conflict ? "error" : ready ? "ok" : "warning");
}

function userSummary(state: EnvironmentReport): void {
  heading("User");
  const broken = !["managed", "development", "standalone"].includes(
    state.installation.kind,
  );
  if (broken) field("CLI", "Check installation", "error");
  else if (!state.pathMatches)
    field(
      "CLI",
      state.pathInstallation.kind === "missing"
        ? "Not on PATH"
        : "PATH mismatch",
      "warning",
    );
  else field("CLI", "Ready", "ok");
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

function setupSuggestion(state: EnvironmentReport): Suggestion | undefined {
  if (!state.ok) return;
  const hosts = state.platforms.every(
    (p) => !p.supported || p.integration === "absent",
  );
  const shell = Object.values(state.shells).every(
    (status) => status === "absent",
  );
  if (!hosts && !shell) return;
  return {
    command: "heap setup",
    description: hosts
      ? shell
        ? "Choose optional hosts and shell hints"
        : "Choose optional host integrations"
      : "Enable optional shell hints",
  };
}

export function showHome(): void {
  const state = inspect();
  const { installation, project, session } = state;
  console.log(
    "\n" +
      command(
        wrap("Heap " + displayValue(installation.version ?? "unknown"), 0),
      ),
  );
  context(state, true);
  userSummary(state);
  const items: Suggestion[] = [];
  if (!state.ok)
    items.push({
      command: "heap doctor",
      description: "Diagnose environment issues",
    });
  if (project.mode === "unmanaged") {
    items.push(
      { command: "heap init", description: "Start a shared project" },
      {
        command: "heap init --private",
        description: "Start a private project",
      },
      {
        command: "heap project list",
        description: "Find an existing private project ID",
      },
      {
        command: "heap project attach <project_id>",
        description: "Link this checkout to that project",
      },
    );
  } else if (activeProject(project.mode)) {
    if (session.task)
      items.push({
        command: "heap task current",
        description: "View the current task",
      });
    items.push({
      command: "heap context",
      description: "Read project context",
    });
    if (!session.task)
      items.push({ command: "heap task list", description: "Find a task" });
  } else
    items.push({
      command: "heap probe",
      description: "Check project identity",
    });
  const setup = setupSuggestion(state);
  if (setup) items.push(setup);
  items.push(
    { command: "heap status", description: "Review project and user settings" },
    { command: "heap --help", description: "Browse all commands" },
  );
  showSuggestions(items);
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
      outcome(
        state.ok ? "ok" : "warning",
        state.ok ? "Local checks passed" : "Needs attention",
      ),
    );
    context(state, true);
    userSummary(state);
    installationInfo(i);
    heading("Runtime");
    field("Python", d.python ?? "unknown");
    field("Git", d.git ?? "unknown");
    for (const issue of state.issues) advice(issue, true);
    showHookChecks(state.platforms);
    if (state.suggestions.length) heading("Notes");
    for (const note of state.suggestions) advice(note);
    const setup = setupSuggestion(state);
    if (setup) showSuggestions([setup]);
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
      ? short.includes("/dist/") || textWidth(short) + 17 > columns()
        ? "…/" + path.basename(short)
        : short
      : "Not on PATH",
    executable ? undefined : "yellow",
  );
  if (executable && !state.pathMatches)
    field("PATH", "Different installation", "warning");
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
