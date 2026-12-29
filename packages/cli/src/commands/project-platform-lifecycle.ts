import fs from "node:fs";
import path from "node:path";
import { DIR_NAMES } from "../constants/paths.js";

/** A missing receipt must not invoke project-platform identity discovery. */
export function hasProjectPlatformReceipt(cwd: string): boolean {
  return Boolean(
    fs.lstatSync(path.join(cwd, DIR_NAMES.WORKFLOW, "project-platforms.json"), {
      throwIfNoEntry: false,
    }),
  );
}
