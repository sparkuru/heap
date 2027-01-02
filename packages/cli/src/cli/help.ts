import type { Command } from "commander";
import { VERSION } from "../constants/version.js";
import { columns, heading, style } from "../installer/display.js";

interface Section {
  scope: "User" | "Project";
  legacy?: boolean;
  groups: Record<string, Record<string, string>>;
}

const sections: Section[] = [
  {
    scope: "User",
    groups: {
      "Installation and diagnostics": {
        status: "Show project, user settings and runtime",
        doctor: "Check dependencies and suggest repairs",
        "uninstall --global": "Remove the managed CLI and keep user data",
        debug: "Inspect local diagnostics and command records",
      },
      Hosts: {
        setup: "Configure host integrations",
        integration: "Manage individual host integrations",
      },
      "Conversation history": {
        mem: "Search local AI sessions (current project by default)",
      },
      Preferences: {
        "config --user":
          "Manage personal preferences; compare them with a project on request",
      },
      Packs: {
        "pack register, list, unregister":
          "Manage personal pack snapshots in Heap home",
      },
      Extensions: {
        "extension register, list, unregister":
          "Manage personal content extension bundles in Heap home",
      },
    },
  },
  {
    scope: "Project",
    groups: {
      Workspace: {
        init: "Start a shared project or use --private",
        probe: "Inspect project identity as JSON",
        platforms: "List configured AI platforms",
        workflow: "View or change the project workflow",
        pack: "Apply or inspect project packs (add/status)",
        "extension apply":
          "Apply a personal extension spec, agent or context entry to the project (Pack entries use heap pack add ext:<id>/<entry>)",
        update: "Update project files and commands",
        config:
          "Inspect, set, and reset project defaults; compare saved task policy",
        uninstall:
          "Remove local Heap files or detach this External Private copy",
      },
      "Private projects": {
        project: "List or attach existing private projects",
        history: "Inspect or restore private knowledge history",
        convert: "Switch between Shared and External Private",
      },
      "Tasks and sessions": {
        context: "Read session context and manage project notes",
        agreement: "Manage and check private working agreements",
        developer: "Set your identity for this project",
        task: "Manage tasks",
        todo: "Review project ideas",
        session: "Record a session",
        journal: "Alias for session",
        handoff: "Prepare a task handoff",
        continue: "Resume work from a handoff",
      },
      "Collaboration and automation": {
        channel: "Coordinate agents",
        unattended: "Manage unattended task execution",
        blueprint: "Manage project blueprints",
        fork: "Manage upstream changes in a fork",
      },
      Recovery: {
        ablate: "Temporarily remove all project Heap files and settings",
        restore: "Restore the state saved by ablate",
      },
    },
  },
  {
    scope: "Project",
    legacy: true,
    groups: {
      "Project migration": {
        migrate: "Migrate a Trellis 0.6.17 project to Heap",
        "private-convert": "Convert a legacy private project",
      },
    },
  },
  {
    scope: "User",
    legacy: true,
    groups: {
      "CLI compatibility": {
        upgrade: "CLI self-upgrade is temporarily unavailable",
      },
    },
  },
];

const scopes = new Map<string, string>();
for (const { scope, legacy, groups } of sections) {
  for (const commands of Object.values(groups)) {
    for (const name of Object.keys(commands))
      scopes.set(name, legacy ? scope + " (Legacy)" : scope);
  }
}
scopes.set("uninstall", "Project by default, User with --global");
scopes.set("project", "Project (user registry of private projects)");
scopes.set("agreement", "User-private, scoped to a workspace or local user");
scopes.set("mem", "User (current project by default, --global for all)");
scopes.set(
  "config",
  "Project by default; User with --user; comparison on request",
);
scopes.set("pack", "User (register/list/unregister), Project (add/status)");
scopes.set(
  "extension",
  "User (register/list/unregister), Project (apply spec/agent/context)",
);

export function scopeLabel(name: string): string {
  return `Scope: ${scopes.get(name)}`;
}

export function isHelpFlag(arg: string): boolean {
  return arg === "-h" || arg === "--help";
}

function row(name: string, description: string, width: number): void {
  const compact = width < 56 || name.length >= 17;
  const indent = " ".repeat(compact ? 6 : 21);
  const label = "    " + style(name, "cyan");
  if (compact) console.log(label);
  let prefix = compact ? indent : label + " ".repeat(17 - name.length);
  let line = "";
  for (const word of description.split(" ")) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      console.log(prefix + line);
      prefix = indent;
      line = "";
    }
    line += (line ? " " : "") + word;
  }
  console.log(prefix + line);
}

function showHelp(filter?: string): void {
  const width = columns();
  console.log(style("Heap " + VERSION, "cyan"));
  console.log("Usage: heap [command] [options]");
  let previous = "";
  for (const { scope, legacy, groups } of sections) {
    if (filter && filter !== "--" + scope.toLowerCase()) continue;
    const title = legacy ? "Legacy" : scope;
    if (previous !== title) heading(title);
    previous = title;
    for (const [group, commands] of Object.entries(groups)) {
      console.log("\n  " + style(group, "cyan"));
      for (const [name, description] of Object.entries(commands)) {
        row(name, description, width);
      }
    }
  }
  heading("Help");
  console.log();
  row("heap", "Show a local overview", width);
  row("heap help <cmd>", "Show command options and scope", width);
  row("-h, --help", "List commands. Filter with --user or --project", width);
  row("-v, --version", "Print the CLI version", width);
}

// Only match complete root help invocations. In particular, init --user
// takes a value and Python commands own all tokens after the group name.
export function handleRootHelp(program: Command, argv: string[]): boolean {
  // Commander also requests root help for unknown topics with --help.
  // Configure only the root after its subcommands have inherited their help.
  program.configureHelp({
    formatHelp: () => {
      showHelp();
      return "";
    },
  });
  for (const command of program.commands) {
    command.addHelpText("before", scopeLabel(command.name()));
  }
  if (!argv.some((arg) => isHelpFlag(arg) || arg === "help")) return false;
  const filter = argv.find((arg) => arg === "--user" || arg === "--project");
  if (argv.length !== (filter ? 2 : 1)) return false;
  showHelp(filter);
  return true;
}
