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
}

// Validate + rotate a refresh token. On success the old token is revoked and a
// new one is issued in the same family. Returns null on any invalid/expired
// token. If an already-rotated token is replayed, the whole family is revoked
// (theft defense).
export async function rotateRefreshToken(
  plaintext: string | undefined,
  resolveRole: (userId: string) => Promise<"user" | "admin">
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

  // Rotate: revoke current, mint next in the same family.
  record.revokedAt = new Date()
  await record.save()

  const newToken = await issueRefreshToken(record.userId, record.family)
  const role = await resolveRole(record.userId)
  const payload: AccessTokenPayload = { sub: record.userId, role }
  return {
    refreshToken: newToken,
    accessToken: issueAccessToken(payload),
    userId: record.userId,
    role
  }
}

// Logout: revoke a single refresh token (no-op if unknown).
export async function revokeRefreshToken(plaintext: string | undefined): Promise<void> {
  if (!plaintext) {
    return
  }
  await RefreshToken.updateOne({ tokenHash: hashRefreshToken(plaintext) }, { revokedAt: new Date() })
}

// Revoke every active token for a user (e.g. "log out everywhere").
export async function revokeAllForUser(userId: string): Promise<void> {
  await RefreshToken.updateMany({ userId, revokedAt: { $exists: false } }, { revokedAt: new Date() })
}
