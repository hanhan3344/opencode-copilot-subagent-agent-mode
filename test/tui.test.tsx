import { afterEach, describe, expect, it } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import pluginModule, { initializeTui } from "../dist/tui.js"

function createMockApi() {
  let commandFactory: (() => any[]) | undefined
  const toasts: Array<{ message: string; variant?: string }> = []
  const slotPlugins: any[] = []
  const disposeFns: Array<() => void | Promise<void>> = []

  return {
    toasts,
    slotPlugins,
    disposeFns,
    getCommands() {
      return commandFactory ? commandFactory() : []
    },
    api: {
      app: { version: "test" },
      command: {
        register(cb: () => any[]) {
          commandFactory = cb
          return () => {
            commandFactory = undefined
          }
        },
        trigger() {},
        show() {},
      },
      route: {
        register() {
          return () => {}
        },
        navigate() {},
        current: { name: "home" },
      },
      ui: {
        Dialog: () => null,
        DialogAlert: () => null,
        DialogConfirm: () => null,
        DialogPrompt: () => null,
        DialogSelect: () => null,
        Slot: () => null,
        Prompt: () => null,
        toast(input: any) {
          toasts.push(input)
        },
        dialog: {
          replace() {},
          clear() {},
          setSize() {},
          size: "medium",
          depth: 0,
          open: false,
        },
      },
      keybind: {
        match() {
          return false
        },
        print(name: string) {
          return name
        },
        create() {
          return {
            all: {},
            get(name: string) {
              return name
            },
            match() {
              return false
            },
            print(name: string) {
              return name
            },
          }
        },
      },
      tuiConfig: { plugin_enabled: {} },
      kv: {
        get<T>(_key: string, fallback?: T) {
          return fallback as T
        },
        set() {},
        ready: true,
      },
      state: {
        ready: true,
        config: {},
        provider: [],
        path: {
          state: "",
          config: "",
          worktree: "",
          directory: "",
        },
        vcs: undefined,
        session: {
          count: () => 0,
          diff: () => [],
          todo: () => [],
          messages: () => [],
          status: () => undefined,
          permission: () => [],
          question: () => [],
        },
        part: () => [],
        lsp: () => [],
        mcp: () => [],
      },
      theme: {
        current: {
          primary: "#fff",
          secondary: "#fff",
          accent: "#0ff",
          error: "#f00",
          warning: "#ff0",
          success: "#0f0",
          info: "#00f",
          text: "#fff",
          textMuted: "#999",
          selectedListItemText: "#fff",
          background: "#000",
          backgroundPanel: "#000",
          backgroundElement: "#000",
          backgroundMenu: "#000",
          border: "#333",
          borderActive: "#fff",
          borderSubtle: "#222",
          diffAdded: "#0f0",
          diffRemoved: "#f00",
          diffContext: "#999",
          diffHunkHeader: "#999",
          diffHighlightAdded: "#0f0",
          diffHighlightRemoved: "#f00",
          diffAddedBg: "#000",
          diffRemovedBg: "#000",
          diffContextBg: "#000",
          diffLineNumber: "#999",
          diffAddedLineNumberBg: "#000",
          diffRemovedLineNumberBg: "#000",
          markdownText: "#fff",
          markdownHeading: "#fff",
          markdownLink: "#0ff",
          markdownLinkText: "#0ff",
          markdownCode: "#fff",
          markdownBlockQuote: "#fff",
          markdownEmph: "#fff",
          markdownStrong: "#fff",
          markdownHorizontalRule: "#fff",
          markdownListItem: "#fff",
          markdownListEnumeration: "#fff",
          markdownImage: "#fff",
          markdownImageText: "#fff",
          markdownCodeBlock: "#fff",
          syntaxComment: "#999",
          syntaxKeyword: "#fff",
          syntaxFunction: "#fff",
          syntaxVariable: "#fff",
          syntaxString: "#fff",
          syntaxNumber: "#fff",
          syntaxType: "#fff",
          syntaxOperator: "#fff",
          syntaxPunctuation: "#fff",
          thinkingOpacity: 1,
        },
        selected: "test",
        has: () => true,
        set: () => true,
        install: async () => {},
        mode: () => "dark",
        ready: true,
      },
      client: {},
      event: {
        on() {
          return () => {}
        },
      },
      renderer: {},
      slots: {
        register(plugin: any) {
          slotPlugins.push(plugin)
          return `slot-${slotPlugins.length}`
        },
      },
      plugins: {
        list: () => [],
        activate: async () => true,
        deactivate: async () => true,
        add: async () => true,
        install: async () => ({ ok: true, dir: "", tui: true }),
      },
      lifecycle: {
        signal: new AbortController().signal,
        onDispose(fn: () => void | Promise<void>) {
          disposeFns.push(fn)
          return () => {}
        },
      },
    },
  }
}

describe("tui plugin", () => {
  let tempDir = ""

  afterEach(async () => {
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = ""
    }
  })

  it("registers slots and slash commands that toggle persisted state", async () => {
    tempDir = mkdtempSync(join(tmpdir(), "csam-tui-"))
    const stateFile = join(tempDir, "state.json")
    const mock = createMockApi()

    await initializeTui(
      mock.api as any,
      { stateFile },
      {
        id: "opencode-copilot-subagent-agent-mode",
        source: "file",
        spec: `file://${tempDir}`,
        target: tempDir,
        first_time: 0,
        last_time: 0,
        time_changed: 0,
        load_count: 1,
        fingerprint: "test",
        state: "same",
      } as any,
    )

    expect(pluginModule.id).toBe("opencode-copilot-subagent-agent-mode")
    expect(mock.slotPlugins).toHaveLength(1)

    const commands = mock.getCommands()
    expect(commands.some((command) => command.slash?.name === "copilot-subagent-agent-mode")).toBeTrue()
    expect(commands.some((command) => command.slash?.name === "copilot-subagent-agent-mode-on")).toBeTrue()
    expect(commands.some((command) => command.slash?.name === "copilot-subagent-agent-mode-off")).toBeTrue()

    const enableCommand = commands.find(
      (command) => command.value === "copilot-subagent-agent-mode.enable",
    )
    expect(enableCommand).toBeTruthy()

    enableCommand.onSelect()

    const persisted = JSON.parse(readFileSync(stateFile, "utf8")) as { enabled: boolean }
    expect(persisted.enabled).toBeTrue()
    expect(mock.toasts.at(-1)?.message).toContain("force X-Initiator=agent")

    for (const dispose of mock.disposeFns) {
      await dispose()
    }
  })
})
