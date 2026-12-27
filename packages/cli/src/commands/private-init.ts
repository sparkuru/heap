import path from "node:path";
import inquirer from "inquirer";
import { promptInitialContext, saveInitialContext } from "./init-context.js";
import { installUserIntegration } from "../cli/runtime.js";
import { getInitToolChoices } from "../configurators/index.js";
import {
  command,
  displayValue,
  heading,
  hostName,
  outcome,
  showSuggestions,
  wrap,
} from "../installer/display.js";
import type { InitOptions } from "./init.js";
import { resolvePrivateAssets } from "./private-assets.js";

function validateDeveloperName(name: string): void {
  if (
    name.length === 0 ||
    name.trim() !== name ||
    name.startsWith(".") ||
    name.endsWith(".") ||
    /[/\\:\p{Cc}]/u.test(name)
  ) {
    throw new Error("Private developer name must be a single directory name");
  }
}

type Assets = Awaited<ReturnType<typeof resolvePrivateAssets>>;

function showProject(
  root: string,
  output: string,
  first: boolean,
  assets: Assets,
): void {
  heading("Private project");
  // The runtime can resume a pending transaction. Its receipt confirms the
  // knowledge path, but does not identify which templates were written.
  const receipt =
    /^(?:(Private copy belongs to .+\. Developer not switched to .+\.)\r?\n)?Private knowledge: (.+)$/u.exec(
      output,
    );
  if (!receipt || !path.isAbsolute(receipt[2])) {
    console.log(
      outcome(
        "warning",
        "Could not verify private setup.\n  Check " + command("heap probe"),
      ),
    );
    return;
  }
  console.log(outcome("ok", wrap(`Project ready: ${displayValue(root)}`, 2)));
  console.log(
    outcome("ok", wrap(`Private knowledge: ${displayValue(receipt[2])}`, 2)),
  );
  if (receipt[1])
    console.log(outcome("warning", wrap(displayValue(receipt[1]), 2)));
  if (!first) {
    console.log(
      outcome(
        "ok",
        wrap(
          assets.spec
            ? "Spec: kept existing files, requested missing files only"
            : "Spec: existing files preserved",
          2,
        ),
      ),
    );
    console.log(outcome("ok", "Workflow: existing workflow preserved"));
    return;
  }
  const spec = !assets.spec
    ? "built-in templates to fill in"
    : Object.keys(assets.spec).length
      ? "downloaded guidelines"
      : "empty folder";
  console.log("  " + wrap(`Spec selected: ${spec}`, 2));
  console.log(
    "  " +
      wrap(
        `Workflow selected: ${assets.workflow ? "downloaded workflow" : "default"}`,
        2,
      ),
  );
}

function showInstallation(host: string, output: string): void {
  let payload: unknown;
  try {
    payload = JSON.parse(output);
  } catch {
    // Never echo an unrecognized runtime payload into the terminal.
  }
  const name = hostName(host);
  const result = payload && typeof payload === "object" ? payload : {};
  const installed =
    "host" in result &&
    result.host === host &&
    "installed" in result &&
    result.installed === true;
  if (!installed) {
    console.log(outcome("warning", `${name}: installation unconfirmed`));
  } else if ("disabled" in result && result.disabled === true) {
    console.log(
      outcome("warning", wrap(`${name}: installed, hooks disabled`, 2)),
    );
  } else if (
    "current" in result &&
    result.current === true &&
    "disabled" in result &&
    result.disabled === false
  ) {
    console.log(outcome("ok", wrap(`${name}: user integration installed`, 2)));
  } else {
    console.log(
      outcome(
        "warning",
        wrap(`${name}: installed, configuration needs review`, 2),
      ),
    );
  }
  console.log(
    "  Check: " + command(wrap(`heap integration doctor ${host}`, 9)),
  );
  if (installed)
    console.log(
      "  Undo: " + command(wrap(`heap integration uninstall ${host}`, 8)),
    );
}

function finishHosts(
  cwd: string,
  hosts: string[],
  install: boolean,
  human: boolean,
): void {
  if (human) heading("User integrations");
  if (!hosts.length) {
    if (human)
      console.log(
        outcome(
          "optional",
          wrap("No integrations selected. Existing settings unchanged.", 2),
        ),
      );
    return;
  }
  if (install) {
    console.log(
      human
        ? wrap(
            "Settings apply across projects. Check hook approval and execution in each host.",
            0,
          )
        : "User-level integrations affect this account across projects. Approve hooks in each host as needed.",
    );
  }
  for (const [index, host] of hosts.entries()) {
    const retry = `heap integration install ${host}`;
    if (!install) {
      if (human)
        console.log(
          outcome("optional", `${hostName(host)}: installation skipped`),
        );
      console.log(
        human
          ? "  Later: " + command(wrap(retry, 9))
          : `To install later, run ${retry}`,
      );
      continue;
    }
    let output: string;
    try {
      output = installUserIntegration(cwd, host);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (human) {
        for (const skipped of hosts.slice(index + 1))
          console.log(
            outcome(
              "optional",
              wrap(`${hostName(skipped)}: installation not attempted`, 2),
            ),
          );
        throw new Error(
          [
            outcome(
              "error",
              wrap(
                `${hostName(host)} installation failed: ${displayValue(detail)}`,
                2,
              ),
            ),
            ...(index ? ["Earlier installations remain."] : []),
            "Check with " +
              command(wrap(`heap integration doctor ${host}`, 11)),
            "Retry with " + command(wrap(retry, 11)),
          ].join("\n"),
        );
      }
      throw new Error(
        `Private initialization succeeded. Installation failed for ${host}. Earlier installs remain. Check heap integration doctor ${host} and retry with ${retry}. ${detail}`,
      );
    }
    if (human) showInstallation(host, output);
    else {
      console.log(output);
      console.log(`Undo with heap integration uninstall ${host}`);
    }
  }
}

