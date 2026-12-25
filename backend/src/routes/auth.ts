import express, { Request, Response } from "express"
import User from "../../models/User"
import { getCountryFromRequest } from "../utils"
import { requireAuth } from "../middleware/auth"
import GuestManager from "../GuestManager"
import { issueAccessToken, verifyAccessToken, AccessTokenPayload } from "../auth/tokens"
import {
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllForUser,
  type ClaimsResolver
} from "../auth/refreshTokenService"
import { guestDisplayName } from "../publicPayloads"
import {
  clearRefreshCookie,
  presentedRefreshToken,
  setRefreshCookie,
  wantsBodyToken
} from "../auth/refreshCookie"
import { isTrustedOrigin } from "../origins"

const passport = require("passport")

// Cookie-authenticated routes refuse requests from foreign origins (CSRF).
function refuseForeignOrigin(req: Request, res: Response): boolean {
  if (isTrustedOrigin(req.get("Origin"), req.get("Host"))) return false
  res.status(403).send({ error: "Origin not allowed" })
  return true
}

async function resolveRole(userId: string): Promise<"user" | "admin"> {
  const user = await User.findById(userId, "role").lean()
  return user?.role === "admin" ? "admin" : "user"
}

// Issue a token pair: the refresh token goes into the cookie, and into the body
// only for native clients (see wantsBodyToken).
async function issueTokenPair(req: Request, res: Response, userId: string, role: "user" | "admin", user: any) {
  const payload: AccessTokenPayload = { sub: userId, role }
  const accessToken = issueAccessToken(payload)
  const refreshToken = await issueRefreshToken(userId)
  setRefreshCookie(res, refreshToken)
  return wantsBodyToken(req) ? { user, accessToken, refreshToken } : { user, accessToken }
}

const EMAIL_TAKEN = "Email is already registered"

// Checked up front so the user gets a clear message: otherwise the save fails on
// the unique index and the raw database error came back as "Registration failed".
async function emailTaken(email: unknown): Promise<boolean> {
  return typeof email === "string" && !!(await User.exists({ email }))
}

// The guest id proven by the request's Bearer guest token, if any.
function verifiedGuestId(req: Request): string | null {
  const header = req.headers.authorization
  const token = header && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
  const payload = verifyAccessToken(token)
  return payload?.guest ? payload.sub : null
}

const isGuestId = (id: string) => id.startsWith("guest-")

