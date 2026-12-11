// backend/src/WebSocketManager.ts

import { randomUUID } from "crypto"
import { Server as SocketIOServer, Socket } from "socket.io"
import { Server as HTTPServer } from "http"
import User from "../models/User"
import Word from "../models/Word"
import { onlineUsers, games } from "./state"
import { getRandomWord, calculateNewEloRatings, calculateEloExpectedScore, getCountryFromRequest } from "./utils"
import TimerManager from "./TimerManager"
import GuestManager from "./GuestManager"
import InviteManager from "./InviteManager"
import MatchmakingManager from "./MatchmakingManager"
import { verifyAccessToken } from "./auth/tokens"

// Placeholder pushed into a player's word list when their turn expires without a
// submission, so the missed turn is visible instead of silently leaving a gap.
// The frontend renders this value specially (see SubmittedWords.tsx).
export const MISSED_TURN_PLACEHOLDER = "---"

// Total missed turns (cumulative, not necessarily consecutive) that forfeit the
// game. Reaching this loses, like quitting — keeps players from stalling.
export const MAX_MISSED_TURNS = 2

interface Cell {
  row: number
  column: number
}

interface Game {
  player1: Player
  player2: Player
  gameGrid: string[][]
  turn: string
  lastSubmittedWord: string
  lastSubmittedCells: Cell[]
  lastNewLetterCell: Cell | null
  status: string
  startingWord: string
  messages: ChatMessage[]
  wordDefinitions: Record<string, string>
}

interface Player {
  id: string
  email: string
  userName: string
  score: number
  selectedCells: any[]
  words: string[]
  isReady?: boolean
  country: string | null
}

interface ChatMessage {
  senderId: string
  senderEmail: string
  message: string
  timestamp: number
}

class WebSocketManager {
  private io: SocketIOServer
  private games: { [key: string]: Game }
  private disconnectTimeouts: Map<string, NodeJS.Timeout>
  private timerManager: TimerManager
  private timerDuration: number = 90000 // 90 seconds in milliseconds
  private guestManager: GuestManager
  private inviteManager: InviteManager
  private matchmakingManager: MatchmakingManager

