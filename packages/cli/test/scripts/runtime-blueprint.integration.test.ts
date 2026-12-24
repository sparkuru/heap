import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(
  new URL(
    "../../src/templates/trellis/scripts/heap_blueprint.py",
    import.meta.url,
  ),
);
const execute = promisify(execFile);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
let root: string, archive: string, folder: string;
function run(...args: string[]) {
  return execute(
    process.platform === "win32" ? "python" : "python3",
    ["-I", "-B", "-S", script, ...args],
    { cwd: root, encoding: "utf8" },
  );
}
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const write = (file: string, value: unknown) =>
  fs.writeFileSync(path.join(root, file), JSON.stringify(value));
const plan = {
  workflow: ["Review"],
  architecture: [{ choice: "Queue", rationale: "Allow retries" }],
  milestones: [
    { id: "m1", goal: "建模", dependsOn: [], acceptance: ["Check totals"] },
    {
      id: "m2",
      goal: "Publish",
      dependsOn: ["m1"],
      acceptance: ["Confirm delivery"],
    },
  ],
};
const bundle = { kind: "heap-blueprint", version: 1, plan };
const install = () => run("import", "bundle.json", "--name", "demo");
const done = (id: string, evidence: string) =>
  run("done", "demo", id, "--evidence", evidence);

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "heap-runtime-blueprint-")),
  );
  archive = ".heap/tasks/archive/2026-12/orders";
  folder = ".heap/blueprints/demo";
  fs.mkdirSync(path.join(root, archive), { recursive: true });
  write("bundle.json", bundle);
  fs.writeFileSync(
    path.join(root, "json.py"),
    "raise RuntimeError('project module loaded')",
  );
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

it("matches v1 fingerprints, keeps private evidence local and rejects changed sources", async () => {
  write(".heap/.private", {});
  const raw = JSON.stringify({
    status: "completed",
    title: "Private title",
    outcome: "implemented",
  });
  const testing = JSON.stringify({
    history: [
      {
        task: "orders",
        policy: "skip",
        result: "skipped",
        reason: "Discussed only",
      },
    ],
  });
  const docs = [
    "## 蓝图里程碑\r\n- 建模\r\n- Publish\r\n## Blueprint Acceptance\n- [建模] Check totals\n- [Publish] Confirm delivery\n## Acceptance\n- Private",
    "## Blueprint Architecture\n- Queue\n## Blueprint Rationale\n- Allow retries",
    "## Blueprint Workflow\n- Review\n- API_KEY=private",
  ];
  for (const [i, name] of [
    "task.json",
    "testing.json",
    "prd.md",
    "design.md",
    "implement.md",
  ].entries())
    fs.writeFileSync(
      path.join(root, archive, name),
      [raw, testing, ...docs][i],
    );
  expect(
    (await run("draft", "--task=orders", "--out", "review.draft")).stdout,
  ).toBe("");
  const draft = JSON.parse(read("review.draft"));
  expect(draft.sources).toEqual([
    {
      task: "orders",
      fingerprint: digest([path.join(root, archive), true, raw, testing, docs]),
      evidence: "",
      unassignedAcceptance: [],
    },
  ]);
  const publish = () =>
    run("export", "review.draft", "--out", "shared.json", "--reviewed");
  draft.sources[0].evidence = "Discussed only";
  write("review.draft", draft);
  await expect(publish()).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("independent"),
  });
  draft.sources[0].evidence = "Owner verified";
  write("review.draft", draft);
  await publish();
  expect(read("shared.json")).toBe(JSON.stringify(bundle, null, 2) + "\n");
  fs.appendFileSync(path.join(root, archive, "prd.md"), "changed");
  await expect(publish()).rejects.toMatchObject({
    code: 1,
    stderr: "Source changed. Draft again\n",
  });
});

it("replays v1 records in schema order and resets after semantic edits", async () => {
  await install();
  const { dev, ino } = fs.lstatSync(path.join(root, folder), { bigint: true });
  const hash = digest([String(dev) + "-" + String(ino), plan]);
  const original = { version: 1, hash, id: "m1", evidence: "Reviewed totals" };
  write(folder + "/progress-1.json", original);
  const file = folder + "/plan.json";
  const local = JSON.parse(read(file));
  local.plan = {
    milestones: local.plan.milestones,
    architecture: plan.architecture,
    workflow: [" Review "],
  };
  write(file, local);
  expect(JSON.parse((await done("m2", "Published")).stdout).done).toEqual([
    "m1",
    "m2",
  ]);
  expect(JSON.parse(read(folder + "/progress-2.json")).hash).toBe(hash);
  local.plan.workflow = ["Reconcile"];
  write(file, local);
  expect(JSON.parse((await run("status", "demo")).stdout)).toEqual({
    completed: 0,
    total: 2,
    done: [],
    next: [plan.milestones[0]],
  });
  local.plan.milestones[0].dependsOn = ["m2"];
  write(file, local);
  await expect(run("status", "demo")).rejects.toMatchObject({
    code: 1,
    stderr: "Dependency cycle\n",
  });
  expect(JSON.parse(read(folder + "/progress-1.json"))).toEqual(original);
});

it("publishes only one completion under contention and never repairs missing generations", async () => {
  await install();
  await expect(install()).rejects.toMatchObject({
    code: 1,
    stderr: "Plan already exists\n",
  });
  await expect(done("m2", "Too early")).rejects.toMatchObject({ code: 1 });
  const attempts = await Promise.allSettled(
    ["First review", "Second review"].map((text) => done("m1", text)),
  );
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const record = path.join(root, folder, "progress-1.json");
  expect(JSON.parse(fs.readFileSync(record, "utf8")).evidence).toBe(
    attempts[0].status === "fulfilled" ? "First review" : "Second review",
  );
  if (process.platform !== "win32")
    expect(fs.statSync(record).mode & 0o777).toBe(0o600);
  fs.renameSync(record, path.join(root, folder, "progress-2.json"));
  await expect(done("m2", "Published")).rejects.toMatchObject({
    code: 1,
    stderr: "Missing or unsafe file\n",
  });
  expect(fs.existsSync(record)).toBe(false);
});

it("rejects linked inputs, unsafe plans and dual roots before creating a store", async () => {
  fs.linkSync(path.join(root, "bundle.json"), path.join(root, "alias"));
  await expect(install()).rejects.toMatchObject({
    code: 1,
    stderr: "Missing or unsafe file\n",
  });
  fs.unlinkSync(path.join(root, "alias"));
  for (const value of [
    { ...bundle, version: true },
    { ...bundle, hooks: ["execute"] },
    { ...bundle, plan: { ...plan, workflow: ["ｓｕｄｏ command"] } },
  ]) {
    write("bundle.json", value);
    await expect(install()).rejects.toMatchObject({ code: 1 });
  }
  write("bundle.json", bundle);
  fs.mkdirSync(path.join(root, ".trellis"));
  await expect(install()).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("dual"),
  });
  expect(fs.existsSync(path.join(root, ".heap/blueprints"))).toBe(false);
});

it("preserves command diagnostics and help without opening project data", async () => {
  expect((await run("help", "draft")).stdout).toContain("unassignedAcceptance");
  await expect(
    run("export", "private.json", "--out", "shared.json"),
  ).rejects.toMatchObject({
    code: 1,
    stdout: "",
    stderr: "error: required option '--reviewed' not specified\n",
  });
  await expect(run("statuz")).rejects.toMatchObject({
    code: 1,
    stderr: "error: unknown command 'statuz'\n(Did you mean status?)\n",
  });
});
