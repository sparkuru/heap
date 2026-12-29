import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({ prepare: vi.fn() }));
vi.mock("../../src/platforms/project.js", () => ({
  listAvailableProjectPlatforms: vi.fn(),
  prepareProjectPlatform: provider.prepare,
}));

import {
  applyInitPlatforms,
  prepareInitPlatforms,
  type InitPlatformPlan,
} from "../../src/commands/init-platforms.js";

describe("init project platform rollback", () => {
  let root: string;
  let project: string;
  let rollbacks: string[];

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-init-rollback-"));
    const home = path.join(root, "home");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(project);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("GIT_DIR", undefined);
    vi.stubEnv("GIT_INDEX_FILE", undefined);
    provider.prepare.mockReset();
    rollbacks = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function plan(name: string): InitPlatformPlan {
    const relative = `.${name}/RULES.md`;
    const file = path.join(project, relative);
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, `before ${name}\n`);
    return {
      reference: `ext:tools/${name}`,
      path: relative,
      verify: () => undefined,
      apply: () => fs.writeFileSync(file, `applied ${name}\n`),
      rollback: () => {
        rollbacks.push(name);
        if (fs.readFileSync(file, "utf8") !== `applied ${name}\n`) {
          throw new Error("destination changed concurrently");
        }
        fs.writeFileSync(file, `before ${name}\n`);
      },
    };
  }

  it.each(["verify", "apply"] as const)(
    "rolls back all earlier plans in reverse order when a later %s fails",
    (stage) => {
      const first = plan("first");
      const second = plan("second");
      let verifications = 0;
      const failing: InitPlatformPlan = {
        reference: "ext:tools/failing",
        path: ".failing/RULES.md",
        verify: () => {
          verifications += 1;
          if (stage === "verify" && verifications === 2)
            throw new Error("later failure");
        },
        apply: () => {
          throw new Error("later failure");
        },
        rollback: () => {
          throw new Error("unapplied plan was rolled back");
        },
      };

      expect(() =>
        applyInitPlatforms(project, [first, second, failing]),
      ).toThrow("later failure");
      expect(rollbacks).toEqual(["second", "first"]);
      expect(fs.readFileSync(path.join(project, first.path), "utf8")).toBe(
        "before first\n",
      );
      expect(fs.readFileSync(path.join(project, second.path), "utf8")).toBe(
        "before second\n",
      );
    },
  );

  it("preserves a concurrent edit, reports incomplete rollback and still attempts earlier plans", () => {
    const first = plan("first");
    const second = plan("second");
    const failing: InitPlatformPlan = {
      reference: "ext:tools/failing",
      path: ".failing/RULES.md",
      verify: () => undefined,
      apply: () => {
        fs.writeFileSync(path.join(project, second.path), "concurrent edit\n");
        throw new Error("later failure");
      },
      rollback: () => {
        throw new Error("unapplied plan was rolled back");
      },
    };

    expect(() => applyInitPlatforms(project, [first, second, failing])).toThrow(
      /later failure.*rollback incomplete.*ext:tools\/second.*changed concurrently/i,
    );
    expect(rollbacks).toEqual(["second", "first"]);
    expect(fs.readFileSync(path.join(project, first.path), "utf8")).toBe(
      "before first\n",
    );
    expect(fs.readFileSync(path.join(project, second.path), "utf8")).toBe(
      "concurrent edit\n",
    );
  });

  it("rejects different instruction files under the same config directory before applying", () => {
    const first = {
      path: ".Demo/RULES.md",
      verify: vi.fn(),
      apply: vi.fn(),
      rollback: vi.fn(),
    };
    const second = {
      path: ".demo/OTHER.md",
      verify: vi.fn(),
      apply: vi.fn(),
      rollback: vi.fn(),
    };
    provider.prepare.mockReturnValueOnce(first).mockReturnValueOnce(second);

    expect(() =>
      prepareInitPlatforms(project, [
        { reference: "ext:tools/first" },
        { reference: "ext:tools/second" },
      ]),
    ).toThrow(/destinations conflict/i);
    expect(first.apply).not.toHaveBeenCalled();
    expect(second.apply).not.toHaveBeenCalled();
    expect(fs.readdirSync(project)).toEqual([]);
  });
});
