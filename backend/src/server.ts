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
import { getCountryFromRequest } from "./utils"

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
    methods: ["GET", "POST", "DELETE", "PUT", "OPTIONS"], // Include all HTTP methods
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

async function isAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    return res.status(401).send("Unauthorized")
  }

  try {
    const user = await User.findById(req.user._id)
    if (!user || user.role !== "admin") {
      return res.status(403).send("Forbidden")
    }
    next()
  } catch (error) {
    res.status(500).send("Server error")
  }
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
    // All stats from guestStats could be manipulated in localStorage
    let verifiedRating = 1000
    let verifiedWins = 0
    let verifiedLosses = 0
    let verifiedDraws = 0

    if (guestStats?.guestId) {
      // Get the verified stats from WebSocketManager
      const backendStats = wsManager.getGuestStats(guestStats.guestId)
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
      wsManager.clearGuestData(guestStats.guestId)
    }

    res.status(201).send({ user: { _id: user._id, email: user.email, userName: user.userName } })
  } catch (error) {
    res.status(400).send(error)
  }
})

module.exports = router

router.post("/login", passport.authenticate("local"), (req, res) => {
  if (!req.user) {
    console.error("Login handler called but req.user is undefined")
    return res.status(401).send({ error: "Authentication failed" })
  }

  const { _id, email, userName } = req.user // Destructure the user object to get only the fields you want

  // Force session modification to trigger Set-Cookie header
  req.session.lastActivity = Date.now()

  console.log("Login successful, session ID:", req.sessionID)
  console.log("Is authenticated:", req.isAuthenticated())
  console.log("Response headers:", res.getHeaders())
  // Don't set onlineUsers here - it will be set when socket connects
  res.send({ user: { _id, email, userName } }) // Send only the selected fields
})

