import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { uninstall } from "../../src/commands/uninstall.js";
import {
  COPILOT_INSTRUCTIONS_PATH,
  getCopilotInstructions,
} from "../../src/templates/copilot/index.js";
import { update } from "../../src/commands/update.js";
import { legacyHeapAgents, previousHeapAgents } from "../fixtures/agents.js";
import { agentsMdContent } from "../../src/templates/markdown/index.js";
import {
  computeHash,
  loadHashes,
  saveHashes,
} from "../../src/utils/template-hash.js";

const team =
  "<!-- TRELLIS:START -->\n# Trellis Instructions\n<!-- TRELLIS:END -->\r\n";

describe("AGENTS.md ownership during update", () => {
  let cwd: string;
  let file: string;
  beforeEach(async () => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "heap-agents-"));
    file = path.join(cwd, "AGENTS.md");
    vi.spyOn(process, "cwd").mockReturnValue(cwd);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await init({ copilot: true, yes: true, emptySpec: true, user: "probe" });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it("upgrades P11.1 Copilot guidance once and preserves outside bytes on uninstall", async () => {
    const name = COPILOT_INSTRUCTIONS_PATH;
    const target = path.join(cwd, name);
    const template = getCopilotInstructions();
    const legacy = template.replaceAll("HEAP:", "TRELLIS:");
    saveHashes(cwd, { ...loadHashes(cwd), [name]: computeHash(legacy) });
    const prefix = "Repo notes  \r\n\r\n";
    const suffix = "尾注  ";
    fs.writeFileSync(target, prefix + legacy + suffix);
    await update({ skipAll: true });
    const expected = prefix + template + suffix;
    expect(fs.readFileSync(target, "utf8")).toBe(expected);
    expect(loadHashes(cwd)[name]).toBe(computeHash(expected));
    await update({ skipAll: true });
    expect(fs.readFileSync(target, "utf8")).toBe(expected);
    await uninstall({ yes: true });
    expect(fs.readFileSync(target, "utf8")).toBe(prefix + "\n" + suffix);
  });

  it("does not adopt customized legacy Copilot instructions under force", async () => {
    const target = path.join(cwd, COPILOT_INSTRUCTIONS_PATH);
    const text = getCopilotInstructions()
      .replaceAll("HEAP:", "TRELLIS:")
      .replace("Review Guidance", "Team Guidance");
    fs.writeFileSync(target, text);
    await update({ force: true });
    expect(fs.readFileSync(target, "utf8")).toBe(text);
    await uninstall({ yes: true });
    expect(fs.readFileSync(target, "utf8")).toBe(text);
  });

  it.each([
    ["legacy", legacyHeapAgents],
    ["pre-startup", previousHeapAgents],
  ])("upgrades only the %s Heap block and remains stable on re-entry", async (_, old) => {
    saveHashes(cwd, { ...loadHashes(cwd), "AGENTS.md": computeHash(old) });
    fs.writeFileSync(file, team + old + "尾注  ");
    await update({ skipAll: true });
    const expected = team + agentsMdContent + "尾注  ";
    expect(fs.readFileSync(file, "utf8")).toBe(expected);
    expect(loadHashes(cwd)["AGENTS.md"]).toBe(computeHash(expected));
    await update({ force: true });
    expect(fs.readFileSync(file, "utf8")).toBe(expected);
  });

  it.each([
    team,
    legacyHeapAgents.replace("Heap Instructions", "Custom"),
    legacyHeapAgents + agentsMdContent,
    previousHeapAgents.replace("Heap Instructions", "Custom"),
    agentsMdContent.replaceAll("HEAP:", "TRELLIS:").replaceAll("/heap:", "/trellis:"),
    "<!-- HEAP:START -->oops<!-- TRELLIS:END -->",
  ])("protects uncertain ownership under force (case %#)", async (text) => {
    fs.writeFileSync(file, text);
    await update({ force: true });
    expect(fs.readFileSync(file, "utf8")).toBe(text);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("AGENTS.md"),
    );
  });
});
