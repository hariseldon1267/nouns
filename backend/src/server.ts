import * as sessionTypes from "./types/express-session-types"

import mongoose, { ConnectOptions } from "mongoose"
import User from "../models/User"
import Word from "../models/Word"
import Game from "../models/Game"
import { onlineUsers, games } from "./state"
import express, { Request, Response, NextFunction } from "express"
import cors from "cors"
import http from "http"
import path from "path"
import { Server as SocketIOServer, Socket } from "socket.io"
import WebSocketManager from "./WebSocketManager"

const passport = require("passport")
const session = require("express-session")
const MongoStore = require("connect-mongo")
const router = express.Router()

const app = express()
const port = process.env.PORT || 4000
const httpServer = http.createServer(app)

app.use(express.json())
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST", "OPTIONS"], // Include OPTIONS method
    credentials: true
  })
)

// WORDS
const WordPOS = require("wordpos")
const wordpos = new WordPOS()
async function isNoun(word) {
  return await wordpos.isNoun(word)
}

// ============ SESSION ============ //
app.use(
  session({
    secret: process.env.SESSION_SECRET || "your-secret-key-change-in-production",
    resave: false,
    saveUninitialized: true, // Force session save
    proxy: process.env.NODE_ENV === "production", // Trust reverse proxy (Cloudflare)
    store:
      process.env.NODE_ENV === "production"
        ? MongoStore.create({
            mongoUrl: process.env.MONGODB_URI
          })
        : undefined,
    cookie: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      sameSite: "lax"
    }
  })
)

app.use(passport.initialize())
app.use(passport.session())

require("./passportConfig")

function isAuthenticated(req: Request, res: Response, next: NextFunction) {
  if (req.isAuthenticated()) {
    return next()
  }
  res.status(401).send("Unauthorized")
}

app.use("/", router)

// ============ DB CONNECTION ============ //
mongoose
  .connect(process.env.MONGODB_URI || "mongodb://localhost:27017/mygame", {
    useNewUrlParser: true,
    useUnifiedTopology: true
  } as ConnectOptions)
  .then(() => {
    console.log("Connected to the MongoDB database")
  })
  .catch((error) => {
    console.error("Failed to connect to the MongoDB database:", error)
  })

// ============ HTTP ROUTES ============ //

// AUTH

router.post("/register", async (req, res) => {
  try {
    const user = new User(req.body)
    await user.save()
    res.status(201).send({ user })
  } catch (error) {
    res.status(400).send(error)
  }
})

router.post("/register-guest", async (req, res) => {
  try {
    const { email, password, guestStats } = req.body

    // Validate guest stats
    if (!guestStats) {
      return res.status(400).send({ error: "Guest stats are required" })
    }

    // Create user with guest stats
    const user = new User({
      email,
      password,
      rating: guestStats.rating || 1000,
      wins: guestStats.wins || 0,
      losses: guestStats.losses || 0,
      draws: guestStats.draws || 0
    })

    await user.save()
    res.status(201).send({ user: { _id: user._id, email: user.email } })
  } catch (error) {
    res.status(400).send(error)
  }
})

module.exports = router

router.post("/login", passport.authenticate("local"), (req, res) => {
  const { _id, email } = req.user // Destructure the user object to get only the fields you want

  // Force session modification to trigger Set-Cookie header
  req.session.lastActivity = Date.now()

  console.log("Login successful, session ID:", req.sessionID)
  console.log("Is authenticated:", req.isAuthenticated())
  console.log("Response headers:", res.getHeaders())
  // Don't set onlineUsers here - it will be set when socket connects
  res.send({ user: { _id, email } }) // Send only the selected fields
})

