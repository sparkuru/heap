import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getConfiguredPlatforms } from "../../src/configurators/index.js";

describe("platform detection from version 2 receipts", () => {
  let cwd: string;

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "heap-receipts-"));
    fs.mkdirSync(path.join(cwd, ".heap"));
  });

  afterEach(() => {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  function detect(hashes: Record<string, unknown>): string[] {
    fs.writeFileSync(
      path.join(cwd, ".heap/.template-hashes.json"),
      JSON.stringify({ __version: 2, hashes }),
    );
    return [...getConfiguredPlatforms(cwd)].sort();
  }

  it.each(["trellis", "heap"])(
    "recognizes %s host files without native directories",
    (ns) => {
      expect(
        detect({
          [`.claude/commands/${ns}/continue.md`]: "hash",
          [`.omp/extensions/${ns}/index.ts`]: "hash",
          [`.codex/agents/${ns}-check.toml`]: "hash",
          [`.dsh/skills/${ns}-start/SKILL.md`]: "hash",
          [`.opencode/lib/${ns}-context.js`]: "hash",
          ".github/copilot/hooks.json": "hash",
        }),
      ).toEqual(["claude-code", "codex", "copilot", "dsh", "omp", "opencode"]);
    },
  );

  it("ignores shared skills, unknown paths and invalid receipt values", () => {
    expect(
      detect({
        ".agents/skills/trellis-continue/SKILL.md": "hash",
        ".agents/skills/heap-start/SKILL.md": "hash",
        ".claude/commands/trellis/custom.md": "hash",
        ".omp/extensions/trellis/custom.ts": "hash",
        ".omp/extensions/heap/index.ts": null,
        ".codex/agents/trellis-check.toml": "",
        ".opencode/lib/trellis-context.js.bak": "hash",
        ".github/hooks/trellis.json": "hash",
      }),
    ).toEqual([]);
  });
});
