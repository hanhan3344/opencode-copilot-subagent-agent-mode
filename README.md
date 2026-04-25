# opencode-copilot-subagent-agent-mode

OpenCode plugin that adds a TUI toggle and slash commands for forcing GitHub Copilot child subagent requests to send:

```http
X-Initiator: agent
```

It targets the exact case that burns Copilot premium requests in multi-agent flows: **child sessions whose agent is configured as `mode: "subagent"`**.

It is designed for setups that use `oh-my-opencode-slim`.

## What it does

When enabled, the server plugin marks qualifying child-subagent user messages with slim's internal initiator marker and also keeps a fallback header override. A request is targeted when all of these are true:

- provider is `github-copilot`
- current agent is configured as `mode: "subagent"`
- current session is a child session (`session.parentID` exists)

That means it does **not** rewrite ordinary root-session prompts by default.

Implementation details:

- `chat.message`: injects `<!-- SLIM_INTERNAL_INITIATOR -->` for qualifying child-subagent user messages
- `chat.headers`: keeps a fallback `X-Initiator=agent` override for qualifying Copilot child-subagent requests

## TUI features

The TUI plugin shows a live status badge and registers these slash commands:

- `/copilot-subagent-agent-mode`
- `/copilot-subagent-agent-mode-on`
- `/copilot-subagent-agent-mode-off`
- `/copilot-subagent-agent-mode-status`

Aliases:

- `/csam`
- `/csam-on`
- `/csam-off`
- `/csam-status`

## Install locally

### 1. Build the plugin

```bash
bun install
bun run build
```

### 2. Add the server plugin to `opencode.json`

```json
{
  "plugin": [
    "oh-my-opencode-slim@latest",
    "file:///absolute/path/to/opencode-copilot-subagent-agent-mode"
  ]
}
```

Put this plugin **after** `oh-my-opencode-slim` so its header override runs last.

### 3. Add the TUI plugin to `tui.json`

```json
{
  "plugin": [
    "file:///absolute/path/to/opencode-copilot-subagent-agent-mode"
  ]
}
```

### 4. Restart OpenCode / reopen the TUI

After updating config, restart the OpenCode process or reopen the TUI so both the server and TUI plugin entries reload.

### 5. Turn it on in the TUI

Use either of these commands:

```text
/copilot-subagent-agent-mode-on
/csam-on
```

Check status with:

```text
/copilot-subagent-agent-mode-status
/csam-status
```

## Optional plugin options

You can pass plugin options from `opencode.json`:

```json
{
  "plugin": [
    [
      "file:///absolute/path/to/opencode-copilot-subagent-agent-mode",
      {
        "stateFile": "/absolute/path/to/copilot-subagent-agent-mode.json",
        "requireChildSession": true,
        "includeAgents": ["explorer", "fixer"],
        "excludeAgents": ["designer"]
      }
    ]
  ]
}
```

## State file

Default state file:

```text
~/.config/opencode/copilot-subagent-agent-mode.json
```

Override with either:

- plugin option `stateFile`
- env var `OPENCODE_COPILOT_SUBAGENT_AGENT_MODE_FILE`

## Development

```bash
bun install
bun run typecheck
bun test
bun run smoke
```

`bun run smoke` starts an isolated `opencode serve` instance with a temporary config, sends a real child-session prompt to a subagent-mode agent, and verifies that the plugin logs an `X-Initiator=agent` override.

## Current status

Validated locally with:

```bash
bun run build
bun test
bun run smoke
```
