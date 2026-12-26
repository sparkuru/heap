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

// Reviewed python3-rendered baseline including testing policy and result fields
// for check and implement. Research keeps its original relocation baseline.
// Retain only the existing identity and retired-platform wording normalization.
const reviewedAgentHashes: Record<string, string> = {
  ".github/agents/heap-check.agent.md":
    "fea596f53d337651fab3689d5f7344cc3021415995a3763ce0a5b20a653b7359",
  ".github/agents/heap-implement.agent.md":
    "f68fd948d622adae9bbaf2606c2c5d0449e4ed33ab4d15b4b12ae645371f9276",
  ".github/agents/heap-research.agent.md":
    "ee7c2bf9d285689e2d05b74aee123bdf5d6ae851d78b5c9d4c7760e639c2bd65",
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
