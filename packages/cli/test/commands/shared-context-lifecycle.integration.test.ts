import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { uninstall } from "../../src/commands/uninstall.js";
import { update } from "../../src/commands/update.js";
import {
  computeHash,
  loadHashes,
  saveHashes,
} from "../../src/utils/template-hash.js";

const shared = ".heap/context/PROJECT.md";
const workspace = ".heap/.runtime/context/WORKSPACE.md";
let root: string;

function put(file: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "user notes\r\n");
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-shared-context-"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  await init({ yes: true, codex: true, emptySpec: true, user: "probe" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it.each([shared, workspace])(
  "protects %s even with the dirty override",
  async (file) => {
    vi.stubEnv("HEAP_ALLOW_DIRTY_UNINSTALL", "1");
    const agents = path.join(root, "AGENTS.md");
    const original = fs.readFileSync(agents);
    put(file);
    await expect(uninstall({ yes: true })).rejects.toThrow(/Back up and move/);
    expect(fs.readFileSync(agents)).toEqual(original);
    expect(fs.readFileSync(path.join(root, file), "utf8")).toBe(
      "user notes\r\n",
    );

    fs.renameSync(path.join(root, file), path.join(root, "saved.md"));
    await uninstall({ yes: true });
    expect(fs.existsSync(path.join(root, ".heap"))).toBe(false);
  },
);

it("keeps context out of forced updates, receipts and backups", async () => {
  const hashes = loadHashes(root);
  for (const file of [shared, workspace]) {
    put(file);
    hashes[file] = computeHash("user notes\r\n");
  }
  saveHashes(root, hashes);
  put(".heap/scripts/get_context.py");
  await update({ force: true, migrate: true });
  const backups = fs
    .readdirSync(path.join(root, ".heap"))
    .filter((name) => name.startsWith(".backup-"));
  expect(backups.length).toBeGreaterThan(0);
  const updated = loadHashes(root);
  for (const file of [shared, workspace]) {
    expect(fs.readFileSync(path.join(root, file), "utf8")).toBe(
      "user notes\r\n",
    );
    expect(updated[file]).toBeUndefined();
    for (const backup of backups) {
      expect(fs.existsSync(path.join(root, ".heap", backup, file))).toBe(false);
    }
  }
});
