// Browser origins that may call the API from another origin: the Expo web dev
// server (:8081) and FRONTEND_URL if set. Production web is served by the
// backend itself (same origin), and native apps send no Origin at all.
export function allowedOrigins(): string[] {
  const origins = ["http://localhost:8081"]
  if (process.env.FRONTEND_URL) origins.push(process.env.FRONTEND_URL)
  return origins
}

// For routes the refresh cookie authenticates (/auth/refresh, /auth/logout): a
// request that carries an Origin must come from the page's own origin or an
// allowed one. SameSite=Strict already keeps other sites' requests from
// carrying the cookie; this is the second layer against CSRF. No Origin (native
// apps, curl, the load tests) is fine: those can't ride on a browser's cookie.
export function isTrustedOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true
  if (allowedOrigins().includes(origin)) return true
  try {
    return !!host && new URL(origin).host === host
  } catch {
    return false
  }
}