app.get("/logout", async (req, res) => {
  const { _id } = req.user // Destructure the user object to get the user ID
  console.log(`Logout called for user ID: ${_id}`)

  onlineUsers.delete(_id) // Set the offline status of the user
  console.log(`User ${_id} removed from onlineUsers. Current online users:`, Array.from(onlineUsers.keys()))

  // Broadcast updated online users list to all connected users
  try {
    const onlineUserIds = Array.from(onlineUsers.keys())
    // Filter out guest users (they don't exist in the database)
    const realUserIds = onlineUserIds.filter(id => !id.startsWith('guest-'))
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

app.get("/api/isAuthenticated", (req, res) => {
  if (req.isAuthenticated()) {
    res.json({ isAuthenticated: true })
  } else {
    res.json({ isAuthenticated: false })
  }
})

app.get("/api/currentUserData", isAuthenticated, (req: Request, res: Response) => {
  if (req.user && req.user._id) {
    res.json({
      userId: req.user._id,
      email: req.user.email
      // Add more fields as needed
    })
  } else {
    res.status(404).send({ error: "User not found" })
  }
})

// ONLINE USERS

app.get("/api/getOnlineUsers", isAuthenticated, async (req, res) => {
  // Convert the Map to an array of online user IDs
  const onlineUserIds = Array.from(onlineUsers.keys())

  // Get user IDs that are currently in games
  const usersInGames = new Set<string>()
  Object.values(games).forEach((game) => {
    usersInGames.add(game.player1.id)
    usersInGames.add(game.player2.id)
  })

  // Filter out users who are currently in games
  const availableUserIds = onlineUserIds.filter((userId) => !usersInGames.has(userId))

  // Filter out guest users (they don't exist in the database)
  const realUserIds = availableUserIds.filter(id => !id.startsWith('guest-'))

  // Fetch the usernames or emails based on the available user IDs
  const users = await User.find({ _id: { $in: realUserIds } }, "email") // This will fetch only the email field for the available users

  res.json({ onlineUsers: users })
})

// GAME STATE
app.get("/api/getCurrentGameState", isAuthenticated, async (req: Request, res: Response) => {
  console.log("Received request for /api/getCurrentGameState")

  if (!req.user || !req.user._id) {
    console.log("No user ID found in request")
    return res.status(401).send({ error: "Unauthorized" })
  }

  const userId = req.user._id.toString()
  console.log(`User ID: ${userId}`)

  console.log("Current games:", JSON.stringify(games, null, 2))

  const gameEntry = Object.entries(games).find(
    ([, game]) => game.player1.id.toString() === userId || game.player2.id.toString() === userId
  )
  console.log("Found game entry:", gameEntry)

  if (gameEntry) {
    const [gameId, game] = gameEntry
    const sanitizedGame = sanitizeGame(game)
    console.log("Sanitized game state:", JSON.stringify(sanitizedGame, null, 2)) // Add this log
    res.json({ game: { ...sanitizedGame, gameId } }) // Include gameId in the response
  } else {
    res.status(404).send({ error: "No active game found for this user." })
  }
})

// Helper function to remove circular references before emitting
function sanitizeGame(game: any): any {
  console.log("Sanitizing game state:", game) // Log before sanitization
  const sanitizedGame = { ...game }
  delete sanitizedGame.turnTimer // Remove the turnTimer to avoid circular reference issues
  console.log("Sanitized game state:", sanitizedGame) // Log after sanitization
  return sanitizedGame
}

app.post("/api/test/updateGameState", async (req: Request, res: Response) => {
  const { gameId, gameState } = req.body

  if (!gameId || !gameState) {
    return res.status(400).send({ error: "Game ID and game state are required" })
  }

  // Ensure the game exists
  const game = games[gameId]
  if (!game) {
    return res.status(404).send({ error: "Game not found" })
  }

  // Update the game state
  Object.assign(game, gameState)

  // Notify players about the updated game state
  const player1SocketId = onlineUsers.get(game.player1.id)
  const player2SocketId = onlineUsers.get(game.player2.id)

  if (player1SocketId) {
    io.to(player1SocketId).emit("game-state-update", game)
  }
  if (player2SocketId) {
    io.to(player2SocketId).emit("game-state-update", game)
  }

  res.send({ message: "Game state updated", game })
})

// WEBSOCKETS
const wsManager = new WebSocketManager(httpServer)
const io = wsManager.getIoInstance()

// DEBUGGING
app.get("/api/debug/games", (req: Request, res: Response) => {
  res.json(games)
})

// Serve static files from frontend build
if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.join(__dirname, "../../../frontend/out")))

  // Catch all handler: send back frontend's index.html file
  app.get("*", (req, res) => {
    res.sendFile(path.join(__dirname, "../../../frontend/out/index.html"))
  })
}

httpServer.listen(port, () => {
  console.log(`Server is running on port ${port}`)
})
