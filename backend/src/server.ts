import * as sessionTypes from "./types/express-session-types"

import mongoose, { ConnectOptions } from "mongoose"
import Word from "../models/Word"
import Game from "../models/Game"
import express, { Request, Response, NextFunction } from "express"
import cors from "cors"
import http from "http"
import { Server } from "socket.io"

const passport = require("passport")
const session = require("express-session")
const router = express.Router()
import User from "../models/User"

const onlineUsers: Map<string, string> = new Map()

const app = express()
const port = 4000

app.use(express.json())
app.use(
  cors({
    origin: "http://localhost:3000",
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

async function getRandomWord() {
  try {
    // Assuming you have a field to indicate the word's length or you can calculate it on the fly
    // and another field or way to ensure the word is a noun.
    // This example directly filters 5-letter words assuming 'word' field exists and uses length.
    // Adjust the query as necessary if you have a specific field for word length or noun indication.
    const result = await Word.aggregate([
      { $match: { $expr: { $eq: [{ $strLenCP: "$word" }, 5] } } }, // Filter for 5-letter words
      { $sample: { size: 1 } } // Randomly select one document
    ])

    if (result.length > 0) {
      // Assuming the aggregation returns an array with one document
      return result[0].word
    } else {
      throw new Error("No word found")
    }
  } catch (error) {
    console.error("Error fetching random word:", error)
    throw error // Rethrow or handle as needed
  }
}

// ============ WEBSOCKET ============ //

// -----
const httpServer = http.createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"]
  }
})

const pendingInvites = new Map()
const acceptedInvites = new Map()
const disconnectTimeouts = new Map()

const games: { [key: string]: any } = {}

