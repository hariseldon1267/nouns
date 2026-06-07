import crypto from "crypto"

const jwt = require("jsonwebtoken")

// ---- Config (env with safe dev fallbacks) ----
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || process.env.SESSION_SECRET || "dev-access-secret-change-me"
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || process.env.SESSION_SECRET || "dev-refresh-secret-change-me"
const ACCESS_TTL = process.env.ACCESS_TTL || "15m"
// Refresh lifetime in days, used for the DB expiry date and the cookie maxAge.
export const REFRESH_TTL_DAYS = parseInt(process.env.REFRESH_TTL_DAYS || "30", 10)

export interface AccessTokenPayload {
  sub: string // userId, or guest id for guests
  role: "user" | "admin"
  guest?: boolean
}

// ---- Access tokens (stateless JWT) ----
export function issueAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_TTL })
}

// Returns the decoded payload, or null if missing/invalid/expired.
export function verifyAccessToken(token?: string): AccessTokenPayload | null {
  if (!token) {
    return null
  }
  try {
    return jwt.verify(token, ACCESS_SECRET) as AccessTokenPayload
  } catch {
    return null
  }
}

// ---- Guest tokens ----
// Guests have no DB record, so they get a long-lived access token (no refresh).
// This lets the socket layer verify a guest's identity instead of trusting a
// client-supplied id.
export function issueGuestToken(guestId: string): string {
  return jwt.sign({ sub: guestId, role: "user", guest: true } as AccessTokenPayload, ACCESS_SECRET, {
    expiresIn: `${REFRESH_TTL_DAYS}d`
  })
}

// ---- Refresh tokens (opaque, stored hashed) ----
export function generateRefreshTokenString(): string {
  return crypto.randomBytes(40).toString("hex")
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex")
}

export function newFamilyId(): string {
  return crypto.randomBytes(16).toString("hex")
}

export function refreshExpiryDate(): Date {
  return new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000)
}

// Signing secret for any future signed refresh usage is kept available even
// though refresh tokens are opaque, so callers can extend without new env wiring.
export { REFRESH_SECRET }
