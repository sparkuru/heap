/* global process */
/**
 * heap Session Start Plugin
 *
 * Injects compact SessionStart context into the copy of the latest user
 * message that OpenCode sends to the model, so TUI / Web / SQLite history
 * stay untouched (issue #553).
 *
 * Dual OpenCode entrypoint (v1 including 1.2.x, and v2):
 *   - v1 calls the selected factory and merges the returned hook map.
 *   - v2 calls `setup(ctx)` and registers through domain hooks.
 * Both read the same injection core below; only the transport differs:
 *   v1 `experimental.chat.messages.transform` ({info, parts}[] transcript)
 *   v2 `ctx.session.hook("context")` ({role, content}[] request messages)
 * The v2 `compaction` hook is deliberately NOT registered: v1 fired the
 * transform on compaction too, but the session context exists to orient
 * agent replies, not compaction summaries.
 */

import { TrellisContext, debugLog, isTrellisSubagent } from "../lib/trellis-context.js"
import {
  MESSAGES_TRANSFORM_HOOK,
  platformInputFromMessages,
  prependEphemeralText,
  prependEphemeralTextV2,
  transcriptHasAssistantMessage,
  transcriptHasAssistantMessageV2,
} from "../lib/context-visibility.js"
import { buildSessionContext } from "../lib/session-utils.js"
import { selectOpenCodeEntrypoint } from "../lib/opencode-entrypoint.js"

const FIRST_REPLY_NOTICE_RE = /<first-reply-notice>[\s\S]*?<\/first-reply-notice>\s*/g

function stripFirstReplyNotice(context) {
  return context.replace(FIRST_REPLY_NOTICE_RE, "")
}

function hooksDisabled() {
  return (
    (process.env.HEAP_HOOKS ?? process.env.TRELLIS_HOOKS) === "0" ||
    (process.env.HEAP_DISABLE_HOOKS ?? process.env.TRELLIS_DISABLE_HOOKS) === "1" ||
    process.env.OPENCODE_NON_INTERACTIVE === "1"
  )
}

const plugin = {
  id: "heap-session-start",

  // OpenCode v1: `server()` returns the v1 hook map.
  async server({ directory }) {
    const ctx = new TrellisContext(directory)
    debugLog("session", "Plugin loaded (v1 server), directory:", directory)

    return {
      [MESSAGES_TRANSFORM_HOOK]: async (_input, output) => {
        try {
          const messages = output?.messages
          const platformInput = platformInputFromMessages(messages)
          const agent = platformInput?.agent || "unknown"
          debugLog("session", "messages.transform called, agent:", agent)

          if (isTrellisSubagent(platformInput)) {
            debugLog("session", "Skipping heap subagent turn:", agent)
            return
          }

          if (hooksDisabled()) {
            debugLog("session", "Skipping - hooks disabled")
            return
          }

          let context = buildSessionContext(ctx, platformInput)
          if (transcriptHasAssistantMessage(messages)) {
            context = stripFirstReplyNotice(context)
          }
          debugLog("session", "Built context, length:", context.length)
          prependEphemeralText(messages, context)
        } catch (error) {
          debugLog("session", "Error in messages.transform:", error.message, error.stack)
        }
      },
    }
  },

  // OpenCode v2: `setup(ctx)` registers the domain-hook equivalent.
  //
  // The compatibility helper exports only `server` to v1. Stand down on any
  // host that calls `setup()` without the required v2 domains.
  async setup(pluginCtx) {
    const directory = pluginCtx?.location?.directory
    if (!directory || !pluginCtx?.session?.hook) {
      debugLog("session", "setup() skipped: host has no location/session domain (incomplete setup context)")
      return
    }
    const ctx = new TrellisContext(directory)
    debugLog("session", "Plugin loaded (v2 setup), directory:", directory)

    await pluginCtx.session.hook("context", (event) => {
      try {
        const agent = event?.agent || "unknown"
        debugLog("session", "session context hook called, agent:", agent)

        if (isTrellisSubagent(event)) {
          debugLog("session", "Skipping heap subagent turn:", agent)
          return
        }

        if (hooksDisabled()) {
          debugLog("session", "Skipping - hooks disabled")
          return
        }

        const platformInput = { sessionID: event?.sessionID, agent: event?.agent }
        let context = buildSessionContext(ctx, platformInput)
        if (transcriptHasAssistantMessageV2(event?.messages)) {
          context = stripFirstReplyNotice(context)
        }
        debugLog("session", "Built context, length:", context.length)
        prependEphemeralTextV2(event?.messages, context, "sessionStart")
      } catch (error) {
        debugLog("session", "Error in session context hook:", error.message, error.stack)
      }
    })
  },
}

export default selectOpenCodeEntrypoint(plugin)
