import inquirer from "inquirer";
import { discoverExtensionWorkspaces } from "../utils/workspace-discovery.js";
import type { DetectedPackage } from "../utils/project-detector.js";
import { validateInitPackages } from "./init-packages.js";
import { chooseMonorepo } from "./init-prompts.js";

type ExtensionWorkspaceCandidate = ReturnType<
  typeof discoverExtensionWorkspaces
>["candidates"][number];

export interface SelectedInitWorkspace {
  packages: DetectedPackage[];
  reference?: string;
  verify?: () => void;
}

const BUILTIN = "__builtin_workspace__";
const SKIP = "__skip_workspace__";

function warn(warnings: string[]): void {
  for (const warning of new Set(warnings)) {
    console.warn(`Warning: ${warning}`);
  }
}

function selectedBuiltin(packages: DetectedPackage[]): SelectedInitWorkspace {
  return { packages: validateInitPackages(packages) };
}

function selectedExtension(
  candidate: ExtensionWorkspaceCandidate,
): SelectedInitWorkspace {
  const packages = validateInitPackages(candidate.packages);
  if (!packages.length) {
    throw new Error(`Workspace ${candidate.reference} did not find packages.`);
  }
  candidate.verify();
  return {
    packages,
    reference: candidate.reference,
    verify: () => candidate.verify(),
  };
}

function packageSummary(packages: DetectedPackage[]): string {
  return packages
    .map(({ name, path: packagePath }) => `${name} (${packagePath})`)
    .join(", ");
}

function validCandidates(
  candidates: ExtensionWorkspaceCandidate[],
): ExtensionWorkspaceCandidate[] {
  const valid: ExtensionWorkspaceCandidate[] = [];
  for (const candidate of candidates) {
    try {
      if (!validateInitPackages(candidate.packages).length) {
        throw new Error("no packages matched");
      }
      valid.push(candidate);
    } catch (error) {
      console.warn(
        `Warning: Ignoring workspace ${candidate.reference}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return valid;
}

export function selectExplicitWorkspace(
  cwd: string,
  reference: string,
): SelectedInitWorkspace {
  const requested = reference.trim();
  if (!requested) {
    throw new Error("--workspace requires an ext:<bundle>/<entry> reference.");
  }
  const result = discoverExtensionWorkspaces(cwd, requested);
  warn(result.warnings);
  if (result.candidates.length !== 1) {
    throw new Error(
      `Workspace reference "${requested}" did not resolve to one valid workspace.`,
    );
  }
  return selectedExtension(result.candidates[0]);
}

export async function chooseInitWorkspace(
  cwd: string,
  builtinPackages?: DetectedPackage[] | null,
): Promise<SelectedInitWorkspace | undefined> {
  const discovery = discoverExtensionWorkspaces(cwd);
  warn(discovery.warnings);
  const extensions = validCandidates(discovery.candidates);
  if (!extensions.length) {
    if (!builtinPackages?.length || !(await chooseMonorepo(builtinPackages))) {
      return undefined;
    }
    return selectedBuiltin(builtinPackages);
  }

  const choices: { name: string; value: string }[] = [];
  if (builtinPackages?.length) {
    choices.push({
      name: `Built-in detection (${builtinPackages.length}): ${packageSummary(builtinPackages)}`,
      value: BUILTIN,
    });
  }
  extensions.forEach((candidate, index) => {
    choices.push({
      name: `Personal workspace ${candidate.reference} (${candidate.packages.length}): ${packageSummary(candidate.packages)}`,
      value: `extension:${index}`,
    });
  });
  choices.push({ name: "Skip workspace setup", value: SKIP });

  const { choice } = await inquirer.prompt<{ choice?: string }>([
    {
      type: "list",
      name: "choice",
      message: "Choose a multi-package workspace source:",
      choices,
      default: builtinPackages?.length ? BUILTIN : SKIP,
    },
  ]);
  if (choice === SKIP) return undefined;
  if (choice === BUILTIN && builtinPackages?.length) {
    return selectedBuiltin(builtinPackages);
  }
  const match = /^extension:(\d+)$/u.exec(choice ?? "");
  const candidate = match ? extensions[Number(match[1])] : undefined;
  if (!candidate) throw new Error("Initialization cancelled.");
  return selectedExtension(candidate);
}
