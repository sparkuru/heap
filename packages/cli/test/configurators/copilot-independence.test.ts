import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Simulate the retired Cursor templates being absent without changing the
// shared source tree while other tests or agents are using it.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readdirSync = new Proxy(actual.readdirSync, {
    apply(target, thisArg, args: unknown[]) {
      if (/[\\/]templates[\\/]cursor[\\/]agents$/.test(String(args[0]))) {
        throw new Error("Cursor templates are unavailable");
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
  return { ...actual, readdirSync };
});

import {
  collectPlatformTemplates,
  configurePlatform,
} from "../../src/configurators/index.js";
import {
  resetResolvedPythonCommand,
  setResolvedPythonCommand,
} from "../../src/configurators/shared.js";

// All three reviewed python3-rendered agents add the same Before work paragraph
// with the trusted Shared launcher. Check and implement retain their testing
// policy and result fields.
// Retain only the existing identity and retired-platform wording normalization.
const reviewedAgentHashes: Record<string, string> = {
  ".github/agents/heap-check.agent.md":
    "dbd7368679b172b08491d108e6128281d249cb01a4ad444bdb9366b4a2bf9e74",
  ".github/agents/heap-implement.agent.md":
    "af093ba989ca08b5915c4c439e5f1b42423208538b9d24c5ca64d91e4279b10d",
  ".github/agents/heap-research.agent.md":
    "578519596da0241f8385bc0cd846c7792ceb737df1f5a6975f9c2e8993078879",
};

afterEach(() => resetResolvedPythonCommand());

describe("Copilot agent templates", () => {
  it("installs and collects the reviewed testing-policy baseline without Cursor templates", async () => {
    setResolvedPythonCommand("python3");
    const templates = collectPlatformTemplates("copilot");
    expect(templates).toBeDefined();
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-copilot-"));
    try {
      await configurePlatform("copilot", project);
      for (const [file, reviewedHash] of Object.entries(reviewedAgentHashes)) {
        const content = templates?.get(file);
        expect(content, file).toBeDefined();
        const relocationComparable = (content ?? "")
          .replaceAll(".heap/", ".trellis/")
          .replaceAll("heap-", "trellis-")
          .replace(/\bheap\b/g, "Trellis")
          .replace(
          "platform config (`.claude/`, `.codex/`, etc.)",
          "platform config (`.claude/`, `.cursor/`, etc.)",
        );
        expect(
          createHash("sha256")
            .update(relocationComparable)
            .digest("hex"),
        ).toBe(reviewedHash);
        expect(fs.readFileSync(path.join(project, file), "utf8")).toBe(content);
      }
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });
});
