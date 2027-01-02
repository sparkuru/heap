# Prior migration evidence

`prior-rendered-receipt.json` contains the 111 Codex, OpenCode and shared-skill
hashes produced by the installed `debug/dist/f9809fae91aa-u9lAL2/bin/heap.js`
when it migrated a synthetic Trellis 0.6.17 project. Each entry was checked
against its rendered file. This installed build differs from the corresponding
Git snapshot for 14 entries.

The two `*-agent-heap-check` fixtures are those rendered files. The Codex
agent's SHA-256 is
`4ab6b0afa689e462e1069ee3f4b94c55f59f3e893a6d687a165ea51d7b173d0c`.
`agents-2027-01-02.md` matches the prior rendered managed template, including
its final LF. The Trellis guidance fixture supplies the older input template.
The workflow-state fixtures are additional prior rendered integrations.

The stale-receipt regression reconstructs the prior build's behavior using
these templates: replacement without the new template's final LF, followed by
a receipt hash and a live-document path rewrite. Its transaction and project
guidance are synthetic and contain no private project data.
