import RefreshToken from "../../models/RefreshToken"
import {
  generateRefreshTokenString,
  hashRefreshToken,
  newFamilyId,
  refreshExpiryDate,
  issueAccessToken,
  AccessTokenPayload
} from "./tokens"

// Create a fresh refresh token (new family = new login/device) and persist its
// hash. Returns the plaintext token to hand to the client.
export async function issueRefreshToken(userId: string, family?: string): Promise<string> {
  const token = generateRefreshTokenString()
  await RefreshToken.create({
    tokenHash: hashRefreshToken(token),
    userId,
    family: family || newFamilyId(),
    expiresAt: refreshExpiryDate()
  })
  return token
}

export interface RotationResult {
  refreshToken: string
  accessToken: string
  userId: string
  role: "user" | "admin"
  guest: boolean
}

// What the access token says about a refresh token's owner, or null when the
// owner can no longer have a session (a guest whose record is gone).
export type ClaimsResolver = (userId: string) => Promise<{ role: "user" | "admin"; guest?: boolean } | null>

// Validate + rotate a refresh token. On success the old token is revoked and a
// new one is issued in the same family. Returns null on any invalid/expired
// token. If an already-rotated token is replayed, the whole family is revoked
// (theft defense).
export async function rotateRefreshToken(
  plaintext: string | undefined,
  resolveClaims: ClaimsResolver
): Promise<RotationResult | null> {
  if (!plaintext) {
    return null
  }

  const record = await RefreshToken.findOne({ tokenHash: hashRefreshToken(plaintext) })
  if (!record) {
    return null
  }

  // Reuse of an already-rotated/revoked token => likely theft. Burn the family.
  if (record.revokedAt) {
    await RefreshToken.updateMany({ family: record.family }, { revokedAt: new Date() })
    return null
  }

  if (record.expiresAt.getTime() < Date.now()) {
    return null
  }

  const claims = await resolveClaims(record.userId)
  if (!claims) {
    await revokeAllForUser(record.userId)
    return null
  }

  // Rotate: revoke current, mint next in the same family.
  record.revokedAt = new Date()
  await record.save()

  const newToken = await issueRefreshToken(record.userId, record.family)
  const guest = !!claims.guest
  const payload: AccessTokenPayload = guest
    ? { sub: record.userId, role: claims.role, guest: true }
    : { sub: record.userId, role: claims.role }
  return {
    refreshToken: newToken,
    accessToken: issueAccessToken(payload),
    userId: record.userId,
    role: claims.role,
    guest
  }
}

// Logout: revoke a single refresh token (no-op if unknown). Returns the
// token's owner, or null if the token is unknown.
export async function revokeRefreshToken(plaintext: string | undefined): Promise<string | null> {
  if (!plaintext) {
    return null
  }
  const record = await RefreshToken.findOneAndUpdate(
    { tokenHash: hashRefreshToken(plaintext) },
    { revokedAt: new Date() }
  ).lean()
  return record?.userId ?? null
}

// How long revoked tokens of an ended owner are kept: long enough for reuse
// detection to recognise a replay, then the TTL index removes them.
const REVOKED_KEEP_MS = 24 * 60 * 60 * 1000

// End every session of an owner ("log out everywhere"; a guest who logged out
// or signed up), and let the TTL index clear the rows soon.
export async function revokeAllForUser(userId: string): Promise<void> {
  await RefreshToken.updateMany(
    { userId },
    { revokedAt: new Date(), expiresAt: new Date(Date.now() + REVOKED_KEEP_MS) }
  )
}

