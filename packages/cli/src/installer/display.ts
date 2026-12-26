import type { detect } from "./hosts.js";

const color =
  process.stdin.isTTY &&
  process.stdout.isTTY &&
  process.env.NO_COLOR === undefined &&
  process.env.TERM !== "dumb";

const styles = { bold: 1, dim: 2, green: 32, yellow: 33, cyan: 36 };

function style(text: string, name: keyof typeof styles): string {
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

export function showChanges(changes: string[]): void {
  const label = style("Changes:", "bold");
  if (!changes.length) {
    console.log("  " + label, style("none (CLI only)", "dim"));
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
  return value.startsWith(home + "/") ? "~" + value.slice(home.length) : value;
}

export function showPlatforms(platforms: ReturnType<typeof detect>): void {
  heading("Platforms");
  console.log("Host      CLI  Config  Integration");
  for (const p of platforms) {
    const cli = style(
      (p.executable ? "yes" : "no").padEnd(5),
      p.executable ? "green" : "dim",
    );
    const config = p.configured ? "yes" : "no";
    let status = p.supported
      ? (p.integration?.replaceAll("_", " ") ?? "not checked")
      : "project only";
    if (p.integration === "installed") status = style(status, "green");
    else if (p.integration === "conflict" || p.integration === "needs_update")
      status = style(status, "yellow");
    else if (!p.supported || p.integration === "absent")
      status = style(status, "dim");
    console.log(`${p.id.padEnd(10)}${cli}${config.padEnd(8)}${status}`);
  }
  console.log("Host approval and delivery unknown.");
  console.log("Login shell:", process.env.SHELL ?? "unknown");
}
