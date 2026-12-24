import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerBlueprint } from "../fixtures/p8/commands/blueprint.js";
import {
  makeDraft,
  exportPlan,
  importPlan,
  status,
} from "../fixtures/p8/utils/blueprint.js";

let root: string,
  source: string,
  a: string,
  b: string,
  folder: string,
  draft: string,
  bundle: string;
const read = (file: string) => fs.readFileSync(file, "utf8");
const write = (file: string, data: unknown) =>
  fs.writeFileSync(file, JSON.stringify(data));
const plan = (project: string) =>
  path.join(project, ".heap/blueprints/demo/plan.json");
const evidence = "Reviewed release with acceptance owner";
const complete = (id: string) => ({ id, evidence });
function review() {
  const data = JSON.parse(read(draft));
  for (const item of data.sources) item.evidence = evidence;
  write(draft, data);
}
function prepare() {
  makeDraft(source, ["source-only"], draft);
  review();
  exportPlan(source, draft, bundle, true);
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-blueprint-"));
  [source, a, b, draft, bundle] = [
    "source",
    "shop",
    "library",
    "private.json",
    "bundle.json",
  ].map((n) => path.join(root, n));
  for (const project of [source, a, b])
    fs.mkdirSync(path.join(project, ".heap"), { recursive: true });
  folder = path.join(source, ".heap/tasks/archive/2026-12/source-only");
  fs.mkdirSync(folder, { recursive: true });
  write(path.join(folder, "task.json"), {
    status: "completed",
    notes: "PRIVATE",
    creator: "PRIVATE",
    commit: "PRIVATE",
  });
  fs.writeFileSync(
    path.join(folder, "prd.md"),
    "## Blueprint Milestones\n- Model orders\n- Publish orders\n## Blueprint Acceptance\n- [x] [Publish orders] Confirm publication\n- [Model orders] Reject duplicates\n- [ ] PRIVATE\n- /home/PRIVATE\n- token: PRIVATE\n## Journal\n- PRIVATE",
  );
  fs.writeFileSync(
    path.join(folder, "design.md"),
    "## Blueprint Architecture\n- Event queue\n## Blueprint Rationale\n- Isolate retries",
  );
  fs.writeFileSync(
    path.join(folder, "implement.md"),
    "## Blueprint Workflow\n1. Inspect orders\n2. Reconcile totals",
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});
it("keeps private evidence local and supports independent business edits", () => {
  fs.writeFileSync(path.join(source, ".heap/.private"), "");
  fs.appendFileSync(path.join(folder, "prd.md"), "\n## Acceptance\n- PRIVATE");
  const original = read(path.join(folder, "prd.md"));
  prepare();
  const saved = read(bundle);
  expect(saved).not.toMatch(
    /PRIVATE|source-only|fingerprint|evidence|Reviewed release|home/,
  );
  expect(JSON.parse(saved).plan).toMatchObject({
    workflow: ["Inspect orders", "Reconcile totals"],
    architecture: [{ choice: "Event queue", rationale: "Isolate retries" }],
  });
  for (const project of [a, b]) importPlan(project, bundle, "demo");
  const other = read(plan(b));
  expect(status(a, "demo").next).toEqual([
    {
      id: "m1",
      goal: "Model orders",
      dependsOn: [],
      acceptance: ["Reject duplicates"],
    },
  ]);
  expect(() => status(a, "demo", complete("m2"))).toThrow(/blocked/);
  expect(status(a, "demo", complete("m1")).completed).toBe(1);
  expect(status(b, "demo").completed).toBe(0);
  const data = JSON.parse(read(plan(a)));
  data.plan.architecture[0].choice = "Local ledger";
  data.plan.milestones[0].acceptance = ["Check refunds"];
  data.plan.milestones.pop();
  write(plan(a), data);
  expect(status(a, "demo")).toMatchObject({ completed: 0, total: 1 });
  expect(status(a, "demo", complete("m1")).next).toEqual([]);
  expect(read(plan(b))).toEqual(other);
  expect(status(b, "demo", complete("m1")).next[0].id).toBe("m2");
  expect(read(bundle)).toBe(saved);
  expect(read(path.join(folder, "prd.md"))).toBe(original);
  expect(() => importPlan(a, bundle, "demo")).toThrow(/exists/);
});
it("requires manual delivery proof, reviewed flag and unchanged archived sources", () => {
  makeDraft(source, ["source-only"], draft);
  expect(() => exportPlan(source, draft, bundle, true)).toThrow(/evidence/);
  review();
  expect(() => exportPlan(source, draft, bundle, false)).toThrow(/reviewed/);
  expect(() => importPlan(a, draft, "demo")).toThrow();
  fs.appendFileSync(path.join(folder, "prd.md"), "Changed");
  expect(() => exportPlan(source, draft, bundle, true)).toThrow(/changed/);
  expect(fs.existsSync(bundle)).toBe(false);
});
it.each([
  { status: "planning" },
  { status: "completed", meta: { outcome: "rejected" } },
  { status: "completed", delivered: false },
  { status: "completed", cancelled: true },
])("excludes %j", (metadata) => {
  write(path.join(folder, "task.json"), metadata);
  expect(() => makeDraft(source, ["source-only"], draft)).toThrow();
});
it.each(["failed", "skipped"])("rejects %s verification", (result) => {
  write(path.join(folder, "testing.json"), {
    history: [{ task: "source-only", result }],
  });
  expect(() => makeDraft(source, ["source-only"], draft)).toThrow();
});
it("rejects secrets, paths, executable fields, invalid graphs and incompatible versions", () => {
  prepare();
  const original = read(bundle);
  for (const text of [
    "ghp_example",
    "C:\\Users\\owner",
    "/tmp/log",
    "Bearer abc",
    "API_KEY=abc",
    "$(touch marker)",
    "https://private.example",
  ]) {
    const data = JSON.parse(read(draft));
    data.plan.architecture[0].rationale = text;
    write(draft, data);
    expect(() =>
      exportPlan(source, draft, path.join(root, "extra.json"), true),
    ).toThrow();
  }
  const data = JSON.parse(original);
  for (const bad of [
    { ...data, version: 2 },
    { ...data, hooks: ["touch marker"] },
    { ...data, plan: { ...data.plan, progress: 1 } },
  ]) {
    write(bundle, bad);
    expect(() => importPlan(a, bundle, "demo")).toThrow();
  }
  for (const deps of [["m2"], ["missing"], ["m1", "m1"]]) {
    data.plan.milestones[1].dependsOn = deps;
    write(bundle, data);
    expect(() => importPlan(a, bundle, "demo")).toThrow();
  }
  data.plan.milestones[1].id = "m1";
  write(bundle, data);
  expect(() => importPlan(a, bundle, "demo")).toThrow(/Duplicate/);
  expect(fs.existsSync(plan(a))).toBe(false);
});
it("protects output, project boundaries, symlinks and local dependencies", () => {
  prepare();
  expect(() => exportPlan(source, draft, bundle, true)).toThrow(/exists/);
  fs.symlinkSync(a, path.join(root, "alias"));
  for (const out of [
    "alias/input.json",
    "source/.heap/tasks/data.json",
    "run.sh",
    "../escape.json",
  ])
    expect(() =>
      makeDraft(source, ["source-only"], root + path.sep + out),
    ).toThrow();
  expect(() => importPlan(a, bundle, "../escape")).toThrow();
  fs.mkdirSync(path.join(b, ".trellis"));
  expect(() => importPlan(b, bundle, "demo")).toThrow(/dual/);
  importPlan(a, bundle, "demo");
  status(a, "demo", complete("m1"));
  const data = JSON.parse(read(plan(a)));
  data.plan.milestones[1].dependsOn = [];
  write(plan(a), data);
  expect(status(a, "demo").next).toHaveLength(2);
  data.plan.milestones[0].dependsOn = ["m2"];
  data.plan.milestones[1].dependsOn = ["m1"];
  write(plan(a), data);
  expect(() => status(a, "demo")).toThrow(/cycle/);
});
it("parses repeated tasks through all five CLI commands", () => {
  fs.cpSync(folder, path.join(folder, "../second"), { recursive: true });
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(source);
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  function cli(...args: string[]) {
    const program = new Command();
    registerBlueprint(program);
    program.parse(["blueprint", ...args], { from: "user" });
  }
  cli("draft", "--task", "source-only", "--task", "second", "--out", draft);
  expect(JSON.parse(read(draft)).sources).toHaveLength(2);
  review();
  cli("export", draft, "--out", bundle, "--reviewed");
  cwd.mockReturnValue(a);
  cli("import", bundle, "--name", "demo");
  cli("done", "demo", "m1", "--evidence", evidence);
  cli("status", "demo");
  expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({
    completed: 1,
    total: 4,
  });
});

