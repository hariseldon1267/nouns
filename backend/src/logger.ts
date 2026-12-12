// Minimal leveled logger. LOG_LEVEL=debug|info|warn|error|silent picks the
// threshold; without it, production logs info and up, everything else logs debug.
// Never log whole game/user objects: they hold emails and grow with every move.

type Env = Record<string, string | undefined>

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 } as const
export type LogLevel = keyof typeof LEVELS

export function resolveLogLevel(env: Env = process.env): LogLevel {
  const requested = env.LOG_LEVEL?.toLowerCase()
  if (requested && requested in LEVELS) return requested as LogLevel
  return env.NODE_ENV === "production" ? "info" : "debug"
}

const threshold = LEVELS[resolveLogLevel()]
const enabled = (level: LogLevel) => LEVELS[level] >= threshold

export const logger = {
  debug: (...args: unknown[]) => enabled("debug") && console.log(...args),
  info: (...args: unknown[]) => enabled("info") && console.log(...args),
  warn: (...args: unknown[]) => enabled("warn") && console.warn(...args),
  error: (...args: unknown[]) => enabled("error") && console.error(...args)
}
