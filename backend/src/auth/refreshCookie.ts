import type { Request, Response } from "express"
import { REFRESH_TTL_DAYS } from "./tokens"

// The web app's refresh token lives only in this cookie: httpOnly (no script on
// the page can read it), SameSite=Strict (other sites' requests never carry it;
// the Expo dev server on :8081 is the same site as the backend on :4000, so dev
// works too), and sent only to the /auth routes that use it.
export const REFRESH_COOKIE = "refreshToken"
export const REFRESH_COOKIE_PATH = "/auth"

// A guest's cookie is a session cookie (no expiry): the browser drops it when it
// closes, which ends the guest (one-time players, handoff 18).
export function setRefreshCookie(res: Response, token: string, opts: { session?: boolean } = {}): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    ...(opts.session ? {} : { maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000 }),
    path: REFRESH_COOKIE_PATH
  })
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH })
  // Before 2026-12 the cookie was set on "/": clear that one too.
  res.clearCookie(REFRESH_COOKIE, { path: "/" })
}

// Native apps have no cookies: they say so with `X-Client: native` and get the
// refresh token in the JSON body instead (kept in the device's secure store).
// Everyone else (the web app) gets it only as the cookie.
export function wantsBodyToken(req: Request): boolean {
  return req.get("X-Client") === "native"
}

// The refresh token a request presents: the cookie (web) or the body (native,
// and the web app's one-time move off localStorage).
export function presentedRefreshToken(req: Request): string | undefined {
  const fromCookie = req.cookies?.[REFRESH_COOKIE]
  if (typeof fromCookie === "string" && fromCookie) return fromCookie
  const fromBody = req.body?.refreshToken
  return typeof fromBody === "string" && fromBody ? fromBody : undefined
}
