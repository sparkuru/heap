import type { detect } from "./hosts.js";

const color =
  process.stdin.isTTY &&
  process.stdout.isTTY &&
  process.env.NO_COLOR === undefined &&
  process.env.TERM !== "dumb";

const styles = { bold: 1, dim: 90, red: 31, green: 32, yellow: 33, cyan: 36 };

export function style(text: string, name: keyof typeof styles): string {
  return color ? `\x1b[${styles[name]}m${text}\x1b[0m` : text;
}

export function showWarning(message: string): void {
  console.error(process.stderr.isTTY ? style(message, "yellow") : message);
}

export function showActions(actions: string[]): void {
  heading("Action");
  actions.forEach((name, i) =>
    console.log("  " + style(`${i + 1})`, "cyan"), name),
  );
}

export function showChanges(
  changes: string[],
  empty = "none (CLI only)",
): void {
  const label = style("Changes:", "bold");
  if (!changes.length) {
    console.log("  " + label, style(empty, "dim"));
    return;
  }
  console.log("  " + label);
  for (const change of changes) {
    const tone = change.startsWith("remove ")
      ? "yellow"
      : change.startsWith("keep ")
        ? "dim"
        : "bold";
    console.log("    " + style(change, tone));
  }
}

export function heading(title: string): void {
  console.log();
  console.log(style(title, "cyan"));
}

export function displayPath(value: string, home: string): string {
  if (value === home) return "~";
  return value.startsWith(home + "/") ? "~" + value.slice(home.length) : value;
}

export function columns(): number {
  return Math.max(
    32,
    process.stdout.columns || Number(process.env.COLUMNS) || 80,
  );
}

export function hostName(id: string): string {
  const names: Record<string, string> = {
    codex: "Codex",
    claude: "Claude Code",
    opencode: "OpenCode",
    copilot: "Copilot",
    dsh: "DSH",
    omp: "OMP",
  };
  return names[id] ?? id;
}

export function bindingStatus(
  status?: string,
  disabled?: boolean | null,
): string {
  switch (status) {
    case "installed":
      return disabled
        ? style("! Disabled", "yellow")
        : style("✓ Installed", "green");
    case "absent":
      return style("○ Not configured", "dim");
    case "needs_update":
      return style(
        disabled ? "! Update (disabled)" : "! Needs update",
        "yellow",
      );
    case "conflict":
      return style("✗ Conflict", "red");
    default:
      return style(status ? "? Unknown" : "Not checked", "yellow");
  }
}

type Host = ReturnType<typeof detect>[number] & { disabled?: boolean | null };

export function showPlatforms(platforms: Host[]): void {
  heading("Hosts");
  const narrow = columns() < 58;
  const widths = narrow ? [12, 4, 5] : [15, 15, 11];
  const indent = narrow ? "" : "  ";
  const row = (
    host: string,
    cli: string,
    config: string,
    heap: string,
    p?: Host,
  ): void => {
    const command = cli.padEnd(widths[1]);
    const settings = config.padEnd(widths[2]);
    console.log(
      indent +
        host.padEnd(widths[0]) +
        (p ? style(command, p.executable ? "green" : "dim") : command) +
        (p ? style(settings, p.configured ? "green" : "dim") : settings) +
        heap,
    );
  };
  row("Host", "CLI", narrow ? "Cfg" : "Config", "Heap");
  for (const p of platforms) {
    const cli = p.executable ? "✓ Installed" : "– Missing";
    const config = p.configured ? "Found" : "Missing";
    row(
      hostName(p.id),
      narrow ? (p.executable ? "Yes" : "No") : cli,
      narrow ? (p.configured ? "Yes" : "No") : config,
      p.supported
        ? bindingStatus(p.integration, p.disabled)
        : style("Project only", "dim"),
      p,
    );
  }
  if (
    platforms.some(
      (p) =>
        p.supported &&
        ["installed", "needs_update"].includes(p.integration ?? ""),
    )
  )
    console.log("  Host approval and delivery unknown.");
}
