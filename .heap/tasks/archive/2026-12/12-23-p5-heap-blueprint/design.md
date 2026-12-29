# Portable local blueprint

An agent and the user select completed, verified task outcomes. A successful archive by itself does not establish delivery. Derive reusable workflow steps, milestone goals, dependencies, acceptance criteria, architectural boundaries, tradeoffs and substitution points. Keep a concise rationale so a different business can change the original design. Preserve missing evidence as unknown and exclude unverified, rejected or cancelled work. Allow explicit reviewed evidence for legacy tasks.

Use a versioned local data format with an explicit allowlist, human review and validation. Restrict export to selected and sanitized material. Never copy task directories, journal text, raw diffs, environment settings, machine paths, credentials, executable hooks, prior authorizations or runtime state. Protect private sources and refuse unsafe paths and conflicting outputs. Do not interpret imported content as a command. No remote publication, fetching, automatic upgrades or trusted executable configuration.

Import into an independent editable plan under the destination project. Start all milestones incomplete. Allow changes to stages, dependencies, checks, architecture and scope without changing the bundle or the source. Validate duplicates, missing references, cycles and incompatible versions. Provide actionable next steps and local progress based solely on destination evidence. Do not switch the current task or automatically start work.

## CLI integration

heap blueprint draft --task <已归档任务目录名> (可重复) --out <本地草稿文件>、heap blueprint export <草稿文件> --out <包文件> --reviewed、heap blueprint import <包文件> --name <本地计划名>、heap blueprint status <本地计划名>、heap blueprint done <本地计划名> <里程碑ID> --evidence <text>。目标 .heap/blueprints/ 采用可独立修改的计划及进度。源草稿与对外包严格分离，仅显式审阅允许的结构化可复用内容进入包，不自动复制私有内容。
