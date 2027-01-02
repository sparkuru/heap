import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { conversionTemplates } from "../../src/commands/convert.js";
import { migrate } from "../../src/commands/migrate.js";
import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";
import { previousHeapAgents } from "../fixtures/agents.js";

const scripts = path.resolve("src/templates/trellis/scripts");
const historical = path.resolve("test/fixtures/migrate-private");
let home: string;
let root: string;
const file = (name: string) => path.join(root, name);
const read = (name: string) => fs.readFileSync(file(name), "utf8");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap-mode-");
  root = path.join(home, "business");
  fs.mkdirSync(root);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_OPTIONAL_LOCKS", "0");
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
  ])
    vi.stubEnv(name, undefined);
  vi.spyOn(process, "cwd").mockImplementation(() => root);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  git("init", "-q");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

function runWithTemplates(input: string | undefined, ...args: string[]) {
  return spawnSync(
    "python3",
    ["-IS", path.join(scripts, "heap.py"), "--distribution", ...args],
    {
      cwd: root,
      encoding: "utf8",
      input,
    },
  );
}

function run(...args: string[]) {
  return runWithTemplates(args[0] === "convert" ? conversionTemplates() : undefined, ...args);
}

function successWithTemplates(input: string, ...args: string[]) {
  const result = runWithTemplates(input, "convert", ...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, string>;
}

function success(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, string>;
}

function refused(...args: string[]) {
  const result = run("convert", ...args);
  expect(result.status, result.stdout).not.toBe(0);
  return result.stderr;
}

function receiptHash(value: string): string {
  return createHash("sha256").update(value.replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

function seedEarlierMigration(): { agents: string; suffix: string; paths: string[] } {
  const receipt = ".heap/.template-hashes.json";
  const record = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
  const samples: [string, string][] = [
    [".codex/hooks/inject-workflow-state.py", "codex-workflow-state.py"],
    [".opencode/plugins/inject-workflow-state.js", "opencode-workflow-state.js"],
    [".codex/agents/heap-check.toml", "codex-agent-heap-check.toml"],
    [".opencode/agents/heap-check.md", "opencode-agent-heap-check.md"],
  ];
  for (const [name, fixture] of samples) {
    const bytes = fs.readFileSync(path.join(historical, fixture));
    fs.writeFileSync(file(name), bytes);
    record.hashes[name] = receiptHash(bytes.toString("utf8"));
  }
  const template = fs.readFileSync(path.join(historical, "agents-2027-01-02.md"), "utf8");
  // The earlier planner replaced the marker span, leaving this entire suffix
  // untouched, then stored a hash of the customized document.
  const suffix = "\n\n## Project guidance\nKeep this exact suffix.\n";
  const agents = "User prefix\n" + template.slice(0, -1) + suffix;
  fs.writeFileSync(file("AGENTS.md"), agents);
  record.hashes["AGENTS.md"] = receiptHash(agents);
  fs.writeFileSync(file(receipt), JSON.stringify(record, null, 2));
  return { agents, suffix: "User prefix\n" + suffix, paths: samples.map(([name]) => name) };
}

function seedStaleMigration(): { agents: string; remaining: string; transaction: string } {
  const receipt = ".heap/.template-hashes.json";
  const record = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
  for (const [name, fixture] of [
    [".codex/agents/heap-check.toml", "codex-agent-heap-check.toml"],
    [".opencode/agents/heap-check.md", "opencode-agent-heap-check.md"],
  ]) {
    const content = fs.readFileSync(path.join(historical, fixture));
    fs.writeFileSync(file(name), content);
    record.hashes[name] = receiptHash(content.toString("utf8"));
  }
  const legacy = fs.readFileSync(path.join(historical, "trellis-0.6.17-agents.md"), "utf8");
  const template = fs.readFileSync(path.join(historical, "agents-2027-01-02.md"), "utf8");
  const prefix = "User prefix\r\n";
  const suffix = "\n\nRead `.trellis/workflow.md` for project rules.\r\n";
  const original = prefix + legacy.trimEnd() + suffix;
  // The actual prior build inserted the marker span without the template's
  // final LF, hashed this preimage, then rewrote the live document path.
  const preimage = prefix + template.trimEnd() + suffix;
  const agents = preimage.replace(".trellis/workflow.md", ".heap/workflow.md");
  const remaining = prefix + suffix.replace(".trellis/workflow.md", ".heap/workflow.md");
  record.hashes["AGENTS.md"] = receiptHash(preimage);
  fs.writeFileSync(file("AGENTS.md"), agents);
  fs.writeFileSync(file(receipt), JSON.stringify(record, null, 2));
  const originalReceipt = JSON.stringify({ __version: 2, hashes: { "AGENTS.md": receiptHash(legacy) } });
  const tx = {
    version: 2,
    root: fs.realpathSync(root),
    backup: [
      { name: "AGENTS.md", mode: 0o644, bytes: Buffer.from(original).toString("base64") },
      { name: ".trellis/.template-hashes.json", mode: 0o644, bytes: Buffer.from(originalReceipt).toString("base64") },
    ],
    changes: [
      { name: "AGENTS.md", after: createHash("sha256").update(agents).digest("hex"), access: "0".repeat(64) },
      { name: ".trellis/.template-hashes.json", after: createHash("sha256").update(read(receipt)).digest("hex"), access: "1".repeat(64) },
    ],
    moves: [],
    createdDirs: [],
  };
  // Transaction fingerprints use raw bytes, unlike LF-normalized receipts.
  const key = createHash("sha256").update(tx.root).digest("hex");
  const directory = path.join(home, ".heap", "migrations", key);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const raw = JSON.stringify(tx);
  const transaction = path.join(directory, `applied.${createHash("sha256").update(raw).digest("hex")}.json`);
  fs.writeFileSync(transaction, raw, { mode: 0o600 });
  return { agents, remaining, transaction };
}

it("pins the rendered integrations from the actual prior installation", () => {
  const templates = JSON.parse(conversionTemplates()) as { historical: Record<string, string> };
  const receipt = JSON.parse(fs.readFileSync(path.join(historical, "prior-rendered-receipt.json"), "utf8"));
  expect(templates.historical).toEqual(receipt);
  const agent = fs.readFileSync(path.join(historical, "codex-agent-heap-check.toml"));
  expect(createHash("sha256").update(agent).digest("hex")).toBe(
    "4ab6b0afa689e462e1069ee3f4b94c55f59f3e893a6d687a165ea51d7b173d0c",
  );
  expect(templates.historical[".codex/agents/heap-check.toml"]).toBe(receiptHash(agent.toString("utf8")));
});

it("proves a prior live-document stale receipt and preserves it through re-export and update", async () => {
  await init({ yes: true, codex: true, opencode: true, user: "demo" });
  const prior = seedStaleMigration();
  fs.writeFileSync(file(".opencode/personal.txt"), "unrelated\n");
  const stored = JSON.parse(read(".heap/.template-hashes.json")) as { hashes: Record<string, string> };
  expect(stored.hashes["AGENTS.md"]).not.toBe(receiptHash(prior.agents));

  success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe(prior.remaining);
  expect(read(".opencode/personal.txt")).toBe("unrelated\n");
  expect(fs.existsSync(file(".codex/agents/heap-check.toml"))).toBe(false);
  success("convert", "--to", "shared", "--yes");
  expect(read("AGENTS.md")).toBe(prior.agents);
  const exported = JSON.parse(read(".heap/.template-hashes.json")) as { hashes: Record<string, string> };
  expect(exported.hashes["AGENTS.md"]).toBe(receiptHash(prior.agents));

  await update({ force: true });
  const updated = read("AGENTS.md");
  expect(updated.startsWith("User prefix\r\n")).toBe(true);
  expect(updated.endsWith("\n\nRead `.heap/workflow.md` for project rules.\r\n")).toBe(true);
  success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe(prior.remaining);
  success("convert", "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(updated);
}, 60_000);

it.each([
  "missing", "checksum", "unsafe-mode", "duplicate-transaction", "wrong-root", "receipt",
  "document", "backup", "forged-rewrite",
])(
  "refuses %s stale-receipt evidence without publishing",
  async (kind) => {
    await init({ yes: true, codex: true, opencode: true, user: "demo" });
    const prior = seedStaleMigration();
    const originalTx = fs.readFileSync(prior.transaction, "utf8");
    const tx = JSON.parse(originalTx) as {
      root: string;
      backup: { name: string; bytes: string }[];
      changes: { name: string; after: string }[];
    };
    if (kind === "missing") fs.unlinkSync(prior.transaction);
    else if (kind === "checksum") fs.appendFileSync(prior.transaction, " ");
    else if (kind === "unsafe-mode") fs.chmodSync(prior.transaction, 0o644);
    else if (kind === "duplicate-transaction") {
      fs.copyFileSync(prior.transaction, path.join(path.dirname(prior.transaction), "preparing.extra.json"));
    } else {
      if (kind === "wrong-root") tx.root += "-different";
      if (kind === "receipt") {
        const receipt = ".heap/.template-hashes.json";
        const record = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
        record.hashes["AGENTS.md"] = "a".repeat(64);
        fs.writeFileSync(file(receipt), JSON.stringify(record));
        const entry = tx.changes.find((item) => item.name === ".trellis/.template-hashes.json");
        if (!entry) throw new Error("Missing receipt change");
        entry.after = createHash("sha256").update(read(receipt)).digest("hex");
      }
      if (kind === "document" || kind === "forged-rewrite") {
        fs.appendFileSync(file("AGENTS.md"), "later user edit\n");
        if (kind === "forged-rewrite") {
          const entry = tx.changes.find((item) => item.name === "AGENTS.md");
          if (!entry) throw new Error("Missing guidance change");
          entry.after = createHash("sha256").update(fs.readFileSync(file("AGENTS.md"))).digest("hex");
        }
      }
      if (kind === "backup") {
        const entry = tx.backup.find((item) => item.name === "AGENTS.md");
        if (!entry) throw new Error("Missing guidance backup");
        entry.bytes = Buffer.from(Buffer.from(entry.bytes, "base64").toString("utf8") + "forged\n").toString("base64");
      }
      fs.unlinkSync(prior.transaction);
      const raw = JSON.stringify(tx);
      const name = `applied.${createHash("sha256").update(raw).digest("hex")}.json`;
      fs.writeFileSync(path.join(path.dirname(prior.transaction), name), raw, { mode: 0o600 });
    }
    const before = fs.readFileSync(file("AGENTS.md"));
    const error = refused("--to", "private");
    expect(error).toContain("Unverified template receipt for AGENTS.md");
    expect(error).not.toContain("project rules");
    expect(fs.readFileSync(file("AGENTS.md"))).toEqual(before);
    expect(success("probe").status).toBe("shared");
  }, 30_000,
);

function startLocalBatch() {
  fs.mkdirSync(file(".heap/tasks/example"), { recursive: true });
  fs.writeFileSync(file(".heap/tasks/example/task.json"), '{"id":"example","status":"planning"}');
  const start = [
    "init", "--task", "example", "--source", "approval", "--scope", "test",
    "--allow", "plan",
  ];
  success("unattended", ...start);
  return start;
}

function checkpoints() {
  const directory = file(".heap/.runtime/unattended");
  return fs.readdirSync(directory).map((name) => [
    name,
    fs.readFileSync(path.join(directory, name), "utf8"),
  ]);
}

it("protects Shared claims, including revoked claims, until reconciled", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  const start = startLocalBatch();
  expect(refused("--to", "private")).toContain("unattended batch");
  success("unattended", "begin", "example", "plan");
  const claimed = checkpoints();
  expect(refused("--to", "private")).toContain("unreconciled claims");
  expect(checkpoints()).toEqual(claimed);
  success("unattended", "revoke", "--reason", "stop");
  const revoked = checkpoints();
  expect(refused("--to", "private")).toContain("--evidence");
  expect(checkpoints()).toEqual(revoked);
  expect(success("probe").status).toBe("shared");

  success("unattended", ...start, "--evidence", "effects checked");
  success("unattended", "revoke", "--reason", "closed");
  const closed = checkpoints();
  fs.writeFileSync(file(".heap/scripts/heap_unattended.py"), "raise SystemExit(79)");
  const converted = success("convert", "--to", "private");
  for (const [name, data] of closed) {
    expect(fs.readFileSync(path.join(converted.backup, ".heap/.runtime/unattended", name), "utf8")).toBe(data);
  }
});

it("converts completed Shared batches but refuses damaged or in-flight checkpoints", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  startLocalBatch();
  success("unattended", "begin", "example", "plan");
  success("unattended", "finish", "example", "plan", "--evidence", "done");
  const directory = file(".heap/.runtime/unattended");
  const first = path.join(directory, "000000000001.json");
  const original = fs.readFileSync(first, "utf8");
  fs.writeFileSync(first, original.replace('"scope":"test"', '"scope":"damaged"'));
  expect(refused("--to", "private")).toContain("damaged");
  fs.writeFileSync(first, original);
  const second = path.join(directory, "000000000002.json");
  const missing = path.join(directory, "000000000004.json");
  fs.renameSync(second, missing);
  expect(refused("--to", "private")).toContain("Cannot verify");
  fs.renameSync(missing, second);
  const staging = path.join(directory, "tmp-pending");
  fs.mkdirSync(staging);
  expect(refused("--to", "private")).toContain("in progress");
  fs.rmdirSync(staging);
  success("convert", "--to", "private");
});

it("blocks resume from an interrupted older conversion and preserves rollback", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  startLocalBatch();
  success("unattended", "begin", "example", "plan");
  const before = checkpoints();
  // Simulate an older converter interrupted before registry publication.
  const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import conversion, identity_registry
conversion.guard_local_unattended = lambda source: None
def fail(projects):
    raise OSError("simulated publication failure")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "private"])`;
  const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
    cwd: root, encoding: "utf8", input: conversionTemplates(),
  });
  expect(failure.stderr).toContain("simulated publication failure");
  expect(refused("--resume")).toContain("unreconciled claims");
  success("convert", "--rollback", "--yes");
  expect(success("probe").status).toBe("shared");
  expect(checkpoints()).toEqual(before);
});

function sparse(name: string) {
  fs.mkdirSync(file("docs"));
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(
    file("docs/prd.md"),
    "Round trip without changing business Git",
  );
  fs.writeFileSync(file(name), "excluded");
  git("add", "--", "docs/prd.md", name);
  git(
    "-c",
    "user.name=T",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "-qm",
    "fixture",
  );
  git("sparse-checkout", "set", "--no-cone", "/docs/");
  const snapshot = () => [
    git("rev-parse", "HEAD"),
    git("symbolic-ref", "HEAD"),
    read(".git/info/sparse-checkout"),
    fs.readFileSync(file(".git/index")),
  ];
  const before = snapshot();
  return () => {
    expect(snapshot()).toEqual(before);
    expect(fs.existsSync(file(name))).toBe(false);
  };
}

it("round trips normal Codex init and mixed guidance in a docs-only checkout", async () => {
  const verify = sparse(".gitattributes");
  await init({ yes: true, codex: true, user: "alice" });
  fs.appendFileSync(file("AGENTS.md"), "my instructions\n");
  fs.writeFileSync(file(".codex/local.txt"), "mine");
  fs.writeFileSync(file(".heap/scripts/task.py"), "raise SystemExit(79)");
  fs.writeFileSync(file(".heap/config.yaml"), "task_mode: simple\n");
  fs.mkdirSync(file(".heap/tasks/example"));
  fs.writeFileSync(file(".heap/tasks/example/prd.md"), "私有知识");
  const originals = [
    "AGENTS.md",
    ".codex/hooks.json",
    ".heap/config.yaml",
    ".heap/workflow.md",
    ".heap/.developer",
    ".heap/tasks/example/prd.md",
    ".heap/workspace/alice/journal-1.md",
  ];
  const before = originals.map(read);
  const converted = success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe("my instructions\n");
  expect(read(".codex/local.txt")).toBe("mine");
  expect(fs.existsSync(file(".codex/hooks.json"))).toBe(false);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  const { knowledge_root: knowledge } = success("probe");
  const workflow = fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8");
  expect(workflow).toContain("Private project commands");
  expect(workflow).not.toContain("./.heap/bin/heap");
  expect(
    execFileSync(
      "git",
      ["-C", knowledge, "show", "HEAD:tasks/example/prd.md"],
      { encoding: "utf8" },
    ),
  ).toBe("私有知识");
  expect(
    fs.readFileSync(
      path.join(converted.backup, ".heap/scripts/task.py"),
      "utf8",
    ),
  ).toContain("79");
  verify();
  expect(refused("--to", "shared")).toContain("--yes");
  success("convert", "--to", "shared", "--yes");
  success("convert", "--rollback");
  expect(success("probe").project_id).toBe(converted.project_id);
  success("convert", "--to", "shared", "--yes");
  expect(originals.map(read)).toEqual(before);
  expect(read(".heap/scripts/task.py")).not.toContain("SystemExit(79)");
  execFileSync(file(".heap/bin/heap"), ["task", "list"], { cwd: root });
  verify();
});

it("exports new private data only, protects other bindings and rolls back by copy identity", async () => {
  await init({ private: true, user: "bob", yes: true });
  const project = success("probe");
  const other = path.join(home, "other");
  fs.mkdirSync(other);
  execFileSync("git", ["init", "-q", other]);
  const business = root;
  root = other;
  const attached = success("project", "attach", project.project_id);
  root = business;
  fs.writeFileSync(path.join(project.state_root, "token"), "private");
  fs.writeFileSync(path.join(project.knowledge_root, ".env"), "private");
  const secret = path.join(project.knowledge_root, "spec/credentials.json");
  fs.writeFileSync(secret, "private");
  expect(refused("--to", "shared", "--yes")).toContain("credentials");
  expect(success("probe")).toEqual(project);
  fs.unlinkSync(secret);
  fs.writeFileSync(path.join(project.knowledge_root, "spec/manual.md"), "new");
  success("convert", "--to", "shared", "--yes");
  for (const name of [".git", ".env", "token", ".runtime"])
    expect(fs.existsSync(file(".heap/" + name))).toBe(false);
  expect(read(".heap/.developer")).toContain("name=bob");
  expect(read(".heap/workflow.md")).toContain("./.heap/bin/heap");
  expect(read(".heap/spec/manual.md")).toBe("new");
  execFileSync(file(".heap/bin/heap"), ["task", "list"], { cwd: root });
  root = other;
  expect(success("probe")).toEqual(attached);
  root = business;
  fs.appendFileSync(file(".heap/spec/manual.md"), " edit");
  expect(refused("--rollback")).toContain("conflict");
  expect(read(".heap/spec/manual.md")).toBe("new edit");
  fs.writeFileSync(file(".heap/spec/manual.md"), "new");
  success("convert", "--rollback");
  expect(success("probe")).toEqual(project);
});

it("refuses sparse knowledge collisions before detaching", async () => {
  const verify = sparse(".heap/spec/excluded.md");
  await init({ private: true, yes: true });
  const before = success("probe");
  expect(refused("--to", "shared", "--yes")).toContain("sparse");
  expect(success("probe")).toEqual(before);
  verify();
});

it("refuses modified integrations and links before moving any original", async () => {
  await init({ codex: true, yes: true, user: "demo" });
  const hook = ".codex/hooks.json";
  const original = read(hook);
  fs.appendFileSync(file(hook), " edited");
  expect(refused("--to", "private")).toContain(hook);
  expect(read(hook)).toBe(original + " edited");
  fs.writeFileSync(file(hook), original);
  fs.symlinkSync(home, file(".heap/tasks/link"));
  refused("--to", "private");
  expect(read(hook)).toBe(original);
  expect(success("probe").status).toBe("shared");
});

it("migrates the Trellis guidance and both hosts before converting to private", async () => {
  const attributes = ".trellis/workspace/*/journal-*.md merge=union\n";
  fs.writeFileSync(file(".gitattributes"), attributes);
  git("add", "--", ".gitattributes");
  git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "legacy rules");
  await init({ yes: true, codex: true, opencode: true, user: "demo" });
  fs.writeFileSync(file(".gitattributes"), attributes);
  fs.renameSync(file(".heap"), file(".trellis"));
  const receipt = ".trellis/.template-hashes.json";
  const record = JSON.parse(read(receipt)) as { hashes: Record<string, string>; packageSpecRoots?: string[] };
  record.hashes = Object.fromEntries(Object.entries(record.hashes).map(([key, value]) => [
    key.replace(/^\.heap(?=\/|$)/, ".trellis"), value,
  ]));
  if (record.packageSpecRoots)
    record.packageSpecRoots = record.packageSpecRoots.map((value) => value.replace(/^\.heap\//, ".trellis/"));
  record.packageSpecRoots = [...(record.packageSpecRoots ?? []), ".trellis/spec/custom"];
  fs.mkdirSync(file(".trellis/spec/custom"), { recursive: true });
  fs.writeFileSync(file(".trellis/spec/custom/guidance.md"), "retain project knowledge\n");
  fs.writeFileSync(file(".opencode/personal.txt"), "unrelated host data\n");
  const legacy = fs.readFileSync(path.join(historical, "trellis-0.6.17-agents.md"), "utf8");
  const prefix = "prefix `.trellis/workflow.md`\r\n";
  const suffix = "\ncustom `.trellis/workflow.md` guidance remains\r\n"
    + "Historical: `.trellis/workflow.md` was here.\r\n"
    + "Example: `.trellis/workflow.md`\r\n"
    + "https://example.org/.trellis/workflow.md\r\n";
  const originalAgents = prefix + legacy + suffix;
  const oldReceiptDocument = "previous prefix\n" + legacy + "previous guidance\n";
  fs.writeFileSync(file("AGENTS.md"), originalAgents);
  record.hashes["AGENTS.md"] = receiptHash(oldReceiptDocument);
  fs.writeFileSync(file(receipt), JSON.stringify(record));
  git("add", "--", "AGENTS.md");
  git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "legacy guidance");
  vi.spyOn(os, "homedir").mockReturnValue(home);
  vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", path.join(home, "ablations"));
  const index = fs.readFileSync(file(".git/index"));
  const head = git("rev-parse", "HEAD");

  migrate();
  const migrated = read("AGENTS.md");
  const migratedPrefix = prefix.replace(".trellis/", ".heap/");
  const migratedSuffix = suffix.replace(".trellis/", ".heap/");
  const remaining = migratedPrefix + "\n" + migratedSuffix;
  expect(migrated.startsWith(migratedPrefix + "<!-- HEAP:START -->")).toBe(true);
  expect(migrated.endsWith("\n" + migratedSuffix)).toBe(true);
  const start = migrated.indexOf("<!-- HEAP:START -->");
  const end = migrated.indexOf("<!-- HEAP:END -->") + "<!-- HEAP:END -->\n".length;
  const migratedReceipt = JSON.parse(read(".heap/.template-hashes.json")) as {
    hashes: Record<string, string>; packageSpecRoots: string[];
  };
  expect(migratedReceipt.hashes["AGENTS.md"]).toBe(receiptHash(migrated.slice(start, end)));
  expect(migratedReceipt.hashes["AGENTS.md"]).not.toBe(receiptHash(migrated));
  expect(migratedReceipt.packageSpecRoots).toContain(".heap/spec/custom");
  expect(read(".gitattributes")).toBe(attributes.replace(".trellis/", ".heap/"));
  success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe(remaining);
  expect(read(".gitattributes")).toBe(attributes);
  expect(fs.existsSync(file(".codex/hooks.json"))).toBe(false);
  expect(fs.existsSync(file(".opencode/plugins/inject-workflow-state.js"))).toBe(false);
  expect(read(".opencode/personal.txt")).toBe("unrelated host data\n");
  expect(fs.readFileSync(file(".git/index"))).toEqual(index);

  success("convert", "--to", "shared", "--yes");
  expect(read("AGENTS.md")).toBe(migrated);
  expect(read(".heap/spec/custom/guidance.md")).toBe("retain project knowledge\n");
  const exported = JSON.parse(read(".heap/.template-hashes.json")) as {
    hashes: Record<string, string>; packageSpecRoots: string[];
  };
  expect(exported.hashes["AGENTS.md"]).toBe(migratedReceipt.hashes["AGENTS.md"]);
  expect(exported.packageSpecRoots).toContain(".heap/spec/custom");
  success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe(remaining);
  success("convert", "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(migrated);
  success("convert", "--rollback");
  expect(read("AGENTS.md")).toBe(remaining);
  success("convert", "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(migrated);
  migrate({ rollback: true });
  expect(read("AGENTS.md")).toBe(originalAgents);
  expect(read(".gitattributes")).toBe(attributes);
  expect(read(".trellis/spec/custom/guidance.md")).toBe("retain project knowledge\n");
  expect(read(".opencode/personal.txt")).toBe("unrelated host data\n");
  expect(fs.readFileSync(file(".git/index"))).toEqual(index);
  expect(git("rev-parse", "HEAD")).toBe(head);
  expect(git("show", "HEAD:AGENTS.md")).toBe(originalAgents);
  expect(git("show", ":AGENTS.md")).toBe(originalAgents);
}, 60_000);

async function trackedMigration() {
  await init({ yes: true, codex: true, user: "demo" });
  fs.renameSync(file(".heap"), file(".trellis"));
  const receipt = ".trellis/.template-hashes.json";
  const record = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
  record.hashes = Object.fromEntries(Object.entries(record.hashes).map(([name, value]) => [
    name.replace(/^\.heap(?=\/|$)/, ".trellis"), value,
  ]));
  const legacy = fs.readFileSync(path.join(historical, "trellis-0.6.17-agents.md"), "utf8");
  const original = "custom prefix\n" + legacy + "\ncustom suffix\n";
  fs.writeFileSync(file("AGENTS.md"), original);
  record.hashes["AGENTS.md"] = receiptHash(legacy);
  fs.writeFileSync(file(receipt), JSON.stringify(record));
  git("add", "--", "AGENTS.md");
  git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "legacy guidance");
  vi.spyOn(os, "homedir").mockReturnValue(home);
  vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", path.join(home, "ablations"));
  migrate();
  const directory = path.join(home, ".heap", "migrations", createHash("sha256").update(fs.realpathSync(root)).digest("hex"));
  const applied = fs.readdirSync(directory).find((name) => name.startsWith("applied."));
  if (!applied) throw new Error("Missing applied migration");
  const transaction = path.join(directory, applied);
  return { original, migrated: read("AGENTS.md"), transaction };
}

it.each([
  "staged", "skip-worktree", "assume-unchanged", "sparse", "changed-head", "later-edit",
  "missing", "checksum", "ambiguous", "wrong-root", "mismatched-original", "forged-document",
  "forged-receipt", "forged-whole-receipt", "modified-block", "other-tracked-path",
])("refuses tracked guidance with %s and preserves the checkout", async (kind) => {
  const prior = await trackedMigration();
  if (kind === "staged") git("add", "--", "AGENTS.md");
  if (kind === "skip-worktree") git("update-index", "--skip-worktree", "AGENTS.md");
  if (kind === "assume-unchanged") git("update-index", "--assume-unchanged", "AGENTS.md");
  if (kind === "sparse") git("config", "core.sparseCheckout", "true");
  if (kind === "changed-head") {
    fs.writeFileSync(file("AGENTS.md"), prior.original + "changed HEAD\n");
    git("add", "--", "AGENTS.md");
    git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "changed guidance");
    fs.writeFileSync(file("AGENTS.md"), prior.migrated);
  }
  if (kind === "later-edit" || kind === "forged-document") fs.appendFileSync(file("AGENTS.md"), "later edit\n");
  if (kind === "modified-block") fs.writeFileSync(file("AGENTS.md"), prior.migrated.replace("# Heap Instructions", "# Forged"));
  if (kind === "forged-receipt" || kind === "forged-whole-receipt") {
    const name = ".heap/.template-hashes.json";
    const record = JSON.parse(read(name)) as { hashes: Record<string, string> };
    record.hashes["AGENTS.md"] = kind === "forged-receipt" ? "a".repeat(64) : receiptHash(read("AGENTS.md"));
    fs.writeFileSync(file(name), JSON.stringify(record));
  }
  if (kind === "other-tracked-path") {
    git("add", "-f", "--", ".codex/hooks.json");
    git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "tracked integration");
  }
  if (kind === "missing") fs.unlinkSync(prior.transaction);
  if (kind === "checksum") fs.appendFileSync(prior.transaction, " ");
  if (kind === "ambiguous") fs.copyFileSync(prior.transaction, path.join(path.dirname(prior.transaction), "another-record"));
  if (["wrong-root", "mismatched-original", "forged-document"].includes(kind)) {
    const tx = JSON.parse(fs.readFileSync(prior.transaction, "utf8")) as {
      root: string; backup: { name: string; bytes?: string }[]; changes: { name: string; after: string }[];
    };
    if (kind === "wrong-root") tx.root += "-other";
    if (kind === "mismatched-original") {
      const saved = tx.backup.find((entry) => entry.name === "AGENTS.md");
      if (!saved) throw new Error("Missing guidance backup");
      saved.bytes = Buffer.from(prior.original + "uncommitted original\n").toString("base64");
    }
    if (kind === "forged-document") {
      const change = tx.changes.find((entry) => entry.name === "AGENTS.md");
      if (!change) throw new Error("Missing guidance change");
      change.after = createHash("sha256").update(fs.readFileSync(file("AGENTS.md"))).digest("hex");
    }
    fs.unlinkSync(prior.transaction);
    const raw = JSON.stringify(tx);
    fs.writeFileSync(path.join(path.dirname(prior.transaction), `applied.${createHash("sha256").update(raw).digest("hex")}.json`), raw, { mode: 0o600 });
  }
  const before = fs.readFileSync(file("AGENTS.md"));
  const index = fs.readFileSync(file(".git/index"));
  const head = git("rev-parse", "HEAD");
  expect(refused("--to", "private")).toMatch(/AGENTS|tracked|sparse|receipt|managed block/i);
  expect(fs.readFileSync(file("AGENTS.md"))).toEqual(before);
  expect(fs.readFileSync(file(".git/index"))).toEqual(index);
  expect(git("rev-parse", "HEAD")).toBe(head);
  expect(success("probe").status).toBe("shared");
}, 60_000);

it.each(["--resume", "--rollback"])("rechecks the tracked baseline and conflicts during %s", async (action) => {
  const prior = await trackedMigration();
  const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import identity_registry
def fail(projects):
    raise OSError("simulated publication failure")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "private"])`;
  const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
    cwd: root, encoding: "utf8", input: conversionTemplates(),
  });
  expect(failure.stderr).toContain("simulated publication failure");
  const remainder = read("AGENTS.md");
  fs.appendFileSync(file("AGENTS.md"), "concurrent edit\n");
  expect(refused(action, "--yes")).toContain("conflict");
  fs.writeFileSync(file("AGENTS.md"), remainder);
  git("update-index", "--assume-unchanged", "AGENTS.md");
  expect(refused(action, "--yes")).toContain("assume-unchanged");
  git("update-index", "--no-assume-unchanged", "AGENTS.md");
  success("convert", action, "--yes");
  if (action === "--resume") success("convert", "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(prior.migrated);
  expect(git("show", ":AGENTS.md")).toBe(prior.original);
}, 60_000);

