import fs from "node:fs";
import path from "node:path";
import { findExecutable } from "./hosts.js";
import { directory, load, stat } from "./storage.js";

export interface Installation {
  kind:
    | "development"
    | "managed"
    | "standalone"
    | "foreign"
    | "missing"
    | "broken";
  executable: string | null;
  root: string | null;
  prefix: string | null;
  binDir: string | null;
  version: string | null;
  buildId: string | null;
}

function metadata(file: string): string | null {
  const info = stat(file);
  if (!info?.isFile() || info.size > 65536) return null;
  const value = fs.readFileSync(file, "utf8").trim();
  return value && !/[\p{Cc}]/u.test(value) ? value : null;
}

// Descriptive only. Installation changes must independently check ownership.
export function discoverInstallation(
  home: string,
  entry?: string,
): Installation {
  const executable =
    entry === undefined ? findExecutable("heap") : path.resolve(entry);
  const result: Installation = {
    kind: "missing",
    executable,
    root: null,
    prefix: null,
    binDir: null,
    version: null,
    buildId: null,
  };
  if (!executable) return result;
  try {
    if (!stat(executable)) return result;
    result.kind = "broken";
    const file = fs.realpathSync(executable);
    result.kind = "foreign";
    if (!stat(file)?.isFile()) return result;
    const runtime = file.endsWith("/dist/cli/index.js");
    const root = path.resolve(path.dirname(file), runtime ? "../.." : "..");
    if (
      !runtime &&
      !["bin/heap", "bin/heap.js"].includes(path.relative(root, file))
    )
      return result;
    const manifest = path.join(root, "package.json");
    const info = stat(manifest);
    if (!info?.isFile() || info.size > 65536) return result;
    const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
    if (
      pkg?.name !== "@sparkuru/heap" ||
      typeof pkg.version !== "string" ||
      !pkg.version ||
      /[\p{Cc}]/u.test(pkg.version)
    )
      return result;
    result.root = root;
    result.version = pkg.version;
    result.kind = "broken";
    result.buildId = metadata(path.join(root, "BUILD_ID"));
    if (!runtime) fs.accessSync(file, fs.constants.X_OK);
    const parent = path.dirname(root);
    if (path.basename(parent) === "versions") {
      const prefix = path.dirname(parent);
      const receipt = path.join(prefix, ".heap-installer.json");
      if (stat(receipt) || path.basename(root).startsWith("heap-")) {
        directory(parent);
        const state = load(receipt, home, prefix);
        if (state?.versions[0].id !== path.basename(root)) return result;
        directory(state.binDir);
        const current = path.join(prefix, "current");
        if (
          fs.readlinkSync(current) !== "versions/" + state.versions[0].id ||
          fs.readlinkSync(path.join(state.binDir, "heap")) !==
            path.join(current, "bin/heap") ||
          fs.realpathSync(path.join(current, "bin/heap")) !==
            path.join(root, "bin/heap.js")
        )
          return result;
        return { ...result, kind: "managed", prefix, binDir: state.binDir };
      }
    }
    result.kind = parent.endsWith("/debug/dist") ? "development" : "standalone";
  } catch {
    if (result.kind === "missing") result.kind = "broken";
  }
  return result;
}
