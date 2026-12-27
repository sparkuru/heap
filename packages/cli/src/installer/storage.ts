import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
export const integrations = ["codex", "claude", "opencode"];
export type Managed = Record<string, string>;

export interface Version {
  id: string;
  digest: string;
  version: string;
  buildId?: string;
}
export interface State {
  format: 1;
  createdPrefix: boolean;
  home: string;
  prefix: string;
  binDir: string;
  launcher?: string;
  versions: Version[];
  managed: Managed;
}

export function stat(file: string): fs.Stats | undefined {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

// Linux user-private groups commonly allow group writes under umask 002.
// Require a matching local account and no other primary or listed member.
function privateGroup(info: fs.Stats): boolean {
  if (info.uid !== process.geteuid?.() || info.gid !== process.getegid?.())
    return false;
  const accounts = fs
    .readFileSync("/etc/passwd", "utf8")
    .split("\n")
    .map((line) => line.split(":"))
    .filter((row) => row[3] === String(info.gid));
  const groups = fs
    .readFileSync("/etc/group", "utf8")
    .split("\n")
    .map((line) => line.split(":"))
    .filter((row) => row[2] === String(info.gid));
  return (
    accounts.length === 1 &&
    groups.length === 1 &&
    accounts[0][2] === String(info.uid) &&
    accounts[0][0] === groups[0][0] &&
    groups[0][3].split(",").every((name) => !name || name === accounts[0][0])
  );
}

export function writable(dir: string): void {
  let parent = dir;
  while (!stat(parent)) parent = path.dirname(parent);
  fs.accessSync(parent, fs.constants.W_OK | fs.constants.X_OK);
  if (!(fs.statSync(parent).mode & 0o222))
    throw new Error("Read-only directory: " + parent);
}

export function directory(dir: string): void {
  if (
    !path.isAbsolute(dir) ||
    dir === "/" ||
    /[\p{Cc}]/u.test(dir) ||
    dir.split("/").includes("..")
  )
    throw new Error("Unsafe directory: " + dir);
  let current = "/";
  for (const component of dir.split("/").filter(Boolean)) {
    current = path.join(current, component);
    const info = stat(current);
    if (!info) break;
    if (info.uid === 65534 && info.uid !== process.geteuid?.())
      throw new Error(
        "Cannot verify directory ownership: " +
          current +
          " appears owned by nobody (UID 65534). A sandbox may hide the real owner. " +
          "Retry in a normal terminal as your user. Do not change permissions.",
      );
    const stickyAncestor = current !== dir && !!(info.mode & 0o1000);
    if (
      !info.isDirectory() ||
      (info.uid !== 0 && info.uid !== process.geteuid?.()) ||
      (!stickyAncestor &&
        (info.mode & 2 || (info.mode & 0o020 && !privateGroup(info))))
    )
      throw new Error("Unsafe directory component: " + current);
  }
}

export function contains(parent: string, child: string): boolean {
  return parent === child || child.startsWith(parent + "/");
}

export function runtimePrefix(home: string): string {
  return path.join(home, ".heap/runtime");
}

export function launcherPath(home: string, dir: string): string {
  directory(dir);
  const file = path.join(dir, "heap");
  const entry = path.join(home, ".local/bin/heap");
  if (
    path.resolve(dir) !== dir ||
    contains(dir, home) ||
    contains(path.join(home, ".heap"), dir) ||
    contains(path.join(home, ".heap-installer-hosts.lock"), dir) ||
    (file !== entry && (contains(file, entry) || contains(entry, file)))
  )
    throw new Error("Unsafe launcher directory: " + dir);
  return file;
}

export function load(
  file: string,
  home: string,
  prefix: string,
): State | undefined {
  const info = stat(file);
  if (!info) return;
  if (
    !info.isFile() ||
    info.nlink !== 1 ||
    info.uid !== process.getuid?.() ||
    info.mode & 0o022
  )
    throw new Error("Unsafe receipt: " + file);
  const data: State = JSON.parse(fs.readFileSync(file, "utf8"));
  const hash = (value: unknown): boolean =>
    typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  if (
    data?.format !== 1 ||
    typeof data.createdPrefix !== "boolean" ||
    data.home !== home ||
    data.prefix !== prefix ||
    typeof data.binDir !== "string" ||
    path.resolve(data.binDir) !== data.binDir ||
    (prefix === runtimePrefix(home)
      ? data.binDir !== path.join(home, ".local/bin") ||
        typeof data.launcher !== "string" ||
        data.launcher !== launcherPath(home, path.dirname(data.launcher))
      : data.launcher !== undefined ||
        contains(path.join(home, ".heap"), prefix)) ||
    contains(path.join(home, ".heap"), data.binDir) ||
    !Array.isArray(data.versions) ||
    !data.versions.length ||
    !data.versions.every(
      (v) =>
        typeof v?.id === "string" &&
        /^heap-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v.id) &&
        hash(v.digest) &&
        typeof v.version === "string" &&
        (v.buildId === undefined || typeof v.buildId === "string"),
    ) ||
    new Set(data.versions.map((v) => v.id)).size !== data.versions.length ||
    !data.managed ||
    typeof data.managed !== "object" ||
    Array.isArray(data.managed) ||
    !Object.entries(data.managed).every(
      ([id, digest]) => integrations.includes(id) && hash(digest),
    )
  )
    throw new Error("Invalid Heap receipt: " + file);
  return data;
}

// Hash the complete installed tree, including link text. A modified tree
// must never be executed for rollback or recursively removed on uninstall.
export function digest(root: string): string {
  const hash = createHash("sha256");
  function visit(file: string): void {
    const info = fs.lstatSync(file);
    hash.update(
      JSON.stringify([
        path.relative(root, file),
        info.mode,
        info.isFile() ? info.size : 0,
      ]),
    );
    if (info.isDirectory()) {
      for (const name of fs.readdirSync(file).sort())
        visit(path.join(file, name));
    } else if (info.isSymbolicLink()) {
      const link = fs.readlinkSync(file);
      if (
        path.isAbsolute(link) ||
        !contains(root, path.resolve(path.dirname(file), link)) ||
        !contains(root, fs.realpathSync(file))
      )
        throw new Error("Unsafe payload link: " + file);
      hash.update(JSON.stringify(link));
    } else if (info.isFile() && info.nlink === 1)
      hash.update(fs.readFileSync(file));
    else throw new Error("Unsafe payload file: " + file);
  }
  visit(root);
  return hash.digest("hex");
}

export function checkLink(file: string, expected?: string): void {
  const info = stat(file);
  if (
    info &&
    (!info.isSymbolicLink() ||
      info.nlink !== 1 ||
      info.uid !== process.geteuid?.() ||
      fs.readlinkSync(file) !== expected)
  )
    throw new Error("Refusing to replace foreign path: " + file);
}

export function setLink(
  file: string,
  old: string | undefined,
  next: string | undefined,
): void {
  checkLink(file, old);
  if (!stat(file)) {
    if (next) fs.symlinkSync(next, file);
  } else if (!next) fs.unlinkSync(file);
  else if (old !== next) {
    const temp = file + "." + randomUUID();
    fs.symlinkSync(next, temp);
    try {
      checkLink(file, old);
      fs.renameSync(temp, file);
    } finally {
      if (stat(temp)) fs.unlinkSync(temp);
    }
  }
}
