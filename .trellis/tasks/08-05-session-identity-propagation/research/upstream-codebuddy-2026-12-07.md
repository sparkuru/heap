# CodeBuddy identity: upstream follow-up

Investigated on 2026-12-07 against heap `7cd9045d`. This is a follow-up to the original session-identity research, not a completed fix.

## Upstream evidence

- [Issue #682](https://github.com/mindfold-ai/Trellis/issues/682) reports a CodeBuddy hook and `task.py start` resolving different session keys. It is closed; closure is not evidence that heap is fixed.
- [PR #683](https://github.com/mindfold-ai/Trellis/pull/683) proposed changing shell-ticket precedence. It was closed without merge; its final review warns that a Cursor conversation identity can lose to a neighboring ticket. Do not apply its ordering without resolving that isolation boundary.
- [PR #684](https://github.com/mindfold-ai/Trellis/pull/684) is open. Its author reports observing `CODEBUDDY_SESSION_ID` in CodeBuddy CN 5.0.0 on 2026-12-02 and 2026-12-03 and proposes restoring it after the Codex entry. This contradicts the older research claim that the variable is absent; the new host observation has not been independently verified here. The PR explicitly leaves a nested Cursor-in-CodeBuddy case unresolved.

## Local isolated replay

The packaged Python resolver was imported without modifying the repository. A disposable `/tmp` project contained one fresh, matching shell ticket and a synthetic CodeBuddy hook payload. With both `CLAUDE_SESSION_ID=probe` and `CODEBUDDY_SESSION_ID=probe`, the hook-side key and the matching ticket were `codebuddy_probe`, while the untargeted `task.py` resolver selected `claude_probe`. With only `CODEBUDDY_SESSION_ID` and no ticket, the current resolver returned no key. This reproduces the resolver precedence and missing-table behavior, not a real CodeBuddy host session or a full CLI end-to-end run.

In a separate in-memory simulation of the table insertion described by PR #684, `CODEBUDDY_SESSION_ID=outer` plus `CURSOR_CONVERSATION_ID=inner` resolved the writer to `codebuddy_outer` while a Cursor payload resolved to `cursor_inner`. This confirms that the proposed table order alone leaves that nested-identity mismatch in the current resolver. It does not validate all of the PR's changes or prove that the simulated environment occurs on a real host.

## Next action

Review the proposed fixes and identity precedence against current host evidence, including exact session, conversation and ticket ownership across nested sessions. Validate any chosen change with real hooks and `task.py` in an isolated initialized project, retain strict cross-session isolation, and distinguish simulated payload tests from real CodeBuddy and Cursor host verification. Kiro support was explicitly excluded by the user and is not required for this follow-up.
