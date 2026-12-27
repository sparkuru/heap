import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { binding, fingerprint, findExecutable } from "./hosts.js";
import {
  directory,
  integrations,
  shells,
  stat,
  type Managed,
} from "./storage.js";

export const script = "dist/templates/trellis/scripts/heap.py";

// Mirror shlex.join for the two generated POSIX command forms. A substring
// containing the right checkout is insufficient to establish ownership.
function quote(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value)
    ? value
    : "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

function ownsCommand(
  id: string,
  entry: string,
  text: string,
  receipt?: string,
): boolean {
  const executable = findExecutable("python3");
  if (!executable) return false;
  const args = [fs.realpathSync(executable), "-IS", entry, "--distribution"];
  if (!receipt) {
    const command = [...args, "shell", "hint"].map(quote).join(" ");
    const block = text
      .split("# >>> heap shell")[1]
      ?.split("# <<< heap shell")[0];
    return !!block?.includes(
      "    if [[ $(" + command + " 2>/dev/null) == '[heap private]' ]]; then\n",
    );
  }
  args.push("integration", "hook", id);
  if (id === "opencode") {
    const line = text.match(/^ *const \[python, \.\.\.args\] = (\[.*\])$/m);
    return (
      !!line && JSON.stringify(JSON.parse(line[1])) === JSON.stringify(args)
    );
  }
  return (
    JSON.parse(fs.readFileSync(receipt, "utf8")).command ===
    args.map(quote).join(" ")
  );
}

export interface Bindings {
  managed: Managed;
  snapshot: string;
}

// Bind confirmation to the configuration and owner files together. The
// trusted incoming runtime additionally checks each event, plugin hash and
// signed shell block when applying its own change.
export function developmentBindings(
  home: string,
  link: string,
  desired: string[],
): Bindings {
  const entry = path.resolve(path.dirname(link), "..", script);
  const managed: Managed = {};
  const hash = createHash("sha256");
  const store = path.join(home, ".heap/integrations");
  directory(store);
  if (stat(store)) {
    for (const name of fs.readdirSync(store)) {
      if (
        name.endsWith(".owner.json") &&
        !integrations.includes(name.slice(0, -".owner.json".length))
      )
        throw new Error("Review unsupported Heap binding: " + name);
    }
  }
  for (const id of [...integrations, ...shells]) {
    const { file, target, receipt } = binding(home, id);
    const info = stat(target);
    if (
      info &&
      (info.size > 4194304 ||
        info.uid !== process.geteuid?.() ||
        fs.realpathSync(target) !== target)
    )
      throw new Error("Unsafe configuration: " + file);
    const text = info ? fs.readFileSync(target, "utf8") : "";
    const owner = receipt && stat(receipt);
    if (
      owner &&
      (owner.size > 4194304 ||
        owner.uid !== process.geteuid?.() ||
        owner.mode & 0o022)
    )
      throw new Error("Unsafe receipt: " + receipt);
    const fingerprintBefore = fingerprint(home, id);
    hash.update(
      JSON.stringify([id, target, info?.ino, text, fingerprintBefore]),
    );
    if (!fingerprintBefore) {
      if (
        text.includes("--distribution integration hook") ||
        text.includes("debug/dist/current/") ||
        (id === "opencode" && info)
      )
        throw new Error("Missing Heap ownership: " + id);
      continue;
    }
    if (!desired.includes(id))
      throw new Error(
        "Select the existing Heap binding before takeover: " + id,
      );
    if (!ownsCommand(id, entry, text, receipt))
      throw new Error(
        "Foreign or outdated Heap binding: " +
          id +
          ". Review the development integration first.",
      );
    managed[id] = fingerprintBefore;
  }
  return { managed, snapshot: hash.digest("hex") };
}
