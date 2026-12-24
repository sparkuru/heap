import fs from "node:fs";
import path from "node:path";
import { DIR_NAMES } from "../constants/paths.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

const guidance = {
  "awesome-design-md":
    "Choose one local DESIGN.md reference and map its typography and spacing to project tokens before styling.",
  impeccable:
    "Critique the current screen for hierarchy, contrast and focus visibility. Record the highest-impact fix.",
  "uiux-pro-max":
    "Check the main user flow against UX guidance. Specify loading, empty, error and keyboard states.",
  gstack:
    "Review the diff against acceptance criteria. Record reproducible regressions and steps to verify fixes.",
  "browseros-neo":
    "Inspect the current tab with BrowserOS Neo. Exercise the primary flow and capture the resulting page state.",
  playwright:
    "Use Playwright on the existing page to check the primary flow at narrow and wide widths. Record failed assertions.",
};
type Tool = keyof typeof guidance;
const names = Object.keys(guidance) as Tool[];
export const frontendToolsHelp = `Write local frontend guidance (comma-separated, offline): ${names.join(", ")}`;
const guide = DIR_NAMES.WORKFLOW + "/frontend-tools.md";

function checkDestination(cwd: string): fs.Stats | undefined {
  const root = fs.lstatSync(path.join(cwd, DIR_NAMES.WORKFLOW), {
    throwIfNoEntry: false,
  });
  if (!root) return;
  if (!root.isDirectory()) throw new Error(`Unsafe directory for ${guide}`);
  const target = fs.lstatSync(path.join(cwd, guide), { throwIfNoEntry: false });
  if (target && (!target.isFile() || target.nlink !== 1))
    throw new Error(`Unsafe file or link at ${guide}`);
  return target;
}

// Only fixed relative paths. Never follow a skill directory link or read skill bodies.
function localFile(cwd: string, relative: string): boolean {
  const parts = relative.split("/");
  let current = cwd;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return false;
    if (index === parts.length - 1) return stat.isFile() && stat.nlink === 1;
    if (!stat.isDirectory()) return false;
  }
  return false;
}

function dependencies(cwd: string): Set<string> {
  const result = new Set<string>();
  if (!localFile(cwd, "package.json")) return result;
  try {
    const manifest: unknown = JSON.parse(
      fs.readFileSync(path.join(cwd, "package.json"), "utf8"),
    );
    if (manifest && typeof manifest === "object") {
      for (const key of [
        "dependencies",
        "devDependencies",
        "optionalDependencies",
        "peerDependencies",
      ]) {
        const group: unknown = Reflect.get(manifest, key);
        if (group && typeof group === "object")
          for (const [name, version] of Object.entries(group))
            if (typeof version === "string" && version.trim()) result.add(name);
      }
    }
  } catch {
    // An unreadable or malformed manifest provides no declaration evidence.
  }
  return result;
}

function render(cwd: string, tools: Tool[]): string {
  const declared = dependencies(cwd);
  const lines = [
    "# Frontend tools",
    "",
    "Follow existing project conventions first. Local evidence does not prove installation or runtime access.",
  ];
  const gaps: string[] = [];
  const browsers = tools.filter(
    (t) => t === "browseros-neo" || t === "playwright",
  );
  if (browsers.length) {
    lines.push(
      "",
      "At runtime, inspect available browser tools and list tabs or pages. Reuse an existing session and matching tab first. Use only one browser session. If none is connected, ask before launching one.",
    );
    if (browsers.length === 2)
      lines.push(
        "Both browser tools cover the same flow. Use the connected one and avoid duplicate runs.",
      );
  }
  if (tools.includes("awesome-design-md") && tools.includes("uiux-pro-max"))
    lines.push(
      "When design and UX advice overlap, use the reference for visuals and UX guidance for interaction.",
    );
  if (tools.includes("impeccable") && tools.includes("gstack"))
    lines.push(
      "Combine critique and review findings into one list, removing duplicates.",
    );
  for (const tool of tools) {
    const skill = [".agents", ".claude", ".codex", ".opencode"]
      .map((dir) => `${dir}/skills/${tool}/SKILL.md`)
      .find((file) => localFile(cwd, file));
    const packages =
      tool === "playwright"
        ? ["@playwright/test", "playwright", "@playwright/mcp"]
        : [tool];
    const dependency = packages.find((name) => declared.has(name));
    const evidence =
      skill ??
      (dependency
        ? `package.json declares ${dependency}`
        : "No local evidence");
    lines.push(
      "",
      `## ${tool}`,
      "",
      guidance[tool],
      "",
      `Evidence: ${evidence}.`,
    );
    if (!skill && !dependency)
      gaps.push(
        `- ${tool}: locate a trusted skills/${tool}/SKILL.md or confirm access with the project owner.`,
      );
    if (tool === "playwright" || tool === "browseros-neo")
      gaps.push(
        `- ${tool}: live browser access unverified. Check for an existing connection at runtime.`,
      );
  }
  return [
    ...lines,
    "",
    "## Gaps",
    "",
    ...(gaps.length ? gaps : ["No missing local references detected."]),
    "",
  ].join("\n");
}

/** Check and snapshot before init writes. Publish only after private protection succeeds. */
export function prepareFrontendGuide(
  cwd: string,
  input?: string,
): (() => void) | undefined {
  if (input === undefined) return;
  const requested = input.split(",").map((name) => name.trim());
  if (requested.some((name) => !Object.hasOwn(guidance, name)))
    throw new Error(
      `Invalid --frontend-tools. Choose from ${names.join(", ")}.`,
    );
  checkDestination(cwd);
  const content = render(
    cwd,
    names.filter((name) => requested.includes(name)),
  );
  const file = path.join(cwd, guide);
  return () => {
    const target = checkDestination(cwd);
    if (!target) writeFileAtomic(file, content, { requireMissing: true });
    else if (
      target.size !== Buffer.byteLength(content) ||
      fs.readFileSync(file, "utf8") !== content
    ) {
      console.warn(
        `Conflict: preserved ${guide}. Merge the following guidance manually:\n${content}`,
      );
      return;
    }
    console.log(`Frontend guidance and gaps: ${guide}`);
  };
}
