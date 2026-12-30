import type { PreferenceKey } from "./user-preferences-store.js";
import type { ProjectPreferenceQuery } from "../cli/runtime.js";

const values: Record<PreferenceKey, readonly string[]> = {
  testing_policy: ["normal", "focused"],
  task_mode: ["development", "learning", "discussion", "creative"],
};
const keys: PreferenceKey[] = ["testing_policy", "task_mode"];

type Action = "list" | "get" | "explain" | "set" | "reset";
interface Options {
  action: Action;
  key?: PreferenceKey;
  value?: string;
  task?: string;
  user: boolean;
  compare: boolean;
  json: boolean;
  help: boolean;
}

class PreferenceError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 1,
  ) {
    super(message);
  }
}

const usage = "Invalid preference command. Run `heap config --user --help`.";

function isKey(value: string | undefined): value is PreferenceKey {
  return value === "testing_policy" || value === "task_mode";
}

// Accepted forms: --user [list|get|explain|set|reset], or
// explain <key> --compare-user [--task <name>]. Options may precede or follow
// the action; -- ends option parsing and --task consumes exactly one argument.
function parse(args: string[]): Options {
  const positional: string[] = [];
  let user = false;
  let compare = false;
  let json = false;
  let help = false;
  let task: string | undefined;
  let literal = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (literal) {
      positional.push(arg);
    } else if (arg === "--") {
      literal = true;
    } else if (arg === "--user" && !user) {
      user = true;
    } else if (arg === "--compare-user" && !compare) {
      compare = true;
    } else if (arg === "--json" && !json) {
      json = true;
    } else if ((arg === "--help" || arg === "-h") && !help) {
      help = true;
    } else if (arg === "--task" || arg.startsWith("--task=")) {
      if (task !== undefined)
        throw new PreferenceError("usage_error", usage, 2);
      if (arg === "--task") {
        const next = args[++index];
        if (next === undefined || next.startsWith("-")) {
          throw new PreferenceError("usage_error", usage, 2);
        }
        task = next;
      } else {
        task = arg.slice("--task=".length);
      }
      if (!task) throw new PreferenceError("usage_error", usage, 2);
    } else if (arg.startsWith("-")) {
      throw new PreferenceError("usage_error", usage, 2);
    } else {
      positional.push(arg);
    }
  }

  if (user === compare || (user && task !== undefined)) {
    throw new PreferenceError("usage_error", usage, 2);
  }
  if (help && positional.length === 0) {
    return { action: "list", user, compare, json, help, task };
  }
  const action = positional[0] ?? "list";
  if (!["list", "get", "explain", "set", "reset"].includes(action)) {
    throw new PreferenceError("usage_error", usage, 2);
  }
  if (compare && action !== "explain") {
    throw new PreferenceError("usage_error", usage, 2);
  }
  const expected = action === "list" ? 1 : action === "set" ? 3 : 2;
  if (
    positional.length !== expected &&
    !(action === "list" && !positional.length)
  ) {
    throw new PreferenceError("usage_error", usage, 2);
  }
  const key = positional[1];
  if (action !== "list" && !isKey(key)) {
    throw new PreferenceError(
      "unknown_key",
      "Supported personal keys: testing_policy, task_mode.",
      2,
    );
  }
  const value = positional[2];
  if (action === "set" && (!isKey(key) || !values[key].includes(value))) {
    throw new PreferenceError(
      "invalid_value",
      "The value is not supported for this personal preference.",
      2,
    );
  }
  return {
    action: action as Action,
    key: isKey(key) ? key : undefined,
    value,
    task,
    user,
    compare,
    json,
    help,
  };
}

function jsonRequested(args: string[]): boolean {
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--") return false;
    if (args[index] === "--json") return true;
    if (args[index] === "--task") index++;
  }
  return false;
}

function helpText(): void {
  console.log(`Personal preferences (installed CLI only):
  heap config --user [list] [--json]
  heap config --user get|explain <key> [--json]
  heap config --user set <key> <value> [--json]
  heap config --user reset <key> [--json]
  heap config explain <key> --compare-user [--task <dir>] [--json]

Keys: testing_policy (normal, focused); task_mode (development, learning,
discussion, creative). Preferences are candidates and never apply automatically.
The project-local launcher supports project configuration only.`);
}