  constructor(httpServer: HTTPServer) {
    // Allow the existing Next.js app (:3000), the Expo web build (:8081), and the
    // deployed frontend (FRONTEND_URL). Native apps send no Origin, so they connect
    // regardless of this list.
    const allowedOrigins = ["http://localhost:3000", "http://localhost:8081"]
    if (process.env.FRONTEND_URL) allowedOrigins.push(process.env.FRONTEND_URL)
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: allowedOrigins,
        methods: ["GET", "POST"]
      }
    })
    this.games = games
    this.disconnectTimeouts = new Map()
    this.timerManager = new TimerManager()
    this.guestManager = new GuestManager()
    this.inviteManager = new InviteManager(this.io, this.getUserDetails.bind(this), this.createPreGame.bind(this))
    this.matchmakingManager = new MatchmakingManager(this.createPreGame.bind(this))
    this.setupAuthMiddleware()
    this.setupEvents()
  }

  // Verify the handshake token and stamp the authenticated id onto the socket.
  // The id from a valid token is authoritative: handleUserConnected prefers it
  // over any client-supplied id, which closes the impersonation hole. During the
  // migration this is lenient (a missing/invalid token still connects and falls
  // back to the client id) so older clients keep working.
  private setupAuthMiddleware(): void {
    this.io.use((socket: Socket, next: (err?: Error) => void) => {
      const token = socket.handshake.auth?.token
      const payload = verifyAccessToken(token)
      if (payload) {
        socket.data.userId = payload.sub
        socket.data.guest = !!payload.guest
      }
      next()
    })
  }

  // FOR TESTS - Stop cleanup interval
  stopCleanup(): void {
    this.guestManager.stopCleanup()
  }

  // FOR TESTS //
  getIoInstance(): SocketIOServer {
    return this.io
  }

  // Matchmaking queue (user ids). Exposed for the test-only /api/test/matchmaking.
  getMatchmakingQueue(): string[] {
    return this.matchmakingManager.getQueue()
  }

  // FOR TESTS - force the current turn to expire without waiting for the 90s timer
  async forceTurnExpiry(gameId: string): Promise<void> {
    await this.handleTurnExpiry(gameId)
  }
  // FOR TESTS //

  // Re-broadcast the online-users list (e.g. after a profile change like country)
  // so other players see the update without needing to reconnect.
  async refreshOnlineUsers(): Promise<void> {
    await this.broadcastOnlineUsers()
  }

  getGuestManager(): GuestManager {
    return this.guestManager
  }

  // Delegate guest methods to maintain public API for server.ts
  getGuestRating(guestId: string): number {
    return this.guestManager.getRating(guestId)
  }

  getGuestStats(guestId: string): { rating: number; wins: number; losses: number; draws: number } {
    return this.guestManager.getStats(guestId)
  }

  getGuestCountry(guestId: string): string | null {
    return this.guestManager.getCountry(guestId)
  }

  clearGuestData(guestId: string): void {
    this.guestManager.clearData(guestId)
  }

  private setupEvents(): void {
    this.io.on("connection", (socket: Socket) => {
      console.log("User connected:", socket.id)
      socket.on("user-connected", (data: any) => this.handleUserConnected(socket, data))
      socket.on("send-invite", (data: any) => this.inviteManager.handleSendInvite(socket, data))
      socket.on("accept-invite", (data: any) => this.inviteManager.handleAcceptInvite(socket, data))
      socket.on("player-ready", (data: any) => this.handlePlayerReady(socket, data))
      socket.on("submit-word", (data: any) => this.handleSubmitWord(socket, data))
      socket.on("send-chat-message", (data: any) => this.handleSendChatMessage(socket, data))
      socket.on("user-logout", (ack: any) => this.handleUserLogout(socket, ack))
      socket.on("cancel-pre-game", (data: any) => this.handleCancelPreGame(data))
      socket.on("cancel-invite", (data: any) => this.inviteManager.handleCancelInvite(socket, data))
      socket.on("find-match", (data: any) => this.matchmakingManager.handleFindMatch(socket, data))
      socket.on("cancel-find-match", (data: any) => this.matchmakingManager.handleCancelFindMatch(socket, data))
      socket.on("disconnect", () => this.handleDisconnect(socket))
      socket.on("quit-game", (data: any) => this.handleQuitGame(data))
      socket.on("debug-fill-grid", (data: any) => this.handleDebugFillGrid(data))
    })
  }

  private getGameIdByUserId(userId: string): string | null {
    for (const [gameId, game] of Object.entries(this.games)) {
      if (game.player1.id === userId || game.player2.id === userId) {
        return gameId
      }
    }
    return null
  }

  private async getUserDetails(userId: string) {
    // Handle guests (no DB lookup needed)
    if (userId.startsWith("guest-")) {
      const guestName = `Guest-${userId.slice(-6)}`
      return {
        id: userId,
        email: guestName,
        userName: guestName,
        rating: this.guestManager.getRating(userId),
        country: this.guestManager.getCountry(userId)
      }
    }

    // Regular user DB fetch
    try {
      const user = await User.findById(userId, "email userName _id rating country").lean()
      if (user) {
        return {
          id: user._id,
          email: user.email,
          userName: user.userName || user.email,
          rating: user.rating || 1000,
          country: user.country || null
        }
      } else {
        console.error(`User with ID ${userId} not found.`)
        return null
      }
    } catch (error) {
      console.error("Error fetching user details:", error)
      return null
    }
  }

  private async broadcastOnlineUsers(): Promise<void> {
    try {
      const onlineUserIds = Array.from(onlineUsers.keys())

      // Separate guests and registered users
      const guestIds = onlineUserIds.filter((id) => id.startsWith("guest-"))
      const registeredIds = onlineUserIds.filter((id) => !id.startsWith("guest-"))

      // Get user IDs that are currently in games
      const usersInGames = new Set<string>()
      Object.values(this.games).forEach((game) => {
        usersInGames.add(game.player1.id)
        usersInGames.add(game.player2.id)
      })

      // Filter out users who are currently in games
      const availableRegisteredIds = registeredIds.filter((userId) => !usersInGames.has(userId))
      const availableGuestIds = guestIds.filter((userId) => !usersInGames.has(userId))

      // Fetch registered users from DB
      const registeredUsers = await User.find(
        { _id: { $in: availableRegisteredIds } },
        "email userName rating country"
      ).lean()

      // Create guest user objects (no DB)
      const guestUsers = availableGuestIds.map((guestId) => ({
        _id: guestId,
        email: `Guest-${guestId.slice(-6)}`,
        userName: `Guest-${guestId.slice(-6)}`,
        rating: this.guestManager.getRating(guestId),
        country: this.guestManager.getCountry(guestId)
      }))

      // Combine and broadcast
      const allUsers = [...registeredUsers, ...guestUsers]
      console.log("BROADCAST ONLINE USERS - Broadcasting to sockets:", {
        totalOnline: onlineUserIds.length,
        registeredCount: registeredUsers.length,
        guestCount: guestUsers.length,
        totalAvailable: allUsers.length,
        userIds: onlineUserIds,
        allUsers: allUsers.map((u) => ({ id: u._id, email: u.email }))
      })
      onlineUsers.forEach((socketId) => {
        this.io.to(socketId).emit("online-users-update", { onlineUsers: allUsers })
      })
      console.log("BROADCAST ONLINE USERS - Sent to", onlineUsers.size, "connected sockets")
    } catch (error) {
      console.error("Error broadcasting online users:", error)
    }
  }

  private handleUserConnected(socket: Socket, data: any): void {
    // Handle both old format (string) and new format (object)
    const claimedId = typeof data === "string" ? data : data.userId
    // A token-verified id (set by the handshake middleware) is authoritative and
    // overrides whatever the client claims, preventing impersonation.
    const userId = socket.data?.userId || claimedId
    const guestRating = typeof data === "object" ? data.rating : undefined

    console.log(`User with ID ${userId} connected with socket ID ${socket.id}`)
    onlineUsers.set(userId, socket.id)

    // Clear the disconnect timeout if it exists (for both guests and registered users)
    if (this.disconnectTimeouts.has(userId)) {
      clearTimeout(this.disconnectTimeouts.get(userId))
      this.disconnectTimeouts.delete(userId)
      console.log(`Cleared disconnect timeout for user ID ${userId}`)
    }

    // Skip invite restoration and game reconnection for guests
    if (userId.startsWith("guest-")) {
      console.log("Guest user connected, skipping invite restoration and DB operations")
      // Store guest rating if provided
      if (guestRating !== undefined) {
        this.guestManager.setRating(userId, guestRating)
        console.log(`Stored guest rating for ${userId}: ${guestRating}`)
      }
      // Detect guest country from socket handshake headers
      const country = getCountryFromRequest({
        headers: socket.handshake.headers as Record<string, any>,
        ip: socket.handshake.address
      })
      this.guestManager.setCountryIfMissing(userId, country)
      if (country) {
        console.log(`Detected guest country for ${userId}: ${country}`)
      }
      // Update last activity timestamp
      this.guestManager.updateActivity(userId)
      // Restore matchmaking queue state
      if (this.matchmakingManager.isInQueue(userId)) {
        socket.emit("searching-for-match")
      }
      this.broadcastOnlineUsers()
      return
    }

    const receivedInvites = this.inviteManager.getPendingInvites(userId)
    if (receivedInvites) {
      receivedInvites.forEach((invite) => {
        socket.emit("receive-invite", invite)
      })
    }

    const sentInvites = this.inviteManager.getSentInvites(userId)
    if (sentInvites) {
      socket.emit("sent-invites", { sentInviteUserIds: sentInvites })
    }

    // Restore matchmaking queue state
    if (this.matchmakingManager.isInQueue(userId)) {
      socket.emit("searching-for-match")
    }

    // Check if user is in an active game and restore timer state
    const gameEntry = Object.entries(games).find(
      ([, game]) => game.player1.id.toString() === userId || game.player2.id.toString() === userId
    )

    if (gameEntry) {
      const [gameId, game] = gameEntry
      const remainingTime = this.timerManager.getRemainingTime(gameId)
      console.log(`[TIMER DEBUG] User ${userId} in game ${gameId}, remaining time: ${remainingTime}ms`)

      if (remainingTime > 0) {
        console.log(`[TIMER DEBUG] Restoring timer for user ${userId} in game ${gameId}: ${remainingTime}ms remaining`)
        socket.emit("timer-start", { duration: remainingTime })
      } else {
        console.log(`[TIMER DEBUG] No active timer for game ${gameId} (remaining time: ${remainingTime}ms)`)
      }
    } else {
      console.log(`[TIMER DEBUG] User ${userId} not in any active game`)
    }

    // Broadcast updated online users list to all connected users
    this.broadcastOnlineUsers()
  }

  private async createPreGame(player1Id: string, player2Id: string): Promise<void> {
    const player1Details = await this.getUserDetails(player1Id)
    const player2Details = await this.getUserDetails(player2Id)

    console.log(`Player1 ${JSON.stringify(player1Details)}`)
    console.log(`Player2 ${JSON.stringify(player2Details)}`)

    if (!player1Details || !player2Details) return

    const player1SocketId = onlineUsers.get(player1Id)
    const player2SocketId = onlineUsers.get(player2Id)

    if (!player1SocketId || !player2SocketId) return

    // Random, not time-based: two games created in the same millisecond (e.g. two
    // matches made at once) would otherwise share an id and overwrite each other.
    const gameId = `game-${randomUUID()}`

    const startingWord = (await getRandomWord()).toUpperCase()
    const gameGrid = Array.from({ length: 5 }, () => Array(5).fill(""))
    gameGrid[2] = startingWord.split("")

    // Initialize game state
    games[gameId] = {
      player1: {
        id: player1Id,
        email: player1Details.email,
        userName: player1Details.userName,
        score: 0,
        selectedCells: [],
        words: [],
        country: player1Details.country
      },
      player2: {
        id: player2Id,
        email: player2Details.email,
        userName: player2Details.userName,
        score: 0,
        selectedCells: [],
        words: [],
        country: player2Details.country
      },
      gameGrid: gameGrid,
      turn: player1Id,
      lastSubmittedWord: "",
      lastSubmittedCells: [],
      lastNewLetterCell: null,
      status: "inProgress",
      startingWord: startingWord,
      messages: [],
      wordDefinitions: {}
    }
    console.log("Created new game:", JSON.stringify(games[gameId]))
    console.log("All games:", JSON.stringify(games))

    // Calculate potential rating changes
    const kFactor = 32
    const player1Rating = player1Details.rating
    const player2Rating = player2Details.rating
    const player1Expected = calculateEloExpectedScore(player1Rating, player2Rating)
    const player2Expected = calculateEloExpectedScore(player2Rating, player1Rating)

    const ratingChanges = {
      player1: {
        win: Math.round(kFactor * (1 - player1Expected)),
        draw: Math.round(kFactor * (0.5 - player1Expected)),
        loss: Math.round(kFactor * (0 - player1Expected))
      },
      player2: {
        win: Math.round(kFactor * (1 - player2Expected)),
        draw: Math.round(kFactor * (0.5 - player2Expected)),
        loss: Math.round(kFactor * (0 - player2Expected))
      }
    }

    // Notify player 1
    this.io.to(player1SocketId).emit("pre-game", {
      gameId,
      player1: {
        id: player1Id,
        email: player1Details.email,
        userName: player1Details.userName,
        rating: player1Details.rating,
        country: player1Details.country
      },
      player2: {
        id: player2Id,
        email: player2Details.email,
        userName: player2Details.userName,
        rating: player2Details.rating,
        country: player2Details.country
      },
      opponentUserName: player2Details.userName,
      ratingChanges
    })

    // Notify player 2
    this.io.to(player2SocketId).emit("pre-game", {
      gameId,
      player1: {
        id: player1Id,
        email: player1Details.email,
        userName: player1Details.userName,
        rating: player1Details.rating,
        country: player1Details.country
      },
      player2: {
        id: player2Id,
        email: player2Details.email,
        userName: player2Details.userName,
        rating: player2Details.rating,
        country: player2Details.country
      },
      opponentUserName: player1Details.userName,
      ratingChanges
    })

    // Clean up all invites for both players
    this.inviteManager.cleanupInvitesForPlayer(player1Id)
    this.inviteManager.cleanupInvitesForPlayer(player2Id)

    // Notify all players about invite cleanup
    this.inviteManager.broadcastInviteCleanup(player1Id)
    this.inviteManager.broadcastInviteCleanup(player2Id)

    // Update online users list to hide players who are now in pre-game
    this.broadcastOnlineUsers()
  }

  private handlePlayerReady(socket: Socket, data: any): void {
    const { gameId, playerId } = data
    const game = games[gameId]

    console.log(`player-ready emitted from FE - data is ${JSON.stringify(data)}`)
    console.log(`player-ready emitted from FE - game is ${JSON.stringify(game)}`)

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
      this.io.to(otherPlayerSocketId).emit("opponent-ready")
    }

    // Check if both players are ready
    if (game.player1.isReady && game.player2.isReady) {
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      console.log(`Both players ready - looking up socket IDs:`, {
        player1Id: game.player1.id,
        player1SocketId,
        player2Id: game.player2.id,
        player2SocketId,
        allOnlineUsers: Array.from(onlineUsers.entries())
      })

      if (player1SocketId && player2SocketId) {
        // Emit an event to both players to start the game using their socket IDs
        this.io.to(player1SocketId).emit("game-start", { gameId, gameData: game })
        this.io.to(player2SocketId).emit("game-start", { gameId, gameData: game })

        console.log(
          `Emitting 'game-start' to Player 1 (ID: ${game.player1.id}, Socket ID: ${player1SocketId}) and Player 2 (ID: ${game.player2.id}, Socket ID: ${player2SocketId}) with Game ID: ${gameId}`
        )

        // Update online users list to hide players who are now in game
        this.broadcastOnlineUsers()

        this.timerManager.startTimer(gameId, this.timerDuration, () => this.handleTurnExpiry(gameId))

        console.log(`Starting turn timer for game ${gameId} with duration ${this.timerDuration}ms`)
        this.io.to(player1SocketId).emit("timer-start", { duration: this.timerDuration })
        this.io.to(player2SocketId).emit("timer-start", { duration: this.timerDuration })
      } else {
        console.error("One or both players' socket IDs not found.", {
          player1Id: game.player1.id,
          player1SocketFound: !!player1SocketId,
          player2Id: game.player2.id,
          player2SocketFound: !!player2SocketId
        })
      }
    } else {
      console.log(`Waiting for both players to be ready. Game ID: ${gameId}`)
    }
  }

  private async handleSubmitWord(socket: Socket, data: any): Promise<void> {
    try {
      const { gameId, word, gameGrid, selectedCells, newLetterCell } = data

      if (!gameId) {
        console.error("Game ID is undefined")
        socket.emit("submit-word-failure", "Game ID is missing")
        return
      }

      const game = this.games[gameId]
      console.log("Game fetched:", game)

      if (!game) {
        console.error(`Game with ID ${gameId} not found.`)
        socket.emit("submit-word-failure", "Game not found")
        return
      }

      const turnSocketId = onlineUsers.get(game.turn)
      console.log(`Received submit-word for game ${gameId}. Current turn: ${turnSocketId}, Socket ID: ${socket.id}`)

      // Validate it's the player's turn
      if (socket.id !== turnSocketId) {
        console.error("Not player's turn.")
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }

      console.log("Valid turn. Checking word existence.")
      console.log("Word to validate:", word)
      console.log("Word lowercase:", word.toLowerCase())

      // Check if the word exists in the database
      const wordExists = await Word.findOne({ word: word.toLowerCase() })
      console.log("Word exists:", wordExists)

      if (!wordExists) {
        console.error("Word not found.")
        socket.emit("submit-word-failure", "Word not found")
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }

      // Check if the word has already been used in the game
      if (game.player1.words.includes(word) || game.player2.words.includes(word)) {
        console.error("Word already used.")
        socket.emit("submit-word-failure", "Word already used")
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }

      // Check if the word is the same as the starting word
      if (word.toLowerCase() === game.startingWord.toLowerCase()) {
        console.error("Cannot use starting word.")
        socket.emit("submit-word-failure", "Can't use starting word")
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }

      // A new letter MUST be placed each turn
      if (!newLetterCell) {
        console.error("No new letter placed.")
        socket.emit("submit-word-failure", "You must place a new letter")
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }

      // The new letter MUST be included in the selected cells
      if (selectedCells) {
        const newLetterIncluded = selectedCells.some(
          (cell: Cell) => cell.row === newLetterCell.row && cell.column === newLetterCell.column
        )
        if (!newLetterIncluded) {
          console.error("New letter not included in word.")
          socket.emit("submit-word-failure", "Must use the new letter you added")
          socket.emit("game-state-update", this.sanitizeGame(game))
          return
        }
      }

      // Update the game state
      game.gameGrid = JSON.parse(JSON.stringify(gameGrid))
      const currentPlayer = game.turn === game.player1.id ? game.player1 : game.player2
      currentPlayer.words.push(word)
      currentPlayer.score += word.length
      game.wordDefinitions[word.toLowerCase()] = wordExists.description || "No definition available"
      game.lastSubmittedWord = word
      game.lastSubmittedCells = selectedCells || []
      game.lastNewLetterCell = newLetterCell || null

      // Switch turns
      game.turn = game.turn === game.player1.id ? game.player2.id : game.player1.id

      // Reset the turn timer
      this.timerManager.resetTimer(gameId, this.timerDuration, () => this.handleTurnExpiry(gameId))

      // Get socket IDs for both players
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      // Log the game state before broadcasting
      console.log("Updated game state:", this.sanitizeGame(game))

      // Broadcast updated game state to both players
      if (player1SocketId) {
        this.io.to(player1SocketId).emit("game-state-update", this.sanitizeGame(game))
        this.io.to(player1SocketId).emit("timer-start", { duration: this.timerDuration })
      }
      if (player2SocketId) {
        this.io.to(player2SocketId).emit("game-state-update", this.sanitizeGame(game))
        this.io.to(player2SocketId).emit("timer-start", { duration: this.timerDuration })
      }

      console.log(`Resetting turn timer for game ${gameId} with duration ${this.timerDuration}ms`)
      console.log("Game state broadcasted successfully.")

      await this.checkGameEnd(gameId)
    } catch (error) {
      console.error("Error processing word submission:", error)
      socket.emit("submit-word-failure", "Error processing your action")
    }
  }

  private handleSendChatMessage(socket: Socket, data: any): void {
    const { gameId, message, senderId } = data

    if (!senderId || !gameId || !message) return

    const game = this.games[gameId]
    if (!game) return

    // Validate sender is actually a player in this game (security check)
    const isPlayer1 = game.player1.id === senderId
    const isPlayer2 = game.player2.id === senderId
    if (!isPlayer1 && !isPlayer2) return

    // Get sender display name
    const senderEmail = isPlayer1 ? game.player1.userName : game.player2.userName

    // Create chat message object
    const chatMessage: ChatMessage = {
      senderId,
      senderEmail,
      message: message.trim(),
      timestamp: Date.now()
    }

    // Add to game messages
    game.messages.push(chatMessage)

    // Emit to both players
    const player1SocketId = onlineUsers.get(game.player1.id)
    const player2SocketId = onlineUsers.get(game.player2.id)

    if (player1SocketId) {
      this.io.to(player1SocketId).emit("receive-chat-message", chatMessage)
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("receive-chat-message", chatMessage)
    }
  }

  // Helper function to remove circular references before emitting
  private sanitizeGame(game: any): any {
    const sanitizedGame = { ...game }
    return sanitizedGame
  }

  private handleCancelPreGame(data: any): void {
    console.log(`Pre-game cancelled for game ID: ${data.gameId}`)

    const game = this.games[data.gameId]
    if (game) {
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      // Notify both players that pre-game was cancelled
      if (player1SocketId) {
        this.io.to(player1SocketId).emit("pre-game-cancelled")
      }
      if (player2SocketId) {
        this.io.to(player2SocketId).emit("pre-game-cancelled")
      }

      // Clean up the game
      delete this.games[data.gameId]
      console.log(`Game ${data.gameId} removed due to pre-game cancellation`)

      // Update online users list to show players as available again
      this.broadcastOnlineUsers()
    }
  }

  private handleUserLogout(socket: Socket, ack?: Function): void {
    console.log(`User logout event received for socket ${socket.id}`)

    // Find the user ID associated with the socket
    let userIdToLogout: string | undefined
    for (let [userId, socketId] of onlineUsers.entries()) {
      if (socketId === socket.id) {
        userIdToLogout = userId
        break
      }
    }

    if (userIdToLogout) {
      console.log(`Immediately removing user ${userIdToLogout} from online users (logout)`)
      onlineUsers.delete(userIdToLogout)

      // Remove from matchmaking queue if present
      this.matchmakingManager.removeFromQueue(userIdToLogout)

      // Clear guest data if guest
      if (userIdToLogout.startsWith("guest-")) {
        this.guestManager.clearData(userIdToLogout)
        console.log(`Cleared guest data for ${userIdToLogout}`)
      }

      // Clear any pending disconnect timeout
      if (this.disconnectTimeouts.has(userIdToLogout)) {
        clearTimeout(this.disconnectTimeouts.get(userIdToLogout))
        this.disconnectTimeouts.delete(userIdToLogout)
      }

      // Immediately broadcast updated online users list
      this.broadcastOnlineUsers()
    }

    // Acknowledge so the client knows it's safe to disconnect
    if (typeof ack === "function") ack()
  }

  private handleDisconnect(socket: Socket): void {
    console.log(`User disconnected with socket ID ${socket.id}`)

    // Find the user ID associated with the disconnected socket ID
    let userIdToDisconnect: string | undefined
    for (let [userId, socketId] of onlineUsers.entries()) {
      if (socketId === socket.id) {
        userIdToDisconnect = userId
        break
      }
    }

    console.log(`Found user ID to disconnect: ${userIdToDisconnect}`)

    // If the user was found, start a timeout before actually removing them
    if (userIdToDisconnect) {
      console.log(`Setting disconnect timeout for user ${userIdToDisconnect}`)
      const timeout = setTimeout(() => {
        // Remove the user from the online users list after the timeout
        console.log(`Timeout expired, removing user ${userIdToDisconnect} from online users`)
        onlineUsers.delete(userIdToDisconnect)
        this.disconnectTimeouts.delete(userIdToDisconnect)

        // Remove from matchmaking queue if present
        this.matchmakingManager.removeFromQueue(userIdToDisconnect!)

        // DON'T clear guest data on disconnect - preserve it for potential registration
        if (userIdToDisconnect!.startsWith("guest-")) {
          console.log(`Guest ${userIdToDisconnect} disconnected but preserving stats for potential registration`)
        }

        console.log(`User with ID ${userIdToDisconnect} removed from online users after timeout.`)
        console.log(`Current online users after removal:`, Array.from(onlineUsers.keys()))

        // Broadcast updated online users list
        this.broadcastOnlineUsers()
      }, 10000) // Set the timeout as desired, here it's 10 seconds

      // Store the timeout in the map, so it can be cleared if the user reconnects
      this.disconnectTimeouts.set(userIdToDisconnect, timeout)
    } else {
      console.log(`No user ID found for disconnected socket ${socket.id}`)
    }
  }

  private async handleQuitGame(data: any): Promise<void> {
    console.log("QUIT GAME - Received data:", data)
    const game = games[data.gameId]
    if (!game) {
      console.error("QUIT GAME - Game not found:", {
        gameId: data.gameId,
        availableGames: Object.keys(games)
      })
      return
    }

    // The player who sent the quit event forfeits.
    const quitterId = data.playerId || data.userId
    await this.endGameByForfeit(data.gameId, quitterId, "You quit the game", "Opponent quit the game")
  }

  /**
   * Ends a game by forfeit: the loser loses, the opponent wins (same outcome as a
   * full board would produce for the winner). Used for both quitting and running
   * out of missed turns. Updates ratings, emits `game-ended` with a per-player
   * reason, clears the timer, and cleans up the game.
   */
  private async endGameByForfeit(
    gameId: string,
    loserId: string,
    loserReason: string,
    winnerReason: string
  ): Promise<void> {
    const game = this.games[gameId]
    if (!game) return

    const isPlayer1Loser = game.player1.id === loserId
    const result = isPlayer1Loser ? "player2Wins" : "player1Wins"

    const ratingChanges = await this.updateUserStats(game.player1.id, game.player2.id, result)

    // Passport collection: add loser's country to winner's passports
    await this.collectPassport(game, result)

    const player1SocketId = onlineUsers.get(game.player1.id)
    const player2SocketId = onlineUsers.get(game.player2.id)

    if (player1SocketId) {
      this.io.to(player1SocketId).emit("game-ended", {
        result: isPlayer1Loser ? "lose" : "win",
        ratingChange: ratingChanges?.player1Change || 0,
        reason: isPlayer1Loser ? loserReason : winnerReason
      })
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("game-ended", {
        result: isPlayer1Loser ? "win" : "lose",
        ratingChange: ratingChanges?.player2Change || 0,
        reason: isPlayer1Loser ? winnerReason : loserReason
      })
    }

    // Stop the timer before cleanup
    this.timerManager.clearTimer(gameId)

    // Perform cleanup
    delete this.games[gameId]

    // Update online users list to show players as available again
    this.broadcastOnlineUsers()
  }

  private async checkGameEnd(gameId: string): Promise<void> {
    const game = this.games[gameId]
    const isBoardFull = game.gameGrid.every((row) => row.every((cell) => cell !== ""))

    if (isBoardFull) {
      // Determine the result
      let result: "draw" | "player1Wins" | "player2Wins" = "draw"
      if (game.player1.score > game.player2.score) {
        result = "player1Wins"
      } else if (game.player2.score > game.player1.score) {
        result = "player2Wins"
      }

      // Update user stats
      const ratingChanges = await this.updateUserStats(game.player1.id, game.player2.id, result)

      // Passport collection: add loser's country to winner's passports
      await this.collectPassport(game, result)

      // Notify players separately
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)
      if (player1SocketId) {
        const player1Result = result === "player1Wins" ? "win" : result === "player2Wins" ? "lose" : "draw"
        console.log(
          `RATING DEBUG: Sending to player1 - result: ${player1Result}, ratingChange: ${
            ratingChanges?.player1Change || 0
          }`
        )
        this.io.to(player1SocketId).emit("game-ended", {
          result: player1Result,
          ratingChange: ratingChanges?.player1Change || 0
        })
      }
      if (player2SocketId) {
        const player2Result = result === "player2Wins" ? "win" : result === "player1Wins" ? "lose" : "draw"
        console.log(
          `RATING DEBUG: Sending to player2 - result: ${player2Result}, ratingChange: ${
            ratingChanges?.player2Change || 0
          }`
        )
        this.io.to(player2SocketId).emit("game-ended", {
          result: player2Result,
          ratingChange: ratingChanges?.player2Change || 0
        })
      }

      // Stop the timer before cleanup
      this.timerManager.clearTimer(gameId)

      // Perform cleanup
      delete this.games[gameId]

      // Update online users list to show players as available again
      this.broadcastOnlineUsers()
    }
  }

  private async updateUserStats(
    player1Id: string,
    player2Id: string,
    result: "draw" | "player1Wins" | "player2Wins"
  ): Promise<{ player1Change: number; player2Change: number } | null> {
    try {
      const isPlayer1Guest = player1Id.startsWith("guest-")
      const isPlayer2Guest = player2Id.startsWith("guest-")

      // If both are guests, calculate rating changes but don't save to DB
      if (isPlayer1Guest && isPlayer2Guest) {
        console.log("Both players are guests, calculating rating changes without DB save")
        const player1OldRating = this.guestManager.getRating(player1Id)
        const player2OldRating = this.guestManager.getRating(player2Id)

        // Get current stats or initialize
        const player1Stats = this.guestManager.getStats(player1Id)
        const player2Stats = this.guestManager.getStats(player2Id)

        if (result === "player1Wins") {
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player1OldRating, player2OldRating)
          this.guestManager.setRating(player1Id, winnerNewRating)
          this.guestManager.setRating(player2Id, loserNewRating)
          this.guestManager.setStats(player1Id, {
            wins: player1Stats.wins + 1,
            losses: player1Stats.losses,
            draws: player1Stats.draws
          })
          this.guestManager.setStats(player2Id, {
            wins: player2Stats.wins,
            losses: player2Stats.losses + 1,
            draws: player2Stats.draws
          })
          this.guestManager.updateActivity(player1Id)
          this.guestManager.updateActivity(player2Id)
          console.log(`Updated guest ratings: ${player1Id}=${winnerNewRating}, ${player2Id}=${loserNewRating}`)
          return {
            player1Change: winnerNewRating - player1OldRating,
            player2Change: loserNewRating - player2OldRating
          }
        } else if (result === "player2Wins") {
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player2OldRating, player1OldRating)
          this.guestManager.setRating(player1Id, loserNewRating)
          this.guestManager.setRating(player2Id, winnerNewRating)
          this.guestManager.setStats(player1Id, {
            wins: player1Stats.wins,
            losses: player1Stats.losses + 1,
            draws: player1Stats.draws
          })
          this.guestManager.setStats(player2Id, {
            wins: player2Stats.wins + 1,
            losses: player2Stats.losses,
            draws: player2Stats.draws
          })
          this.guestManager.updateActivity(player1Id)
          this.guestManager.updateActivity(player2Id)
          console.log(`Updated guest ratings: ${player1Id}=${loserNewRating}, ${player2Id}=${winnerNewRating}`)
          return {
            player1Change: loserNewRating - player1OldRating,
            player2Change: winnerNewRating - player2OldRating
          }
        } else {
          // Draw - no rating change
          this.guestManager.setStats(player1Id, {
            wins: player1Stats.wins,
            losses: player1Stats.losses,
            draws: player1Stats.draws + 1
          })
          this.guestManager.setStats(player2Id, {
            wins: player2Stats.wins,
            losses: player2Stats.losses,
            draws: player2Stats.draws + 1
          })
          this.guestManager.updateActivity(player1Id)
          this.guestManager.updateActivity(player2Id)
          return { player1Change: 0, player2Change: 0 }
        }
      }

      // If one is guest, update only the registered user
      if (isPlayer1Guest || isPlayer2Guest) {
        console.log("One player is guest, updating only registered user")
        const guestId = isPlayer1Guest ? player1Id : player2Id
        const registeredUserId = isPlayer1Guest ? player2Id : player1Id
        const registeredUser = await User.findById(registeredUserId)

        if (!registeredUser) {
          console.error("Registered user not found for updating stats.")
          return null
        }

        const oldRating = registeredUser.rating
        const guestOldRating = this.guestManager.getRating(guestId)

        // Get current guest stats
        const guestStats = this.guestManager.getStats(guestId)

        // Determine if registered user won, lost, or drew
        const registeredUserWon =
          (isPlayer1Guest && result === "player2Wins") || (isPlayer2Guest && result === "player1Wins")
        const registeredUserLost =
          (isPlayer1Guest && result === "player1Wins") || (isPlayer2Guest && result === "player2Wins")

        let guestNewRating = guestOldRating
        let guestRatingChange = 0

        if (registeredUserWon) {
          registeredUser.wins += 1
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(registeredUser.rating, guestOldRating)
          registeredUser.rating = winnerNewRating
          guestNewRating = loserNewRating
          guestRatingChange = loserNewRating - guestOldRating
          this.guestManager.setStats(guestId, {
            wins: guestStats.wins,
            losses: guestStats.losses + 1,
            draws: guestStats.draws
          })
        } else if (registeredUserLost) {
          registeredUser.losses += 1
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(guestOldRating, registeredUser.rating)
          guestNewRating = winnerNewRating
          registeredUser.rating = loserNewRating
          guestRatingChange = winnerNewRating - guestOldRating
          this.guestManager.setStats(guestId, {
            wins: guestStats.wins + 1,
            losses: guestStats.losses,
            draws: guestStats.draws
          })
        } else {
          registeredUser.draws += 1
          guestRatingChange = 0
          this.guestManager.setStats(guestId, {
            wins: guestStats.wins,
            losses: guestStats.losses,
            draws: guestStats.draws + 1
          })
        }

        await registeredUser.save()

        // Update stored guest rating and last activity
        this.guestManager.setRating(guestId, guestNewRating)
        this.guestManager.updateActivity(guestId)
        console.log(`Updated guest rating: ${guestId}=${guestNewRating} (change: ${guestRatingChange})`)

        const registeredUserRatingChange = registeredUser.rating - oldRating

        return {
          player1Change: isPlayer1Guest ? guestRatingChange : registeredUserRatingChange,
          player2Change: isPlayer2Guest ? guestRatingChange : registeredUserRatingChange
        }
      }

      // Both are registered users - existing logic
      const player1 = await User.findById(player1Id)
      const player2 = await User.findById(player2Id)

      if (!player1 || !player2) {
        console.error("One or both players not found for updating stats.")
        return null
      }

      const player1OldRating = player1.rating
      const player2OldRating = player2.rating

      console.log(
        `RATING DEBUG: Before game end - Player1: ${player1OldRating}, Player2: ${player2OldRating}, Result: ${result}`
      )

      if (result === "player1Wins") {
        player1.wins += 1
        player2.losses += 1
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player1.rating, player2.rating)
        console.log(
          `RATING DEBUG: Player1 wins - winnerNewRating: ${winnerNewRating}, loserNewRating: ${loserNewRating}`
        )
        player1.rating = winnerNewRating
        player2.rating = loserNewRating
      } else if (result === "player2Wins") {
        player1.losses += 1
        player2.wins += 1
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player2.rating, player1.rating)
        console.log(
          `RATING DEBUG: Player2 wins - winnerNewRating: ${winnerNewRating}, loserNewRating: ${loserNewRating}`
        )
        player2.rating = winnerNewRating
        player1.rating = loserNewRating
      } else {
        player1.draws += 1
        player2.draws += 1
      }

      await player1.save()
      await player2.save()

      const changes = {
        player1Change: player1.rating - player1OldRating,
        player2Change: player2.rating - player2OldRating
      }

      console.log(
        `RATING DEBUG: After save - Player1: ${player1.rating} (change: ${changes.player1Change}), Player2: ${player2.rating} (change: ${changes.player2Change})`
      )

      return changes
    } catch (error) {
      console.error("Error updating user stats:", error)
      return null
    }
  }

  private async collectPassport(game: Game, result: "draw" | "player1Wins" | "player2Wins"): Promise<void> {
    if (result === "draw") return

    const winner = result === "player1Wins" ? game.player1 : game.player2
    const loser = result === "player1Wins" ? game.player2 : game.player1

    // Only collect if loser has a country and winner is a registered user
    if (!loser.country || winner.id.startsWith("guest-")) return

    try {
      await User.findByIdAndUpdate(winner.id, { $addToSet: { passports: loser.country } })
      console.log(`Passport collected: ${winner.id} unlocked ${loser.country}`)
    } catch (error) {
      console.error("Error collecting passport:", error)
    }
  }

  private async handleTurnExpiry(gameId: string): Promise<void> {
    const game = this.games[gameId]
    if (!game) return

    // Record the miss: the player whose turn just expired gets a placeholder where
    // their word would have appeared. No score is awarded.
    const missedPlayer = game.turn === game.player1.id ? game.player1 : game.player2
    missedPlayer.words.push(MISSED_TURN_PLACEHOLDER)

    // Nothing was submitted, so clear the last-submitted highlight state.
    game.lastSubmittedWord = ""
    game.lastSubmittedCells = []
    game.lastNewLetterCell = null

    const player1SocketId = onlineUsers.get(game.player1.id)
    const player2SocketId = onlineUsers.get(game.player2.id)

    // Forfeit once a player has missed too many turns (cumulative). Push the final
    // placeholder to both clients first so the miss is visible behind the result.
    const missedTurns = missedPlayer.words.filter((word) => word === MISSED_TURN_PLACEHOLDER).length
    if (missedTurns >= MAX_MISSED_TURNS) {
      if (player1SocketId) this.io.to(player1SocketId).emit("game-state-update", this.sanitizeGame(game))
      if (player2SocketId) this.io.to(player2SocketId).emit("game-state-update", this.sanitizeGame(game))

      console.log(`Game ${gameId} forfeited: ${missedPlayer.id} missed ${missedTurns} turns`)
      await this.endGameByForfeit(
        gameId,
        missedPlayer.id,
        `You missed ${MAX_MISSED_TURNS} turns`,
        `Opponent missed ${MAX_MISSED_TURNS} turns`
      )
      return
    }

    // Logic to switch turns
    game.turn = game.turn === game.player1.id ? game.player2.id : game.player1.id

    // Notify players of turn change and broadcast the updated word lists
    if (player1SocketId) {
      this.io.to(player1SocketId).emit("turn-expired", { turn: game.turn })
      this.io.to(player1SocketId).emit("game-state-update", this.sanitizeGame(game))
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("turn-expired", { turn: game.turn })
      this.io.to(player2SocketId).emit("game-state-update", this.sanitizeGame(game))
    }

    console.log(`Turn expired for game ${gameId}. New turn: ${game.turn}`)

    // Restart the timer for the next turn
    console.log(`Resetting turn timer for game ${gameId} with duration ${this.timerDuration}ms`)
    this.timerManager.resetTimer(gameId, this.timerDuration, () => this.handleTurnExpiry(gameId))

    // Emit timer-start event to both players
    if (player1SocketId) {
      console.log(`Sending timer-start to player1: ${this.timerDuration}`)
      this.io.to(player1SocketId).emit("timer-start", { duration: this.timerDuration })
    }
    if (player2SocketId) {
      console.log(`Sending timer-start to player2: ${this.timerDuration}`)
      this.io.to(player2SocketId).emit("timer-start", { duration: this.timerDuration })
    }

    console.log(`Resetting turn timer for game ${gameId} with duration ${this.timerDuration}ms`)
  }

  private handleDebugFillGrid(data: any): void {
    const { gameId } = data
    const game = this.games[gameId]

    if (!game) {
      console.error("Game not found for debug fill")
      return
    }

    console.log(`DEBUG: Filling grid for game ${gameId}`)

    // Hardcoded grid for predictable e2e testing
    const testGrid = [
      ["", "A", "T", "S", "E"],
      ["B", "E", "D", "R", "N"],
      ["P", "I", "N", "T", "O"],
      ["L", "O", "T", "I", "C"],
      ["R", "A", "D", "O", ""]
    ]

    game.gameGrid = testGrid

    // Give both players some score
    game.player1.score = 45
    game.player2.score = 42

    // Broadcast updated game state to both players
    const player1SocketId = onlineUsers.get(game.player1.id)
    const player2SocketId = onlineUsers.get(game.player2.id)

    if (player1SocketId) {
      this.io.to(player1SocketId).emit("game-state-update", game)
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("game-state-update", game)
    }

    console.log(`DEBUG: Grid filled with hardcoded test values. 2 cells empty at [0][0] and [4][4]`)
  }
}

export default WebSocketManager
