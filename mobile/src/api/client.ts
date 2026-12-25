import { Platform } from "react-native"

import { baseUrl } from "@/config"
import { deleteItem, getItem, setItem } from "@/lib/storage"

// Tokens:
// - The access token (15 min) lives in memory only, everywhere.
// - Web: the refresh token is an httpOnly cookie the server sets on the /auth
//   routes. No script on the page can read it, and the app never sees it: the
//   browser sends it with `credentials: "include"` (needed in dev, where the
//   Expo server on :8081 talks to the backend on :4000).
// - Native has no cookies: requests say `X-Client: native`, the server returns
//   the refresh token in the body, and it is kept in the device's secure store
//   (Keychain / Keystore) and sent back in the body.
// - Guests (one-time players): the server picks the id (POST /auth/guest). On
//   web their cookie is a session cookie, gone when the browser closes; on
//   native their refresh token is kept in memory only, gone when the app
//   closes. Either way a reload/refresh resumes them while it lasts.
const isWeb = Platform.OS === "web"

// Native: the secure-store key of the refresh token. Web: the localStorage key
// the app used for it before 2026-12; doRefresh() moves such a token into the
// cookie once and deletes it (remove that path after a few weeks).
const REFRESH_KEY = "refreshToken"

let accessToken: string | null = null
// The guest this session belongs to (from the last token response), or null.
let sessionGuestId: string | null = null
// Native only: a guest's refresh token, in memory (see above).
let guestRefreshToken: string | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getSessionGuestId(): string | null {
  return sessionGuestId
}

export function getBaseUrl(): string {
  return baseUrl
}

async function storeRefreshToken(token: string | null): Promise<void> {
  if (token && !isWeb) {
    await setItem(REFRESH_KEY, token)
  } else {
    await deleteItem(REFRESH_KEY)
  }
}

// A POST to an auth route: the cookie rides along on web, native identifies
// itself so the server puts the refresh token in the body.
function authPost(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(isWeb ? {} : { "X-Client": "native" }), ...headers },
    body: JSON.stringify(body)
  }
}

// Keep the access token, and on native the (rotated) refresh token, from a
// token-issuing response (login / register / refresh). Web gets no refresh
// token in the body: it's in the cookie.
async function adoptTokens(data: { accessToken?: string; refreshToken?: string; guestId?: string }): Promise<void> {
  accessToken = data.accessToken || null
  sessionGuestId = data.guestId ?? null
  if (!data.refreshToken) return
  if (sessionGuestId) {
    guestRefreshToken = data.refreshToken
    await storeRefreshToken(null)
  } else {
    guestRefreshToken = null
    await storeRefreshToken(data.refreshToken)
  }
}

function endSession(): void {
  accessToken = null
  sessionGuestId = null
  guestRefreshToken = null
}

// Mint a new access token from the stored refresh token, rotating + persisting
// the new refresh token the backend returns. Returns the access token, or null
// when there's no valid session (also clears the dead refresh token).
// Single-flight: refresh tokens rotate on every use and the server treats a
// replayed (already-rotated) token as theft, revoking the whole session. So
// concurrent callers — app bootstrap, several API calls hitting 401 together, the
// socket's auth callback — must share one in-flight refresh instead of each
// sending the same token (the second would log the user out).
let refreshInFlight: Promise<string | null> | null = null

export function refresh(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = doRefresh().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

async function doRefresh(): Promise<string | null> {
  try {
    // Native: the stored token. Web: normally nothing (the cookie does it), or
    // a token left in localStorage from before the cookie, sent once to move it.
    const stored = guestRefreshToken ?? (await getItem(REFRESH_KEY))
    if (!isWeb && !stored) {
      endSession()
      return null
    }
    const res = await fetch(`${baseUrl}/auth/refresh`, authPost(stored ? { refreshToken: stored } : {}))
    if (isWeb && stored) await deleteItem(REFRESH_KEY)
    if (!res.ok) {
      endSession()
      await storeRefreshToken(null)
      return null
    }
    await adoptTokens(await res.json())
    return accessToken
  } catch {
    accessToken = null
    return null
  }
}

// fetch wrapper that attaches the Bearer token and transparently refreshes once
// on a 401, then retries the original request.
export async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const doFetch = () => {
    const headers = new Headers(options.headers || {})
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`)
    }
    return fetch(`${baseUrl}${path}`, { ...options, headers })
  }

  let res = await doFetch()
  if (res.status === 401) {
    const newToken = await refresh()
    if (newToken) {
      res = await doFetch()
    }
  }
  return res
}

export async function apiJson<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, options)
  return res.json()
}

export async function login(email: string, password: string): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(`${baseUrl}/login`, authPost({ email, password }))
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    await adoptTokens(data)
    return { ok: true, data }
  }
  return { ok: false, data }
}

export async function register(email: string, password: string, userName: string): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(`${baseUrl}/register`, authPost({ email, password, userName }))
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    await adoptTokens(data)
    return { ok: true, data }
  }
  return { ok: false, data }
}

// Convert the current guest into a registered account via /register-guest. The
// guest's access token proves who they are; the server takes their stats from
// its own record (keepStats: false starts the account fresh) and ends the guest.
export async function registerGuest(
  email: string,
  password: string,
  userName: string,
  keepStats: boolean
): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(
    `${baseUrl}/register-guest`,
    authPost({ email, password, userName, keepStats }, accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
  )
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    await adoptTokens(data)
    return { ok: true, data }
  }
  return { ok: false, data }
}

// Start a new guest. The server picks the id. Returns it, or null on failure.
export async function startGuest(): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}/auth/guest`, authPost({}))
    if (!res.ok) return null
    await adoptTokens(await res.json())
    return sessionGuestId
  } catch {
    return null
  }
}

export async function logout(): Promise<void> {
  try {
    // Web: the cookie names the session; native: the token in memory or store.
    const stored = isWeb ? null : (guestRefreshToken ?? (await getItem(REFRESH_KEY)))
    await fetch(`${baseUrl}/auth/logout`, authPost(stored ? { refreshToken: stored } : {}))
  } catch {
    // ignore network errors on logout
  }
  endSession()
  await storeRefreshToken(null)
}
