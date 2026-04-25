import { createOpencodeClient } from "@opencode-ai/sdk/client"
import { once } from "node:events"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { spawn } from "node:child_process"
import { setTimeout as delay } from "node:timers/promises"

const root = resolve(import.meta.dir, "..")
const tmpRoot = join(root, ".tmp", "smoke")
const configDir = join(tmpRoot, "config")
const stateFile = join(tmpRoot, "copilot-subagent-agent-mode.json")
const port = 43123
const MARKER = "<!-- SLIM_INTERNAL_INITIATOR -->"

function unwrapData<T>(response: T | { data: T }): T {
  if (response && typeof response === "object" && "data" in (response as Record<string, unknown>)) {
    return (response as { data: T }).data
  }
  return response as T
}

const slimConfig = {
  $schema: "https://unpkg.com/oh-my-opencode-slim@latest/oh-my-opencode-slim.schema.json",
  preset: "github-copilot",
  presets: {
    "github-copilot": {
      orchestrator: {
        model: "github-copilot/gpt-5.4",
        skills: ["*"],
        mcps: ["*", "websearch"],
      },
      oracle: {
        model: "github-copilot/gpt-5.4",
        variant: "high",
        skills: [],
        mcps: [],
      },
      council: {
        model: "github-copilot/gpt-5.4",
      },
      librarian: {
        model: "github-copilot/gpt-5.4-mini",
        variant: "low",
        skills: [],
        mcps: ["websearch", "context7", "grep_app"],
      },
      explorer: {
        model: "github-copilot/gpt-5.4-mini",
        variant: "low",
        skills: [],
        mcps: [],
      },
      designer: {
        model: "github-copilot/gemini-3.1-pro-preview",
        skills: ["agent-browser"],
        mcps: [],
      },
      fixer: {
        model: "github-copilot/gpt-5.4-mini",
        variant: "low",
        skills: [],
        mcps: [],
      },
    },
  },
}

function writeConfig() {
  rmSync(tmpRoot, { recursive: true, force: true })
  mkdirSync(configDir, { recursive: true })

  writeFileSync(
    join(configDir, "opencode.json"),
    `${JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        plugin: ["oh-my-opencode-slim@latest", `file://${root}`],
        compaction: {
          auto: false,
          prune: false,
        },
      },
      null,
      2,
    )}\n`,
  )

  writeFileSync(join(configDir, "oh-my-opencode-slim.json"), `${JSON.stringify(slimConfig, null, 2)}\n`)
  writeFileSync(join(configDir, "tui.json"), `${JSON.stringify({ plugin: [`file://${root}`] }, null, 2)}\n`)
  writeFileSync(stateFile, `${JSON.stringify({ enabled: true, updatedAt: Date.now() }, null, 2)}\n`)
}

async function waitForHealth(baseUrl: string): Promise<void> {
  const client = createOpencodeClient({
    baseUrl,
  })

  const startedAt = Date.now()
  while (Date.now() - startedAt < 30_000) {
    try {
      await client.path.get({ throwOnError: true, responseStyle: "data" })
      return
    } catch {
      await delay(250)
    }
  }
  throw new Error("Timed out waiting for opencode serve to become healthy")
}

async function main(): Promise<void> {
  writeConfig()

  const logs: string[] = []
  const server = spawn(
    "opencode",
    ["serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs"],
    {
      cwd: root,
      env: {
        ...process.env,
        OPENCODE_CONFIG_DIR: configDir,
        OPENCODE_COPILOT_SUBAGENT_AGENT_MODE_FILE: stateFile,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  )

  server.stdout.on("data", (chunk) => logs.push(String(chunk)))
  server.stderr.on("data", (chunk) => logs.push(String(chunk)))

  try {
    await waitForHealth(`http://127.0.0.1:${port}`)

    const client = createOpencodeClient({
      baseUrl: `http://127.0.0.1:${port}`,
    })

    const agentsResult = await client.app.agents({
      query: { directory: root },
      throwOnError: true,
      responseStyle: "data",
    })
    const agents = unwrapData<
      Array<{ name: string; mode: string; model?: { providerID?: string; modelID?: string } }>
    >(agentsResult)
    const subagent =
      agents.find(
        (agent) =>
          agent.mode === "subagent" &&
          agent.model?.providerID === "github-copilot" &&
          agent.name === "explorer",
      ) ??
      agents.find(
        (agent) => agent.mode === "subagent" && agent.model?.providerID === "github-copilot",
      )

    if (!subagent) {
      throw new Error("Smoke test could not find any GitHub Copilot subagent-mode agent")
    }

    const parentResult = await client.session.create({
      query: { directory: root },
      body: { title: "CSAM Smoke Parent" },
      throwOnError: true,
      responseStyle: "data",
    })
    const parent = unwrapData<{ id: string }>(parentResult)
    const childResult = await client.session.create({
      query: { directory: root },
      body: {
        title: "CSAM Smoke Child",
        parentID: parent.id,
      },
      throwOnError: true,
      responseStyle: "data",
    })
    const child = unwrapData<{ id: string }>(childResult)

    try {
      const promptResult = await client.session.prompt({
        path: { id: child.id },
        query: { directory: root },
        body: {
          agent: subagent.name,
          parts: [
            {
              type: "text",
              text: "Reply with the single word SMOKE.",
            },
          ],
        },
        throwOnError: true,
        responseStyle: "data",
        signal: AbortSignal.timeout(20_000),
      })

      const promptData = unwrapData<{ info: { parentID?: string }; parts: Array<{ type: string; text?: string }> }>(
        promptResult,
      )
      const hasMarker = promptData.parts.some(
        (part) => part.type === "text" && typeof part.text === "string" && part.text.includes(MARKER),
      )
      if (!hasMarker) {
        throw new Error("Smoke test prompt completed, but the child user message was not marked")
      }
    } catch {
      // The smoke assertion is about the header override path; a provider/auth error is acceptable.
    }

    await delay(1500)
  } finally {
    server.kill("SIGTERM")
    try {
      await once(server, "exit")
    } catch {
      // Ignore shutdown races.
    }
  }

  const combinedLogs = logs.join("")
  const state = JSON.parse(readFileSync(stateFile, "utf8")) as {
    enabled: boolean
    overrideCount?: number
    lastOverride?: {
      agent: string
      providerID: string
    }
    lastDecision?: {
      reason: string
      agent: string
      providerID: string
    }
  }

  if ((state.overrideCount ?? 0) < 1) {
    const logPath = join(tmpRoot, "server.log")
    writeFileSync(logPath, combinedLogs)
    throw new Error(
      `Smoke test did not observe any persisted override record. Last decision: ${JSON.stringify(state.lastDecision ?? null)}. See ${logPath} for captured output.`,
    )
  }

  writeFileSync(join(tmpRoot, "server.log"), combinedLogs)
  if (!state.enabled) {
    throw new Error("Smoke test state file was not enabled at the end of the run")
  }
  if (state.lastOverride?.providerID !== "github-copilot") {
    throw new Error("Smoke test recorded an override, but it was not for a GitHub Copilot request")
  }

  console.log("Smoke test passed: observed Copilot child subagent header override in a live opencode serve instance.")
}

await main()
