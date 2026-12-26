// Embedded in the launchers. Detect corruption, not provenance: the archive
// and its expected digest must come from a trusted distribution channel.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";

export function checksums(root) {
  const lines = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(join(root, dir)).sort()) {
      const name = join(dir, entry);
      if (name === "checksums.sha256") continue;
      if (/[\\\r\n\uFFFD]/u.test(name)) throw new Error("Unsafe filename");
      const path = join(root, name);
      const stat = fs.lstatSync(path);
      if (stat.isDirectory()) {
        lines.push("# directory " + name);
        visit(name);
        continue;
      }
      const hash = createHash("sha256");
      if (stat.isSymbolicLink()) {
        const target = fs.readlinkSync(path);
        const payload = join(root, "payload") + sep;
        if (
          isAbsolute(target) ||
          !resolve(root, dir, target).startsWith(payload) ||
          !fs.realpathSync(path).startsWith(payload)
        )
          throw new Error("Unsafe link: " + name);
        // GNU sha256sum follows links. Record link text separately instead.
        lines.push(
          "# symlink " + hash.update(target).digest("hex") + "  " + name,
        );
      } else if (stat.isFile()) {
        hash.update(fs.readFileSync(path));
        lines.push(hash.digest("hex") + "  " + name);
      } else {
        throw new Error("Unexpected file type: " + name);
      }
    }
  }
  visit("");
  return lines.join("\n") + "\n";
}

export function verify(root) {
  const manifest = join(root, "checksums.sha256");
  if (
    !fs.lstatSync(manifest).isFile() ||
    fs.readFileSync(manifest, "utf8") !== checksums(root)
  )
    throw new Error("Invalid Heap distribution");
}
