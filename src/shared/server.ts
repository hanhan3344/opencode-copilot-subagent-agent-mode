import type { ProviderContext } from "@opencode-ai/plugin"
import type { Model, Part, UserMessage } from "@opencode-ai/sdk"
import type { NormalizedOptions } from "./options.js"

const SERVICE = "opencode-copilot-subagent-agent-mode"
export const SLIM_INTERNAL_INITIATOR_MARKER = "<!-- SLIM_INTERNAL_INITIATOR -->"

export interface MinimalClient {
  app: {
    agents: (options?: Record<string, unknown>) => Promise<any>
    log: (options: Record<string, unknown>) => Promise<any>
  }
  session: {
    get: (options: Record<string, unknown>) => Promise<any>
  }
}

function unwrapData<T>(response: T | { data: T }): T {
  if (response && typeof response === "object" && "data" in (response as Record<string, unknown>)) {
    return (response as { data: T }).data
  }
  return response as T
}

export interface ChatHeadersInput {
  sessionID: string
  agent: string
  model: Model
  provider: ProviderContext
  message: UserMessage
}

export interface ChatHeadersOutput {
  headers: Record<string, string>
}

export interface ChatMessageInput {
  sessionID: string
  agent?: string
  model?: {
    providerID: string
    modelID: string
  }
  messageID?: string
  variant?: string
}

export interface ChatMessageOutput {
  message: UserMessage
  parts: Part[]
}

export interface ChatHeadersHookDeps {
  requireChildSession: boolean
  isEnabled: () => boolean
  isTargetAgent: (agent: string) => Promise<boolean>
  hasParentSession: (sessionID: string) => Promise<boolean>
  onDecision?: (details: {
    sessionID: string
    messageID: string
    agent: string
    modelID: string
    providerID: string
    reason: string
  }) => Promise<void>
  onOverride?: (details: {
    sessionID: string
    messageID: string
    agent: string
    modelID: string
    providerID: string
  }) => Promise<void>
}

export function isCopilotRequest(model: Model, provider: ProviderContext): boolean {
  const providerID = provider.info?.id ?? model.providerID
  const npmID = model.api?.npm ?? ""
  return (
    providerID === "github-copilot" ||
    providerID === "github-copilot-enterprise" ||
    npmID === "@ai-sdk/github-copilot"
  )
}

export function setHeaderCaseInsensitive(
  headers: Record<string, string>,
  name: string,
  value: string,
): void {
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower && key !== name) {
      delete headers[key]
    }
  }
  headers[name] = value
}

export function createInternalAgentTextPart(text: string): Part {
  return {
    id: `synthetic-${Math.random().toString(36).slice(2)}`,
    sessionID: "",
    messageID: "",
    type: "text",
    text: `${text}\n${SLIM_INTERNAL_INITIATOR_MARKER}`,
    synthetic: true,
  }
}

export function hasInternalMarker(parts: Part[]): boolean {
  return parts.some(
    (part) => part.type === "text" && typeof part.text === "string" && part.text.includes(SLIM_INTERNAL_INITIATOR_MARKER),
  )
}

export function createChatMessageHook(deps: {
  isEnabled: () => boolean
  isTargetAgent: (agent: string) => Promise<boolean>
  hasParentSession: (sessionID: string) => Promise<boolean>
  onDecision?: (details: {
    sessionID: string
    messageID: string
    agent: string
    modelID: string
    providerID: string
    reason: string
  }) => Promise<void>
}) {
  return async (input: ChatMessageInput, output: ChatMessageOutput): Promise<void> => {
    const agent = input.agent ?? output.message.agent
    const model = input.model ?? output.message.model
    const details = {
      sessionID: input.sessionID,
      messageID: output.message.id,
      agent,
      modelID: model.modelID,
      providerID: model.providerID,
    }

    if (!deps.isEnabled()) {
      await deps.onDecision?.({ ...details, reason: "disabled" })
      return
    }
    if (model.providerID !== "github-copilot") {
      await deps.onDecision?.({ ...details, reason: "non-copilot" })
      return
    }
    if (!(await deps.isTargetAgent(agent))) {
      await deps.onDecision?.({ ...details, reason: "non-target-agent" })
      return
    }
    if (!(await deps.hasParentSession(input.sessionID))) {
      await deps.onDecision?.({ ...details, reason: "root-session" })
      return
    }
    if (hasInternalMarker(output.parts)) {
      await deps.onDecision?.({ ...details, reason: "already-marked" })
      return
    }

    output.parts.push(createInternalAgentTextPart("[Internal subagent initiator marker]"))
    await deps.onDecision?.({ ...details, reason: "marked" })
  }
}

