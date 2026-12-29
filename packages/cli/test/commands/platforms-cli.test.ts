import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock("../../src/commands/init.js", () => ({ init: mocks.init }));
vi.mock("../../src/platforms/project.js", () => ({
  listAvailableProjectPlatforms: vi.fn(),
  listConfiguredProjectPlatforms: vi.fn(),
  prepareProjectPlatform: vi.fn(),
}));

const originalArgv = process.argv;
let project = "";

afterEach(() => {
  process.argv = originalArgv;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (project) fs.rmSync(project, { recursive: true, force: true });
});

it("passes an explicit platform reference from the CLI to init", async () => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-cli-"));
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.stubEnv("HEAP_DEBUG", "0");
  process.argv = ["node", "heap", "init", "--platform", "ext:tools/demo", "--yes"];

  await import("../../src/cli/index.js");

  expect(mocks.init).toHaveBeenCalledWith(expect.objectContaining({
    platform: "ext:tools/demo", yes: true,
  }));
});
