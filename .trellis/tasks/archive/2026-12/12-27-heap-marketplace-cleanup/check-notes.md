# MA integration checks
- commands/workflow.ts must list all three bundled choices under --list --offline even if a marketplace flag was supplied, without probing it.
- utils/workflow-resolver.ts must not hide explicit-source tdd in list while resolving it. Reserve native only. Remove leftover Trellis naming in marketplace docs and user-visible metadata.
- commands/private-assets.ts checkedPath rejects colons. Never validate the internal bundled: label as an external relative path. Keep validation for untrusted downloads.
- Check the no-registry interactive shared picker still offers explicit custom registry and local options. Update --template help. Exercise private and shared variants on the packaged CLI.
