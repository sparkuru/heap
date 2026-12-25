import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const projectStages = ["new", "planning", "in-progress"] as const;

export function seedProject(
  root: string,
  stage: (typeof projectStages)[number],
) {
  if (fs.readdirSync(root).length) throw new Error("Expected an empty fixture");
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "core.hooksPath=disabled-hooks", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  const write = (file: string, text: string) =>
    fs.writeFileSync(path.join(root, file), text);

  const prd = "# Counter\nStart at zero. Increment once per click.\n";
  if (stage !== "new") write("prd.md", prd);
  if (stage === "in-progress") {
    git("init", "-q");
    write("counter.js", "export const initial = 0;\n");
    git("add", "prd.md", "counter.js");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "Start counter",
      "--no-gpg-sign",
    );
    write("counter.js", "export let count = 0;\n");
    git("add", "counter.js");
    write(
      "counter.js",
      "export let count = 0;\nexport function increment() { count++; }\n",
    );
    write("notes.md", "Still need a click handler.\n");
  }
  return git;
}
