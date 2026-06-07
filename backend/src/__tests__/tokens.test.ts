import {
  issueAccessToken,
  verifyAccessToken,
  issueGuestToken,
  generateRefreshTokenString,
  hashRefreshToken,
  newFamilyId,
  refreshExpiryDate,
  REFRESH_TTL_DAYS
} from "../auth/tokens"

describe("Access tokens", () => {
  it("round-trips a payload", () => {
    const token = issueAccessToken({ sub: "user-123", role: "user" })
    const payload = verifyAccessToken(token)
    expect(payload).not.toBeNull()
    expect(payload!.sub).toBe("user-123")
    expect(payload!.role).toBe("user")
  })

  it("preserves the admin role", () => {
    const token = issueAccessToken({ sub: "admin-1", role: "admin" })
    expect(verifyAccessToken(token)!.role).toBe("admin")
  })

  it("returns null for a missing token", () => {
    expect(verifyAccessToken(undefined)).toBeNull()
  })

  it("returns null for a garbage token", () => {
    expect(verifyAccessToken("not.a.jwt")).toBeNull()
  })

  it("returns null for a token signed with a different secret", () => {
    const jwt = require("jsonwebtoken")
    const forged = jwt.sign({ sub: "x", role: "user" }, "some-other-secret")
    expect(verifyAccessToken(forged)).toBeNull()
  })
})

describe("Guest tokens", () => {
  it("issues a verifiable guest token flagged as guest", () => {
    const token = issueGuestToken("guest-abc123")
    const payload = verifyAccessToken(token)
    expect(payload).not.toBeNull()
    expect(payload!.sub).toBe("guest-abc123")
    expect(payload!.guest).toBe(true)
  })
})

describe("Refresh token helpers", () => {
  it("generates distinct token strings", () => {
    expect(generateRefreshTokenString()).not.toBe(generateRefreshTokenString())
  })

  it("hashes deterministically and irreversibly", () => {
    const token = generateRefreshTokenString()
    const hash = hashRefreshToken(token)
    expect(hashRefreshToken(token)).toBe(hash)
    expect(hash).not.toBe(token)
    expect(hash).toHaveLength(64) // sha256 hex
  })

  it("generates distinct family ids", () => {
    expect(newFamilyId()).not.toBe(newFamilyId())
  })

  it("computes an expiry roughly REFRESH_TTL_DAYS in the future", () => {
    const expiry = refreshExpiryDate().getTime()
    const expected = Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000
    expect(Math.abs(expiry - expected)).toBeLessThan(5000)
  })
})
