import inquirer from "inquirer";
import { installUserIntegration } from "../cli/runtime.js";
import { getInitToolChoices } from "../configurators/index.js";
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

function finishHosts(cwd: string, hosts: string[], install: boolean): void {
  if (!hosts.length) return;
  if (install) {
    console.log(
      "User-level integrations affect this account across projects. Approve hooks in each host as needed.",
    );
  }
  for (const host of hosts) {
    const command = `heap integration install ${host}`;
    if (!install) {
      console.log(`To install later, run ${command}`);
      continue;
    }
    try {
      installUserIntegration(cwd, host);
      console.log(`Undo with heap integration uninstall ${host}`);
    } catch (error) {
      throw new Error(
        `Private initialization succeeded. Installation failed for ${host}. Earlier installs remain. Check heap integration doctor ${host} and retry with ${command}. ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

export async function preparePrivateInit(
  options: InitOptions,
  first: boolean,
): Promise<{
  user?: string;
  assets: Awaited<ReturnType<typeof resolvePrivateAssets>>;
  finishIntegrations: (cwd: string) => void;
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

  const interactive = Boolean(
    first && !options.yes && process.stdin.isTTY && process.stdout.isTTY,
  );
  let user = options.user;
  if (interactive) {
    console.log(
      "Private knowledge, specs, workflow and Git history go under ~/.heap/projects/<id>/knowledge. Developer identity goes under ~/.heap/projects/<id>/state/<copy>.",
    );
    if (user === undefined) {
      const answer = await inquirer.prompt<{ user: string }>([
        {
          type: "input",
          name: "user",
          message: "Private developer name",
          default: "local",
        },
      ]);
      user = answer.user.trim();
    }
  }
  if (user !== undefined) validateDeveloperName(user);
  if (interactive && !options.coreOnly) {
    if (!hosts.length) {
      const answer = await inquirer.prompt<{ hosts: string[] }>([
        {
          type: "checkbox",
          name: "hosts",
          message: "Select optional user-level integrations",
          choices: choices.map(({ key, name }) => ({
            name: key === "codex" ? "Codex" : name,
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
          message: `Install ${hosts.join(", ")} in your user configuration across projects? Host approval is separate.`,
        },
      ]);
      install = answer.install;
    }
  }
  const assets = await resolvePrivateAssets(options, interactive);
  return {
    user,
    assets,
    finishIntegrations: (cwd) => finishHosts(cwd, hosts, install),
  };
}