it("refuses changed HEAD or staged guidance when rolling back", async () => {
  const prior = await trackedMigration();
  const head = git("rev-parse", "HEAD").trim();
  success("convert", "--to", "private");
  git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-qm", "unrelated commit");
  expect(refused("--rollback", "--yes")).toContain("Changed AGENTS.md HEAD or index");
  git("reset", "--soft", head);
  git("add", "--", "AGENTS.md");
  expect(refused("--rollback", "--yes")).toContain("Staged");
  git("restore", "--staged", "--", "AGENTS.md");
  success("convert", "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(prior.migrated);
  expect(git("show", ":AGENTS.md")).toBe(prior.original);
}, 60_000);

it("converts an earlier mixed-host migration and preserves guidance, tracked rules and update backups", async () => {
  const legacyAttributes = "*.png binary\n.trellis/workspace/*/journal-*.md merge=union\n";
  fs.writeFileSync(file(".gitattributes"), legacyAttributes);
  git("add", "--", ".gitattributes");
  git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "legacy rules");
  await init({ yes: true, codex: true, opencode: true, user: "demo" });
  const earlier = seedEarlierMigration();
  const changedTemplates = JSON.parse(conversionTemplates()) as { integrations: Record<string, string> };
  changedTemplates.integrations["AGENTS.md"] = fs.readFileSync(
    path.join(historical, "agents-2027-01-02.md"), "utf8",
  ).replace("# Heap Instructions", "# Later Heap Instructions");
  for (const [name, fixture] of [
    [earlier.paths[0], "codex-workflow-state.py"],
    [earlier.paths[1], "opencode-workflow-state.js"],
  ]) changedTemplates.integrations[name] = fs.readFileSync(path.join(historical, fixture), "utf8") + "\nchanged later\n";
  const templates = JSON.stringify(changedTemplates);
  const migratedAttributes = legacyAttributes.replace(".trellis/", ".heap/");
  fs.writeFileSync(file(".gitattributes"), migratedAttributes);
  fs.writeFileSync(file(".opencode/personal.txt"), "user content\n");
  const backup = ".heap/.backup-2027-01-02T01-02-03/.opencode/notes.txt";
  fs.mkdirSync(path.dirname(file(backup)), { recursive: true });
  fs.writeFileSync(file(backup), "old update backup\n");
  const beforeIndex = fs.readFileSync(file(".git/index"));
  const receipt = JSON.parse(read(".heap/.template-hashes.json")) as {
    hashes: Record<string, string>; packageSpecRoots?: string[];
  };
  receipt.packageSpecRoots = [".heap/spec/custom"];
  fs.writeFileSync(file(".heap/.template-hashes.json"), JSON.stringify(receipt));
  const opencode = Object.keys(receipt.hashes).filter((name) => name.startsWith(".opencode/"));
  expect(opencode.length).toBeGreaterThanOrEqual(57);

  const result = successWithTemplates(templates, "--to", "private");
  expect(read("AGENTS.md")).toBe(earlier.suffix);
  expect(read(".gitattributes")).toBe(legacyAttributes);
  expect(read(".opencode/personal.txt")).toBe("user content\n");
  expect(fs.readFileSync(path.join(result.backup, backup), "utf8")).toBe("old update backup\n");
  for (const name of [...opencode, ...earlier.paths]) expect(fs.existsSync(file(name))).toBe(false);
  expect(fs.readFileSync(file(".git/index"))).toEqual(beforeIndex);

  const savedBackup = path.join(result.backup, backup);
  fs.appendFileSync(savedBackup, "later edit\n");
  const blocked = runWithTemplates(templates, "convert", "--to", "shared", "--yes");
  expect(blocked.status).not.toBe(0);
  expect(blocked.stderr).toContain("Changed Shared backup");
  expect(fs.readFileSync(savedBackup, "utf8")).toContain("later edit");
  fs.writeFileSync(savedBackup, "old update backup\n");
  successWithTemplates(templates, "--to", "shared", "--yes");
  expect(read("AGENTS.md")).toBe(earlier.agents);
  expect(read(".gitattributes")).toBe(migratedAttributes);
  expect(read(backup)).toBe("old update backup\n");
  expect(JSON.parse(read(".heap/.template-hashes.json")).packageSpecRoots).toEqual([".heap/spec/custom"]);
  successWithTemplates(templates, "--rollback");
  expect(read("AGENTS.md")).toBe(earlier.suffix);
  successWithTemplates(templates, "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(earlier.agents);
  expect(read(".gitattributes")).toBe(migratedAttributes);
  expect(fs.readFileSync(file(".git/index"))).toEqual(beforeIndex);
});

it.each(["agents", "opencode", "codex", "codex-agent", "unknown", "stale-receipt"])(
  "refuses %s with a forged or unverified receipt before conversion",
  async (kind) => {
    await init({ yes: true, codex: true, opencode: true, user: "demo" });
    seedEarlierMigration();
    const receipt = ".heap/.template-hashes.json";
    const record = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
    const name = kind === "agents" || kind === "stale-receipt" ? "AGENTS.md"
      : kind === "opencode" ? ".opencode/plugins/inject-workflow-state.js"
        : kind === "codex" ? ".codex/hooks/inject-workflow-state.py"
          : kind === "codex-agent" ? ".codex/agents/heap-check.toml" : ".opencode/foreign.txt";
    if (kind === "stale-receipt") {
      record.hashes[name] = "a".repeat(64);
    } else {
      const text = kind === "agents" ? read(name).replace("# Heap Instructions", "# Altered instructions")
        : kind === "unknown" ? "foreign file\n" : read(name) + "\nuser modification\n";
      fs.writeFileSync(file(name), text);
      record.hashes[name] = receiptHash(text);
    }
    fs.writeFileSync(file(receipt), JSON.stringify(record));
    const before = fs.readFileSync(file(name));
    expect(refused("--to", "private")).toMatch(/receipt|integration|managed block/i);
    expect(fs.readFileSync(file(name))).toEqual(before);
    expect(success("probe").status).toBe("shared");
  },
);

it("rejects staged, sparse or modified migrated journal rules", async () => {
  const original = ".trellis/workspace/*/journal-*.md merge=union\n*.png binary\n";
  fs.writeFileSync(file(".gitattributes"), original);
  git("add", "--", ".gitattributes");
  git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "legacy rules");
  await init({ yes: true, codex: true, user: "demo" });
  const migrated = original.replace(".trellis/", ".heap/");
  fs.writeFileSync(file(".gitattributes"), migrated);
  git("add", "--", ".gitattributes");
  expect(refused("--to", "private")).toContain("Staged");
  git("restore", "--staged", ".gitattributes");
  git("update-index", "--skip-worktree", ".gitattributes");
  expect(refused("--to", "private")).toContain("skip-worktree");
  git("update-index", "--no-skip-worktree", ".gitattributes");
  fs.appendFileSync(file(".gitattributes"), "*.jpg binary\n");
  expect(refused("--to", "private")).toContain("Modified migrated .gitattributes");
  expect(read(".gitattributes")).toBe(migrated + "*.jpg binary\n");
  expect(success("probe").status).toBe("shared");
});

