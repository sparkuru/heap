# Make Pi subagent outcomes and cleanup reliable

## Boundary and design

Separate assistant result, agent settlement, process exit and pipe closure. Zero exit must not override error, abort or an incomplete event stream. Return bounded diagnostics rather than raw JSON event streams, keeping progress separate from final output.

For newer Pi versions, evaluate `agent_settled` as terminal because `agent_end` may precede retries. Define an explicit older-version fallback using process close and bounded execution. Completion, cancellation and timeout must settle once, including held pipes and descendants. Coordinate with [PR #652](https://github.com/mindfold-ai/Trellis/pull/652).

## Validation

Use local synthetic subprocesses without providers or network for success, retry, error/abort with exit 0, missing terminal event, oversized output, held pipes, timeout and cancellation. Assert bounded cleanup, final status and output on supported platforms.
