import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const entry = path.resolve("src/templates/trellis/scripts/heap.py");
let home: string, cwd: string;
let env: NodeJS.ProcessEnv;

function run(args: string[], input = "") {
  return spawnSync("python3", ["-IS", entry, "--distribution", ...args], {
    cwd,
    env,
    input,
    encoding: "utf8",
  });
}

function heap(...args: string[]) {
  const result = run(args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap hooks-");
  cwd = path.join(home, "project");
  fs.mkdirSync(cwd);
  env = { HOME: home, PATH: "/usr/bin:/bin", CODEX_THREAD_ID: "native" };
  heap("project", "register");
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

for (const [host, variable, file] of [
  ["codex", "CODEX_HOME", "hooks.json"],
  ["claude", "CLAUDE_CONFIG_DIR", "settings.json"],
]) {
  it(`preserves ${host} settings and executes the installed command`, () => {
    const dir = path.join(home, "user config");
    env[variable] = dir;
    fs.mkdirSync(dir, { mode: 0o700 });
    fs.chmodSync(dir, 0o775);
    const config = path.join(dir, file);
    const original =
      '{"mine":true, "hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"echo hello"}]}]}}\r\n';
    const target = path.join(home, "dotfiles", file);
    if (host === "claude") {
      fs.mkdirSync(path.dirname(target));
      fs.symlinkSync(path.relative(dir, target), config);
    }
    fs.writeFileSync(config, original);
    fs.chmodSync(config, 0o664);
    const manage = (action: string) =>
      JSON.parse(heap("integration", action, host));
    manage("install");
    const installed = fs.readFileSync(config, "utf8");
    manage("update");
    manage("install");
    expect(manage("doctor")).toMatchObject({
      installed: true,
      approval: "unknown",
      triggered: "unknown",
      model_received: "unknown",
      followed: "unknown",
    });
    expect(fs.readFileSync(config, "utf8")).toBe(installed);
    expect(fs.statSync(config).mode & 0o777).toBe(0o664);
    fs.writeFileSync(path.join(cwd, "AGENTS.md"), "SECRET");
    const hooks = JSON.parse(installed).hooks;
    for (const [event, source] of [
      ["SessionStart", "startup"],
      ["SessionStart", "compact"],
      ["SessionStart", "resume"],
      ["UserPromptSubmit", ""],
      ["SubagentStart", ""],
    ]) {
      const command = hooks[event][0].hooks[0].command;
      expect(command).toMatch(
        /^\/.* -IS .*heap.py --distribution integration hook /,
      );
      const result = spawnSync("/bin/sh", ["-c", command], {
        cwd: home,
        env,
        encoding: "utf8",
        input: JSON.stringify({
          cwd,
          source,
          session_id: "native",
          hook_event_name: event,
          prompt: "SECRET",
        }),
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).not.toContain("SECRET");
      expect(result.stdout).toContain("heap context --mode startup");
      expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(2048);
      expect(result.stdout).toMatch(/phase hint.*insufficient/i);
      expect(result.stdout).toMatch(
        /complete.*trusted.*same session and copy/i,
      );
      expect(result.stdout).toMatch(
        /after compaction.*task.*phase.*copy.*conflict/i,
      );
      expect(result.stdout).toContain("pause dependent work");
      expect(result.stdout).toContain("Private AGENTS.md");
      expect(result.stdout).toContain("missing or truncated rules");
      expect(result.stdout).toContain(
        "On older versions use `heap context` for diagnostics",
      );
      expect(result.stdout).not.toContain("may mask a stale pointer");
      expect(result.stdout).toContain("applicable trusted instructions");
      if (event === "SubagentStart") {
        expect(result.stdout).toContain("Do not claim its task");
        expect(result.stdout).not.toContain("heap task list");
        expect(result.stdout).not.toContain("heap workflow");
      } else {
        expect(result.stdout).toMatch(
          /heap context --mode startup.*Q&A.*read-only.*without asking.*task.*recheck.*planning.*resume.*writes.*heap workflow.*heap context.*heap task list/,
        );
        expect(result.stdout).toMatch(/candidates.*ask.*end the turn/i);
        expect(result.stdout).toMatch(
          /explicit selection.*heap continue --task.*heap task start/,
        );
        expect(result.stdout).toMatch(/new task.*no prior handoff/i);
        expect(result.stdout).toContain("heap context --mode phase");
        expect(result.stdout).toMatch(
          /\.heap.*private storage.*other sessions/,
        );
      }
      expect(JSON.parse(result.stdout).hookSpecificOutput).toMatchObject({
        hookEventName: event,
        additionalContext: expect.stringContaining("phase=no_task"),
      });
    }
    fs.writeFileSync(
      config,
      installed.replace("integration hook", "integration edited"),
    );
    expect(run(["integration", "uninstall", host]).status).toBe(1);
    expect(fs.readFileSync(config, "utf8")).toContain("integration edited");
    fs.writeFileSync(config, installed);
    manage("uninstall");
    manage("uninstall");
    expect(fs.readFileSync(config, "utf8")).toBe(original);
    expect(fs.readdirSync(dir)).toEqual([file]);
    if (host === "claude") {
      expect(fs.readlinkSync(config)).toBe(path.relative(dir, target));
      expect(fs.readFileSync(target, "utf8")).toBe(original);
    }
  }, 15000);
}

it("preserves JSONC and rejects unsafe links and unsafe template destinations", () => {
  const template = path.join(home, "template.json");
  const config = path.join(home, ".demo", "hooks.json");
  fs.writeFileSync(template, "", { mode: 0o600 });
  const spec = {
    host: "demo",
    config: ".demo/hooks.json",
    events: ["SessionStart", "UserPromptSubmit"],
    merge: "hooks",
  };
  for (const change of [
    { config: "../hooks.json" },
    { command: "touch BAD" },
    { host: "codex" },
  ]) {
    fs.writeFileSync(template, JSON.stringify({ ...spec, ...change }));
    expect(run(["integration", "register", template]).status).toBe(1);
  }
  fs.writeFileSync(template, JSON.stringify(spec));
  heap("integration", "register", template);
  heap("integration", "register", template);
  fs.mkdirSync(path.dirname(config), { mode: 0o700 });
  for (const dest of ["missing", "hooks.json", ".", "../.heap/registry.json"]) {
    fs.symlinkSync(dest, config);
    expect(run(["integration", "install", "demo"]).status).toBe(1);
    expect(fs.readlinkSync(config)).toBe(dest);
    fs.unlinkSync(config);
  }
  const original = '{ // keep\n "key": 1, /* mine */ }';
  fs.writeFileSync(config, original, { mode: 0o600 });
  heap("integration", "install", "demo");
  expect(fs.readFileSync(config, "utf8")).toContain("SessionStart");
  for (const hook_event_name of spec.events) {
    const result = run(
      ["integration", "hook", "demo"],
      JSON.stringify({ cwd, session_id: "native", hook_event_name }),
    );
    expect(result.stdout).toContain(
      hook_event_name === "SessionStart"
        ? "ask before"
        : "Recheck heap context",
    );
    expect(result.stdout).not.toContain("heap task list");
  }
  heap("integration", "uninstall", "demo");
  expect(fs.readFileSync(config, "utf8")).toBe(original);
});

it("rejects foreign directories and disabled hooks without state or code execution", () => {
  heap("integration", "install", "codex");
  const event = (dir: string) => {
    const result = run(
      ["integration", "hook", "codex"],
      JSON.stringify({
        cwd: dir,
        session_id: "native",
        hook_event_name: "SessionStart",
      }),
    );
    expect([result.status, result.stdout, result.stderr]).toEqual([0, "", ""]);
  };
  const other = path.join(home, "other");
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, "json.py"), "open('BAD','w')");
  event(other);
  fs.mkdirSync(path.join(other, ".heap"));
  event(other);
  expect(fs.readdirSync(other)).toEqual([".heap", "json.py"]);
  env.HEAP_INTEGRATION_DISABLE = "1";
  event(cwd);
  expect(fs.readdirSync(cwd)).toEqual([]);
});

it("reports only a fixed startup fallback for unverifiable Private bindings", () => {
  heap("init-private", "tester");
  heap("integration", "install", "codex");
  const { state_root } = JSON.parse(heap("probe"));
  const pointer = path.join(state_root, "sessions", "codex_native.json");
  fs.mkdirSync(path.dirname(pointer), { recursive: true, mode: 0o700 });
  const event = (hook_event_name: string) =>
    run(
      ["integration", "hook", "codex"],
      JSON.stringify({
        cwd,
        session_id: "native",
        hook_event_name,
        prompt: "SECRET",
      }),
    );
  let diagnostic: string | undefined;
  for (const content of ["{SECRET", '{"current_task":".heap/tasks/SECRET"}']) {
    fs.writeFileSync(pointer, content, { mode: 0o600 });
    for (const name of ["SessionStart", "UserPromptSubmit", "SubagentStart"]) {
      const result = event(name);
      expect([result.status, result.stderr]).toEqual([0, ""]);
      expect(result.stdout).toContain("heap context --mode startup");
      const output = JSON.parse(result.stdout).hookSpecificOutput;
      diagnostic ??= output.additionalContext;
      expect(output).toEqual({
        hookEventName: name,
        additionalContext: diagnostic,
      });
      expect(diagnostic).toMatch(
        /unknown.*pause dependent work.*delegated scope/i,
      );
      expect(result.stdout).not.toMatch(
        /SECRET|native|no_task|heap task|heap continue|select|candidate/,
      );
      expect(result.stdout).not.toContain(home);
      expect(Buffer.byteLength(result.stdout)).toBeLessThan(512);
    }
    expect(fs.readFileSync(pointer, "utf8")).toBe(content);
  }
  expect(event("Unsupported").stdout).toBe("");
  env.HEAP_INTEGRATION_DISABLE = "1";
  expect(event("SessionStart").stdout).toBe("");
}, 15000);

it("isolates the current session and excludes private task text", () => {
  heap("init-private", "tester");
  heap("integration", "install", "codex");
  const task = heap("task", "create", "SECRET", "--description", "PRIVATE");
  heap("task", "start", task, "--allow-empty-context");
  const event = (session_id: string) =>
    run(
      ["integration", "hook", "codex"],
      JSON.stringify({
        cwd,
        session_id,
        hook_event_name: "UserPromptSubmit",
      }),
    ).stdout;
  const bound = event("native");
  expect(bound).toContain("bound=true");
  expect(bound).toMatch(
    /heap context --mode startup.*Q&A.*read-only.*heap workflow/,
  );
  expect(bound).toMatch(/recheck.*binding.*phase.*authorization/i);
  expect(bound).not.toMatch(/SECRET|PRIVATE|heap task list/);
  expect(event("other")).toContain("bound=false");
}, 15000);

it("inspects hosts in a group-writable HOME without creating private state", () => {
  const fresh = path.join(home, "fresh");
  fs.mkdirSync(fresh);
  fs.chmodSync(fresh, 0o775);
  env.HOME = fresh;
  for (const host of ["codex", "claude", "opencode"]) {
    expect(JSON.parse(heap("integration", "doctor", host))).toMatchObject({
      host,
      installed: false,
    });
  }
  expect(fs.readdirSync(fresh)).toEqual([]);
  const store = path.join(fresh, ".heap");
  fs.mkdirSync(store);
  fs.chmodSync(store, 0o775);
  expect(run(["integration", "doctor", "codex"]).status).toBe(1);
});

it("rejects group-writable private ownership receipts", () => {
  fs.chmodSync(home, 0o775);
  heap("integration", "install", "codex");
  const receipt = path.join(home, ".heap/integrations/codex.owner.json");
  const config = path.join(home, ".codex/hooks.json");
  const installed = fs.readFileSync(config);
  fs.chmodSync(receipt, 0o664);
  for (const action of ["doctor", "update", "uninstall"]) {
    expect(run(["integration", action, "codex"]).status).toBe(1);
    expect(fs.readFileSync(config)).toEqual(installed);
  }
});

it("restores the original config when the ownership receipt cannot be written", () => {
  const receipts = path.join(home, ".heap", "integrations");
  fs.mkdirSync(receipts, { mode: 0o500 });
  const config = path.join(home, ".codex", "hooks.json");
  fs.mkdirSync(path.dirname(config), { mode: 0o700 });
  fs.symlinkSync("../dotfile", config);
  fs.writeFileSync(path.join(home, "dotfile"), '{ "before": true }');
  fs.chmodSync(config, 0o664);
  expect(run(["integration", "install", "codex"]).status).toBe(1);
  expect(fs.readFileSync(config, "utf8")).toBe('{ "before": true }');
  expect(fs.statSync(config).mode & 0o777).toBe(0o664);
  expect(fs.readlinkSync(config)).toBe("../dotfile");
  expect(fs.readdirSync(receipts)).toEqual([]);
});

it("manages user hooks from another directory and after the last detach", () => {
  const registered = cwd;
  heap("integration", "install", "codex");
  cwd = path.join(home, "other");
  fs.mkdirSync(cwd);
  heap("integration", "uninstall", "codex");
  heap("integration", "install", "codex");
  const other = cwd;
  cwd = registered;
  heap("project", "detach");
  cwd = other;
  heap("integration", "uninstall", "codex");
  expect(fs.existsSync(path.join(home, ".codex", "hooks.json"))).toBe(false);
  heap("integration", "install", "claude");
  heap("integration", "update", "claude");
  heap("integration", "uninstall", "claude");
  expect(fs.readdirSync(other)).toEqual([]);
  expect(fs.readdirSync(registered)).toEqual([]);
});

it("rejects other registered roots, Git trees, escapes and conflicting identities", () => {
  const registered = cwd;
  fs.chmodSync(registered, 0o700);
  cwd = path.join(home, "plain");
  fs.mkdirSync(cwd, { mode: 0o700 });
  const git = path.join(home, "repo");
  fs.mkdirSync(git, { mode: 0o700 });
  fs.mkdirSync(path.join(git, ".git"));
  for (const root of [
    registered,
    git,
    cwd,
    home + "/../" + path.basename(home),
  ]) {
    env.CODEX_HOME = root + "/.codex";
    expect(run(["integration", "install", "codex"]).status).toBe(1);
    expect(fs.existsSync(env.CODEX_HOME)).toBe(false);
  }
  delete env.CODEX_HOME;
  cwd = registered;
  fs.mkdirSync(path.join(cwd, ".heap"));
  expect(run(["integration", "install", "codex"]).status).toBe(1);
  expect(fs.existsSync(path.join(home, ".codex"))).toBe(false);
});

function opencode(action: string) {
  return JSON.parse(heap("integration", action, "opencode"));
}

it("owns only its OpenCode plugin and refuses foreign edits", () => {
  env.XDG_CONFIG_HOME = path.join(home, "config dir");
  const root = path.join(env.XDG_CONFIG_HOME, "opencode");
  const plugins = path.join(root, "plugins");
  fs.mkdirSync(plugins, { recursive: true, mode: 0o700 });
  const other = path.join(plugins, "other.js");
  const config = path.join(root, "opencode.jsonc");
  fs.writeFileSync(config, "// keep\n{}");
  fs.writeFileSync(other, "mine");
  const file = opencode("doctor").config;
  expect(path.dirname(file)).toBe(plugins);
  fs.writeFileSync(file, "foreign");
  expect(run(["integration", "install", "opencode"]).status).toBe(1);
  expect(fs.readFileSync(file, "utf8")).toBe("foreign");
  fs.unlinkSync(file);
  opencode("install");
  const source = fs.readFileSync(file, "utf8");
  opencode("install");
  opencode("update");
  expect(opencode("doctor")).toMatchObject({ installed: true, current: true });
  expect(fs.readFileSync(file, "utf8")).toBe(source);
  fs.appendFileSync(file, "// edited");
  for (const action of ["update", "doctor", "uninstall"]) {
    expect(run(["integration", action, "opencode"]).status).toBe(1);
  }
  expect(fs.readFileSync(file, "utf8")).toBe(source + "// edited");
  fs.writeFileSync(file, source);
  opencode("uninstall");
  opencode("uninstall");
  expect(fs.readdirSync(plugins)).toEqual(["other.js"]);
  expect(fs.readFileSync(other, "utf8")).toBe("mine");
  expect(fs.readFileSync(config, "utf8")).toBe("// keep\n{}");
});

it("rolls back the OpenCode plugin on receipt failure", () => {
  const file = opencode("doctor").config;
  fs.mkdirSync(path.join(home, ".heap", "integrations"), { mode: 0o500 });
  expect(run(["integration", "install", "opencode"]).status).toBe(1);
  expect(fs.existsSync(file)).toBe(false);
});

it("uses OpenCode v2 request slots and native shell session pointers", () => {
  heap("init-private", "tester");
  const task = heap("task", "create", "SECRET", "--description", "PRIVATE");
  const file = opencode("install").config;
  const src = fs.readFileSync(file, "utf8");
  expect(src).toContain(entry);
  const plugin =
    "data:text/javascript;base64," + Buffer.from(src).toString("base64");
  const script = `
    const hooks = {};
    const domain = {hook(name, fn) {hooks[name] = fn}};
    await (await import(${JSON.stringify(plugin)})).default.setup({
      location: {directory: process.argv[1]}, session: domain, tool: domain
    });
    const [, , sessionID, agent] = process.argv;
    const original = {role: "user", content: "hello"};
    const messages = [original];
    await hooks.context({messages, sessionID, agent});
    await hooks.context({messages, sessionID, agent});
    const input = {command: "heap task current"};
    await hooks["execute.before"]({tool: "shell", input, sessionID, agent});
    (await import("node:fs")).writeFileSync(1, JSON.stringify({original, messages, input}));
  `;
  const turn = (session: string, dir = cwd, agent = "build") => {
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", script, dir, session, agent],
      {
        cwd: home,
        env,
        encoding: "utf8",
      },
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).not.toMatch(/SECRET|PRIVATE/);
    const { original, messages, input } = JSON.parse(result.stdout);
    expect(original.content).toBe("hello");
    const parts = messages[0].content;
    if (Array.isArray(parts)) expect(parts).toHaveLength(2);
    return {
      text: typeof parts === "string" ? parts : parts[0].text,
      command: input.command,
    };
  };
  const shell = (command: string, status = 0) => {
    const result = spawnSync(
      "/bin/sh",
      [
        "-c",
        command.replace("heap task", 'python3 -IS "$1" --distribution task'),
        "sh",
        entry,
        task,
      ],
      {
        cwd,
        env,
        encoding: "utf8",
      },
    );
    expect(result.status, result.stderr).toBe(status);
    return result.stdout;
  };
  env.TRELLIS_CONTEXT_ID = "outer";
  const first = turn("ses_A");
  expect(first.command).toBe(
    "export HEAP_CONTEXT_ID='opencode_ses_A'; heap task current",
  );
  expect(first.text).toMatch(
    /bound=false.*heap context --mode startup.*Q&A.*read-only.*heap workflow.*heap context.*candidate.*handoff/,
  );
  expect(first.text).toContain("applicable trusted instructions");
  expect(first.text).toContain("never claim the parent task");
  expect(first.text).toContain(
    "Selection alone grants no implementation approval",
  );
  expect(Buffer.byteLength(first.text)).toBeLessThanOrEqual(2048);
  shell(first.command.replace("current", 'start "$2" --allow-empty-context'));
  expect(turn("ses_A").text).toContain("bound=true");
  expect(shell(first.command).trim()).toBe(task);
  const second = turn("ses_B");
  expect(second.text).toContain("bound=false");
  expect(shell(second.command, 1)).toBe("");
  const silent = { text: "hello", command: "heap task current" };
  for (const agent of [
    "heap-implement",
    "project/heap-check",
    " org:heap-research ",
    "trellis-implement",
    "project/trellis-check",
    " org:trellis-research ",
  ]) {
    const child = turn("ses_child", cwd, agent);
    expect(child.text).toBe("hello");
    expect(child.command).toContain("opencode_ses_child");
  }
  expect(turn("ses_A", cwd, "trellis-check-extra").text).toContain(
    "bound=true",
  );
  for (const [key, value] of [
    ["HEAP_INTEGRATION_DISABLE", "1"],
    ["HEAP_DISABLE_HOOKS", "1"],
    ["HEAP_HOOKS", "0"],
    ["TRELLIS_DISABLE_HOOKS", "1"],
    ["TRELLIS_HOOKS", "0"],
    ["OPENCODE_NON_INTERACTIVE", "1"],
  ]) {
    env[key] = value;
    expect(opencode("doctor")).toMatchObject({
      disabled: true,
      disabled_by: [key],
    });
    expect(turn("ses_A")).toEqual(silent);
    Reflect.deleteProperty(env, key);
  }
  expect(opencode("doctor")).toMatchObject({
    disabled: false,
    disabled_by: [],
  });
  for (const id of ["other", "ses_", "ses_A';", "ses_" + "a".repeat(148)]) {
    expect(turn(id)).toEqual(silent);
  }
  for (const invalid of ["", "relative"]) {
    env.HOME = invalid;
    expect(turn("ses_A")).toEqual(silent);
    expect(run(["integration", "doctor", "opencode"]).status).toBe(1);
  }
  delete env.HOME;
  expect(turn("ses_A")).toEqual(silent);
  env.HOME = home;
  const other = path.join(home, "other");
  fs.mkdirSync(other);
  expect(turn("ses_A", other)).toEqual(silent);
  fs.mkdirSync(path.join(other, ".heap"));
  expect(turn("ses_A", other)).toEqual(silent);
  fs.mkdirSync(path.join(cwd, ".heap"));
  expect(turn("ses_A")).toEqual(silent);
}, 30000);