it("retains the safeguards for unsupported backups and linked backup entries", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  fs.mkdirSync(file(".heap/.backup-not-an-update"));
  expect(refused("--to", "private")).toContain(".backup-not-an-update");
  fs.rmdirSync(file(".heap/.backup-not-an-update"));
  const backup = file(".heap/.backup-2027-01-02T01-02-03");
  fs.mkdirSync(backup);
  fs.symlinkSync("missing", path.join(backup, "link"));
  refused("--to", "private");
  expect(fs.readlinkSync(path.join(backup, "link"))).toBe("missing");
  expect(success("probe").status).toBe("shared");
});

it("rejects an unsafe package source boundary before conversion", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  const name = ".heap/.template-hashes.json";
  const record = JSON.parse(read(name)) as { packageSpecRoots?: string[] };
  record.packageSpecRoots = [".heap/spec/../../outside"];
  fs.writeFileSync(file(name), JSON.stringify(record));
  refused("--to", "private");
  expect(read(name)).toBe(JSON.stringify(record));
  expect(success("probe").status).toBe("shared");
});

it("converts a whole-document receipt and backup produced by update", async () => {
  await init({ yes: true, codex: true, opencode: true, user: "demo" });
  const receipt = ".heap/.template-hashes.json";
  const record = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
  const suffix = "custom guidance\n";
  fs.writeFileSync(file("AGENTS.md"), "prefix\n" + previousHeapAgents + suffix);
  record.hashes["AGENTS.md"] = receiptHash(previousHeapAgents);
  fs.writeFileSync(file(receipt), JSON.stringify(record));
  await update({ force: true });
  const updated = read("AGENTS.md");
  const after = JSON.parse(read(receipt)) as { hashes: Record<string, string> };
  expect(after.hashes["AGENTS.md"]).toBe(receiptHash(updated));
  const backups = fs.readdirSync(file(".heap")).filter((name) => /^\.backup-\d/.test(name));
  expect(backups.length).toBeGreaterThan(0);
  const result = success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe("prefix\n\n" + suffix);
  for (const backup of backups) {
    expect(fs.existsSync(path.join(result.backup, ".heap", backup))).toBe(true);
  }
  success("convert", "--rollback", "--yes");
  expect(read("AGENTS.md")).toBe(updated);
});

