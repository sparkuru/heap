# Support empty spec initialization

## Boundary and design

Provide an explicit empty-spec option in interactive and unattended init while retaining existing defaults and remote-template behavior. Reject contradictory explicit options rather than silently choosing. [PR #659](https://github.com/mindfold-ai/Trellis/pull/659) proposes `--empty-spec`; review it against heap before adopting that interface.

Skip generic specs while preserving required workflow/runtime scaffolding and existing user specs. Define behavior for single packages, monorepos, registries, bootstrap and later update. Complete the init baseline safety fix first.

## Validation

Cover explicit/interactive selection, defaults, conflicting options, unavailable registry, multi-package projects, existing specs and later update. Test the built CLI in a temporary project as well as command integration tests.
