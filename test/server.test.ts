import { afterEach, describe, expect, it } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { normalizeOptions } from "../src/shared/options.js"
import {
  SLIM_INTERNAL_INITIATOR_MARKER,
  createChatHeadersHook,
  createChatMessageHook,
} from "../src/shared/server.js"
import { createStateController } from "../src/shared/state.js"

function createInput(overrides: Partial<any> = {}) {
  return {
    sessionID: "child-session",
    agent: "explorer",
    model: {
      id: "github-copilot/gpt-5.4-mini",
      providerID: "github-copilot",
      api: {
        id: "gpt-5.4-mini",
        url: "https://api.githubcopilot.com/chat/completions",
        npm: "@ai-sdk/github-copilot",
      },
    },
    provider: {
      source: "config",
      info: {
        id: "github-copilot",
        name: "GitHub Copilot",
        env: [],
        options: {},
        models: {},
      },
      options: {},
    },
    message: {
      id: "message-1",
      sessionID: "child-session",
      role: "user",
      time: { created: Date.now() },
      agent: "explorer",
      model: {
        providerID: "github-copilot",
        modelID: "gpt-5.4-mini",
      },
    },
    ...overrides,
  }
}

describe("createChatHeadersHook", () => {
  let tempDir = ""

  afterEach(() => {
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = ""
    }
  })

  function createEnabledState(enabled: boolean) {
    tempDir = mkdtempSync(join(tmpdir(), "csam-"))
    const options = normalizeOptions({ stateFile: join(tempDir, "state.json") })
    const state = createStateController(options.stateFile)
    state.set(enabled)
    return state
  }

  it("forces X-Initiator=agent for enabled Copilot child subagent requests", async () => {
    const state = createEnabledState(true)
    const overrides: Array<Record<string, unknown>> = []
    const hook = createChatHeadersHook({
      requireChildSession: true,
      isEnabled: () => state.isEnabled(),
      isTargetAgent: async (agent) => agent === "explorer",
      hasParentSession: async () => true,
      onOverride: async (details) => {
        overrides.push(details)
      },
    })

    const output = { headers: { "x-initiator": "user" } }
    await hook(createInput(), output)

    expect(output.headers["X-Initiator"]).toBe("agent")
    expect(output.headers["x-initiator"]).toBeUndefined()
    expect(overrides).toHaveLength(1)
  })

  it("does nothing when the feature is disabled", async () => {
    const state = createEnabledState(false)
    const hook = createChatHeadersHook({
      requireChildSession: true,
      isEnabled: () => state.isEnabled(),
      isTargetAgent: async () => true,
      hasParentSession: async () => true,
    })

    const output = { headers: {} }
    await hook(createInput(), output)

    expect(output.headers["X-Initiator"]).toBeUndefined()
  })

  it("does nothing for root sessions when child sessions are required", async () => {
    const state = createEnabledState(true)
    const hook = createChatHeadersHook({
      requireChildSession: true,
      isEnabled: () => state.isEnabled(),
      isTargetAgent: async () => true,
      hasParentSession: async () => false,
    })

    const output = { headers: {} }
    await hook(createInput({ sessionID: "root-session" }), output)

    expect(output.headers["X-Initiator"]).toBeUndefined()
  })

  it("does nothing for non-Copilot requests", async () => {
    const state = createEnabledState(true)
    const hook = createChatHeadersHook({
      requireChildSession: true,
      isEnabled: () => state.isEnabled(),
      isTargetAgent: async () => true,
      hasParentSession: async () => true,
    })

    const output = { headers: {} }
    await hook(
      createInput({
        model: {
          id: "anthropic/claude-sonnet-4-20250514",
          providerID: "anthropic",
          api: {
            id: "claude-sonnet-4-20250514",
            url: "https://api.anthropic.com/v1/messages",
            npm: "@ai-sdk/anthropic",
          },
        },
        provider: {
          source: "config",
          info: {
            id: "anthropic",
            name: "Anthropic",
            env: [],
            options: {},
            models: {},
          },
          options: {},
        },
      }),
      output,
    )

    expect(output.headers["X-Initiator"]).toBeUndefined()
  })
})

describe("createChatMessageHook", () => {
  it("appends the slim internal marker for enabled Copilot child subagent messages", async () => {
    const hook = createChatMessageHook({
      isEnabled: () => true,
      isTargetAgent: async (agent) => agent === "explorer",
      hasParentSession: async () => true,
    })

    const output = {
      message: createInput().message,
      parts: [
        {
          id: "text-1",
          sessionID: "child-session",
          messageID: "message-1",
          type: "text",
          text: "hello",
        },
      ],
    }

    await hook(
      {
        sessionID: "child-session",
        agent: "explorer",
        model: {
          providerID: "github-copilot",
          modelID: "gpt-5.4-mini",
        },
      },
      output as any,
    )

    expect(output.parts).toHaveLength(2)
    const markerPart = output.parts.at(-1) as { text: string }
    expect(markerPart.text).toContain(SLIM_INTERNAL_INITIATOR_MARKER)
  })

  it("does not append marker twice", async () => {
    const hook = createChatMessageHook({
      isEnabled: () => true,
      isTargetAgent: async () => true,
      hasParentSession: async () => true,
    })

    const output = {
      message: createInput().message,
      parts: [
        {
          id: "text-1",
          sessionID: "child-session",
          messageID: "message-1",
          type: "text",
          text: `hello\n${SLIM_INTERNAL_INITIATOR_MARKER}`,
        },
      ],
    }

    await hook(
      {
        sessionID: "child-session",
        agent: "explorer",
        model: {
          providerID: "github-copilot",
          modelID: "gpt-5.4-mini",
        },
      },
      output as any,
    )

    expect(output.parts).toHaveLength(1)
  })
})
