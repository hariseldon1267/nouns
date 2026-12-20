import type { ErrorRequestHandler } from "express"
import { logger } from "./logger"

// Last middleware: turns any error that reaches Express into a JSON reply.
// Express 5 forwards rejected promises from async handlers here, and body-parser
// errors (malformed JSON, too large) land here too. Without it, Express answers
// with its default HTML page (with the stack trace outside production).
//
// Logs carry no user data: no body, no query string, no error message (a JSON
// parse error quotes the body, which may hold a password). Name and stack frames
// only.
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err)

  const status = clientErrorStatus(err)
  if (status) {
    logger.warn(`${req.method} ${req.path} -> ${status} (${err?.type ?? err?.name ?? "error"})`)
    res.status(status).json({ error: err?.type === "entity.parse.failed" ? "Malformed JSON body" : "Bad request" })
    return
  }

  logger.error(`${req.method} ${req.path} -> 500 (${err?.name ?? "error"})\n${stackFrames(err)}`)
  res.status(500).json({ error: "Internal server error" })
}

// body-parser and http-errors set `status` (4xx) on errors caused by the request.
function clientErrorStatus(err: any): number | null {
  const status = err?.status ?? err?.statusCode
  return Number.isInteger(status) && status >= 400 && status < 500 ? status : null
}

// The stack without its first line, which repeats the message.
function stackFrames(err: any): string {
  return typeof err?.stack === "string" ? err.stack.split("\n").slice(1).join("\n") : ""
}
