# Make Pi subagent outcomes and cleanup reliable

## Protocol and result

Separate the assistant's most recent completed response, a low-level `agent_end`, session-level `agent_settled`, process exit, and pipe closure. An assistant error, abort, truncation or missing final answer is not success even when the child exits zero. A later successful assistant response can recover from an earlier retry error. Intermediate `toolUse` text is progress, not a final result. Never return raw JSON stdout; cap model-visible success and diagnostic output at 64 KiB of valid UTF-8.

On current Pi, `agent_settled` is the authoritative signal that no automatic continuation remains. Allow a natural shutdown grace after that event; do not stop on `agent_end` because retry, compaction or queued work can follow. For older Pi versions that do not emit `agent_settled`, accept a zero process exit only after the most recent `agent_end` without `willRetry`, an authoritative successful assistant response, and closed pipes. Never infer a hanging legacy run is complete from `agent_end` alone. A nonzero exit remains failure unless Trellis itself terminates an already-settled successful child after its shutdown grace.

## Supervision

Use an overall bounded runtime, plus separate grace for settlement or leader exit while pipes remain open. On cancellation, timeout, or shutdown grace expiration, terminate the owned POSIX process group, escalate after a bounded wait, and destroy local pipe handles and resolve exactly once even if `close` never arrives. Preserve cancellation and timeout as failures, never as recovered successes. Windows uses the direct child termination APIs and the same bounded local wait; descendant-tree termination cannot be guaranteed without a native Windows implementation and test environment. Processes which deliberately leave the POSIX group are also outside that guarantee.

## Validation

Run real local synthetic children, without providers or network, for normal current and legacy completion, retry after `agent_end`, missing completion, model error/abort with exit zero, oversized output, settled child hanging, leader exit with inherited pipes, timeout and cancellation. Verify the statuses and parent-visible output as well as bounded cleanup. Repeat with a built CLI's initialized project and keep the dogfood extension synchronized. Native Windows and a real Pi/provider session are conditional on availability.
