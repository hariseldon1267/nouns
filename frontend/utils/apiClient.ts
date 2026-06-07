// Centralized API client for token-based auth.
//
// The access token lives in memory only (never localStorage) to limit XSS
// exposure. The refresh token lives in an httpOnly cookie set by the backend,
// so the browser sends it automatically on /auth/refresh — we never touch it in
// JS. On a full page reload the in-memory access token is gone, so callers run
// refresh() once on startup to silently mint a new one from the cookie.

const baseUrl = process.env.NODE_ENV === "production" ? "" : "http://localhost:4000"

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

// Try to mint a new access token from the refresh cookie. Returns the token on
// success, or null if there's no valid session.
export async function refresh(): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include"
    })
    if (!res.ok) {
      accessToken = null
      return null
    }
    const data = await res.json()
    accessToken = data.accessToken || null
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
    return fetch(`${baseUrl}${path}`, { ...options, headers, credentials: "include" })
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

// Convenience JSON helper.
export async function apiJson<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, options)
  return res.json()
}

export async function login(email: string, password: string): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(`${baseUrl}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    credentials: "include"
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.accessToken) {
    accessToken = data.accessToken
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
      body: JSON.stringify({ guestId }),
      credentials: "include"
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
    await fetch(`${baseUrl}/auth/logout`, { method: "POST", credentials: "include" })
  } catch {
    // ignore network errors on logout
  }
  accessToken = null
}
