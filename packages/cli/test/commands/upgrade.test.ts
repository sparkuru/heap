import { expect, it, vi } from "vitest";
import { upgrade } from "../../src/commands/upgrade.js";

const spawnSync = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawnSync }));

it("rejects self-upgrade without invoking npm or fetching a version", () => {
  vi.stubGlobal("fetch", vi.fn());
  try {
    expect(upgrade).toThrow("CLI self-upgrade is temporarily unavailable.");
    expect(spawnSync).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
