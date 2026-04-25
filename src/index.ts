import type { Plugin } from "@opencode-ai/plugin"
import { normalizeOptions, type CopilotSubagentAgentModeOptions } from "./shared/options.js"
import { createStateController } from "./shared/state.js"
import {
  createAgentRegistry,
  createChatMessageHook,
  createChatHeadersHook,
  createSessionRegistry,
  logPluginEvent,
} from "./shared/server.js"

export type { CopilotSubagentAgentModeOptions }
export { createChatHeadersHook } from "./shared/server.js"

const plugin: Plugin = async (ctx, rawOptions) => {
  const options = normalizeOptions((rawOptions ?? {}) as Record<string, unknown>)
  const state = createStateController(options.stateFile)
  const agents = createAgentRegistry(ctx.client as any, ctx.directory, options)
  const sessions = createSessionRegistry(ctx.client as any, ctx.directory)
  const loggedMessages = new Set<string>()

  return {
    event: async ({ event }) => {
      const candidate = event as {
        type?: string
        properties?: {
          sessionID?: string
          info?: {
            parentID?: string | null
          }
        }
      }

      if (candidate.type === "session.created" || candidate.type === "session.updated") {
        const sessionID = candidate.properties?.sessionID
        if (sessionID) {
          sessions.remember(sessionID, candidate.properties?.info?.parentID)
        }
      }

      if (candidate.type === "session.deleted") {
        const sessionID = candidate.properties?.sessionID
        if (sessionID) {
          sessions.forget(sessionID)
        }
      }
    },
    "chat.message": createChatMessageHook({
      isEnabled: () => state.isEnabled(),
      isTargetAgent: (agent) => agents.isTargetAgent(agent),
      hasParentSession: (sessionID) => sessions.hasParentSession(sessionID),
      onDecision: async (details) => {
        state.recordDecision(details)
      },
    }),
    "chat.headers": createChatHeadersHook({
      requireChildSession: options.requireChildSession,
      isEnabled: () => state.isEnabled(),
      isTargetAgent: (agent) => agents.isTargetAgent(agent),
      hasParentSession: (sessionID) => sessions.hasParentSession(sessionID),
      onDecision: async (details) => {
        state.recordDecision(details)
      },
      onOverride: async (details) => {
        state.recordOverride(details)

        const logKey = `${details.sessionID}:${details.messageID}`
        if (loggedMessages.has(logKey)) return
        loggedMessages.add(logKey)

        await logPluginEvent(
          ctx.client as any,
          "forced X-Initiator=agent for Copilot child subagent request",
          details,
        )
      },
    }),
  }
}

export default plugin
