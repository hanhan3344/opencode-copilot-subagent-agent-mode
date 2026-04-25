import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

export interface StoredState {
  enabled: boolean
  updatedAt: number
  overrideCount?: number
  lastOverrideAt?: number
  lastOverride?: {
    sessionID: string
    messageID: string
    agent: string
    modelID: string
    providerID: string
  }
  lastDecisionAt?: number
  lastDecision?: {
    sessionID: string
    messageID: string
    agent: string
    modelID: string
    providerID: string
    reason: string
  }
}

const DEFAULT_STATE: StoredState = {
  enabled: false,
  updatedAt: 0,
}

function safeMtime(filePath: string): number {
  try {
    return existsSync(filePath) ? statSync(filePath).mtimeMs : -1
  } catch {
    return -1
  }
}

export function readStateFile(filePath: string): StoredState {
  try {
    if (!existsSync(filePath)) return DEFAULT_STATE
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<StoredState>
    return {
      enabled: Boolean(parsed.enabled),
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    }
  } catch {
    return DEFAULT_STATE
  }
}

export function writeStateFile(filePath: string, enabled: boolean): StoredState {
  mkdirSync(dirname(filePath), { recursive: true })
  const next: StoredState = {
    enabled,
    updatedAt: Date.now(),
  }
  writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`)
  return next
}

export function updateStateFile(
  filePath: string,
  updater: (current: StoredState) => StoredState,
): StoredState {
  mkdirSync(dirname(filePath), { recursive: true })
  const current = readStateFile(filePath)
  const next = updater(current)
  writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`)
  return next
}

export function createStateController(filePath: string) {
  let cached = DEFAULT_STATE
  let lastSeenMtime = -1

  function sync(force = false): StoredState {
    const mtime = safeMtime(filePath)
    if (force || mtime !== lastSeenMtime) {
      cached = readStateFile(filePath)
      lastSeenMtime = mtime
    }
    return cached
  }

  return {
    filePath,
    read(): StoredState {
      return sync()
    },
    isEnabled(): boolean {
      return sync().enabled
    },
    set(enabled: boolean): StoredState {
      cached = writeStateFile(filePath, enabled)
      lastSeenMtime = safeMtime(filePath)
      return cached
    },
    toggle(): StoredState {
      return this.set(!sync().enabled)
    },
    recordOverride(details: NonNullable<StoredState["lastOverride"]>): StoredState {
      cached = updateStateFile(filePath, (current) => ({
        ...current,
        overrideCount: (current.overrideCount ?? 0) + 1,
        lastOverrideAt: Date.now(),
        lastOverride: details,
      }))
      lastSeenMtime = safeMtime(filePath)
      return cached
    },
    recordDecision(details: NonNullable<StoredState["lastDecision"]>): StoredState {
      cached = updateStateFile(filePath, (current) => ({
        ...current,
        lastDecisionAt: Date.now(),
        lastDecision: details,
      }))
      lastSeenMtime = safeMtime(filePath)
      return cached
    },
  }
}
