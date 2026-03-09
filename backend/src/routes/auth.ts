import express, { Request, Response } from "express"
import User from "../../models/User"
import { onlineUsers } from "../state"
import { getCountryFromRequest } from "../utils"
import { isAuthenticated } from "../middleware/auth"
import { Server as SocketIOServer } from "socket.io"
import GuestManager from "../GuestManager"

const passport = require("passport")

export function createAuthRouter(io: SocketIOServer, guestManager: GuestManager): express.Router {
  const router = express.Router()

  router.post("/register", async (req, res) => {
    try {
      const { email, password, userName } = req.body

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

      const country = getCountryFromRequest(req)
      const user = new User({ email, password, userName: trimmedUserName, country })
      await user.save()
      res.status(201).send({ user })
    } catch (error) {
      res.status(400).send(error)
    }
  })

  router.post("/register-guest", async (req, res) => {
    try {
      const { email, password, userName, guestStats } = req.body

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

      // Security: Use backend's verified stats instead of trusting client
      let verifiedRating = 1000
      let verifiedWins = 0
      let verifiedLosses = 0
      let verifiedDraws = 0

      if (guestStats?.guestId) {
        const backendStats = guestManager.getStats(guestStats.guestId)
        verifiedRating = backendStats.rating
        verifiedWins = backendStats.wins
        verifiedLosses = backendStats.losses
        verifiedDraws = backendStats.draws

        console.log(`Guest registration - guestId: ${guestStats.guestId}`)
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

      // Clear guest data from backend after successful registration
      if (guestStats?.guestId) {
        guestManager.clearData(guestStats.guestId)
      }

      res.status(201).send({ user: { _id: user._id, email: user.email, userName: user.userName } })
    } catch (error) {
      res.status(400).send(error)
    }
  })

  router.post("/login", passport.authenticate("local"), (req, res) => {
    if (!req.user) {
      console.error("Login handler called but req.user is undefined")
      return res.status(401).send({ error: "Authentication failed" })
    }

    const { _id, email, userName } = req.user

    // Force session modification to trigger Set-Cookie header
    req.session.lastActivity = Date.now()

    console.log("Login successful, session ID:", req.sessionID)
    console.log("Is authenticated:", req.isAuthenticated())
    console.log("Response headers:", res.getHeaders())
    res.send({ user: { _id, email, userName } })
  })

  router.get("/logout", async (req, res) => {
    if (!req.user) {
      console.log("Logout called but user is not authenticated")
      req.session.destroy((err: any) => {
        if (err) {
          console.error("Error destroying session:", err)
        }
      })
      return res.send({ message: "Logged out" })
    }

    const { _id } = req.user
    console.log(`Logout called for user ID: ${_id}`)

    onlineUsers.delete(_id)
    console.log(`User ${_id} removed from onlineUsers. Current online users:`, Array.from(onlineUsers.keys()))

    // Broadcast updated online users list to all connected users
    try {
      const onlineUserIds = Array.from(onlineUsers.keys())
      const realUserIds = onlineUserIds.filter((id) => !id.startsWith("guest-"))
      const users = await User.find({ _id: { $in: realUserIds } }, "email").lean()
      console.log(`Broadcasting online users update to ${onlineUsers.size} connected users`)

      onlineUsers.forEach((socketId) => {
        io.to(socketId).emit("online-users-update", { onlineUsers: users })
      })
    } catch (error) {
      console.error("Error broadcasting online users on logout:", error)
    }

    req.logout((err) => {
      if (err) {
        console.error("Error during logout:", err)
        return res.status(500).send({ error: "Failed to logout" })
      }
      console.log(`Logout successful for user ${_id}`)
      res.send({ message: "Logged out" })
    })
  })

  router.get("/api/isAuthenticated", (req, res) => {
    if (req.isAuthenticated()) {
      res.json({ isAuthenticated: true })
    } else {
      res.json({ isAuthenticated: false })
    }
  })

  router.get("/api/currentUserData", isAuthenticated, async (req: Request, res: Response) => {
    if (req.user && req.user._id) {
      const user = await User.findById(req.user._id, "email userName rating wins losses draws country").lean()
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
