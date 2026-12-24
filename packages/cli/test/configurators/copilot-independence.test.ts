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

// SHA-256 of the previous CLI's generated agents, with python3 rendering.
// The research agent's retired-platform example is intentionally updated;
// normalize that wording and the heap identity below to verify the relocation kept other bytes.
const previousAgentHashes: Record<string, string> = {
  ".github/agents/trellis-check.agent.md":
    "20eb550f0df7b9d7d31cfbd0160550f894459087463d9bd6371be9978f841b34",
  ".github/agents/trellis-implement.agent.md":
    "159d6b4d0f5b4215216d630a152e65f15e9a4f95bd892ca35cfa658ed11cc6fc",
  ".github/agents/trellis-research.agent.md":
    "ee7c2bf9d285689e2d05b74aee123bdf5d6ae851d78b5c9d4c7760e639c2bd65",
};

afterEach(() => resetResolvedPythonCommand());

describe("Copilot agent templates", () => {
  it("installs and collects the previous agent bytes without Cursor templates", async () => {
    setResolvedPythonCommand("python3");
    const templates = collectPlatformTemplates("copilot");
    expect(templates).toBeDefined();
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-copilot-"));
    try {
      await configurePlatform("copilot", project);
      for (const [file, previousHash] of Object.entries(previousAgentHashes)) {
        const content = templates?.get(file);
        expect(content, file).toBeDefined();
        const relocationComparable = (content ?? "")
          .replaceAll(".heap/", ".trellis/")
          .replace(/\bheap\b/g, "Trellis")
          .replace(
          "platform config (`.claude/`, `.codex/`, etc.)",
          "platform config (`.claude/`, `.cursor/`, etc.)",
        );
        expect(
          createHash("sha256")
            .update(relocationComparable)
            .digest("hex"),
        ).toBe(previousHash);
        expect(fs.readFileSync(path.join(project, file), "utf8")).toBe(content);
      }
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });
});
