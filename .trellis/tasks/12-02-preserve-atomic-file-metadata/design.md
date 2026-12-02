# Metadata-aware atomic writes

## Problem

Same-directory rename protects contents against interrupted writes but creates a new inode. POSIX mode alone is not the whole access-control state: default ACLs can add named entries, ownership/group can change, and symlink or hard-link semantics can differ from an existing in-place write. Node's standard filesystem API does not expose a portable complete ACL copy operation. Atomic inode replacement and preserving hard-link identity are inherently different requirements.

## Design work

Inventory actual targets and trust boundaries first. Evaluate platform-native APIs or dependencies, availability, race/failure handling, privilege requirements and behavior under default ACLs. For cases where metadata or identity cannot be retained safely, choose and document an explicit conservative behavior rather than silently widening access or claiming full parity. Separate the existing atomic callers from monorepo configuration, whose compatibility currently relies on the old in-place write.

Tests must inspect actual effective ACLs rather than only `stat.mode`, verify sensitive temporary contents are never exposed, and inject failures before rename. Windows behavior requires independent evidence. Do not adopt shelling out to external ACL utilities without a reviewed availability and security contract.
