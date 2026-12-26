import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  discoverInstallation,
  type Installation,
} from "../installer/discovery.js";
import { heading, showPlatforms } from "../installer/display.js";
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

function inspect(): EnvironmentReport {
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

function context(
  { project, session }: EnvironmentReport,
  compact = false,
): void {
  heading("Project");
  console.log("  Mode:", project.mode, project.name ?? "");
  if (!compact && project.root) console.log("  Root:", project.root);
  if (!["private", "shared", "legacy-private"].includes(project.mode)) return;
  console.log("  Developer:", project.developer ?? "unknown");
  if (!compact) {
    console.log("  Workflow:", project.workflow);
    console.log("  Session:", session.host, session.binding);
  }
  console.log(
    "  Task:",
    session.task ? session.task + " · " + session.phase : session.binding,
  );
}

function bindings(state: EnvironmentReport): string {
  const hosts = state.platforms
    .filter(
      (p) =>
        p.supported &&
        ["installed", "needs_update"].includes(p.integration ?? ""),
    )
    .map(
      (p) =>
        p.id +
        (p.integration === "needs_update"
          ? " (needs update)"
          : p.disabled
            ? " (disabled)"
            : ""),
    );
  for (const [id, status] of Object.entries(state.shells)) {
    if (status === "installed" || status === "needs_update")
      hosts.push(
        id +
          (status === "needs_update"
            ? " (needs update)"
            : state.shellDisabled
              ? " (disabled)"
              : ""),
      );
  }
  return (
    hosts.join(", ") ||
    (state.platforms.some((p) => p.supported && p.integration !== "absent") ||
    Object.values(state.shells).some((s) => s !== "absent")
      ? "unknown"
      : "none")
  );
}

export function showHome(): void {
  const state = inspect();
  const { installation, project } = state;
  heading("Heap " + (installation.version ?? "unknown"));
  console.log("  Installation:", installation.kind);
  if (!state.pathMatches) console.log("  PATH differs. Check heap status.");
  console.log("  heap status   heap doctor   heap setup");
  console.log("  Integrations:", bindings(state));
  context(state, true);
  console.log(
    project.mode === "unmanaged"
      ? "  heap init --help"
      : ["private", "shared", "legacy-private"].includes(project.mode)
        ? "  heap context   heap task current"
        : "  heap probe",
  );
  console.log("\n  heap --help [--user | --project]");
}

export function report(command: "doctor" | "status", json: boolean): void {
  const state = inspect();
  const { installation: i, dependencies: d, pathInstallation, shells } = state;
  if (command === "doctor" && !state.ok) process.exitCode = 1;
  if (json) {
    console.log(JSON.stringify(state));
    return;
  }
  if (command === "doctor") {
    heading(state.ok ? "Checks passed" : "Needs attention");
    console.log(
      "  Installation:",
      i.kind,
      "· PATH",
      state.pathMatches ? "current" : "mismatch",
    );
    console.log("  Python", d.python ?? "unknown", "· Git", d.git ?? "unknown");
    console.log("  Project:", state.project.mode);
    console.log("  Integrations:", bindings(state));
    for (const issue of state.issues) console.log("  - " + issue);
    if (state.suggestions.length) heading("Suggestions");
    for (const suggestion of state.suggestions)
      console.log("  - " + suggestion);
    return;
  }
  heading("Installation");
  console.log("  User data:", displayValue(state.dataDir));
  console.log("  Heap", i.version ?? "unknown", i.kind);
  console.log("  BUILD_ID:", i.buildId ?? "unknown");
  console.log("  Running:", displayValue(i.executable ?? "unknown"));
  console.log(
    "  PATH:",
    displayValue(pathInstallation.executable ?? "missing"),
    state.pathMatches ? "(current)" : "(mismatch)",
  );
  heading("Dependencies");
  console.log(
    "  Node",
    d.node,
    "· Python",
    d.python ?? "unknown",
    "· Git",
    d.git ?? "unknown",
  );
  showPlatforms(state.platforms);
  for (const p of state.platforms)
    if (p.disabled) console.log("  Disabled:", p.id);
  console.log("  bash:", shells.bash, "· zsh:", shells.zsh);
  if (state.shellDisabled) console.log("  Shell hints disabled");
  context(state);
  if (!state.ok) {
    heading("Needs attention");
    for (const message of state.issues) console.log("  " + message);
  }
}
