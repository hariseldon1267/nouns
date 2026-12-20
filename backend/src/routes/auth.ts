import express, { Request, Response } from "express"
import User from "../../models/User"
import { onlineUsers } from "../state"
import { getCountryFromRequest } from "../utils"
import { requireAuth } from "../middleware/auth"
import { Server as SocketIOServer } from "socket.io"
import GuestManager from "../GuestManager"
import { issueAccessToken, verifyAccessToken, issueGuestToken, REFRESH_TTL_DAYS, AccessTokenPayload } from "../auth/tokens"
import { issueRefreshToken, rotateRefreshToken, revokeRefreshToken } from "../auth/refreshTokenService"
import { toPublicOnlineUser } from "../publicPayloads"

const passport = require("passport")

const REFRESH_COOKIE = "refreshToken"

// Web stores the refresh token in an httpOnly cookie (XSS-safe). Native clients
// ignore the cookie and read the token from the JSON body instead.
function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: "/"
  })
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: "/" })
}

async function resolveRole(userId: string): Promise<"user" | "admin"> {
  const user = await User.findById(userId, "role").lean()
  return user?.role === "admin" ? "admin" : "user"
}

// Issue a token pair, set the web cookie, and return the body shape both web and
// native clients consume.
async function issueTokenPair(res: Response, userId: string, role: "user" | "admin", user: any) {
  const payload: AccessTokenPayload = { sub: userId, role }
  const accessToken = issueAccessToken(payload)
  const refreshToken = await issueRefreshToken(userId)
  setRefreshCookie(res, refreshToken)
  return { user, accessToken, refreshToken }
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

// `onGuestConverted` is called with the old guest id after a guest signs up, so
// the socket layer can take that id offline straight away.
export function createAuthRouter(
  io: SocketIOServer,
  guestManager: GuestManager,
  onGuestConverted: (guestId: string) => void = () => {}
): express.Router {
  const router = express.Router()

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
      const body = await issueTokenPair(res, user._id.toString(), "user", {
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
      const { email, password, userName, guestStats } = req.body ?? {}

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

      // Security: Use backend's verified stats instead of trusting client
      let verifiedRating = 1000
      let verifiedWins = 0
      let verifiedLosses = 0
      let verifiedDraws = 0

      // The guest signing up, as proven by their guest token. Guest ids are public
      // (the online list shows them), so the id in the body is never trusted on
      // its own: that would let anyone claim another guest's stats.
      const guestId = verifiedGuestId(req)
      const keepStats = !!guestStats?.guestId && guestStats.guestId === guestId
      if (guestStats?.guestId && !keepStats) {
        console.warn(`Guest registration: ignoring stats for ${guestStats.guestId}, no matching guest token`)
      }

      if (keepStats && guestId) {
        const backendStats = guestManager.getStats(guestId)
        verifiedRating = backendStats.rating
        verifiedWins = backendStats.wins
        verifiedLosses = backendStats.losses
        verifiedDraws = backendStats.draws

        console.log(`Guest registration - guestId: ${guestId}`)
        console.log(
          `  Verified (backend): rating=${verifiedRating}, W/L/D=${verifiedWins}/${verifiedLosses}/${verifiedDraws}`
        )
        console.log(
          `  Claimed (client): rating=${guestStats.rating}, W/L/D=${guestStats.wins}/${guestStats.losses}/${guestStats.draws}`
        )

        if (
          verifiedRating !== guestStats.rating ||
          verifiedWins !== guestStats.wins ||
          verifiedLosses !== guestStats.losses ||
          verifiedDraws !== guestStats.draws
        ) {
          console.warn(`⚠️ CLIENT STATS MISMATCH DETECTED - possible manipulation attempt!`)
        }
      }

      const country = getCountryFromRequest(req)
      const user = new User({
        email,
        password,
        userName: trimmedUserName,
        rating: verifiedRating,
        wins: verifiedWins,
        losses: verifiedLosses,
        draws: verifiedDraws,
        country
      })

      await user.save()

      // The guest is now this registered user: drop the guest's record and take
      // the guest id offline right away.
      if (guestId) {
        guestManager.clearData(guestId)
        onGuestConverted(guestId)
      }

      const body = await issueTokenPair(res, user._id.toString(), "user", {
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

    const body = await issueTokenPair(res, _id.toString(), role === "admin" ? "admin" : "user", {
      _id,
      email,
      userName
    })
    res.send(body)
  })

  // Exchange a valid refresh token (cookie for web, body for native) for a new
  // access token, rotating the refresh token.
  router.post("/auth/refresh", async (req, res) => {
    const presented = req.cookies?.[REFRESH_COOKIE] || req.body?.refreshToken
    const result = await rotateRefreshToken(presented, resolveRole)
    if (!result) {
      clearRefreshCookie(res)
      return res.status(401).send({ error: "Invalid refresh token" })
    }
    setRefreshCookie(res, result.refreshToken)
    res.send({ accessToken: result.accessToken, refreshToken: result.refreshToken })
  })

  // Mint a token for a guest so the socket layer can verify them like any other
  // client. Guests are anonymous/ephemeral, so this only requires a guest id
  // (the security goal is preventing impersonation of registered users).
  router.post("/auth/guest-token", (req, res) => {
    const { guestId } = req.body ?? {}
    if (!guestId || typeof guestId !== "string" || !guestId.startsWith("guest-")) {
      return res.status(400).send({ error: "Valid guestId required" })
    }
    res.send({ token: issueGuestToken(guestId) })
  })

  // Token-based logout: revoke the refresh token and clear the cookie.
  router.post("/auth/logout", async (req, res) => {
    const presented = req.cookies?.[REFRESH_COOKIE] || req.body?.refreshToken
    await revokeRefreshToken(presented)
    clearRefreshCookie(res)
    res.send({ message: "Logged out" })
  })

  // Legacy logout endpoint, now token-based. The canonical path is
  // POST /auth/logout; this is kept for older clients. It revokes the refresh
  // token and best-effort cleans up the online-users list for the bearer.
  router.get("/logout", async (req, res) => {
    await revokeRefreshToken(req.cookies?.[REFRESH_COOKIE] || req.body?.refreshToken)
    clearRefreshCookie(res)

    const header = req.headers.authorization
    const token = header && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
    const payload = verifyAccessToken(token)

    if (payload && !payload.guest) {
      const userId = payload.sub
      onlineUsers.delete(userId)

      try {
        const realUserIds = Array.from(onlineUsers.keys()).filter((id) => !id.startsWith("guest-"))
        // Public fields only: every online player receives this list.
        const users = (await User.find({ _id: { $in: realUserIds } }, "userName rating country").lean()).map(
          toPublicOnlineUser
        )
        onlineUsers.forEach((socketId) => {
          io.to(socketId).emit("online-users-update", { onlineUsers: users })
        })
      } catch (error) {
        console.error("Error broadcasting online users on logout:", error)
      }
    }

    res.send({ message: "Logged out" })
  })

  router.get("/api/isAuthenticated", (req, res) => {
    const header = req.headers.authorization
    const token = header && header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
    res.json({ isAuthenticated: !!verifyAccessToken(token) })
  })

  router.get("/api/currentUserData", requireAuth, async (req: Request, res: Response) => {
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
