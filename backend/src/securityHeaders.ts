import { createHash } from "crypto"
import type { RequestHandler } from "express"
import fs from "fs"
import path from "path"

// Security headers on every response (handoff 18, part C).
//
// The CSP is what makes the in-memory access token worth having: with no
// script allowed but our own files, an injected <script> (or a script from
// another site) doesn't run, so it can't read the token or call the API as the
// player. The refresh token is out of reach anyway (an httpOnly cookie).
//
// - script-src: our own files plus the inline scripts of the web export, by
//   hash. Expo puts one small inline script (`<script id="_R_">`) in every HTML
//   file; its hash is read from the built files at start-up rather than
//   hard-coded, because an Expo upgrade may change it.
// - style-src 'unsafe-inline': React Native Web writes its styles at runtime.
//   An injected style can't run code, so this is a much smaller risk.
// - connect-src 'self': fetch and the Socket.io websocket go to this origin
//   (production web is same-origin; browsers count ws(s): to the same host as
//   'self').
// Dev (Expo on :8081) isn't served by the backend, so the CSP applies to the
// e2e stack and production: the e2e run checks for violations.

// Every distinct inline-script hash in the HTML files under `webRoot`, as CSP
// sources ('sha256-...'). A missing folder (the web export not built) gives [].
export function inlineScriptHashes(webRoot: string): string[] {
  const hashes = new Set<string>()
  const visit = (dir: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(full)
      else if (entry.name.endsWith(".html")) {
        const html = fs.readFileSync(full, "utf8")
        // An inline script: a <script> tag without src. The hash covers exactly
        // the text between the tags.
        for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
          hashes.add(`'sha256-${createHash("sha256").update(match[1], "utf8").digest("base64")}'`)
        }
      }
    }
  }
  visit(webRoot)
  return [...hashes].sort()
}

export function contentSecurityPolicy(scriptHashes: string[]): string {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scriptHashes].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join("; ")
}

export function securityHeaders(scriptHashes: string[]): RequestHandler {
  const csp = contentSecurityPolicy(scriptHashes)
  return (_req, res, next) => {
    res.setHeader("Content-Security-Policy", csp)
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin")
    next()
  }
}
