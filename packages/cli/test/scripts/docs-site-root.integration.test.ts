import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repo = path.resolve(__dirname, "../../../..");
const docs = path.join(repo, "docs-site");

describe("integrated docs-site Trellis context", () => {
  it("loads the heap workflow when run from the docs-site directory", () => {
    const output = execFileSync(
      "python3",
      [
        path.join(repo, ".trellis/scripts/get_context.py"),
        "--mode",
        "phase",
        "--platform",
        "codex",
      ],
      { cwd: docs, encoding: "utf8" },
    );
    expect(output).toContain("Phase Index");
    expect(
      fs.existsSync(
        path.join(docs, ".trellis-history/workspace/taosu/journal-1.md"),
      ),
    ).toBe(true);
  });
});
