/** @jsxImportSource @opentui/solid */
import { createMemo, createSignal } from "solid-js"
import type { TuiPlugin, TuiPluginApi, TuiPluginMeta, TuiSlotPlugin } from "@opencode-ai/plugin/tui"
import { normalizeOptions } from "./shared/options.js"
import { createStateController } from "./shared/state.js"

function statusLabel(enabled: boolean): string {
  return enabled ? "Copilot child subagents: AGENT" : "Copilot child subagents: default"
}

function createStatusSlots(readEnabled: () => boolean): TuiSlotPlugin {
  return {
    order: 200,
    slots: {
      home_prompt_right: (ctx) => {
        const theme = createMemo(() => ctx.theme.current)
        return (
          <box marginLeft={1}>
            <text fg={readEnabled() ? theme().success : theme().textMuted}>
              {statusLabel(readEnabled())}
            </text>
          </box>
        )
      },
      session_prompt_right: (ctx) => {
        const theme = createMemo(() => ctx.theme.current)
        return (
          <box marginLeft={1}>
            <text fg={readEnabled() ? theme().success : theme().textMuted}>
              {statusLabel(readEnabled())}
            </text>
          </box>
        )
      },
    },
  }
}

function toastStatus(api: TuiPluginApi, enabled: boolean): void {
  api.ui.toast({
    variant: enabled ? "success" : "info",
    message: enabled
      ? "Copilot child subagent requests will force X-Initiator=agent."
      : "Copilot child subagent requests will use OpenCode defaults.",
    duration: 4000,
  })
}

async function initializeTui(
  api: TuiPluginApi,
  rawOptions: Record<string, unknown> | undefined,
  _meta: TuiPluginMeta,
): Promise<void> {
  const options = normalizeOptions(rawOptions)
  const state = createStateController(options.stateFile)
  const [enabled, setEnabled] = createSignal(state.read().enabled)

  const syncFromDisk = (): void => {
    setEnabled(state.read().enabled)
  }

  const setMode = (next: boolean): void => {
    state.set(next)
    setEnabled(next)
    toastStatus(api, next)
  }

  api.slots.register(createStatusSlots(() => enabled()))

  api.command.register(() => [
    {
      title: enabled()
        ? "Copilot child subagent billing: Disable"
        : "Copilot child subagent billing: Enable",
      value: "copilot-subagent-agent-mode.toggle",
      description:
        "Toggle forcing X-Initiator=agent for child sessions run by Copilot subagent-mode agents.",
      category: "Copilot Subagent Agent Mode",
      suggested: true,
      slash: {
        name: "copilot-subagent-agent-mode",
        aliases: ["csam", "copilot-agent-mode"],
      },
      onSelect() {
        setMode(!enabled())
      },
    },
    {
      title: "Copilot child subagent billing: Enable",
      value: "copilot-subagent-agent-mode.enable",
      description: "Force child subagent Copilot requests to send X-Initiator=agent.",
      category: "Copilot Subagent Agent Mode",
      enabled: !enabled(),
      slash: {
        name: "copilot-subagent-agent-mode-on",
        aliases: ["csam-on"],
      },
      onSelect() {
        setMode(true)
      },
    },
    {
      title: "Copilot child subagent billing: Disable",
      value: "copilot-subagent-agent-mode.disable",
      description: "Return child subagent Copilot requests to OpenCode defaults.",
      category: "Copilot Subagent Agent Mode",
      enabled: enabled(),
      slash: {
        name: "copilot-subagent-agent-mode-off",
        aliases: ["csam-off"],
      },
      onSelect() {
        setMode(false)
      },
    },
    {
      title: "Copilot child subagent billing: Status",
      value: "copilot-subagent-agent-mode.status",
      description: "Show whether the Copilot child subagent override is enabled.",
      category: "Copilot Subagent Agent Mode",
      slash: {
        name: "copilot-subagent-agent-mode-status",
        aliases: ["csam-status"],
      },
      onSelect() {
        toastStatus(api, enabled())
      },
    },
  ])

  const poller = setInterval(syncFromDisk, 1000)
  api.lifecycle.onDispose(() => {
    clearInterval(poller)
  })
}

const id = "opencode-copilot-subagent-agent-mode"

const tui: TuiPlugin = async (api, rawOptions, meta) => {
  await initializeTui(api, (rawOptions ?? {}) as Record<string, unknown>, meta)
}

export { initializeTui }

export default {
  id,
  tui,
}
