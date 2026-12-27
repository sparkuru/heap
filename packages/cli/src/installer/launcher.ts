import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { checkLink, directory, stat } from "./storage.js";

// Bind the exact bytes to both paths. A receipt alone cannot authorize
// deletion of a different file, even a copy of this launcher.
function contents(file: string, prefix: string): Buffer {
  const target = path.join(prefix, "current/bin/heap").replaceAll("'", "'\\''");
  return Buffer.from(
    `#!/bin/sh\n# Heap launcher: ${file}\nexec '${target}' "$@"\n`,
  );
}

export function verifyLauncher(file: string, prefix: string): void {
  checkLauncher(file, prefix, 1);
}

function checkLauncher(file: string, prefix: string, links: number): void {
  directory(path.dirname(file));
  const info = stat(file);
  const expected = contents(file, prefix);
  if (
    !info?.isFile() ||
    info.uid !== process.geteuid?.() ||
    info.nlink !== links ||
    (info.mode & 0o7777) !== 0o755 ||
    info.size !== expected.length ||
    !fs.readFileSync(file).equals(expected)
  )
    throw new Error("Missing or changed Heap launcher: " + file);
  fs.accessSync(file, fs.constants.X_OK);
}

function create(
  file: string,
  prefix: string,
  undo?: (() => void)[],
  replace?: string,
): void {
  directory(path.dirname(file));
  const temp = file + "." + randomUUID();
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, contents(file, prefix));
      fs.fchmodSync(fd, 0o755);
    } finally {
      fs.closeSync(fd);
    }
    fs.accessSync(temp, fs.constants.X_OK);
    const staged = fs.lstatSync(temp);
    if (replace) {
      checkLink(file, replace);
      fs.renameSync(temp, file);
    } else {
      // Publish without clobbering a path created since inspection.
      fs.linkSync(temp, file);
    }
    undo?.push(() => {
      const published = fs.lstatSync(file);
      if (published.dev !== staged.dev || published.ino !== staged.ino)
        throw new Error("Replaced Heap launcher: " + file);
      // Cleanup may have failed immediately after linkSync. Only tolerate
      // the extra link if it is our own staging file.
      const pending = replace ? undefined : stat(temp);
      const linked = pending?.dev === staged.dev && pending.ino === staged.ino;
      checkLauncher(file, prefix, linked ? 2 : 1);
      fs.unlinkSync(file);
      if (replace) fs.symlinkSync(replace, file);
      if (linked) fs.unlinkSync(temp);
    });
  } finally {
    if (stat(temp)) fs.unlinkSync(temp);
  }
}

export function publishLauncher(
  file: string,
  prefix: string,
  installed: boolean,
  uninstall: boolean,
  undo: (() => void)[],
  replace?: string,
): void {
  if (installed) {
    verifyLauncher(file, prefix);
    if (uninstall) {
      fs.unlinkSync(file);
      undo.push(() => create(file, prefix));
    }
    return;
  }
  create(file, prefix, undo, replace);
  verifyLauncher(file, prefix);
}