it.each(["--resume", "--rollback"])(
  "recovers with %s after interrupted registry publication",
  async (action) => {
    await init({ yes: true, codex: true, user: "demo" });
    const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import identity_registry
def fail(projects):
    raise OSError("simulated publication failure")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "private"])`;
    const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
      cwd: root,
      encoding: "utf8",
      input: conversionTemplates(),
    });
    expect(failure.stderr).toContain("simulated publication failure");
    expect(fs.existsSync(file(".heap"))).toBe(false);
    expect(fs.existsSync(file(".gitattributes"))).toBe(false);
    fs.writeFileSync(file("AGENTS.md"), "concurrent edit");
    expect(refused(action, "--yes")).toContain("conflict");
    expect(read("AGENTS.md")).toBe("concurrent edit");
    fs.unlinkSync(file("AGENTS.md"));
    success("convert", action, "--yes");
    if (action === "--resume") success("convert", "--rollback", "--yes");
    expect(success("probe").status).toBe("shared");
    expect(read(".codex/hooks.json")).toContain("UserPromptSubmit");
  },
);

it.each(["*.png binary", "*.png binary\n", ""])(
  "restores exact tracked attributes %j and checks the index on recovery",
  async (original) => {
    const name = ".gitattributes";
    fs.writeFileSync(file(name), original);
    git("add", "--", name);
    git(
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@example.invalid",
      "commit",
      "-qm",
      "attributes",
    );
    await init({ yes: true, codex: true, user: "demo" });
    const appended = read(name);
    expect(appended).toContain("merge=union");
    git("add", "--", name);
    expect(refused("--to", "private")).toContain("Staged");
    git("restore", "--staged", name);
    git("update-index", "--skip-worktree", name);
    expect(refused("--to", "private")).toContain("skip-worktree");
    git("update-index", "--no-skip-worktree", name);
    fs.appendFileSync(file(name), "# extra\n");
    expect(refused("--to", "private")).toContain(name);
    fs.writeFileSync(file(name), appended);
    const index = fs.readFileSync(file(".git/index"));
    success("convert", "--to", "private");
    expect(read(name)).toBe(original);
    expect(git("show", ":" + name)).toBe(original);
    expect(git("show", "HEAD:" + name)).toBe(original);
    expect(fs.readFileSync(file(".git/index"))).toEqual(index);
    git("update-index", "--skip-worktree", name);
    expect(refused("--rollback", "--yes")).toContain("skip-worktree");
    git("update-index", "--no-skip-worktree", name);
    success("convert", "--to", "shared", "--yes");
    expect(read(name)).toBe(appended);
    success("convert", "--rollback");
    expect(read(name)).toBe(original);
    success("convert", "--rollback", "--yes");
    expect(read(name)).toBe(appended);
  },
);

it("keeps unreceipted attributes and custom workflows across older installations", async () => {
  const template = JSON.parse(conversionTemplates()).integrations[
    ".gitattributes"
  ];
  fs.writeFileSync(file(".gitattributes"), template);
  await init({ yes: true, codex: true, user: "demo" });
  fs.mkdirSync(file(".heap/workflows"));
  fs.writeFileSync(file(".heap/workflows/mine.md"), "custom definition");
  fs.writeFileSync(file(".heap/workflow.md"), "custom ./.heap/bin/heap");
  fs.appendFileSync(file(".heap/.gitignore"), "private-extra\n");
  const ignore = read(".heap/.gitignore");
  fs.writeFileSync(file(".heap/notes.txt"), "keep");
  expect(refused("--to", "private")).toContain("notes.txt");
  fs.unlinkSync(file(".heap/notes.txt"));
  fs.writeFileSync(file(".heap/scripts/heap.py"), "# old version");
  success("convert", "--to", "private");
  const knowledge = success("probe").knowledge_root;
  expect(fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8")).toBe(
    "custom ./.heap/bin/heap",
  );
  expect(
    fs.readFileSync(path.join(knowledge, "workflows/mine.md"), "utf8"),
  ).toBe("custom definition");
  expect(read(".gitattributes")).toBe(template);
  success("convert", "--to", "shared", "--yes");
  expect(read(".heap/workflow.md")).toBe("custom ./.heap/bin/heap");
  expect(read(".heap/workflows/mine.md")).toBe("custom definition");
  expect(read(".heap/.gitignore")).toBe(ignore);
  expect(read(".gitattributes")).toBe(template);
});

it("reattaches only this copy after interrupted detach and a sibling commit", async () => {
  await init({ private: true, yes: true, user: "alice" });
  const project = success("probe");
  const business = root;
  root = path.join(home, "sibling");
  fs.mkdirSync(root);
  git("init", "-q");
  const other = success("project", "attach", project.project_id);
  const sibling = root;
  root = business;
  const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import identity_registry
save = identity_registry.save
def fail(projects):
    save(projects)
    raise OSError("after detach")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "shared", "--yes"])`;
  const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
    cwd: root,
    encoding: "utf8",
    input: conversionTemplates(),
  });
  expect(failure.stderr).toContain("after detach");
  root = sibling;
  await init({ private: true, yes: true, user: "bob" });
  const log = run("history", "log");
  expect(log.status).toBe(0);
  root = business;
  expect(refused("--resume", "--yes")).toContain("changed");
  success("convert", "--rollback");
  expect(success("probe")).toEqual(project);
  expect(run("history", "log").stdout).toEqual(log.stdout);
  root = sibling;
  expect(success("probe")).toEqual(other);
});