function explanation(key: PreferenceKey): Record<string, string> {
  return key === "task_mode"
    ? {
        effectiveTime:
          "Task mode is saved when a task is created; existing tasks keep their snapshot.",
        scope: "A personal candidate is not applied automatically.",
        adjustment:
          "If authorized, use heap task create --mode or task mode --set for a planning task.",
      }
    : {
        effectiveTime:
          "Testing policy is resolved for the project or selected task.",
        scope:
          "A personal candidate is not applied automatically and does not change required checks.",
        adjustment:
          "If authorized, use heap task testing --set to select a task override.",
      };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

interface ProjectItem {
  key: PreferenceKey;
  default: string;
  projectValue: string;
  projectSource: string;
  value: string;
  source: string;
  explanation: { effectiveTime: string; scope: string; adjustment: string };
}

function projectPayload(
  payload: unknown,
  key: PreferenceKey,
  task?: string,
): { projectMode: string; item: ProjectItem } {
  const root = record(payload);
  const items = root?.items;
  const item =
    Array.isArray(items) && items.length === 1 ? record(items[0]) : undefined;
  const detail = record(item?.explanation);
  const projectModes = ["shared", "external-private", "legacy-private"];
  const allowedValues =
    key === "testing_policy" ? [...values[key], "skip"] : values[key];
  const safeText = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length <= 1024 &&
    [...value].every((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (
        code >= 32 &&
        code !== 0x7f &&
        code !== 0x061c &&
        code !== 0x200e &&
        code !== 0x200f &&
        !(code >= 0x202a && code <= 0x202e) &&
        !(code >= 0x2066 && code <= 0x2069)
      );
    });
  if (
    root?.schemaVersion !== 1 ||
    typeof root.projectMode !== "string" ||
    !projectModes.includes(root.projectMode) ||
    (task === undefined ? "task" in root : root.task !== task) ||
    item?.key !== key ||
    typeof item.default !== "string" ||
    item.default !== (key === "testing_policy" ? "normal" : "development") ||
    typeof item.projectValue !== "string" ||
    !allowedValues.includes(item.projectValue) ||
    typeof item.value !== "string" ||
    !allowedValues.includes(item.value) ||
    typeof item.projectSource !== "string" ||
    !["default", "project"].includes(item.projectSource) ||
    typeof item.source !== "string" ||
    ![
      "default",
      "project",
      ...(task === undefined
        ? []
        : [key === "task_mode" ? "task_snapshot" : "task_override"]),
    ].includes(item.source) ||
    (item.source !== "task_snapshot" &&
      item.source !== "task_override" &&
      (item.source !== item.projectSource ||
        item.value !== item.projectValue)) ||
    (task !== undefined &&
      key === "task_mode" &&
      item.source !== "task_snapshot") ||
    !detail ||
    !safeText(detail.effectiveTime) ||
    !safeText(detail.scope) ||
    !safeText(detail.adjustment)
  ) {
    throw new PreferenceError(
      "inspection_failed",
      "Project configuration could not be inspected reliably.",
    );
  }
  return {
    projectMode: root.projectMode,
    item: {
      key,
      default: item.default,
      projectValue: item.projectValue,
      projectSource: item.projectSource,
      value: item.value,
      source: item.source,
      explanation: {
        effectiveTime: detail.effectiveTime,
        scope: detail.scope,
        adjustment: detail.adjustment,
      },
    },
  };
}

const projectErrors: Record<string, string> = {
  no_project: "No Heap project was found from the current directory.",
  project_unavailable: "Heap project identity is unavailable or conflicting.",
  invalid_task: "The selected task could not be inspected reliably.",
  invalid_configuration: "Project configuration is invalid.",
  config_unreadable: "Project configuration cannot be inspected.",
  python_unavailable: "Heap requires Python 3.9+ (python3 on PATH).",
};

function projectError(code?: string): PreferenceError {
  if (code && Object.hasOwn(projectErrors, code)) {
    return new PreferenceError(code, projectErrors[code]);
  }
  return new PreferenceError(
    "inspection_failed",
    "Project configuration could not be inspected reliably.",
  );
}

function printHuman(payload: Record<string, unknown>): void {
  if (Array.isArray(payload.items)) {
    if (typeof payload.projectMode === "string")
      console.log(`Project mode: ${payload.projectMode}`);
    if (typeof payload.task === "string")
      console.log(`Task: ${JSON.stringify(payload.task)}`);
    for (const entry of payload.items) {
      const item = record(entry);
      if (!item) continue;
      console.log(`Key: ${String(item.key)}`);
      if ("projectValue" in item) {
        console.log(
          `Project: ${String(item.projectValue)} (source: ${String(item.projectSource)})`,
        );
        console.log(
          `Effective: ${String(item.value)} (source: ${String(item.source)})`,
        );
        const user = record(item.userPreference);
        console.log(
          `Personal candidate: ${user?.set ? String(user.value) : "unset"}`,
        );
        console.log(`Comparison: ${String(record(item.comparison)?.relation)}`);
        console.log("The personal candidate is not applied automatically.");
      } else {
        console.log(`Personal: ${item.set ? String(item.value) : "unset"}`);
      }
      const detail = record(item.explanation);
      if (detail) {
        console.log(`Effective time: ${String(detail.effectiveTime)}`);
        console.log(`Scope: ${String(detail.scope)}`);
        console.log(`Adjustment: ${String(detail.adjustment)}`);
      }
    }
  } else {
    console.log(`Key: ${String(payload.key)}`);
    console.log(`Before: ${payload.before ?? "unset"}`);
    console.log(`After: ${payload.after ?? "unset"}`);
    console.log(`Changed: ${String(payload.changed)}`);
    console.log("Personal preferences are not applied automatically.");
  }
}

export async function runUserPreferences(
  args: string[],
  query: (key: string, task?: string) => ProjectPreferenceQuery,
): Promise<number> {
  const json = jsonRequested(args);
  try {
    const options = parse(args);
    if (options.help) {
      helpText();
      return 0;
    }
    let project: ReturnType<typeof projectPayload> | undefined;
    if (options.compare && options.key) {
      const result = query(options.key, options.task);
      if (!result.ok) throw projectError(result.code);
      project = projectPayload(result.payload, options.key, options.task);
    }

    let store: typeof import("./user-preferences-store.js");
    try {
      store = await import("./user-preferences-store.js");
    } catch {
      throw new PreferenceError(
        "preference_store_error",
        "Personal preferences could not be accessed safely.",
      );
    }
    let payload: Record<string, unknown>;
    try {
      if (
        (options.action === "set" || options.action === "reset") &&
        options.key
      ) {
        const changed = store.updatePreference(
          options.key,
          options.action === "reset" ? null : (options.value ?? null),
        );
        payload = {
          schemaVersion: 1,
          scope: "user",
          operation: options.action,
          key: options.key,
          ...changed,
        };
      } else {
        const preferences = store.readPreferences();
        const selected = options.key ? [options.key] : keys;
        const items = selected.map((key) => {
          const value = preferences[key] ?? null;
          const personal = { set: value !== null, value };
          if (project) {
            return {
              ...project.item,
              userPreference: personal,
              comparison: {
                relation:
                  value === null
                    ? "unset"
                    : value === project.item.value
                      ? "same"
                      : "different",
                reason:
                  "Personal preferences are candidates and are not applied automatically.",
                adjustment: explanation(key).adjustment,
              },
            };
          }
          return {
            key,
            ...personal,
            ...(options.action === "explain"
              ? { explanation: explanation(key) }
              : {}),
          };
        });
        payload = project
          ? {
              schemaVersion: 1,
              projectMode: project.projectMode,
              ...(options.task !== undefined ? { task: options.task } : {}),
              items,
            }
          : { schemaVersion: 1, scope: "user", items };
      }
    } catch {
      throw new PreferenceError(
        "preference_store_error",
        "Personal preferences could not be accessed safely.",
      );
    }
    if (options.json) console.log(JSON.stringify(payload, null, 2));
    else printHuman(payload);
    return 0;
  } catch (error) {
    const safe =
      error instanceof PreferenceError
        ? error
        : new PreferenceError(
            "inspection_failed",
            "The preference request could not be completed safely.",
          );
    if (json)
      console.log(
        JSON.stringify({
          schemaVersion: 1,
          error: { code: safe.code, message: safe.message },
        }),
      );
    else console.error(`heap config: ${safe.message}`);
    return safe.status;
  }
}
