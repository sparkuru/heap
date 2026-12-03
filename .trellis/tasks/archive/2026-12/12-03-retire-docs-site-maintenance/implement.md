# Implementation and verification plan

1. Remove the documentation CI job and docs-only triggers; keep the package build and test job intact.
2. Remove the docs changelog release guard and documentation-specific checks; preserve general release staging and pre-commit isolation protections.
3. Add an isolated release-orchestrator behavior check for release tracks with no docs directory and without network, tag, or publish side effects; retain tests for other safety gates.
4. Align active release and contribution instructions, mark site-specific guidance as historical or explicit-request-only, and preserve the docs-site snapshot.
5. Run focused release, registry, and hook tests, then build, lint, typecheck, and the full relevant regression suite. Check Git diffs and verify no tracked `docs-site/` content or mode changed.
6. Record results and limitations in this task. Do not push or publish.