export async function preparePrivateInit(
  options: InitOptions,
  first: boolean,
): Promise<{
  user?: string;
  assets: Assets;
  finish: (cwd: string, root: string, output: string) => void;
}> {
  const choices = getInitToolChoices().filter(({ key }) => {
    if (key === "codex" || key === "claude" || key === "opencode") return true;
    if (options[key])
      throw new Error(`--${key} has no user-level integration.`);
    return false;
  });
  for (const [flag, requested] of [
    ["--frontend-tools", options.frontendTools !== undefined],
    ["--with-statusline", options.withStatusline],
    ["--force", options.force],
    ["--skip-existing", options.skipExisting],
    ["--monorepo", options.monorepo],
    ["--no-monorepo", options.monorepo === false],
  ] as const) {
    if (requested)
      throw new Error(`${flag} requires a project-local Heap installation.`);
  }
  let hosts: string[] = choices
    .filter(({ key }) => options[key])
    .map(({ key }) => key);
  let install = options.installIntegrations ?? false;
  if (install && !hosts.length) {
    throw new Error(
      "--install-integrations requires explicit --codex, --claude or --opencode.",
    );
  }
  if (!first) {
    if (
      options.workflow !== undefined ||
      options.workflowSource !== undefined
    ) {
      throw new Error(
        "Existing private workflow preserved. Omit workflow options.",
      );
    }
    if (
      options.emptySpec ||
      (!options.append &&
        (options.template !== undefined || options.registry !== undefined))
    ) {
      throw new Error(
        "Existing private specs preserved. Use --append with a template to add missing files.",
      );
    }
  }

  const human = Boolean(
    !options.yes && process.stdin.isTTY && process.stdout.isTTY,
  );
  const interactive = first && human;
  let user = options.user;
  if (interactive) {
    heading("Private setup");
    console.log(
      wrap(
        "Heap keeps guidelines, tasks and their Git history outside this checkout.",
        0,
      ),
    );
    console.log(
      wrap("Your developer name identifies your work in this copy.", 0),
    );
    if (user === undefined) {
      const answer = await inquirer.prompt<{ user: string }>([
        {
          type: "input",
          name: "user",
          message: "What name should Heap use for your work?",
          default: "local",
        },
      ]);
      user = answer.user.trim();
    }
  }
  if (user !== undefined) validateDeveloperName(user);
  if (interactive && !options.coreOnly) {
    if (!hosts.length) {
      console.log(
        wrap(
          "Optional hooks share project context with your AI tools across projects.",
          0,
        ),
      );
      console.log(
        wrap(
          "You can skip this step. Each host may require separate approval.",
          0,
        ),
      );
      const answer = await inquirer.prompt<{ hosts: string[] }>([
        {
          type: "checkbox",
          name: "hosts",
          message: "Which tools should receive context?",
          choices: choices.map(({ key }) => ({
            name: hostName(key),
            value: key,
          })),
        },
      ]);
      hosts = answer.hosts;
    }
    if (hosts.length && !install) {
      const answer = await inquirer.prompt<{ install: boolean }>([
        {
          type: "confirm",
          name: "install",
          default: false,
          message: `Install ${hosts.map(hostName).join(", ")} hooks across projects? Host approval is separate.`,
        },
      ]);
      install = answer.install;
    }
  }
  const assets = await resolvePrivateAssets(options, interactive);
  const drafts = interactive ? await promptInitialContext("Private") : [];
  return {
    user,
    assets,
    finish(cwd, root, output) {
      if (human) showProject(root, output, first, assets);
      else console.log(output);
      finishHosts(cwd, hosts, install, human);
      saveInitialContext(cwd, "Private", drafts);
      if (human)
        showSuggestions([
          { command: "heap context", description: "Read the project context" },
          { command: "heap task list", description: "Review available tasks" },
          ...(!hosts.length
            ? [
                {
                  command: "heap setup",
                  description: "Configure user integrations later",
                },
              ]
            : []),
        ]);
    },
  };
}
