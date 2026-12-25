import fs from "node:fs";
import { protectPrivateOutputs } from "../../src/configurators/private.js";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";

let root: string, home: string;
const file = (name: string) => path.join(root, name);
const read = (name: string) => fs.readFileSync(file(name), "utf8");
const guide = ".heap/frontend-tools.md";
const setup = { coreOnly: true, yes: true };
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "frontend-home-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-frontend-"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
  ])
    vi.stubEnv(key, undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

it.each(["", " ", "gstack,", "playwright,unknown", "constructor", "../gstack"])(
  "rejects %j before private setup",
  async (frontendTools) => {
    await expect(
      init({ ...setup, private: true, frontendTools }),
    ).rejects.toThrow("--frontend-tools");
    expect(fs.readdirSync(root)).toEqual([]);
    expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);

    protectPrivateOutputs(root, []);
    const marker = read(".heap/.private");
    await expect(
      init({ ...setup, private: true, frontendTools }),
    ).rejects.toThrow("Invalid --frontend-tools");
    expect(fs.readdirSync(file(".heap"))).toEqual([".private"]);
    expect(read(".heap/.private")).toBe(marker);
  },
);

it("skips by default, then adds only selected guidance on re-entry", async () => {
  await init(setup);
  expect(fs.existsSync(file(guide))).toBe(false);
  const receipt = read(".heap/.template-hashes.json");
  await init({ frontendTools: " gstack,impeccable,gstack" });
  const text = read(guide);
  expect(text.match(/^## gstack$/gm)).toHaveLength(1);
  expect(text).toContain("Combine critique");
  expect(text).toContain("No local evidence");
  expect(text).not.toMatch(/playwright|browseros|uiux|awesome-design/);
  const stat = fs.statSync(file(guide));
  await init({ ...setup, frontendTools: "impeccable,gstack" });
  expect(fs.statSync(file(guide)).ino).toBe(stat.ino);
  expect(read(".heap/.template-hashes.json")).toBe(receipt);
  fs.appendFileSync(file(guide), "my notes");
  await init({ ...setup, frontendTools: "gstack" });
  expect(read(guide)).toBe(text + "my notes");
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining("Conflict"),
  );
});

it("uses local declarations and skill paths without executing scripts or exposing values", async () => {
  const manifest = JSON.stringify({
    devDependencies: { "@playwright/test": "private-value" },
    scripts: { test: "touch launched", postinstall: "touch launched" },
  });
  fs.writeFileSync(file("package.json"), manifest);
  const skill = ".agents/skills/uiux-pro-max/SKILL.md";
  fs.mkdirSync(path.dirname(file(skill)), { recursive: true });
  fs.writeFileSync(file(skill), "private-value");
  fs.writeFileSync(file("playwright.config.js"), "throw Error('do not load')");
  await init({
    coreOnly: true,
    user: "fixture",
    frontendTools: "awesome-design-md,uiux-pro-max,browseros-neo,playwright",
  });
  const text = read(guide);
  expect(text).toContain(skill);
  expect(text).toContain("package.json declares @playwright/test");
  expect(text).toContain("Reuse an existing session");
  expect(text).toContain("browseros-neo: live browser access unverified");
  expect(text).not.toMatch(/private-value|impeccable|gstack/);
  expect(read("package.json")).toBe(manifest);
  expect(read(skill)).toBe("private-value");
  expect(read("playwright.config.js")).toBe("throw Error('do not load')");
  expect(fs.existsSync(file("launched"))).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects local guidance before registering a new external Private project", async () => {
  await expect(
    init({ ...setup, private: true, frontendTools: "playwright" }),
  ).rejects.toThrow("--frontend-tools");
  expect(fs.readdirSync(root)).toEqual([]);
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
});

it("preserves legacy private protection on first setup and repeated init", async () => {
  protectPrivateOutputs(root, []);
  await init({ ...setup, private: true, frontendTools: "playwright" });
  const marker = read(".heap/.private");
  expect(read(guide)).toContain("playwright");
  await init({ ...setup, frontendTools: "playwright" });
  expect(read(".heap/.private")).toBe(marker);
});

it("rejects existing user files before publishing the first legacy private plan", () => {
  fs.writeFileSync(file("AGENTS.md"), "mine");
  expect(() => protectPrivateOutputs(root, ["AGENTS.md"])).toThrow(/Existing user files/);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  expect(read("AGENTS.md")).toBe("mine");
});

it("does not publish before a legacy private conflict is rejected", async () => {
  protectPrivateOutputs(root, []);
  const marker = read(".heap/.private");
  fs.writeFileSync(file("AGENTS.md"), "mine");
  await expect(
    init({ ...setup, private: true, frontendTools: "gstack" }),
  ).rejects.toThrow(/Existing user files/);
  expect(fs.readdirSync(file(".heap"))).toEqual([".private"]);
  expect(read(".heap/.private")).toBe(marker);
});

it.each(["root", "dangling", "hard"])(
  "refuses a %s link before writes",
  async (kind) => {
    fs.mkdirSync(file("outside"));
    if (kind === "root")
      fs.symlinkSync(file("outside"), file(".heap"), "junction");
    else {
      fs.mkdirSync(file(".heap"));
      if (kind === "hard") {
        fs.writeFileSync(file("outside/data"), "mine");
        fs.linkSync(file("outside/data"), file(guide));
      } else fs.symlinkSync(file("outside/data"), file(guide));
    }
    await expect(init({ ...setup, frontendTools: "gstack" })).rejects.toThrow();
    expect(fs.readdirSync(file("outside"))).toEqual(
      kind === "hard" ? ["data"] : [],
    );
    if (kind === "hard") expect(read("outside/data")).toBe("mine");
    expect(fs.existsSync(file(".heap/workflow.md"))).toBe(false);
  },
);

it("refuses remote templates before writes", async () => {
  await expect(
    init({ ...setup, frontendTools: "gstack", template: "remote" }),
  ).rejects.toThrow(/requires local/);
  expect(fetch).not.toHaveBeenCalled();
  expect(fs.readdirSync(root)).toEqual([]);
});
