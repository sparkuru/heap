import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("figlet", () => ({ default: { textSync: () => "TRELLIS" } }));
vi.mock("inquirer", () => ({
  default: { prompt: vi.fn().mockResolvedValue({ proceed: true }) },
}));

import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";
import { ablate, restore } from "../../src/commands/ablate.js";
import { getAllMigrations } from "../../src/migrations/index.js";
import {
  ABLATION_STATE_ROOT_ENV,
  getTransactionPaths,
} from "../../src/utils/ablation-store.js";
import {
  computeHash,
  loadHashes,
  saveHashes,
} from "../../src/utils/template-hash.js";

let project: string;
let stateRoot: string;
// eslint-disable-next-line @typescript-eslint/no-empty-function
const noop = (): void => {};

function writeProjectFile(relativePath: string, content: string): void {
  const fullPath = path.join(project, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

beforeEach(() => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), "heap-retired-update-"));
  stateRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-retired-state-"));
  vi.stubEnv(ABLATION_STATE_ROOT_ENV, stateRoot);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "log").mockImplementation(noop);
  vi.spyOn(console, "warn").mockImplementation(noop);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(stateRoot, { recursive: true, force: true });
});

function stageLegacySkill(hashes: Record<string, string>): void {
  const marker = ".agents/skills/trellis-continue/SKILL.md";
  const current = ".agents/skills/heap-continue/SKILL.md";
  fs.renameSync(path.dirname(path.join(project, current)), path.dirname(path.join(project, marker)));
  hashes[marker] = hashes[current];
  Reflect.deleteProperty(hashes, current);
  expect(hashes[marker]).toBeDefined();
}

function installLegacyIflowFixture(): { oldPath: string; content: string; hash: string } {
  const oldPath = ".iflow/agents/debug.md";
  // The last shipped iFlow debug agent before efccf6f4 removed the platform.
  // Its digest is an actual allowed_hashes entry in 0.5.0-beta.0.json.
  const content = fs.readFileSync(
    new URL("../fixtures/legacy-iflow-debug.md", import.meta.url),
    "utf8",
  );
  const hash = computeHash(content);
  expect(hash).toBe("b707543aa4020e25694522583b7a4695243d057e253f437a8444c0acb7d7ee4f");
  const migration = getAllMigrations().find(
    (item) => item.type === "safe-file-delete" && item.from === oldPath,
  );
  expect(migration?.allowed_hashes).toContain(hash);
  writeProjectFile(oldPath, content);
  const hashes = loadHashes(project);
  hashes[oldPath] = hash;
  saveHashes(project, hashes);
  return { oldPath, content, hash };
}