const skipped = {
  task: "source-only",
  policy: "skip",
  source: "project",
  result: "skipped",
  reason: "Documentation discussion only",
};
it("requires independent reviewed delivery for implemented work with explicit skip", () => {
  write(path.join(folder, "task.json"), {
    status: "completed",
    outcome: "implemented",
  });
  write(path.join(folder, "testing.json"), { history: [skipped] });
  makeDraft(source, ["source-only"], draft);
  expect(() => exportPlan(source, draft, bundle, true)).toThrow(/evidence/);
  const data = JSON.parse(read(draft));
  data.sources[0].evidence = skipped.reason;
  write(draft, data);
  expect(() => exportPlan(source, draft, bundle, true)).toThrow(/independent/);
  review();
  expect(() => exportPlan(source, draft, bundle, false)).toThrow(/reviewed/);
  exportPlan(source, draft, bundle, true);
  expect(read(bundle)).not.toMatch(
    /Documentation discussion|Reviewed release|passed|skipped/,
  );
  expect(() => importPlan(a, bundle, " a ")).toThrow();
  expect(fs.existsSync(path.join(a, ".heap/blueprints"))).toBe(false);
});
it.each([
  [],
  [{ ...skipped, reason: " " }],
  [{ ...skipped, policy: "normal" }],
  [{ ...skipped, policy: undefined }],
  [{ ...skipped, source: "default" }],
  [{ ...skipped, result: "failed" }, skipped],
  [{ ...skipped, result: "failed" }, { ...skipped, result: "passed" }, skipped],
])("rejects incomplete or conflicting skip history %#", (...history) => {
  write(path.join(folder, "testing.json"), { history });
  expect(() => makeDraft(source, ["source-only"], draft)).toThrow();
});

