import { emitKeypressEvents, type Key } from "node:readline";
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

export function displayValue(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "?");
}

export function command(text: string): string {
  return style(text, "cyan");
}

export function outcome(
  state: "ok" | "optional" | "warning" | "error",
  text: string,
): string {
  switch (state) {
    case "ok":
      return style("✓ " + text, "green");
    case "optional":
      return "○ " + text;
    case "warning":
      return style("! " + text, "yellow");
    case "error":
      return style("✗ " + text, "red");
  }
}

// The standalone installer has no npm dependencies. Measure plain text
// before styling, counting common wide glyphs and emoji as two cells.
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function cells(glyph: string): number {
  return /[\p{Emoji_Presentation}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60]|\ufe0f/u.test(
    glyph,
  )
    ? 2
    : 1;
}

export function textWidth(text: string): number {
  let width = 0;
  for (const { segment } of segments.segment(text)) width += cells(segment);
  return width;
}

export function wrap(text: string, indent = 4): string {
  const width = columns() - indent;
  if (textWidth(text) <= width) return text;
  const lines: string[] = [];
  let line = "";
  let used = 0;
  for (const word of text.split(" ")) {
    if (line && used + 1 + textWidth(word) > width) {
      lines.push(line);
      line = "";
      used = 0;
    }
    if (line) {
      line += " ";
      used++;
    }
    for (const { segment } of segments.segment(word)) {
      const size = cells(segment);
      if (used + size > width) {
        lines.push(line);
        line = "";
        used = 0;
      }
      line += segment;
      used += size;
    }
  }
  return [...lines, line].join("\n" + " ".repeat(indent));
}

export interface Suggestion {
  command: string;
  description: string;
}

export function showSuggestions(items: Suggestion[]): void {
  if (!items.length) return;
  heading("Suggestions");
  const width = Math.max(...items.map((item) => textWidth(item.command)));
  for (const { command: name, description } of items) {
    const inline = width + 4 + textWidth(description) <= columns();
    const gap = inline ? " ".repeat(width + 2 - textWidth(name)) : "\n    ";
    console.log("  " + command(wrap(name, 2)) + gap + wrap(description));
  }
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
  console.log(style(title, "bold"));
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
        ? outcome("warning", "Disabled")
        : outcome("ok", "Installed");
    case "absent":
      return outcome("optional", "Not configured");
    case "needs_update":
      return outcome(
        "warning",
        disabled ? "Update (disabled)" : "Needs update",
      );
    case "conflict":
      return outcome("error", "Conflict");
    default:
      return outcome("warning", status ? "Unknown" : "Not checked");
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
  showHookChecks(platforms);
}

export function showHookChecks(platforms: Host[]): void {
  const configured = platforms.filter(
    (p) =>
      p.supported &&
      ["installed", "needs_update"].includes(p.integration ?? ""),
  );
  if (!configured.length) return;
  heading("Hooks");
  console.log(
    "  " +
      outcome("warning", wrap("Host approval and hook execution are unknown.")),
  );
  console.log("  " + wrap("Check the integration settings:", 2));
  for (const host of configured) {
    console.log("    " + command(wrap("heap integration doctor " + host.id)));
  }
  if (configured.some((p) => p.id === "codex"))
    console.log("  " + wrap("Review Codex permissions in /hooks.", 2));
  console.log(
    "  " +
      wrap("Start a new session and check the host log for Heap events.", 2),
  );
}

export async function selectHosts(
  ids: string[],
  defaults: string[],
  locked: string[],
): Promise<string[]> {
  const checked = new Set(defaults);
  console.log("  ↑↓ move   Space toggle   Enter accept");
  await selectMenu(
    ids,
    (id) =>
      `[${checked.has(id) ? "x" : " "}] ${hostName(id)}${locked.includes(id) ? " (keep)" : ""}`,
    (id) => {
      if (!locked.includes(id) && !checked.delete(id)) checked.add(id);
    },
  );
  return ids.filter((id) => checked.has(id));
}

export async function selectDirectory(
  parent: string,
  dir: string,
): Promise<number> {
  // The question above shows both full paths. Keep each menu row on one
  // line so moving the cursor never overwrites a wrapped path.
  function label(prefix: string, value: string): string {
    const limit = process.stdout.columns - 5;
    if (textWidth(prefix + value) <= limit) return prefix + value;
    let width = textWidth(prefix) + 1;
    let tail = "";
    for (const { segment } of [...segments.segment(value)].reverse()) {
      width += cells(segment);
      if (width > limit) break;
      tail = segment + tail;
    }
    return prefix + "…" + tail;
  }
  console.log("  ↑↓ move   Enter accept");
  return selectMenu([label("Yes, use ", parent), label("No, keep ", dir)]);
}

// The archive runs without Inquirer. Own raw input only while a menu is open.
async function selectMenu(
  labels: string[],
  format: (item: string) => string = (item) => item,
  toggle?: (item: string) => void,
): Promise<number> {
  const input = process.stdin;
  const output = process.stdout;
  let cursor = 0;
  function draw(): void {
    output.cursorTo(0);
    output.clearScreenDown();
    output.write(
      labels
        .map((label, index) => {
          const active = index === cursor;
          const line = `  ${active ? "❯" : " "} ${format(label)}`;
          return active ? command(line) : line;
        })
        .join("\n"),
    );
  }
  emitKeypressEvents(input);
  const raw = input.isRaw;
  input.setRawMode(true);
  input.resume();
  try {
    return await new Promise<number>((resolve, reject) => {
      function stop(): void {
        input.off("keypress", onKey);
        input.off("end", cancel);
      }
      function cancel(): void {
        stop();
        reject(new Error("Cancelled"));
      }
      function onKey(_text: string, key: Key): void {
        if (
          key.name === "escape" ||
          (key.ctrl && ["c", "d"].includes(key.name ?? ""))
        )
          return cancel();
        if (key.name === "return" || key.name === "enter") {
          stop();
          resolve(cursor);
          return;
        }
        if (key.name === "up")
          cursor = (cursor + labels.length - 1) % labels.length;
        else if (key.name === "down") cursor = (cursor + 1) % labels.length;
        else if (toggle && key.name === "space") toggle(labels[cursor]);
        else if (!toggle) {
          stop();
          reject(new Error("Invalid choice. Use ↑↓ and Enter."));
          return;
        } else return;
        output.moveCursor(0, 1 - labels.length);
        draw();
      }
      input.on("keypress", onKey);
      input.once("end", cancel);
      draw();
    });
  } finally {
    input.pause();
    input.setRawMode(raw);
    console.log();
  }
}
