# Investigation boundary

Start by tracing `downloadWithStrategy`, `copyMissing`, `copyAll`, and Git-registry installation. Determine exactly which operations can traverse an existing destination or source link and when failures can leave partial output. The current package-baseline task rejects an append whose package directory itself is a symlink, but that does not protect nested links or other download entrypoints.

Prefer a common filesystem boundary rather than separate caller-specific guards. Preserve existing skip behavior and avoid adopting paths that were not installed. Use isolated temporary paths for every adversarial probe and record any remaining race or platform limitation explicitly.