io.on("connection", (socket) => {
  console.log("User connected:", socket.id)
  console.log(onlineUsers)
  async function getUserDetails(userId) {
    try {
      const user = await User.findById(userId, "email")
      if (user) {
        return user
      } else {
        console.error(`User with ID ${userId} not found.`)
        return null
      }
    } catch (error) {
      console.error("Error fetching user details:", error)
      return null
    }
  }

  //====================== PRE-GAME SOCKETS ======================//

  socket.on("user-connected", (userId) => {
    console.log(`User with ID ${userId} connected with socket ID ${socket.id}`)
    onlineUsers.set(userId, socket.id)

    const invites = pendingInvites.get(userId)
    if (invites) {
      invites.forEach((invite) => {
        socket.emit("receive-invite", invite)
      })
    }

    // Check for accepted invites
    const accepted = acceptedInvites.get(userId)
    if (accepted) {
      // Emit an event to proceed to the pregame phase
      socket.emit("proceed-to-pregame", accepted)
    }

    // Clear the disconnect timeout if it exists
    if (disconnectTimeouts.has(userId)) {
      clearTimeout(disconnectTimeouts.get(userId))
      disconnectTimeouts.delete(userId)
      console.log(`Cleared disconnect timeout for user ID ${userId}`)
    }
  })

  socket.on("send-invite", async (data) => {
    console.log("Received send-invite event with data:", data)
    const recipientSocketId = onlineUsers.get(data.toUserId)
    console.log(`Recipient socket ID for user ${data.toUserId}: ${recipientSocketId}`)

    if (recipientSocketId) {
      const fromUser = await getUserDetails(data.fromUserId)
      console.log(`Retrieved fromUser details:`, fromUser)
      if (fromUser) {
        console.log(`Emitting 'receive-invite' to ${recipientSocketId} with data:`, {
          fromUserId: data.fromUserId,
          fromUserName: fromUser.email
        })
        io.to(recipientSocketId).emit("receive-invite", {
          fromUserId: data.fromUserId,
          fromUserName: fromUser.email
        })

        // Store the invite
        let invites = pendingInvites.get(data.toUserId) || []
        invites.push({
          fromUserId: data.fromUserId,
          fromUserName: fromUser.email
        })
        pendingInvites.set(data.toUserId, invites)
      }
    }
  })

  socket.on("accept-invite", async (data) => {
    const inviterSocketId = onlineUsers.get(data.fromUserId)
    if (inviterSocketId) {
      const inviterDetails = await getUserDetails(data.fromUserId)
      const inviteeDetails = await getUserDetails(data.toUserId)

      if (inviterDetails && inviteeDetails) {
        const gameId = `game-${Date.now()}`

        // Fetch a random 5-letter word from the database
        const startingWord = await getRandomWord()

        // Initialize game state with the starting word in the middle row
        const gameGrid = Array.from({ length: 5 }, () => Array(5).fill(""))
        // Assuming the starting word is always 5 letters and the grid is 5x5,
        // this places the word in the middle row
        gameGrid[2] = startingWord.split("")

        // Initialize game state
        games[gameId] = {
          player1: {
            id: data.fromUserId,
            score: 0,
            selectedCells: [],
            words: []
          },
          player2: {
            id: data.toUserId,
            score: 0,
            selectedCells: [],
            words: []
          },
          gameGrid: gameGrid,
          turn: data.fromUserId,
          status: "inProgress"
        }
        console.log("GAMEGRID " + gameGrid)

        // Notify the inviter that the invite was accepted
        io.to(inviterSocketId).emit("pre-game", {
          gameId,
          opponentUserId: socket.id,
          opponentUserName: inviteeDetails.email
        })

        // Notify the invitee as well
        socket.emit("pre-game", {
          gameId,
          opponentUserId: data.fromUserId,
          opponentUserName: inviterDetails.email
        })

        // Manage invites
        pendingInvites.delete(data.fromUserId)
        acceptedInvites.set(data.fromUserId, {
          opponentUserId: socket.id,
          opponentUserName: inviteeDetails.email
        })

        acceptedInvites.set(socket.id, {
          opponentUserId: data.fromUserId,
          opponentUserName: inviterDetails.email
        })
      }
    }
    pendingInvites.delete(data.toUserId)
  })

  socket.on("player-ready", (data) => {
    const { gameId, playerId } = data
    const game = games[gameId]

    console.log(`player-ready emitted from FE - data is ${JSON.stringify(data)})`)
    console.log(`player-ready emitted from FE - game is ${JSON.stringify(game)})`)

    if (!game) {
      console.error(`Game with ID ${gameId} not found.`)
      return
    }

    if (!game.player1 || !game.player2) {
      console.error(`Player information is missing in game with ID ${gameId}.`)
      return
    }

    // Update the player's readiness
    if (game.player1.id === playerId) {
      game.player1.isReady = true
      console.log(`Player 1 (ID: ${playerId}) is ready.`)
    }
    if (game.player2.id === playerId) {
      game.player2.isReady = true
      console.log(`Player 2 (ID: ${playerId}) is ready.`)
    }

    // Notify the other player that this player is ready
    const otherPlayerId = game.player1.id === playerId ? game.player2.id : game.player1.id
    const otherPlayerSocketId = onlineUsers.get(otherPlayerId)
    if (otherPlayerSocketId) {
      io.to(otherPlayerSocketId).emit("opponent-ready")
    }

    // Check if both players are ready
    if (game.player1.isReady && game.player2.isReady) {
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      if (player1SocketId && player2SocketId) {
        // Emit an event to both players to start the game using their socket IDs
        io.to(player1SocketId).emit("game-start", { gameId, gameData: game })
        io.to(player2SocketId).emit("game-start", { gameId, gameData: game })

        console.log(
          `Emitting 'game-start' to Player 1 (ID: ${game.player1.id}, Socket ID: ${player1SocketId}) and Player 2 (ID: ${game.player2.id}, Socket ID: ${player2SocketId}) with Game ID: ${gameId}`
        )
      } else {
        console.error("One or both players' socket IDs not found.")
      }
    } else {
      console.log(`Waiting for both players to be ready. Game ID: ${gameId}`)
    }
  })

  socket.on("disconnect", () => {
    console.log(`User disconnected with socket ID ${socket.id}`)

    // Find the user ID associated with the disconnected socket ID
    let userIdToDisconnect
    for (let [userId, socketId] of onlineUsers.entries()) {
      if (socketId === socket.id) {
        userIdToDisconnect = userId
        break
      }
    }

    // If the user was found, start a timeout before actually removing them
    if (userIdToDisconnect) {
      const timeout = setTimeout(() => {
        // Remove the user from the online users list after the timeout
        onlineUsers.delete(userIdToDisconnect)
        disconnectTimeouts.delete(userIdToDisconnect)
        console.log(`User with ID ${userIdToDisconnect} removed from online users after timeout.`)
      }, 10000) // Set the timeout as desired, here it's 10 seconds

      // Store the timeout in the map, so it can be cleared if the user reconnects
      disconnectTimeouts.set(userIdToDisconnect, timeout)
    }
  })

  socket.on("end-game", (data) => {
    // Determine the winner and finalize the game state
    // ...

    // Notify both players that the game has ended
    io.to(data.player1Id).emit("game-ended", {
      /* final game data */
    })
    io.to(data.player2Id).emit("game-ended", {
      /* final game data */
    })
  })

  //====================== GAME LOGIC SOCKETS ======================//

  socket.on("submit-word", async (data) => {
    const { gameId, word, gameGrid } = data
    const game = games[gameId]

    const turnSocketId = onlineUsers.get(game.turn)

    console.log(`Received submit-word for game ${gameId}. Current turn: ${turnSocketId}, Socket ID: ${socket.id}`)

    // Validate it's the player's turn
    if (socket.id !== turnSocketId) {
      socket.emit("action-failed", "It's not your turn")
      return
    }

    // Check if the word exists in the database
    try {
      const wordExists = await Word.findOne({ word: word.toLowerCase() })
      if (!wordExists) {
        socket.emit("action-failed", "Invalid word")
        return
      }

      // Check if the word has already been used in the game
      if (game.player1.words.includes(word) || game.player2.words.includes(word)) {
        socket.emit("action-failed", "Word already used")
        return
      }

      // Update the game state
      game.gameGrid = gameGrid
      const currentPlayer = game.turn === game.player1.id ? game.player1 : game.player2
      currentPlayer.words.push(word)
      currentPlayer.score += word.length
      // Switch turns
      game.turn = game.turn === game.player1.id ? game.player2.id : game.player1.id

      // Get socket IDs for both players
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      // Check if both socket IDs are available
      if (player1SocketId && player2SocketId) {
        // Broadcast updated game state to both players using their socket IDs
        io.to(player1SocketId).emit("game-state-update", game)
        io.to(player2SocketId).emit("game-state-update", game)
        console.log(
          `Broadcasting game-state-update to Player 1 (Socket ID: ${player1SocketId}) and Player 2 (Socket ID: ${player2SocketId})`
        )
      } else {
        console.error("One or both players' socket IDs not found.")
      }
    } catch (error) {
      console.error("Error processing word submission:", error)
      socket.emit("action-failed", "Error processing your action")
    }
  })
})