app.get("/logout", async (req, res) => {
  if (!req.user) {
    console.log("Logout called but user is not authenticated")
    req.session.destroy((err: any) => {
      if (err) {
        console.error("Error destroying session:", err)
      }
    })
    return res.send({ message: "Logged out" })
  }

  const { _id } = req.user // Destructure the user object to get the user ID
  console.log(`Logout called for user ID: ${_id}`)

  onlineUsers.delete(_id) // Set the offline status of the user
  console.log(`User ${_id} removed from onlineUsers. Current online users:`, Array.from(onlineUsers.keys()))

  // Broadcast updated online users list to all connected users
  try {
    const onlineUserIds = Array.from(onlineUsers.keys())
    // Filter out guest users (they don't exist in the database)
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

app.get("/api/isAuthenticated", (req, res) => {
  if (req.isAuthenticated()) {
    res.json({ isAuthenticated: true })
  } else {
    res.json({ isAuthenticated: false })
  }
})

app.get("/api/currentUserData", isAuthenticated, async (req: Request, res: Response) => {
  if (req.user && req.user._id) {
    // Fetch fresh user data from DB to get latest stats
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

  // Separate guests and registered users
  const guestIds = availableUserIds.filter((id) => id.startsWith("guest-"))
  const realUserIds = availableUserIds.filter((id) => !id.startsWith("guest-"))

  // Fetch registered users from database
  const registeredUsers = await User.find({ _id: { $in: realUserIds } }, "email rating country").lean()

  // Create guest user objects (no DB)
  const guestUsers = guestIds.map((guestId) => ({
    _id: guestId,
    email: `Guest-${guestId.slice(-6)}`,
    rating: wsManager.getGuestRating(guestId),
    country: wsManager.getGuestCountry(guestId)
  }))

  // Combine both
  const allUsers = [...registeredUsers, ...guestUsers]

  console.log("[GET ONLINE USERS] Returning:", {
    totalAvailable: allUsers.length,
    registeredCount: registeredUsers.length,
    guestCount: guestUsers.length,
    users: allUsers.map((u) => ({ id: u._id, email: u.email }))
  })

  res.json({ onlineUsers: allUsers })
})

// COUNTRY SETTINGS
const ISO_COUNTRY_CODES = new Set([
  "AF","AX","AL","DZ","AS","AD","AO","AI","AQ","AG","AR","AM","AW","AU","AT","AZ",
  "BS","BH","BD","BB","BY","BE","BZ","BJ","BM","BT","BO","BQ","BA","BW","BV","BR",
  "IO","BN","BG","BF","BI","CV","KH","CM","CA","KY","CF","TD","CL","CN","CX","CC",
  "CO","KM","CG","CD","CK","CR","CI","HR","CU","CW","CY","CZ","DK","DJ","DM","DO",
  "EC","EG","SV","GQ","ER","EE","SZ","ET","FK","FO","FJ","FI","FR","GF","PF","TF",
  "GA","GM","GE","DE","GH","GI","GR","GL","GD","GP","GU","GT","GG","GN","GW","GY",
  "HT","HM","VA","HN","HK","HU","IS","IN","ID","IR","IQ","IE","IM","IL","IT","JM",
  "JP","JE","JO","KZ","KE","KI","KP","KR","KW","KG","LA","LV","LB","LS","LR","LY",
  "LI","LT","LU","MO","MG","MW","MY","MV","ML","MT","MH","MQ","MR","MU","YT","MX",
  "FM","MD","MC","MN","ME","MS","MA","MZ","MM","NA","NR","NP","NL","NC","NZ","NI",
  "NE","NG","NU","NF","MK","MP","NO","OM","PK","PW","PS","PA","PG","PY","PE","PH",
  "PN","PL","PT","PR","QA","RE","RO","RU","RW","BL","SH","KN","LC","MF","PM","VC",
  "WS","SM","ST","SA","SN","RS","SC","SL","SG","SX","SK","SI","SB","SO","ZA","GS",
  "SS","ES","LK","SD","SR","SJ","SE","CH","SY","TW","TJ","TZ","TH","TL","TG","TK",
  "TO","TT","TN","TR","TM","TC","TV","UG","UA","AE","GB","US","UM","UY","UZ","VU",
  "VE","VN","VG","VI","WF","EH","YE","ZM","ZW"
])

app.put("/api/settings/country", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const { country } = req.body
    if (!country || !ISO_COUNTRY_CODES.has(country)) {
      return res.status(400).send({ error: "Invalid country code" })
    }
    await User.findByIdAndUpdate(req.user._id, { country })
    res.json({ country })
  } catch (error) {
    console.error("Error updating country:", error)
    res.status(500).send({ error: "Failed to update country" })
  }
})

app.get("/api/passports", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.user._id, "passports").lean()
    if (user) {
      res.json({ passports: user.passports || [] })
    } else {
      res.status(404).send({ error: "User not found" })
    }
  } catch (error) {
    console.error("Error fetching passports:", error)
    res.status(500).send({ error: "Failed to fetch passports" })
  }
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

// ========== TEST-ONLY ENDPOINTS (disabled in production) ==========
const testRouter = express.Router()

testRouter.use((_req, res, next) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(404).send({ error: "Not found" })
  }
  next()
})

testRouter.post("/deleteUser", async (req: Request, res: Response) => {
  const { email } = req.body
  if (!email) return res.status(400).send({ error: "email is required" })
  await User.deleteOne({ email })
  res.send({ message: `Deleted user ${email}` })
})

// Creates or updates a user and cleans up any active game state
testRouter.post("/seedUser", async (req: Request, res: Response) => {
  const { email, userName, password, rating, wins, losses, draws } = req.body

  if (!email || !password || !userName) {
    return res.status(400).send({ error: "email, userName, and password are required" })
  }

  try {
    let user = await User.findOne({ email })
    if (user) {
      if (rating !== undefined) user.rating = rating
      if (wins !== undefined) user.wins = wins
      if (losses !== undefined) user.losses = losses
      if (draws !== undefined) user.draws = draws
      if (userName) user.userName = userName
      if (password) user.password = password
      await user.save()
    } else {
      user = new User({
        email,
        userName,
        password,
        rating: rating ?? 1000,
        wins: wins ?? 0,
        losses: losses ?? 0,
        draws: draws ?? 0
      })
      await user.save()
    }

    // Remove user from any active games
    const userId = user._id.toString()
    for (const gameId of Object.keys(games)) {
      const game = games[gameId]
      if (game.player1.id === userId || game.player2.id === userId) {
        if (game.turnTimer) {
          clearTimeout(game.turnTimer)
        }
        delete games[gameId]
      }
    }

    res.send({ message: `Seeded user ${email}`, userId: user._id })
  } catch (error) {
    console.error("Error in seedUser:", error)
    res.status(500).send({ error: "Failed to seed user" })
  }
})