it("keeps ambiguous acceptance local until assigned and reviewed", () => {
  fs.appendFileSync(
    path.join(folder, "prd.md"),
    "\n## Acceptance\n- Verify totals\n- Verify totals\n- [Missing] Check receipts",
  );
  makeDraft(source, ["source-only"], draft);
  review();
  const data = JSON.parse(read(draft));
  expect(data.dependencyReview).toContain("suggestions");
  expect(data.plan.milestones).toMatchObject([
    { acceptance: ["Reject duplicates"] },
    { acceptance: ["Confirm publication"] },
  ]);
  expect(data.sources[0].unassignedAcceptance).toEqual([
    "Verify totals",
    "[Missing] Check receipts",
  ]);
  expect(() => exportPlan(source, draft, bundle, true)).toThrow(
    /unassignedAcceptance/,
  );
  expect(fs.existsSync(bundle)).toBe(false);
  data.plan.milestones[0].acceptance.push("Verify totals");
  data.plan.milestones[1].acceptance.push("Check receipts");
  data.sources[0].unassignedAcceptance = [];
  write(draft, data);
  exportPlan(source, draft, bundle, true);
  expect(read(bundle)).not.toMatch(/dependencyReview|unassignedAcceptance/);
});
it("does not pair equal length lists by position", () => {
  fs.writeFileSync(
    path.join(folder, "prd.md"),
    "## Milestones\n- A\n- B\n## Acceptance\n- One\n- Two",
  );
  makeDraft(source, ["source-only"], draft);
  const data = JSON.parse(read(draft));
  expect(data.sources[0].unassignedAcceptance).toEqual(["One", "Two"]);
  expect(data.plan.milestones).toMatchObject([
    { acceptance: [] },
    { acceptance: [] },
  ]);
});
it("exports legacy single-goal drafts as v1", () => {
  fs.writeFileSync(
    path.join(folder, "prd.md"),
    "## Goal\n- Ship\n## Acceptance\n- Check delivery",
  );
  makeDraft(source, ["source-only"], draft);
  review();
  const data = JSON.parse(read(draft));
  delete data.dependencyReview;
  delete data.sources[0].unassignedAcceptance;
  write(draft, data);
  exportPlan(source, draft, bundle, true);
  expect(JSON.parse(read(bundle))).toMatchObject({
    version: 1,
    plan: { milestones: [{ acceptance: ["Check delivery"] }] },
  });
});
it.each(["archive/month/name", "archive\\month\\name"])(
  "explains short names for %s",
  (name) => {
    expect(() => makeDraft(source, [name], draft)).toThrow(
      /--task 12-24-last-time/,
    );
  },
);
