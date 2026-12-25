import mongoose from "mongoose"
import User from "../models/User"
import Word from "../models/Word"
import { onlineUsers, games } from "./state"
import express, { Request, Response } from "express"
import cors from "cors"
import { allowedOrigins } from "./origins"
import http from "http"
import path from "path"
import WebSocketManager from "./WebSocketManager"
import { isAuthenticated } from "./middleware/auth"
import { createAuthRouter } from "./routes/auth"
import adminRouter from "./routes/admin"
import { serveWebEnabled, testRoutesEnabled } from "./runtimeFlags"
import { inlineScriptHashes, securityHeaders } from "./securityHeaders"
import { logger } from "./logger"
import { errorHandler } from "./errorHandler"
import { guestDisplayName, toPublicGame, toPublicOnlineUser } from "./publicPayloads"
import type { CurrentGameStateResponse } from "./contracts/payloads"
import { installShutdown } from "./shutdown"

const passport = require("passport")
const cookieParser = require("cookie-parser")

const app = express()
const port = process.env.PORT || 4000
const httpServer = http.createServer(app)
// Where the Expo web export is served from (see the bottom of this file).
const webRoot = process.env.WEB_ROOT || path.join(__dirname, "../../../mobile/dist")

// CSP and friends on every response; the CSP allows the export's inline script
// by its hash, read from the built files now (see securityHeaders.ts).
app.use(securityHeaders(serveWebEnabled() ? inlineScriptHashes(webRoot) : []))
app.use(express.json())
app.use(cookieParser())
// Cross-origin browsers allowed in (see origins.ts); production web is same-origin.
app.use(
  cors({
    origin: allowedOrigins(),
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

// ============ AUTH ============ //
// Token-based auth (see src/auth + routes/auth). passport.initialize() is kept
// only so the LocalStrategy can verify credentials on /login; there is no
// server-side session.
app.use(passport.initialize())

require("./passportConfig")

// ============ DB CONNECTION ============ //
mongoose
  .connect(process.env.MONGODB_URI || "mongodb://localhost:27017/mygame")
  .then(() => {
    console.log("Connected to the MongoDB database")
  })
  .catch((error) => {
    console.error("Failed to connect to the MongoDB database:", error)
  })

// ============ WEBSOCKETS (init early so routes can reference wsManager) ============ //
const wsManager = new WebSocketManager(httpServer)
const io = wsManager.getIoInstance()

// ============ HTTP ROUTES ============ //

// AUTH ROUTES
app.use(
  "/",
  createAuthRouter(wsManager.getGuestManager(), (guestId) => wsManager.dropEndedGuest(guestId))
)

// ADMIN ROUTES
app.use("/api/admin", adminRouter)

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
  // Public fields only: this list describes other players, so never the email.
  const registeredUsers = (
    await User.find({ _id: { $in: realUserIds } }, "userName rating country").lean()
  ).map(toPublicOnlineUser)

  // Create guest user objects (no DB)
  const guestUsers = guestIds.map((guestId) =>
    toPublicOnlineUser({
      _id: guestId,
      userName: guestDisplayName(guestId),
      rating: wsManager.getGuestRating(guestId),
      country: wsManager.getGuestCountry(guestId)
    })
  )

  // Combine both
  const allUsers = [...registeredUsers, ...guestUsers]

  logger.debug(
    `[GET ONLINE USERS] ${allUsers.length} available (${registeredUsers.length} registered, ${guestUsers.length} guests)`
  )

  res.json({ onlineUsers: allUsers })
})

// COUNTRY SETTINGS
const ISO_COUNTRY_CODES = new Set([
  "AF",
  "AX",
  "AL",
  "DZ",
  "AS",
  "AD",
  "AO",
  "AI",
  "AQ",
  "AG",
  "AR",
  "AM",
  "AW",
  "AU",
  "AT",
  "AZ",
  "BS",
  "BH",
  "BD",
  "BB",
  "BY",
  "BE",
  "BZ",
  "BJ",
  "BM",
  "BT",
  "BO",
  "BQ",
  "BA",
  "BW",
  "BV",
  "BR",
  "IO",
  "BN",
  "BG",
  "BF",
  "BI",
  "CV",
  "KH",
  "CM",
  "CA",
  "KY",
  "CF",
  "TD",
  "CL",
  "CN",
  "CX",
  "CC",
  "CO",
  "KM",
  "CG",
  "CD",
  "CK",
  "CR",
  "CI",
  "HR",
  "CU",
  "CW",
  "CY",
  "CZ",
  "DK",
  "DJ",
  "DM",
  "DO",
  "EC",
  "EG",
  "SV",
  "GQ",
  "ER",
  "EE",
  "SZ",
  "ET",
  "FK",
  "FO",
  "FJ",
  "FI",
  "FR",
  "GF",
  "PF",
  "TF",
  "GA",
  "GM",
  "GE",
  "DE",
  "GH",
  "GI",
  "GR",
  "GL",
  "GD",
  "GP",
  "GU",
  "GT",
  "GG",
  "GN",
  "GW",
  "GY",
  "HT",
  "HM",
  "VA",
  "HN",
  "HK",
  "HU",
  "IS",
  "IN",
  "ID",
  "IR",
  "IQ",
  "IE",
  "IM",
  "IL",
  "IT",
  "JM",
  "JP",
  "JE",
  "JO",
  "KZ",
  "KE",
  "KI",
  "KP",
  "KR",
  "KW",
  "KG",
  "LA",
  "LV",
  "LB",
  "LS",
  "LR",
  "LY",
  "LI",
  "LT",
  "LU",
  "MO",
  "MG",
  "MW",
  "MY",
  "MV",
  "ML",
  "MT",
  "MH",
  "MQ",
  "MR",
  "MU",
  "YT",
  "MX",
  "FM",
  "MD",
  "MC",
  "MN",
  "ME",
  "MS",
  "MA",
  "MZ",
  "MM",
  "NA",
  "NR",
  "NP",
  "NL",
  "NC",
  "NZ",
  "NI",
  "NE",
  "NG",
  "NU",
  "NF",
  "MK",
  "MP",
  "NO",
  "OM",
  "PK",
  "PW",
  "PS",
  "PA",
  "PG",
  "PY",
  "PE",
  "PH",
  "PN",
  "PL",
  "PT",
  "PR",
  "QA",
  "RE",
  "RO",
  "RU",
  "RW",
  "BL",
  "SH",
  "KN",
  "LC",
  "MF",
  "PM",
  "VC",
  "WS",
  "SM",
  "ST",
  "SA",
  "SN",
  "RS",
  "SC",
  "SL",
  "SG",
  "SX",
  "SK",
  "SI",
  "SB",
  "SO",
  "ZA",
  "GS",
  "SS",
  "ES",
  "LK",
  "SD",
  "SR",
  "SJ",
  "SE",
  "CH",
  "SY",
  "TW",
  "TJ",
  "TZ",
  "TH",
  "TL",
  "TG",
  "TK",
  "TO",
  "TT",
  "TN",
  "TR",
  "TM",
  "TC",
  "TV",
  "UG",
  "UA",
  "AE",
  "GB",
  "US",
  "UM",
  "UY",
  "UZ",
  "VU",
  "VE",
  "VN",
  "VG",
  "VI",
  "WF",
  "EH",
  "YE",
  "ZM",
  "ZW"
])

app.put("/api/settings/country", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const { country } = req.body ?? {}
    if (!country || !ISO_COUNTRY_CODES.has(country)) {
      return res.status(400).send({ error: "Invalid country code" })
    }
    await User.findByIdAndUpdate((req.user as any)._id, { country })
    // Re-broadcast online users so opponents see the new flag immediately. The old
    // web app got this for free via a full page reload (socket reconnect); the
    // token/RN client just refreshes its own data, so the server pushes the update.
    await wsManager.refreshOnlineUsers()
    res.json({ country })
  } catch (error) {
    console.error("Error updating country:", error)
    res.status(500).send({ error: "Failed to update country" })
  }
})

