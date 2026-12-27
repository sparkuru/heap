import inquirer from "inquirer";
import { addInitialContext } from "../cli/runtime.js";
import { displayValue, outcome, wrap } from "../installer/display.js";

// Leave native AGENTS and the existing spec, plan and task views alone.
const choices = [
  { value: "PROJECT", name: "Project purpose" },
  { value: "WORKSPACE", name: "Workspace purpose (this copy)" },
  ...[
    "DESIGN",
    "ARCHITECTURE",
    "REQUIREMENTS",
    "SECURITY",
    "TESTING",
    "CONTRIBUTING",
    "DECISIONS",
    "MEMORY",
    "GLOSSARY",
    "ROADMAP",
  ].map((value) => ({ value, name: value })),
];

interface Draft {
  kind: string;
  text: string;
}

// Collect everything before initialization so cancellation cannot publish a
// partial selection. The runtime owns source selection and create-only checks.
export async function promptInitialContext(
  mode: "Shared" | "Private",
): Promise<Draft[]> {
  console.log(
    wrap(
      mode === "Private"
        ? "Project notes go into private knowledge across copies. Workspace purpose stays in this copy only."
        : "Project notes go into .heap/context for the team. Workspace purpose stays in this copy only.",
      0,
    ),
  );
  const { kinds } = await inquirer.prompt<{ kinds: string[] }>([
    {
      type: "checkbox",
      name: "kinds",
      message: "Add context? Enter to skip",
      choices,
      default: [],
    },
  ]);
  const drafts: Draft[] = [];
  for (const { value, name } of choices) {
    if (!kinds.includes(value)) continue;
    const { text } = await inquirer.prompt<{ text: string }>([
      { type: "input", name: "text", message: name + " (blank to skip)" },
    ]);
    if (text.trim()) drafts.push({ kind: value, text: text.trim() });
  }
  return drafts;
}

export function saveInitialContext(
  cwd: string,
  mode: "Shared" | "Private",
  drafts: Draft[],
): void {
  if (mode === "Private" && drafts.some(({ kind }) => kind !== "WORKSPACE")) {
    console.log(
      wrap(
        "Older Heap versions may reject private context history. Review with heap history status and back up before committing.",
        0,
      ),
    );
  }
  for (const [index, { kind, text }] of drafts.entries()) {
    try {
      addInitialContext(cwd, kind, text);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const pending = drafts.slice(index + 1).map((draft) => draft.kind);
      throw new Error(
        [
          wrap(
            `${mode} initialization succeeded. Could not add ${kind}. ${displayValue(detail)}`,
            0,
          ),
          ...(pending.length
            ? [wrap("Not attempted: " + pending.join(", "), 0)]
            : []),
          "Check heap context doctor",
          wrap(`Retry with heap context add ${kind} --text "…"`, 0),
        ].join("\n"),
      );
    }
    console.log(outcome("ok", `Added ${kind}`));
  }
}
