import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { PATHS } from "../../src/constants/paths.js";
import { projectStages, seedProject } from "../fixtures/project.js";

it.each(projectStages)(
  "init preserves a %s project across re-entry",
  async (stage) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-stage-"));
    try {
      for (const key of [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
      ]) {
        vi.stubEnv(key, undefined);
      }
      const git = seedProject(root, stage);
      const files = fs.readdirSync(root).sort();
      expect(files).toEqual(
        {
          new: [],
          planning: ["prd.md"],
          "in-progress": [".git", "counter.js", "notes.md", "prd.md"],
        }[stage],
      );
      const read = (file: string) =>
        fs.readFileSync(path.join(root, file), "utf8");
      const originals = files
        .filter((file) => file !== ".git")
        .map((file) => [file, read(file)] as const);
      const history = () => [
        git("rev-parse", "HEAD"),
        git("ls-files", "--stage"),
      ];
      const before = stage === "in-progress" ? history() : undefined;
      if (before) {
        expect(git("status", "--porcelain")).toContain("MM counter.js");
      }
      vi.spyOn(process, "cwd").mockReturnValue(root);
      vi.spyOn(console, "log").mockImplementation(() => undefined);
      const initialize = () =>
        init({ yes: true, codex: true, user: "fixture" });
      const verify = () => {
        for (const [file, content] of originals)
          expect(read(file)).toBe(content);
        if (before) expect(history()).toEqual(before);
        expect(read(path.join(PATHS.WORKFLOW, "workflow.md")).trim()).not.toBe(
          "",
        );
        return fs.readdirSync(path.join(root, PATHS.TASKS)).sort();
      };
      await initialize();
      const tasks = verify();
      await initialize();
      expect(verify()).toEqual(tasks);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