testRouter.post("/updateGameState", async (req: Request, res: Response) => {
  const { gameId, gameState } = req.body

  if (!gameId || !gameState) {
    return res.status(400).send({ error: "Game ID and game state are required" })
  }

  const game = games[gameId]
  if (!game) {
    return res.status(404).send({ error: "Game not found" })
  }

  Object.assign(game, gameState)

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

app.use("/api/test", testRouter)

// ADMIN ENDPOINTS
app.get("/api/admin/check", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.user._id)
    res.json({ isAdmin: user?.role === "admin" })
  } catch (error) {
    console.error("Error checking admin status:", error)
    res.status(500).send({ error: "Failed to check admin status" })
  }
})

app.get("/api/admin/users", isAdmin, async (req: Request, res: Response) => {
  try {
    const users = await User.find({}, "-password").sort({ rating: -1 }).lean()
    res.json({ users, count: users.length })
  } catch (error) {
    console.error("Error fetching users:", error)
    res.status(500).send({ error: "Failed to fetch users" })
  }
})

app.get("/api/admin/users/:userId", isAdmin, async (req: Request, res: Response) => {
  const { userId } = req.params

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).send({ error: "Invalid user ID format" })
  }

  try {
    const user = await User.findById(userId, "-password").lean()
    if (!user) {
      return res.status(404).send({ error: "User not found" })
    }
    res.json({ user })
  } catch (error) {
    console.error("Error fetching user:", error)
    res.status(500).send({ error: "Failed to fetch user" })
  }
})

// WORD LOOKUP
app.get("/api/word/:word", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const word = req.params.word.toLowerCase()
    const found = await Word.findOne({ word })
    if (!found) {
      res.json({ exists: false, word })
      return
    }
    res.json({ exists: true, word, description: found.description })
  } catch (error) {
    res.status(500).json({ error: "Failed to look up word" })
  }
})

// WORD MANAGEMENT
app.get("/api/admin/words", isAdmin, async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1
    const limit = parseInt(req.query.limit as string) || 50
    const search = (req.query.search as string) || ""

    const skip = (page - 1) * limit

    // Build search query
    const query = search ? { word: { $regex: search, $options: "i" } } : {}

    // Get total count for pagination
    const totalWords = await Word.countDocuments(query)

    // Fetch words with pagination
    const words = await Word.find(query).sort({ word: 1 }).skip(skip).limit(limit).lean()

    res.json({
      words,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(totalWords / limit),
        totalWords,
        limit
      }
    })
  } catch (error) {
    console.error("Error fetching words:", error)
    res.status(500).send({ error: "Failed to fetch words" })
  }
})

app.post("/api/admin/words", isAdmin, async (req: Request, res: Response) => {
  try {
    const { word, description } = req.body

    if (!word || !description) {
      return res.status(400).send({ error: "Word and description are required" })
    }

    // Check if word already exists
    const existingWord = await Word.findOne({ word: word.toLowerCase() })
    if (existingWord) {
      return res.status(400).send({ error: "Word already exists in database" })
    }

    // Create new word
    const newWord = new Word({
      word: word.toLowerCase(),
      description
    })

    await newWord.save()
    res.status(201).json({ word: newWord })
  } catch (error) {
    console.error("Error adding word:", error)
    res.status(500).send({ error: "Failed to add word" })
  }
})

app.delete("/api/admin/words/:wordId", isAdmin, async (req: Request, res: Response) => {
  const { wordId } = req.params

  if (!mongoose.Types.ObjectId.isValid(wordId)) {
    return res.status(400).send({ error: "Invalid word ID format" })
  }

  try {
    const deletedWord = await Word.findByIdAndDelete(wordId)
    if (!deletedWord) {
      return res.status(404).send({ error: "Word not found" })
    }
    res.json({ message: "Word deleted successfully", word: deletedWord })
  } catch (error) {
    console.error("Error deleting word:", error)
    res.status(500).send({ error: "Failed to delete word" })
  }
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
