import { homedir } from "node:os"
import { join } from "node:path"

export interface CopilotSubagentAgentModeOptions {
  stateFile?: string
  includeAgents?: string[]
  excludeAgents?: string[]
  requireChildSession?: boolean
}

export interface NormalizedOptions {
  stateFile: string
  includeAgents: string[]
  excludeAgents: string[]
  requireChildSession: boolean
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(normalizeString).filter((item): item is string => Boolean(item)))]
}

export function resolveStateFile(rawOptions?: Record<string, unknown>): string {
  const optionPath = normalizeString(rawOptions?.stateFile)
  const envPath = normalizeString(process.env.OPENCODE_COPILOT_SUBAGENT_AGENT_MODE_FILE)
  const configDir =
    normalizeString(process.env.OPENCODE_CONFIG_DIR) ?? join(homedir(), ".config", "opencode")

  return optionPath ?? envPath ?? join(configDir, "copilot-subagent-agent-mode.json")
}

export function normalizeOptions(
  rawOptions?: Record<string, unknown>,
): NormalizedOptions {
  return {
    stateFile: resolveStateFile(rawOptions),
    includeAgents: normalizeStringArray(rawOptions?.includeAgents),
    excludeAgents: normalizeStringArray(rawOptions?.excludeAgents),
    requireChildSession: rawOptions?.requireChildSession !== false,
  }
}
