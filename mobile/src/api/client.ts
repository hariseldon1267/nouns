import { baseUrl } from "@/config"
import { deleteItem, getItem, setItem } from "@/lib/storage"

// RN mirror of frontend/utils/apiClient.ts.
//
// Two differences from the web client, both because RN has no cookies:
//   1. The refresh token is kept in secure storage (not an httpOnly cookie) and
//      sent in the request BODY on /auth/refresh and /auth/logout. The backend
//      accepts the token from either cookie or body, so this needs no backend
//      change.
//   2. Bootstrap reads the stored refresh token on launch to mint an access
//      token (web relies on the browser replaying the cookie).
//
// The access token still lives in memory only.
const REFRESH_KEY = "refreshToken"

let accessToken: string | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getBaseUrl(): string {
  return baseUrl
}

async function storeRefreshToken(token: string | null): Promise<void> {
  if (token) {
    await setItem(REFRESH_KEY, token)
  } else {
    await deleteItem(REFRESH_KEY)
  }
}

// Persist the access token and any rotated refresh token from a token-issuing
// response (login / register / refresh all return the same shape).
async function adoptTokens(data: { accessToken?: string; refreshToken?: string }): Promise<void> {
  accessToken = data.accessToken || null
  if (data.refreshToken) {
    await storeRefreshToken(data.refreshToken)
  }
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
    const stored = await getItem(REFRESH_KEY)
    if (!stored) {
      accessToken = null
      return null
    }
    const res = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: stored })
    })
    if (!res.ok) {
      accessToken = null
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
  const res = await fetch(`${baseUrl}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    await adoptTokens(data)
    return { ok: true, data }
  }
  return { ok: false, data }
}

export async function register(email: string, password: string, userName: string): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(`${baseUrl}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, userName })
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    await adoptTokens(data)
    return { ok: true, data }
  }
  return { ok: false, data }
}

// Convert a guest into a registered account via /register-guest. Mirrors register():
// the backend returns the same token body, so on success we adopt the tokens and
// the caller is left logged in as the new registered user. Pass guestStats=null to
// start fresh (the backend then ignores any prior guest progress).
export async function registerGuest(
  email: string,
  password: string,
  userName: string,
  guestStats: { guestId: string; rating: number; wins: number; losses: number; draws: number } | null
): Promise<{ ok: boolean; data: any }> {
  // The guest token proves who the guest is: the server only carries stats over,
  // and takes the old guest offline, for the guest it names.
  const res = await fetch(`${baseUrl}/register-guest`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    body: JSON.stringify({ email, password, userName, guestStats })
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    await adoptTokens(data)
    return { ok: true, data }
  }
  return { ok: false, data }
}

// Mint a guest token so a guest's socket connection can be verified server-side.
export async function getGuestToken(guestId: string): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}/auth/guest-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guestId })
    })
    if (!res.ok) {
      return null
    }
    const data = await res.json()
    return data.token || null
  } catch {
    return null
  }
}

export async function logout(): Promise<void> {
  try {
    const stored = await getItem(REFRESH_KEY)
    await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: stored })
    })
  } catch {
    // ignore network errors on logout
  }
  accessToken = null
  await storeRefreshToken(null)
}