// ============ SESSION ============ //
app.use(
  session({
    secret: "your-secret-key", // You should use a more secure and unique secret in production
    resave: false,
    saveUninitialized: false
  })
)

require("./passportConfig")

app.use("/", router)

function isAuthenticated(req: Request, res: Response, next: NextFunction) {
  if (req.isAuthenticated()) {
    return next()
  }
  res.status(401).send("Unauthorized")
}

app.use(passport.initialize())
app.use(passport.session())

// ============ DB CONNECTION ============ //
mongoose
  .connect("mongodb://localhost:27017/mygame", {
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
module.exports = router

router.post("/login", passport.authenticate("local"), (req, res) => {
  const { _id, email } = req.user // Destructure the user object to get only the fields you want
  onlineUsers.set(_id, "online")
  res.send({ user: { _id, email } }) // Send only the selected fields
})

app.get("/logout", (req, res) => {
  const { _id } = req.user // Destructure the user object to get the user ID
  onlineUsers.delete(_id) // Set the offline status of the user
  req.logout((err) => {
    if (err) {
      console.error("Error during logout:", err)
      return res.status(500).send({ error: "Failed to logout" })
    }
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

app.get("/api/getCurrentUserId", isAuthenticated, (req: Request, res: Response) => {
  if (req.user && req.user._id) {
    res.json({ userId: req.user._id })
  } else {
    res.status(400).send({ error: "User not found" })
  }
})

app.get("/api/currentUser", isAuthenticated, (req, res) => {
  if (req.user) {
    res.json({ email: req.user.email })
  } else {
    res.status(404).send({ error: "User not found" })
  }
})

// ONLINE USERS

app.get("/api/getOnlineUsers", isAuthenticated, async (req, res) => {
  // Convert the Map to an array of online user IDs
  const onlineUserIds = Array.from(onlineUsers.keys())

  // Fetch the usernames or emails based on the online user IDs
  const users = await User.find({ _id: { $in: onlineUserIds } }, "email") // This will fetch only the email field for the online users

  res.json({ onlineUsers: users })
})
//sdfsdf

app.options("/api/resetGrid", (req: Request, res: Response) => {
  res.sendStatus(200) // Respond with a successful status code for the OPTIONS request
})

app.post("/api/resetGrid", async (req: Request, res: Response) => {
  const { gameId: oldGameId } = req.body // Get the old gameId from the request body

  // Delete the current game from the games object
  if (oldGameId && games[oldGameId]) {
    delete games[oldGameId]
  }

  const startingWord = "BLOCK"

  // Generate a unique game ID. In a real application, you would probably want to use a more robust method of generating unique IDs.
  const gameId = Date.now().toString()

  // Create a new game object.
  const game = {
    gameId,
    player1Words: [],
    player2Words: [],
    gameGrid: Array.from({ length: 5 }, () => Array(5).fill("")),
    gameStatus: "in progress",
    currentTurn: "player1"
  }

  // Place the starting word in the 3rd row of the game grid.
  game.gameGrid[2] = [...startingWord]

  // Save the game object in the games object.
  games[gameId] = game

  res.json({ game })
})

// DEBUGGING
app.get("/api/debug/games", (req: Request, res: Response) => {
  res.json(games)
})

httpServer.listen(port, () => {
  console.log(`Server is running on port ${port}`)
})
