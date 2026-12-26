// Run node debug/pack.mjs after pnpm build. Requires GNU tar and gzip.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { checksums } from "./installer/checksums.mjs";

const debug = dirname(fileURLToPath(import.meta.url));
const repo = dirname(debug);
const cli = join(repo, "packages/cli");
const core = join(repo, "packages/core");
const store = join(repo, "node_modules/.pnpm");
const out = join(debug, "dist");
const name = "heap-p11";
const current = join(out, "current");

function enabled() {
  return (
    fs.lstatSync(out, { throwIfNoEntry: false })?.isDirectory() &&
    fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()
  );
}

const publish = enabled();
if (!publish && process.argv.includes("--if-current")) process.exit(0);

const revision = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
  cwd: repo,
  encoding: "utf8",
}).trim();

function checkDirectory(path) {
  if (fs.realpathSync(path) !== path || !fs.statSync(path).isDirectory()) {
    throw new Error("Expected local directory: " + path);
  }
}

function copyDocument(source, target) {
  if (!fs.lstatSync(source).isFile())
    throw new Error("Invalid document: " + source);
  fs.mkdirSync(dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function copy(source, target) {
  fs.cpSync(source, target, {
    recursive: true,
    filter(path) {
      const entry = basename(path);
      if (
        /^(node_modules|\.git|\.trellis|\.heap|\.npmrc|\.pnpmfile.cjs|\.yarnrc.*|\.env.*|\.cache|\.ssh|__pycache__|logs?|\.DS_Store)$/i.test(
          entry,
        ) ||
        /\.(log(\.\d+)?|pyc|pem|key)$/i.test(entry)
      )
        return false;
      const stat = fs.lstatSync(path);
      if (!stat.isDirectory() && !stat.isFile()) {
        throw new Error("Unexpected link or special file: " + path);
      }
      return true;
    },
  });
}

// Resolve only direct links in each pnpm dependency group. Never search
// ancestor node_modules, NODE_PATH or a user's global installation.
function resolveDependency(source, dep, optional) {
  if (!/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(dep)) {
    throw new Error("Invalid dependency name: " + dep);
  }
  const group =
    source === cli || source === core
      ? join(source, "node_modules")
      : join(
          source.slice(0, source.lastIndexOf("/node_modules/")),
          "node_modules",
        );
  const link = join(group, dep);
  if (optional && !fs.lstatSync(link, { throwIfNoEntry: false })) return;
  const path = fs.realpathSync(link);
  if (path !== core && !path.startsWith(store + "/")) {
    throw new Error("Unexpected package location for " + dep);
  }
  return path;
}

const packages = new Map();
function collect(source, target) {
  packages.set(source, target);
  const manifest = join(source, "package.json");
  if (!fs.lstatSync(manifest).isFile()) throw new Error("Invalid " + manifest);
  const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
  if (source === cli || source === core) {
    copy(join(source, "dist"), join(target, "dist"));
    if (source === cli) copy(join(source, "bin"), join(target, "bin"));
    delete pkg.devDependencies;
    delete pkg.scripts;
    fs.writeFileSync(
      join(target, "package.json"),
      JSON.stringify(pkg, null, 2) + "\n",
    );
  } else {
    copy(source, target);
  }

  const deps = {
    ...pkg.peerDependencies,
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
  };
  for (const dep of Object.keys(deps).sort()) {
    const optional =
      Object.hasOwn(pkg.optionalDependencies ?? {}, dep) ||
      (!Object.hasOwn(pkg.dependencies ?? {}, dep) &&
        pkg.peerDependenciesMeta?.[dep]?.optional);
    const path = resolveDependency(source, dep, optional);
    if (!path) continue;
    if (!packages.has(path)) {
      collect(path, join(root, "node_modules/.deps", String(packages.size)));
    }
    const link = join(target, "node_modules", dep);
    fs.mkdirSync(dirname(link), { recursive: true });
    fs.symlinkSync(relative(dirname(link), packages.get(path)), link);
  }
}

function smokeTest(root) {
  const home = fs.mkdtempSync(join(tmpdir(), "heap-smoke-"));
  try {
    const cwd = join(home, "work");
    fs.mkdirSync(cwd);
    const run = (arg) =>
      execFileSync(join(root, "bin/heap"), [arg], {
        cwd,
        env: { HOME: home, PATH: process.env.PATH },
        encoding: "utf8",
      });
    const pkg = JSON.parse(fs.readFileSync(join(root, "package.json"), "utf8"));
    if (run("--version").trim() !== pkg.version)
      throw new Error("Unexpected heap version");
    JSON.parse(run("probe"));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

function compress(name, archive = name + ".tar.gz") {
  execFileSync(
    "tar",
    [
      "--sort=name",
      "--mtime=@0",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "--mode=u+rwX,go+rX,go-w",
      "-czf",
      archive,
      name,
    ],
    { cwd: temp, env: { PATH: process.env.PATH, LC_ALL: "C" } },
  );
  const digest = createHash("sha256")
    .update(fs.readFileSync(join(temp, archive)))
    .digest("hex");
  fs.writeFileSync(
    join(temp, archive + ".sha256"),
    digest + "  " + archive + "\n",
  );
  return { archive, digest };
}

function stageInstaller() {
  const source = join(debug, "installer");
  const dir = join(temp, "heap");
  const { version } = JSON.parse(
    fs.readFileSync(join(root, "package.json"), "utf8"),
  );
  if (typeof version !== "string" || !/^[0-9][a-zA-Z0-9.+-]*$/.test(version))
    throw new Error("Invalid Heap version");
  if (!fs.lstatSync(join(root, "dist/installer/index.js")).isFile())
    throw new Error("Missing installer entry");
  checkDirectory(source);
  fs.mkdirSync(dir);
  for (const file of ["README.md", "AGENTS.md"]) {
    copyDocument(join(source, file), join(dir, file));
  }
  copyDocument(join(root, "LICENSE"), join(dir, "LICENSE"));
  const checker = fs.readFileSync(join(source, "checksums.mjs"), "utf8");
  const launcher = fs
    .readFileSync(join(source, "launch.sh"), "utf8")
    .replace("# EMBED_CHECKSUMS", () => checker);
  for (const script of ["install.sh", "uninstall.sh"]) {
    fs.writeFileSync(join(dir, script), launcher, { mode: 0o755 });
  }
  // Move only the staged tree. Relative dependency links stay intact.
  fs.renameSync(root, join(dir, "payload"));
  fs.writeFileSync(join(dir, "checksums.sha256"), checksums(dir));
  return {
    name: "heap",
    archive: `heap-${version}-linux-${process.arch}.tar.gz`,
  };
}

for (const path of [cli, core, store]) checkDirectory(path);
fs.mkdirSync(out, { recursive: true });
checkDirectory(out);
const temp = fs.mkdtempSync(join(out, ".pack-"));
const root = join(temp, name);
try {
  collect(cli, root);
  for (const entry of [
    join(root, "dist/cli/index.js"),
    join(packages.get(core), "dist/index.js"),
  ]) {
    if (!fs.statSync(entry).isFile())
      throw new Error("Missing build entry: " + entry);
  }
  for (const file of ["LICENSE", "COPYRIGHT", "readme.md", "MIGRATION.md"]) {
    copyDocument(join(repo, file), join(root, file));
  }
  for (const file of ["README.md", "FEEDBACK.md"]) {
    const source = join(debug, file);
    if (fs.existsSync(source)) copyDocument(source, join(root, "debug", file));
  }
  fs.writeFileSync(join(root, "BUILD_ID"), revision + "\n");
  fs.chmodSync(join(root, "bin/heap.js"), 0o755);
  fs.symlinkSync("heap.js", join(root, "bin/heap"));
  if (publish) smokeTest(root);
  const legacy = compress(name);
  const installer = stageInstaller();
  const distribution = compress(installer.name, installer.archive);
  for (const { archive } of [legacy, distribution]) {
    for (const file of [archive, archive + ".sha256"]) {
      fs.renameSync(join(temp, file), join(out, file));
    }
  }
  if (publish && enabled()) {
    const version = revision + "-" + basename(temp).slice(".pack-".length);
    const target = join(out, version);
    if (fs.lstatSync(target, { throwIfNoEntry: false }))
      throw new Error("Release already exists: " + target);
    fs.renameSync(join(temp, installer.name, "payload"), target);
    const link = join(temp, "current");
    fs.symlinkSync(version, link);
    if (enabled()) fs.renameSync(link, current);
  }
  for (const { archive, digest } of [legacy, distribution]) {
    console.log(`debug/dist/${archive}  ${revision}  ${digest}`);
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
