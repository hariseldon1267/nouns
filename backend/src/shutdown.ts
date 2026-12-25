import { logger } from "./logger"

// Well inside Render's shutdown delay (30 s between SIGTERM and SIGKILL).
export const SHUTDOWN_LIMIT_MS = 10_000

// Runs `stop` once on the first SIGTERM or SIGINT, then exits: 0 when it
// finished, 1 when it failed or took longer than `limitMs`. Kept apart from
// server.ts so the wiring is testable; the work itself is
// WebSocketManager.shutdown.
export function installShutdown(
  stop: () => Promise<void>,
  {
    limitMs = SHUTDOWN_LIMIT_MS,
    exit = (code: number) => process.exit(code),
    on = (signal: NodeJS.Signals, handler: () => void) => process.on(signal, handler)
  }: {
    limitMs?: number
    exit?: (code: number) => void
    on?: (signal: NodeJS.Signals, handler: () => void) => unknown
  } = {}
): void {
  let stopping = false
  const handler = (signal: NodeJS.Signals) => async () => {
    if (stopping) return
    stopping = true
    logger.info(`${signal}: shutting down`)
    const timer = setTimeout(() => {
      logger.error(`Shutdown took longer than ${limitMs} ms; exiting anyway`)
      exit(1)
    }, limitMs)
    timer.unref?.()
    try {
      await stop()
      clearTimeout(timer)
      logger.info("Shutdown complete")
      exit(0)
    } catch (error) {
      clearTimeout(timer)
      logger.error("Shutdown failed:", error)
      exit(1)
    }
  }
  on("SIGTERM", handler("SIGTERM"))
  on("SIGINT", handler("SIGINT"))
}