describe("retired platform updates", () => {
  it("preserves iFlow files and tracking even when a historical migration matches", async () => {
    await init({ codex: true, emptySpec: true, yes: true, user: "probe" });
    const { oldPath, content, hash } = installLegacyIflowFixture();

    await update({ skipAll: true, migrate: true });

    expect(fs.readFileSync(path.join(project, oldPath), "utf8")).toBe(content);
    expect(loadHashes(project)[oldPath]).toBe(hash);
    expect(vi.mocked(console.log).mock.calls.flat().join("\n")).toContain("iFlow");
  });

  it("leaves iFlow files untouched during ablation and restores their receipt", async () => {
    await init({ codex: true, emptySpec: true, yes: true, user: "probe" });
    const { oldPath, content, hash } = installLegacyIflowFixture();
    const receiptPath = path.join(project, ".heap/.template-hashes.json");
    const originalReceipt = fs.readFileSync(receiptPath);

    await ablate({ yes: true });

    expect(fs.readFileSync(path.join(project, oldPath), "utf8")).toBe(content);
    const transaction = getTransactionPaths(project);
    expect(fs.readFileSync(path.join(transaction.backupDir, ".heap/.template-hashes.json"))).toEqual(originalReceipt);

    await restore({ yes: true });

    expect(fs.readFileSync(path.join(project, oldPath), "utf8")).toBe(content);
    expect(fs.readFileSync(receiptPath)).toEqual(originalReceipt);
    expect(loadHashes(project)[oldPath]).toBe(hash);
  });

  it("updates retained files while preserving retired files, receipts and migrations", async () => {
    await init({ codex: true, emptySpec: true, yes: true, user: "probe" });
    const profile = ".codex/agents/heap-research.toml";
    const current = fs.readFileSync(path.join(project, profile), "utf8");
    const previous = current.replace(
      /^description = .*$/m,
      'description = "old template"',
    );
    expect(previous).not.toBe(current);
    const oldPath = ".cursor/commands/onboard-developer.md";
    const oldContent = "previous heap command with a local note\n";
    const sharedPath = ".agents/skills/custom-legacy/SKILL.md";
    const sharedContent = "user-owned shared skill\n";
    writeProjectFile(profile, previous);
    writeProjectFile(oldPath, oldContent);
    writeProjectFile(sharedPath, sharedContent);
    const hashes = loadHashes(project);
    hashes[profile] = computeHash(previous);
    hashes[oldPath] = computeHash(oldContent);
    hashes[sharedPath] = computeHash(sharedContent);
    hashes[".codex/sessions/private.jsonl"] = "untrusted";
    saveHashes(project, hashes);

    await update({ skipAll: true, migrate: true });

    expect(fs.readFileSync(path.join(project, profile), "utf8")).toBe(current);
    expect(fs.readFileSync(path.join(project, oldPath), "utf8")).toBe(
      oldContent,
    );
    expect(
      fs.existsSync(path.join(project, ".cursor/commands/onboard.md")),
    ).toBe(false);
    expect(fs.readFileSync(path.join(project, sharedPath), "utf8")).toBe(
      sharedContent,
    );
    const result = loadHashes(project);
    expect(result[oldPath]).toBe(hashes[oldPath]);
    expect(result[sharedPath]).toBe(hashes[sharedPath]);
    expect(result[".codex/sessions/private.jsonl"]).toBeUndefined();
    expect(vi.mocked(console.log).mock.calls.flat().join("\n")).toContain(
      "Cursor",
    );
  });

  it.each([
    ["Pi Agent", ".pi/settings.json"],
    ["Gemini", ".gemini/settings.json"],
    ["Kimi", ".kimi-code/settings.json"],
  ])("does not infer Codex from shared skills owned by retired %s", async (platform, oldPath) => {
    await init({ codex: true, emptySpec: true, yes: true, user: "probe" });
    fs.rmSync(path.join(project, ".codex"), { recursive: true, force: true });
    const hashes = Object.fromEntries(
      Object.entries(loadHashes(project)).filter(
        ([key]) => !key.startsWith(".codex/"),
      ),
    );
    stageLegacySkill(hashes);
    const oldContent = '{"legacy":true}\n';
    writeProjectFile(oldPath, oldContent);
    hashes[oldPath] = computeHash(oldContent);
    saveHashes(project, hashes);

    await update({ skipAll: true });

    expect(fs.existsSync(path.join(project, ".codex"))).toBe(false);
    expect(fs.readFileSync(path.join(project, oldPath), "utf8")).toBe(
      oldContent,
    );
    expect(loadHashes(project)[oldPath]).toBe(hashes[oldPath]);
    expect(vi.mocked(console.log).mock.calls.flat().join("\n")).toContain(
      platform,
    );
  });

  it.each([
    ["Kiro", ".kiro/agents/trellis.json"],
    ["Cursor", ".cursor/commands/trellis-start.md"],
  ])("backfills legacy Codex in a project with retired %s", async (platform, oldPath) => {
    await init({ codex: true, emptySpec: true, yes: true, user: "probe" });
    fs.rmSync(path.join(project, ".codex"), { recursive: true, force: true });
    const hashes = Object.fromEntries(
      Object.entries(loadHashes(project)).filter(
        ([key]) => !key.startsWith(".codex/"),
      ),
    );
    stageLegacySkill(hashes);
    const oldContent = "retired platform configuration\n";
    writeProjectFile(oldPath, oldContent);
    hashes[oldPath] = computeHash(oldContent);
    saveHashes(project, hashes);

    await update({ skipAll: true });

    expect(fs.existsSync(path.join(project, ".codex/agents/heap-implement.toml"))).toBe(true);
    expect(fs.readFileSync(path.join(project, oldPath), "utf8")).toBe(oldContent);
    expect(loadHashes(project)[oldPath]).toBe(hashes[oldPath]);
    const output = vi.mocked(console.log).mock.calls.flat().join("\n");
    expect(output).toContain(platform);
    expect(output).toContain("Legacy Codex detected");
  });
});
