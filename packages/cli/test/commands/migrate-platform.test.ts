import { afterEach, describe, expect, it, vi } from "vitest";
import {
  localTemplates,
  planMigration,
  receipt,
} from "../../src/utils/migrate-plan.js";
import { computeHash } from "../../src/utils/template-hash.js";

const hook = ".codex/hooks/session-start.py";
const config = ".codex/config.toml";
const settings = ".codex/hooks.json";
const legacy = "legacy\n";

function fixture() {
  const files = new Map([[".trellis/.version", "0.6.17"]]);
  const hashes: Record<string, string> = {};
  for (const [name, text] of localTemplates()) {
    if (!name.startsWith(".trellis/scripts/")) continue;
    files.set(name, text);
    hashes[name] = computeHash(text);
  }
  const read = vi.fn((name: string) => files.get(name));
  function plan() {
    files.set(receipt, JSON.stringify({ __version: 2, hashes }));
    return planMigration("/project", [...files.keys()], read);
  }
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  return { files, hashes, read, plan, warn };
}

describe("migration of optional platform templates", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("leaves an absent platform absent and ignores unrelated local files", () => {
    const { files, hashes, read, plan, warn } = fixture();
    hashes[hook] = computeHash(legacy);
    files.set(config, "local");
    const changes = plan();
    expect(read).not.toHaveBeenCalledWith(config);
    expect(
      [...changes.keys()].every((key) => key.startsWith(".trellis/")),
    ).toBe(true);
    expect(JSON.parse(changes.get(receipt) ?? "{}").hashes).toEqual(
      expect.objectContaining({ [hook]: hashes[hook] }),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("no confirmed installation"),
    );
  });

  it("keeps deleted and customized files while migrating clean siblings", () => {
    const { files, hashes, plan, warn } = fixture();
    for (const name of [hook, config, settings])
      hashes[name] = computeHash(legacy);
    files.set(hook, "custom hook");
    files.set(settings, legacy);
    const changes = plan();
    expect(changes.has(hook)).toBe(false);
    expect(changes.has(config)).toBe(false);
    expect(changes.get(settings)).toContain(".codex");
    expect(JSON.parse(changes.get(receipt) ?? "{}").hashes).toMatchObject({
      [hook]: hashes[hook],
      [config]: hashes[config],
      [settings]: computeHash(changes.get(settings) ?? ""),
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(hook));
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /partially missing.*git ls-files -- \.codex\/config\.toml/,
      ),
    );
  });

  it("translates legacy Copilot guidance without consuming user notes", () => {
    const { files, hashes, plan } = fixture();
    const name = ".github/copilot-instructions.md";
    const old =
      "<!-- TRELLIS:COPILOT-GUIDANCE:START -->legacy<!-- TRELLIS:COPILOT-GUIDANCE:END -->";
    files.set(name, "prefix" + old + "suffix");
    hashes[name] = computeHash(old);
    expect(plan().get(name)).toMatch(
      /^prefix<!-- HEAP:COPILOT-GUIDANCE:START -->[\s\S]*<!-- HEAP:COPILOT-GUIDANCE:END -->suffix$/,
    );
  });

  it("refuses mixed migration markers even with a matching receipt", () => {
    const { files, hashes, plan } = fixture();
    const text =
      "<!-- TRELLIS:START --><!-- HEAP:START --><!-- HEAP:END --><!-- TRELLIS:END -->";
    files.set("AGENTS.md", text);
    hashes["AGENTS.md"] = computeHash(text);
    expect(plan).toThrow("Ambiguous managed block");
  });

  it("protects existing or previously receipted P11 scripts", () => {
    const { files, hashes, plan } = fixture();
    const name = ".trellis/scripts/common/identity_files.py";
    files.set(name, "local edit");
    expect(plan).toThrow("Customized runtime file " + name);
    files.delete(name);
    expect(plan).toThrow("Missing managed file " + name);
    Reflect.deleteProperty(hashes, name);
    files.set(name, "local script");
    expect(plan).toThrow("Untracked script " + name);
  });

  it.each([".trellis/scripts/task.py", ".trellis/workflow.md", "AGENTS.md"])(
    "still refuses missing core file %s",
    (name) => {
      const { files, hashes, plan } = fixture();
      hashes[name] = computeHash(legacy);
      files.delete(name);
      expect(plan).toThrow("Missing managed file " + name);
    },
  );
});