export function createChatHeadersHook(deps: ChatHeadersHookDeps) {
  return async (input: ChatHeadersInput, output: ChatHeadersOutput): Promise<void> => {
    const details = {
      sessionID: input.sessionID,
      messageID: input.message.id,
      agent: input.agent,
      modelID: input.model.id,
      providerID: input.model.providerID,
    }

    if (!deps.isEnabled()) {
      await deps.onDecision?.({ ...details, reason: "disabled" })
      return
    }
    if (!isCopilotRequest(input.model, input.provider)) {
      await deps.onDecision?.({ ...details, reason: "non-copilot" })
      return
    }
    if (!(await deps.isTargetAgent(input.agent))) {
      await deps.onDecision?.({ ...details, reason: "non-target-agent" })
      return
    }
    if (deps.requireChildSession && !(await deps.hasParentSession(input.sessionID))) {
      await deps.onDecision?.({ ...details, reason: "root-session" })
      return
    }

    setHeaderCaseInsensitive(output.headers, "X-Initiator", "agent")
    await deps.onDecision?.({ ...details, reason: "override" })
    await deps.onOverride?.(details)
  }
}

export function createAgentRegistry(
  client: MinimalClient,
  directory: string,
  options: NormalizedOptions,
) {
  let cachedNames = new Set<string>()
  let loadedAt = 0
  let inflight: Promise<Set<string>> | undefined

  async function load(force = false): Promise<Set<string>> {
    const freshEnough = Date.now() - loadedAt < 60_000
    if (!force && freshEnough && cachedNames.size > 0) return cachedNames
    if (inflight) return inflight

    inflight = (async () => {
      const response = unwrapData<Array<{ name?: string; mode?: string }>>(await client.app.agents({
        query: { directory },
        throwOnError: true,
        responseStyle: "data",
      }))
      const subagentNames = new Set<string>()

      for (const agent of response) {
        if (agent.mode !== "subagent") continue
        if (!agent.name) continue
        subagentNames.add(agent.name)
      }

      if (options.includeAgents.length > 0) {
        cachedNames = new Set(
          [...subagentNames].filter((name) => options.includeAgents.includes(name)),
        )
      } else {
        cachedNames = subagentNames
      }

      for (const excluded of options.excludeAgents) {
        cachedNames.delete(excluded)
      }

      loadedAt = Date.now()
      inflight = undefined
      return cachedNames
    })().catch((error) => {
      inflight = undefined
      throw error
    })

    return inflight
  }

  return {
    async isTargetAgent(agent: string): Promise<boolean> {
      const names = await load()
      return names.has(agent)
    },
  }
}

export function createSessionRegistry(client: MinimalClient, directory: string) {
  const cache = new Map<string, boolean>()

  return {
    remember(sessionID: string, parentID?: string | null): void {
      cache.set(sessionID, Boolean(parentID))
    },
    forget(sessionID: string): void {
      cache.delete(sessionID)
    },
    async hasParentSession(sessionID: string): Promise<boolean> {
      if (cache.has(sessionID)) return cache.get(sessionID) ?? false

      try {
        const session = unwrapData<{ parentID?: string }>(await client.session.get({
          path: { id: sessionID },
          query: { directory },
          throwOnError: true,
          responseStyle: "data",
        }))

        const hasParent = Boolean(session.parentID)
        cache.set(sessionID, hasParent)
        return hasParent
      } catch {
        cache.set(sessionID, false)
        return false
      }
    },
  }
}

export async function logPluginEvent(
  client: MinimalClient,
  message: string,
  extra?: Record<string, unknown>,
): Promise<void> {
  try {
    await client.app.log({
      body: {
        service: SERVICE,
        level: "info",
        message,
        extra,
      },
      throwOnError: true,
      responseStyle: "data",
    })
  } catch {
    // Ignore logging failures so the plugin never breaks a request.
  }
}
