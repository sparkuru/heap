# Lifecycle hook trust assessment

## Scope and evidence

This assessment covers repository-configured task lifecycle hooks in the current heap tree. The upstream report is [mindfold-ai/Trellis#525](https://github.com/mindfold-ai/Trellis/issues/525), inspected on 2026-12-02. Its description is a threat report, not evidence that this repository has been compromised. The isolated experiment and its exact limitations are recorded in [hook-canary.md](hook-canary.md).

The bundled configuration advertises four `hooks.after_*` lists in `packages/cli/src/templates/trellis/config.yaml`. `common/config.py:get_hooks` reads only the mapping in the current project's `.trellis/config.yaml`; `task.json` is not consulted for hook declarations. Invalid mapping/list shapes warn and are ignored, but valid command strings have no provenance or trust check. The configuration parser's fail-open behavior is an availability decision, not an authorization check.

| Event | Actual invocation | Hook input |
| --- | --- | --- |
| `after_create` | `common/task_store.py:710`, following successful task creation | New task's `task.json` |
| `after_start` | `task.py:254,268`, following start, including degraded session-identity mode | Started task's `task.json` |
| `after_finish` | `task.py:275-292`, when a current task was cleared and its `task.json` exists | Cleared task's `task.json`; finish does not mark it completed |
| `after_archive` | `common/task_store.py:1432-1462`, following a successful archive unless the auto-commit path reports a blocking failure | Archived task's `task.json` |

`common/task_utils.py:410-435` passes each command to `subprocess.Popen` with `shell=True`, repository root as cwd, and a copy of `os.environ` plus `TASK_JSON_PATH`. The launched command's effects depend on the invoking account, its environment, filesystem and network restrictions, and any sandbox. There is no separate approval or hook allowlist in this path, and successful hook output is captured without a success notification. Failure warnings and the timeout improve diagnosis and liveness; they do not confine a command or undo its effects. No lifecycle hook call was found in the `list` or `current` paths.

`TRELLIS_HOOKS=0` and `TRELLIS_DISABLE_HOOKS=1` control supported platform integration hooks, not the task lifecycle runner; the former was also checked in the isolated experiment. They must not be presented as a lifecycle-hook security switch.

The existing specification (`.trellis/spec/cli/backend/script-conventions.md`, Trust boundary) already treats this as an intentional compatibility contract, not as a missing type check. The default generated config has only commented-out hook examples. An explicitly installed integration can depend on the shell, inherited environment, PATH, accessible files and network; the bundled `linear_sync.py`, for example, invokes an external `linearis` CLI and reads separate local integration data.

## Actors and boundary

The intended authority is a project operator who reviews executable project configuration and commands before a task lifecycle operation. A repository contributor, a compromised dependency or an agent influenced by untrusted content could instead modify the same configuration if it has write access. An agent may also be able to modify a script referenced by an unchanged hook, the project-local Python runtime itself, or other project executables, depending on the host's write policy. Merely placing a file under `.trellis/`, marking it Git-tracked, or having the same operating-system user own it does not distinguish these actors.

The reported attack requires both a way to affect a hook or its dependencies and a later lifecycle invocation in an environment with useful authority. If those conditions hold, a command can use whatever the invoking account and its sandbox allow. An agent prompt-injection chain, access to real credentials, network exfiltration, and compromise of this repository were not demonstrated. The experiment uses a synthetic variable and a local canary only.

The upstream issue also says `.trellis/` is auto-committed by default. In the present heap tree, `add_session.py:_auto_commit_workspace` and `common/safe_commit.py:safe_trellis_paths_to_add` stage scoped journal/current-task paths, and archive uses scoped archive paths with an explicit commit pathspec. They do not normally auto-stage `.trellis/config.yaml`. A separate commit, explicit staging/commit operation, or another workflow could persist a change; do not claim the current built-in auto-commit itself necessarily does so.

## Options and trade-offs

| Option | Benefit | Security and compatibility limit |
| --- | --- | --- |
| Keep the documented trust model, repair misleading configuration instructions, and review the config and invoked code | Preserves current users and automation; makes the executable boundary visible | Does not prevent a modified hook from running. Documentation and review are not a sandbox. |
| Warn or display a change in hook declarations | Can make a change visible in interactive and logged runs | An unattended agent may ignore the warning; disclosure may expose command text. A warning alone does not authorize or block execution. |
| Require a repository-controlled `hooks.enabled` flag | Allows project authors to disable their hooks | If an untrusted writer can change both commands and the flag, the flag is not an independent trust boundary. Changing the default may also break existing hooks. |
| Scrub selected environment variables | Reduces accidental inheritance of the removed values | Arbitrary shell code may still read accessible files, use inherited capabilities, or communicate over an available network. Removing PATH/HOME/auth variables can break legitimate integrations. It is defense in depth, not confinement. |
| Enforce a human-managed local trust decision for hook execution | Can block unapproved hook configurations when the decision and enforcement are outside the untrusted writer's control | Must define first-run and changed-config behavior, noninteractive CI, worktrees, revocation and migration. A trust file writable by the same agent is not independent. A digest of command strings alone does not cover invoked scripts, shell expansion, PATH or interpreter behavior. |
| Use an externally enforced restricted runtime or sandbox | Can limit filesystem, network and credential access even if hook text is malicious | Requires host/platform support and an explicit capability policy; an inherited environment filter or process timeout alone is not equivalent. Existing integrations may need access that is deliberately withheld. |

There is a further enforcement boundary: the shipped `task.py` and its imported modules are copied into the project. If the same untrusted actor can modify those files, a policy implemented only inside them can be removed or bypassed. Protecting against arbitrary project-file writes therefore needs enforcement outside the actor's writable and executable authority, or a host sandbox that remains in force for all descendants. Even a trusted external launcher must account for the project-local Python code it chooses to execute.

## Recommendation and decisions for any follow-up

This task corrects the documentation and records the observed risk while retaining the current runtime contract. The recommended security direction is a separately enforced trust boundary, not a self-authorizing project flag or an environment scrub presented as a complete fix. The exact design is not established by this assessment and requires a separate reviewed implementation plan.

Before such a plan changes behavior, decide: (1) whether hooks remain enabled for existing projects or require a new approval; (2) what happens to first use, changed declarations and referenced scripts, revoked trust, and noninteractive execution; (3) where policy and approval are stored and which actors can modify them; (4) what filesystem, environment and network authority hooks require; and (5) how existing integrations migrate and roll back. A staged migration preserving the current default does not protect unattended users until a separate external guard is actually enabled.

Acceptance for a future enforced design must show, using an actor unable to modify the guard or trusted decision, that an unapproved hook is blocked before shell execution on every lifecycle event, changed or revoked authority is handled according to the chosen contract, and both interactive and CI behavior are explicit. Tests must cover indirect referenced-code changes and attempted modification/bypass of the trusted decision; if those cannot be enforced, the feature must state the narrower guarantee. Existing authorized integrations and cross-platform behavior require their own regression and migration evidence.
