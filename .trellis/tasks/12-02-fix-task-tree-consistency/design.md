# Preserve task tree consistency

## Boundary and design

Before unlinking, validate that the child records the supplied parent and the two-sided relationship is consistent; reject a mismatch before either file is changed. Preserve existing checked-write failure reporting.

Separate the decision to print a list node from traversal of its descendants. Matching children of filtered parents remain visible; unfiltered output retains its hierarchy and text/JSON filtered task sets agree.

## Validation

Run actual task commands against wrong-parent, valid unlink, multi-level mixed assignee/status and orphan cases. Assert both metadata files remain unchanged on rejection and verify live/template parity.