it("keeps journal ownership through update without claiming identical user files", async () => {
  const name = ".gitattributes";
  const receipt = ".heap/.template-hashes.json";
  const baseline = () => {
    const record = JSON.parse(read(receipt)) as {
      hashes: Record<string, string>;
    };
    return record.hashes[name];
  };
  const templates = JSON.parse(conversionTemplates()) as {
    integrations: Record<string, string>;
  };
  const template = templates.integrations[name];
  fs.writeFileSync(file(name), template);
  await init({ yes: true, codex: true, user: "demo" });
  await update({ force: true });
  expect(baseline()).toBeUndefined();
  expect(read(name)).toBe(template);

  fs.unlinkSync(file(name));
  await update({ force: true });
  const owned = baseline();
  expect(owned).toMatch(/^[a-f0-9]{64}$/);
  fs.appendFileSync(file(name), "# user rules\n");
  await update({ force: true });
  expect(read(name)).toBe(template + "# user rules\n");
  expect(baseline()).toBe(owned);
  fs.writeFileSync(file(name), template);
  success("convert", "--to", "private");
  expect(fs.existsSync(file(name))).toBe(false);
});

it("requires exact context approval and keeps legacy guidance off the business root", async () => {
  await init({ private: true, yes: true });
  const project = success("probe");
  const knowledge = project.knowledge_root;
  const legacy = path.join(knowledge, "AGENTS.md");
  const modern = path.join(knowledge, "context/AGENTS.md");
  fs.mkdirSync(path.dirname(modern));
  fs.writeFileSync(legacy, "private rules");
  fs.writeFileSync(modern, "different rules");
  fs.writeFileSync(path.join(knowledge, "context/PROJECT.md"), "purpose");
  fs.writeFileSync(file("AGENTS.md"), "upstream");
  const args = ["--to", "shared", "--yes"];
  expect(refused(...args)).toContain("conflict");
  fs.unlinkSync(modern);
  expect(refused(...args)).toContain("--export-context AGENTS.md");
  args.push("--export-context", "AGENTS.md");
  expect(refused(...args)).toContain("--export-context context/PROJECT.md");
  expect(success("probe")).toEqual(project);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  args.push("--export-context", "context/PROJECT.md");
  success("convert", ...args);
  expect(read("AGENTS.md")).toBe("upstream");
  expect(read(".heap/context/AGENTS.md")).toBe("private rules");
  expect(read(".heap/context/PROJECT.md")).toBe("purpose");
  success("convert", "--rollback");
  expect(success("probe")).toEqual(project);
  expect(fs.readFileSync(legacy, "utf8")).toBe("private rules");
});

it("imports shared project context without granting future export consent", async () => {
  await init({ yes: true, codex: true });
  fs.mkdirSync(file(".heap/context"));
  fs.writeFileSync(file(".heap/context/DESIGN.md"), "design");
  success("convert", "--to", "private");
  const knowledge = success("probe").knowledge_root;
  expect(
    execFileSync("git", ["-C", knowledge, "show", "HEAD:context/DESIGN.md"], {
      encoding: "utf8",
    }),
  ).toBe("design");
  expect(refused("--to", "shared", "--yes")).toContain("context/DESIGN.md");
  success("convert", "--rollback", "--yes");
  expect(read(".heap/context/DESIGN.md")).toBe("design");
});
