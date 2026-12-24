import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Linux RENAME_NOREPLACE publishes exactly one name, even across process
// termination. Never fall back to link/unlink or a clobbering rename.
const renameExclusive = `
import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 1):
    error = ctypes.get_errno()
    raise OSError(error, os.strerror(error), sys.argv[2])
`;

export function stageCreation(
  target: string,
  data: string | ReadonlyMap<string, string>,
  mode: number,
  use: (source: string, publish: () => void) => void,
): void {
  const dir = fs.mkdtempSync(
    path.join(path.dirname(target), ".trellis-write-"),
  );
  const source = path.join(dir, "file");
  let pending = false;
  try {
    const stat = fs.lstatSync(dir);
    if (
      !stat.isDirectory() ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o077) !== 0
    )
      throw new Error("Unsafe migration staging directory " + dir);
    if (typeof data === "string") {
      const fd = fs.openSync(source, "wx", mode);
      pending = true;
      try {
        fs.writeFileSync(fd, data);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } else {
      fs.mkdirSync(source, { mode });
      pending = true;
      for (const [name, content] of data) {
        if (name !== "heap" && name !== "heap.cmd")
          throw new Error("Invalid launcher");
        fs.writeFileSync(path.join(source, name), content, {
          flag: "wx",
          mode: name === "heap" ? 0o755 : 0o666,
          flush: true,
        });
      }
    }
    use(source, () => {
      const result = spawnSync(
        "python3",
        ["-I", "-S", "-c", renameExclusive, source, target],
        { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] },
      );
      if (result.error) throw result.error;
      if (result.status !== 0)
        throw new Error(
          "Migration requires Linux renameat2(RENAME_NOREPLACE): " +
            result.stderr.trim(),
        );
      pending = false;
    });
  } finally {
    if (pending && typeof data === "string") fs.rmSync(source, { force: true });
    if (pending && typeof data !== "string") {
      for (const name of ["heap", "heap.cmd"])
        fs.rmSync(path.join(source, name), { force: true });
      fs.rmdirSync(source);
    }
    fs.rmdirSync(dir);
  }
}