// `onGuestEnded` is called with a guest's id when the guest ends (logout, or
// sign-up as a registered user), so the socket layer can take that id offline
// straight away.
export function createAuthRouter(
  guestManager: GuestManager,
  onGuestEnded: (guestId: string) => void = () => {}
): express.Router {
  const router = express.Router()

  // A guest ends for good: no session, no record, offline at once.
  async function endGuest(guestId: string): Promise<void> {
    await revokeAllForUser(guestId)
    await guestManager.remove(guestId)
    onGuestEnded(guestId)
  }

  const resolveClaims: ClaimsResolver = async (userId) => {
    if (isGuestId(userId)) return (await guestManager.load(userId)) ? { role: "user", guest: true } : null
    return { role: await resolveRole(userId) }
  }

  router.post("/register", async (req, res) => {
    try {
      const { email, password, userName } = req.body ?? {}

      if (!userName || typeof userName !== "string") {
        return res.status(400).send({ error: "Username is required" })
      }
      const trimmedUserName = userName.trim()
      if (trimmedUserName.length < 3 || trimmedUserName.length > 20) {
        return res.status(400).send({ error: "Username must be between 3 and 20 characters" })
      }
      if (!/^[a-zA-Z0-9_]+$/.test(trimmedUserName)) {
        return res.status(400).send({ error: "Username can only contain letters, numbers, and underscores" })
      }

      const existingUserName = await User.findOne({ userName: trimmedUserName })
      if (existingUserName) {
        return res.status(400).send({ error: "Username is already taken" })
      }
      if (await emailTaken(email)) {
        return res.status(400).send({ error: EMAIL_TAKEN })
      }

      const country = getCountryFromRequest(req)
      const user = new User({ email, password, userName: trimmedUserName, country })
      await user.save()

      // Auto-login the new user by issuing a token pair.
      const body = await issueTokenPair(req, res, user._id.toString(), "user", {
        _id: user._id,
        email: user.email,
        userName: user.userName
      })
      res.status(201).send(body)
    } catch (error) {
      res.status(400).send(error)
    }
  })

  router.post("/register-guest", async (req, res) => {
    try {
      const { email, password, userName } = req.body ?? {}

      if (!userName || typeof userName !== "string") {
        return res.status(400).send({ error: "Username is required" })
      }
      const trimmedUserName = userName.trim()
      if (trimmedUserName.length < 3 || trimmedUserName.length > 20) {
        return res.status(400).send({ error: "Username must be between 3 and 20 characters" })
      }
      if (!/^[a-zA-Z0-9_]+$/.test(trimmedUserName)) {
        return res.status(400).send({ error: "Username can only contain letters, numbers, and underscores" })
      }

      const existingUserName = await User.findOne({ userName: trimmedUserName })
      if (existingUserName) {
        return res.status(400).send({ error: "Username is already taken" })
      }
      if (await emailTaken(email)) {
        return res.status(400).send({ error: EMAIL_TAKEN })
      }

      // The guest signing up, as proven by their guest access token (guest ids
      // are public, so an id in the body would prove nothing). Their stats come
      // from the server's record; `keepStats: false` starts the account fresh.
      const guestId = verifiedGuestId(req)
      const keepStats = req.body?.keepStats !== false
      const stats =
        guestId && keepStats && (await guestManager.load(guestId))
          ? guestManager.getStats(guestId)
          : { rating: 1000, wins: 0, losses: 0, draws: 0 }

      const country = getCountryFromRequest(req)
      const user = new User({
        email,
        password,
        userName: trimmedUserName,
        rating: stats.rating,
        wins: stats.wins,
        losses: stats.losses,
        draws: stats.draws,
        country
      })

      await user.save()

      // The guest is now this registered user: the guest ends.
      if (guestId) await endGuest(guestId)

      const body = await issueTokenPair(req, res, user._id.toString(), "user", {
        _id: user._id,
        email: user.email,
        userName: user.userName
      })
      res.status(201).send(body)
    } catch (error) {
      res.status(400).send(error)
    }
  })

  // passport verifies credentials only (session: false) — we issue tokens, not a
  // server-side session.
  router.post("/login", passport.authenticate("local", { session: false }), async (req, res) => {
    if (!req.user) {
      console.error("Login handler called but req.user is undefined")
      return res.status(401).send({ error: "Authentication failed" })
    }

    const { _id, email, userName, role } = req.user as any

    const body = await issueTokenPair(req, res, _id.toString(), role === "admin" ? "admin" : "user", {
      _id,
      email,
      userName
    })
    res.send(body)
  })

  // Exchange a valid refresh token (cookie for web, body for native) for a new
  // access token, rotating the refresh token.
  router.post("/auth/refresh", async (req, res) => {
    if (refuseForeignOrigin(req, res)) return
    const result = await rotateRefreshToken(presentedRefreshToken(req), resolveClaims)
    if (!result) {
      clearRefreshCookie(res)
      return res.status(401).send({ error: "Invalid refresh token" })
    }
    setRefreshCookie(res, result.refreshToken, { session: result.guest })
    res.send({
      accessToken: result.accessToken,
      ...(result.guest ? { guestId: result.userId } : {}),
      ...(wantsBodyToken(req) ? { refreshToken: result.refreshToken } : {})
    })
  })

  // Start a guest: a one-time player. The server picks the id (never the
  // client: guest ids are public) and the guest's session is a refresh token,
  // in a session cookie on web (gone when the browser closes) and in memory on
  // native. Resuming after a reload is a normal /auth/refresh.
  router.post("/auth/guest", async (req, res) => {
    if (refuseForeignOrigin(req, res)) return
    const guestId = await guestManager.create(getCountryFromRequest(req))
    const refreshToken = await issueRefreshToken(guestId)
    setRefreshCookie(res, refreshToken, { session: true })
    const accessToken = issueAccessToken({ sub: guestId, role: "user", guest: true })
    res.status(201).send({ guestId, accessToken, ...(wantsBodyToken(req) ? { refreshToken } : {}) })
  })

  // Token-based logout: revoke the refresh token and clear the cookie.
  router.post("/auth/logout", async (req, res) => {
    if (refuseForeignOrigin(req, res)) return
    const owner = await revokeRefreshToken(presentedRefreshToken(req))
    // A guest who logs out ends: nobody on this device can pick them up again.
    if (owner && isGuestId(owner)) await endGuest(owner)
    clearRefreshCookie(res)
    res.send({ message: "Logged out" })
  })

  router.get("/api/isAuthenticated", (req, res) => {
    const header = req.headers.authorization
    const token = header && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
    res.json({ isAuthenticated: !!verifyAccessToken(token) })
  })

  router.get("/api/currentUserData", requireAuth, async (req: Request, res: Response) => {
    const id = (req.user as any)?._id
    // Guests: their stats come from the server's record, like a user's.
    if (typeof id === "string" && isGuestId(id)) {
      if (!(await guestManager.load(id))) return res.status(404).send({ error: "User not found" })
      return res.json({
        userId: id,
        guest: true,
        email: null,
        userName: guestDisplayName(id),
        ...guestManager.getStats(id),
        country: guestManager.getCountry(id)
      })
    }
    if (req.user && (req.user as any)._id) {
      const user = await User.findById((req.user as any)._id, "email userName rating wins losses draws country").lean()
      if (user) {
        res.json({
          userId: user._id,
          email: user.email,
          userName: user.userName,
          rating: user.rating || 1000,
          wins: user.wins || 0,
          losses: user.losses || 0,
          draws: user.draws || 0,
          country: user.country || null
        })
      } else {
        res.status(404).send({ error: "User not found" })
      }
    } else {
      res.status(404).send({ error: "User not found" })
    }
  })

  return router
}