app.get("/api/passports", isAuthenticated, async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req.user as any)._id, "passports").lean()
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
  if (!req.user || !(req.user as any)._id) {
    return res.status(401).send({ error: "Unauthorized" })
  }

  const userId = (req.user as any)._id.toString()

  // Loads the game from the database if this instance doesn't hold it yet
  // (the first request after a deploy).
  const gameEntry = await wsManager.loadGameForPlayer(userId)
  logger.debug(`[GAME STATE] user ${userId}: ${gameEntry ? gameEntry[0] : "no active game"}`)

  if (gameEntry) {
    const [gameId, game] = gameEntry
    const body: CurrentGameStateResponse = { game: { ...toPublicGame(game), gameId } }
    res.json(body)
  } else {
    res.status(404).send({ error: "No active game found for this user." })
  }
})

// WORD LOOKUP
// Public: the dictionary is reference data, and guests (who hold no access token
// for REST calls) must be able to look words up too. A guard here would protect
// nothing anyway, since anyone can start a guest via POST /auth/guest.
app.get("/api/word/:word", async (req: Request<{ word: string }>, res: Response) => {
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

// ========== TEST-ONLY ENDPOINTS (opt-in via ENABLE_TEST_ROUTES, never in production) ==========
const testRouter = express.Router()

testRouter.use((_req, res, next) => {
  if (!testRoutesEnabled()) {
    return res.status(404).send({ error: "Not found" })
  }
  next()
})

// Every live game (players, grids, scores). Lets e2e helpers find a
// player's game id. Was an unguarded /api/debug/games that leaked in production.
testRouter.get("/games", (_req: Request, res: Response) => {
  res.json(games)
})

// User ids currently waiting in the Find Match queue, so tests can assert who is
// queued instead of sleeping and hoping no match happened.
testRouter.get("/matchmaking", (_req: Request, res: Response) => {
  res.json({ queue: wsManager.getMatchmakingQueue() })
})

// Creates or updates a user and cleans up any active game state
testRouter.post("/seedUser", async (req: Request, res: Response) => {
  const { email, userName, password, rating, wins, losses, draws, role } = req.body ?? {}

  if (!email || !password || !userName) {
    return res.status(400).send({ error: "email, userName, and password are required" })
  }
  if (role !== undefined && role !== "user" && role !== "admin") {
    return res.status(400).send({ error: 'role must be "user" or "admin"' })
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
      if (role !== undefined) user.role = role
      await user.save()
    } else {
      user = new User({
        email,
        userName,
        password,
        rating: rating ?? 1000,
        wins: wins ?? 0,
        losses: losses ?? 0,
        draws: draws ?? 0,
        role: role ?? "user"
      })
      await user.save()
    }

    // Remove user from any active games
    const userId = user._id.toString()
    for (const gameId of Object.keys(games)) {
      const game = games[gameId]
      if (game.player1.id === userId || game.player2.id === userId) {
        await wsManager.discardGame(gameId)
      }
    }

    res.send({ message: `Seeded user ${email}`, userId: user._id })
  } catch (error) {
    console.error("Error in seedUser:", error)
    res.status(500).send({ error: "Failed to seed user" })
  }
})

testRouter.post("/updateGameState", async (req: Request, res: Response) => {
  const { gameId, gameState } = req.body ?? {}

  if (!gameId || !gameState) {
    return res.status(400).send({ error: "Game ID and game state are required" })
  }

  const game = games[gameId]
  if (!game) {
    return res.status(404).send({ error: "Game not found" })
  }

  Object.assign(game, gameState)
  await wsManager.saveGame(gameId)

  const player1SocketId = onlineUsers.get(game.player1.id)
  const player2SocketId = onlineUsers.get(game.player2.id)

  if (player1SocketId) {
    io.to(player1SocketId).emit("game-state-update", toPublicGame(game))
  }
  if (player2SocketId) {
    io.to(player2SocketId).emit("game-state-update", toPublicGame(game))
  }

  res.send({ message: "Game state updated", game })
})

// Force the current turn to expire (simulates a missed turn without the 90s wait)
testRouter.post("/expireTurn", async (req: Request, res: Response) => {
  const { gameId } = req.body ?? {}
  if (!gameId) return res.status(400).send({ error: "gameId is required" })

  const game = games[gameId]
  if (!game) return res.status(404).send({ error: "Game not found" })

  await wsManager.forceTurnExpiry(gameId)
  res.send({ message: "Turn expired", gameId })
})

// Lets go of one game the way a shutdown does (timer stopped, saved, dropped
// from memory), so the e2e "survives a deploy" spec can move its players to a
// fresh backend while this one keeps serving the other tests.
testRouter.post("/releaseGame", async (req: Request, res: Response) => {
  const { gameId } = req.body ?? {}
  if (!gameId) return res.status(400).send({ error: "gameId is required" })
  if (!games[gameId]) return res.status(404).send({ error: "Game not found" })

  await wsManager.releaseGame(gameId)
  res.send({ message: "Game released", gameId })
})

app.use("/api/test", testRouter)

// Serve the Expo web (React Native Web) static export. `expo export -p web`
// outputs to mobile/dist with one HTML file per route plus hashed assets;
// `extensions: ["html"]` lets /game resolve to game.html, and the catch-all falls
// back to index.html so client-side routing still works on a hard refresh / deep
// link. (Was frontend/out from the old Next.js export.)
// WEB_ROOT overrides the location (the default assumes the compiled
// backend/dist/src layout).
if (serveWebEnabled()) {
  app.use(express.static(webRoot, { extensions: ["html"] }))

  // "/{*splat}" (Express 5 syntax) also matches "/" itself; "/*splat" would not.
  app.get("/{*splat}", (req, res) => {
    res.sendFile(path.join(webRoot, "index.html"))
  })
}

// After every route: JSON for any error, never Express's HTML error page.
app.use(errorHandler)

httpServer.listen(port, () => {
  console.log(`Server is running on port ${port}`)
})

// ============ SHUTDOWN ============ //
// Render sends SIGTERM to the old instance on a deploy (about a minute after
// the new one takes the traffic) and SIGKILL 30 s later; Ctrl-C and tsx watch
// send SIGINT/SIGTERM locally. Running games are saved for the next instance
// (wsManager.shutdown), then MongoDB is closed. A hard limit well inside
// Render's 30 s makes sure the process exits even if something hangs.
installShutdown(async () => {
  await wsManager.shutdown()
  await mongoose.connection.close()
})
