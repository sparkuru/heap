import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const source = dirname(fileURLToPath(import.meta.url));

test("package, extract and launch offline from a different directory", (t) => {
  const repo = fs.mkdtempSync(join(tmpdir(), "heap pack "));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const home = join(repo, "home");
  const out = join(repo, "debug/dist");
  const current = join(out, "current");
  const root = join(repo, "heap");
  const env = { HOME: home, PATH: process.env.PATH };
  fs.mkdirSync(home);
  fs.mkdirSync(join(repo, "node_modules/.pnpm"), { recursive: true });
  fs.mkdirSync(join(out, "previous"), { recursive: true });
  fs.symlinkSync("previous", current);
  fs.cpSync(source, join(repo, "debug/installer"), { recursive: true });
  fs.copyFileSync(join(source, "../pack.mjs"), join(repo, "debug/pack.mjs"));
  function write(name, text) {
    const path = join(repo, name);
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, text);
  }
  for (const file of ["LICENSE", "COPYRIGHT", "readme.md", "MIGRATION.md"])
    write(file, file);
  write("packages/core/package.json", "{}");
  write("packages/core/dist/index.js", "");
  write(
    "packages/cli/package.json",
    JSON.stringify({ version: "1.2.3", dependencies: { core: "*" } }),
  );
  fs.mkdirSync(join(repo, "packages/cli/node_modules"));
  fs.symlinkSync("../../core", join(repo, "packages/cli/node_modules/core"));
  write(
    "packages/cli/bin/heap.js",
    `#!/usr/bin/env node
console.log(process.argv[2] === "--version" ? "1.2.3" : "{}");`,
  );
  write("packages/cli/dist/cli/index.js", "");
  const gitDir = execFileSync("git", ["rev-parse", "--absolute-git-dir"], {
    cwd: source,
    encoding: "utf8",
  }).trim();
  function pack() {
    return spawnSync(process.execPath, ["debug/pack.mjs", "--if-current"], {
      cwd: repo,
      env: { ...env, GIT_DIR: gitDir },
      encoding: "utf8",
    });
  }
  const missing = pack();
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /installer\/index.js/);
  assert.equal(fs.readlinkSync(current), "previous");
  assert.deepEqual(fs.readdirSync(out).sort(), ["current", "previous"]);

  write(
    "packages/cli/dist/installer/index.js",
    `
console.log(JSON.stringify({success:true,args:process.argv.slice(2)}));`,
  );
  const result = pack();
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(fs.readlinkSync(current), "previous");
  assert.ok(fs.existsSync(join(out, "previous")));
  assert.equal(
    execFileSync(join(current, "bin/heap"), ["--version"], {
      cwd: home,
      env,
      encoding: "utf8",
    }).trim(),
    "1.2.3",
  );
  for (const archive of [
    "heap-p11.tar.gz",
    `heap-1.2.3-linux-${process.arch}.tar.gz`,
  ]) {
    execFileSync("sha256sum", ["-c", archive + ".sha256"], { cwd: out, env });
    execFileSync("tar", ["-xzf", join(out, archive)], { cwd: repo, env });
  }
  assert.equal(fs.readlinkSync(join(repo, "heap-p11/bin/heap")), "heap.js");
  assert.deepEqual(fs.readdirSync(root).sort(), [
    "AGENTS.md",
    "LICENSE",
    "README.md",
    "checksums.sha256",
    "install.sh",
    "payload",
    "uninstall.sh",
  ]);
  for (const file of ["README.md", "AGENTS.md"]) {
    assert.deepEqual(
      fs.readFileSync(join(root, file)),
      fs.readFileSync(join(source, file)),
    );
  }
  execFileSync("sha256sum", ["-c", "checksums.sha256"], { cwd: root, env });
  function launch(script, args, path = env.PATH) {
    const run = spawnSync(join(root, script), args, {
      cwd: home,
      env: { ...env, PATH: path },
      encoding: "utf8",
    });
    assert.equal(run.error, undefined);
    const response = JSON.parse(run.stdout);
    assert.equal(run.status, response.success ? 0 : 1, run.stderr);
    return response;
  }
  const inspect = ["--inspect", "--json"];
  assert.deepEqual(launch("install.sh", inspect), {
    success: true,
    args: inspect,
  });
  assert.deepEqual(fs.readdirSync(home), []);
  const args = ["--prefix", "a b", "--json"];
  assert.deepEqual(launch("uninstall.sh", args), {
    success: true,
    args: [...args, "--uninstall"],
  });
  assert.match(launch("install.sh", inspect, home).error, /Node.js/);
  function rejected() {
    assert.match(launch("install.sh", inspect).error, /integrity/);
  }
  fs.mkdirSync(join(root, "extra"));
  rejected();
  fs.rmdirSync(join(root, "extra"));
  write("heap/.hidden", "");
  rejected();
  fs.unlinkSync(join(root, ".hidden"));
  const link = join(root, "payload/bin/heap");
  fs.unlinkSync(link);
  fs.symlinkSync("./heap.js", link);
  rejected();
  fs.unlinkSync(link);
  fs.symlinkSync("heap.js", link);
  write("heap/payload/dist/installer/index.js", "throw Error()");
  rejected();
});
