# Preserve task tree consistency

## Boundary and design

Before unlinking, verify that the child's recorded `parent` matches the supplied parent directory name. Reject a different or absent parent, including a repeated unlink, before either file is written. If the child points to the supplied parent but the parent's `children` list is absent, malformed, or missing that child, retain the existing repair behavior: normalize the list and clear the child's parent. Remove every duplicate occurrence of the child from a valid parent list so the result is consistent. If a malformed task points at itself, update its parent and children in a single write. Preserve existing checked-write failure reporting and its explicit partial-write diagnostic for distinct files.

Separate the decision to print a list node from traversal of its descendants. A matching child of a filtered-out parent appears beneath its nearest visible ancestor, or at the top level if none is visible. Unfiltered output keeps its normal hierarchy. Traverse iteratively, track visited tasks, and visit any remaining task after the roots so deep trees cannot exceed Python's recursion limit, and duplicate links, one-sided references, and cycles neither duplicate nor hide otherwise valid task records. Text and JSON filter the same task set using stored status and assignee.

## Validation

Run actual task commands against wrong-parent, valid and repeated unlink, duplicate or legacy children, multi-level mixed assignee/status, orphans, one-sided links, and cycles. Assert both metadata files remain unchanged on rejection, compare text and JSON task sets, and verify live/template parity.
