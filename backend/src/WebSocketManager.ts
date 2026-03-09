// backend/src/WebSocketManager.ts

import { Server as SocketIOServer, Socket } from "socket.io"
import { Server as HTTPServer } from "http"
import User from "../models/User"
import Word from "../models/Word"
import { onlineUsers, games } from "./state"
import { getRandomWord, calculateNewEloRatings, calculateEloExpectedScore, getCountryFromRequest } from "./utils"
import TimerManager from "./TimerManager"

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
  private pendingInvites: Map<string, any[]>
  private sentInvites: Map<string, string[]>
  private acceptedInvites: Map<string, any>
  private disconnectTimeouts: Map<string, NodeJS.Timeout>
  private timerManager: TimerManager
  private timerDuration: number = 90000 // 90 seconds in milliseconds
  private guestRatings: Map<string, number> = new Map() // Store guest ratings
  private guestStats: Map<string, { wins: number; losses: number; draws: number }> = new Map() // Store guest W/L/D
  private guestLastActivity: Map<string, number> = new Map() // Track last activity timestamp
  private guestCountries: Map<string, string> = new Map() // Store guest country codes
  private cleanupInterval?: NodeJS.Timeout // Store interval for cleanup
  private matchmakingQueue: string[] = [] // Array of user IDs waiting for a match

  constructor(httpServer: HTTPServer) {
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: "http://localhost:3000",
        methods: ["GET", "POST"]
      }
    })
    this.games = games
    this.pendingInvites = new Map()
    this.sentInvites = new Map()
    this.acceptedInvites = new Map()
    this.disconnectTimeouts = new Map()
    this.timerManager = new TimerManager()
    this.setupEvents()
    this.startGuestDataCleanup()
  }

  // Periodically clean up stale guest data (24 hours of inactivity)
  private startGuestDataCleanup(): void {
    this.cleanupInterval = setInterval(
      () => {
        const now = Date.now()
        const staleThreshold = 24 * 60 * 60 * 1000 // 24 hours

        for (const [guestId, lastActivity] of this.guestLastActivity.entries()) {
          if (now - lastActivity > staleThreshold) {
            this.guestRatings.delete(guestId)
            this.guestStats.delete(guestId)
            this.guestLastActivity.delete(guestId)
            this.guestCountries.delete(guestId)
            console.log(`Cleaned up stale guest data for ${guestId} (inactive for >24h)`)
          }
        }
      },
      60 * 60 * 1000
    ) // Run cleanup every hour
  }

  // FOR TESTS - Stop cleanup interval
  stopCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval)
      this.cleanupInterval = undefined
    }
  }

  // FOR TESTS //
  getIoInstance(): SocketIOServer {
    return this.io
  }
  // FOR TESTS //

  // Get guest rating
  getGuestRating(guestId: string): number {
    return this.guestRatings.get(guestId) || 1000
  }

  // Get guest stats (wins/losses/draws)
  getGuestStats(guestId: string): { rating: number; wins: number; losses: number; draws: number } {
    const rating = this.guestRatings.get(guestId) || 1000
    const stats = this.guestStats.get(guestId) || { wins: 0, losses: 0, draws: 0 }
    return { rating, ...stats }
  }

  // Get guest country
  getGuestCountry(guestId: string): string | null {
    return this.guestCountries.get(guestId) || null
  }

  // Clear guest data after successful registration
  clearGuestData(guestId: string): void {
    this.guestRatings.delete(guestId)
    this.guestStats.delete(guestId)
    this.guestLastActivity.delete(guestId)
    this.guestCountries.delete(guestId)
    console.log(`Cleared guest data for ${guestId} after registration`)
  }

  private setupEvents(): void {
    this.io.on("connection", (socket: Socket) => {
      console.log("User connected:", socket.id)
      socket.on("user-connected", (data: any) => this.handleUserConnected(socket, data))
      socket.on("send-invite", (data: any) => this.handleSendInvite(socket, data))
      socket.on("accept-invite", (data: any) => this.handleAcceptInvite(socket, data))
      socket.on("player-ready", (data: any) => this.handlePlayerReady(socket, data))
      socket.on("submit-word", (data: any) => this.handleSubmitWord(socket, data))
      socket.on("send-chat-message", (data: any) => this.handleSendChatMessage(socket, data))
      socket.on("user-logout", (ack: any) => this.handleUserLogout(socket, ack))
      socket.on("cancel-pre-game", (data: any) => this.handleCancelPreGame(data))
      socket.on("cancel-invite", (data: any) => this.handleCancelInvite(socket, data))
      socket.on("find-match", (data: any) => this.handleFindMatch(socket, data))
      socket.on("cancel-find-match", (data: any) => this.handleCancelFindMatch(socket, data))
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
        rating: this.guestRatings.get(userId) || 1000,
        country: this.guestCountries.get(userId) || null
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

  private broadcastInviteCleanup(playerId: string): void {
    // Notify all users to clear any invite states related to this player
    onlineUsers.forEach((socketId) => {
      this.io.to(socketId).emit("player-entered-game", { playerId })
    })
  }

  private cleanupInvitesForPlayer(playerId: string): void {
    // Remove all pending invites TO this player
    this.pendingInvites.delete(playerId)

    // Remove all sent invites FROM this player
    this.sentInvites.delete(playerId)

    // Remove this player from other players' sent invites
    for (let [userId, sentInvites] of this.sentInvites.entries()) {
      const filteredInvites = sentInvites.filter((inviteUserId) => inviteUserId !== playerId)
      if (filteredInvites.length === 0) {
        this.sentInvites.delete(userId)
      } else {
        this.sentInvites.set(userId, filteredInvites)
      }
    }

    // Remove this player from other players' pending invites
    for (let [userId, pendingInvites] of this.pendingInvites.entries()) {
      const filteredInvites = pendingInvites.filter((invite) => invite.fromUserId !== playerId)
      if (filteredInvites.length === 0) {
        this.pendingInvites.delete(userId)
      } else {
        this.pendingInvites.set(userId, filteredInvites)
      }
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
      const registeredUsers = await User.find({ _id: { $in: availableRegisteredIds } }, "email userName rating country").lean()

      // Create guest user objects (no DB)
      const guestUsers = availableGuestIds.map((guestId) => ({
        _id: guestId,
        email: `Guest-${guestId.slice(-6)}`,
        userName: `Guest-${guestId.slice(-6)}`,
        rating: this.guestRatings.get(guestId) || 1000,
        country: this.guestCountries.get(guestId) || null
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
    const userId = typeof data === "string" ? data : data.userId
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
        this.guestRatings.set(userId, guestRating)
        console.log(`Stored guest rating for ${userId}: ${guestRating}`)
      }
      // Detect guest country from socket handshake headers
      if (!this.guestCountries.has(userId)) {
        const country = getCountryFromRequest({
          headers: socket.handshake.headers as Record<string, any>,
          ip: socket.handshake.address
        })
        if (country) {
          this.guestCountries.set(userId, country)
          console.log(`Detected guest country for ${userId}: ${country}`)
        }
      }
      // Update last activity timestamp
      this.guestLastActivity.set(userId, Date.now())
      // Restore matchmaking queue state
      if (this.matchmakingQueue.includes(userId)) {
        socket.emit("searching-for-match")
      }
      this.broadcastOnlineUsers()
      return
    }

    const receivedInvites = this.pendingInvites.get(userId)
    if (receivedInvites) {
      receivedInvites.forEach((invite) => {
        socket.emit("receive-invite", invite)
      })
    }

    const sentInvites = this.sentInvites.get(userId)
    if (sentInvites) {
      socket.emit("sent-invites", { sentInviteUserIds: sentInvites })
    }

    // Restore matchmaking queue state
    if (this.matchmakingQueue.includes(userId)) {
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

  private async handleSendInvite(socket: Socket, data: any): Promise<void> {
    console.log("Received send-invite event with data:", data)
    const recipientSocketId = onlineUsers.get(data.toUserId)
    console.log(`Recipient socket ID for user ${data.toUserId}: ${recipientSocketId}`)

    if (recipientSocketId) {
      const fromUser = await this.getUserDetails(data.fromUserId)
      console.log(`Retrieved fromUser details:`, fromUser)
      if (fromUser) {
        console.log(`Emitting 'receive-invite' to ${recipientSocketId} with data:`, {
          fromUserId: data.fromUserId,
          fromUserName: fromUser.userName
        })
        this.io.to(recipientSocketId).emit("receive-invite", {
          fromUserId: data.fromUserId,
          fromUserName: fromUser.userName
        })

        // Store the invite
        let invites = this.pendingInvites.get(data.toUserId) || []
        invites.push({
          fromUserId: data.fromUserId,
          fromUserName: fromUser.userName
        })
        this.pendingInvites.set(data.toUserId, invites)

        // Track sent invites
        let sentInvites = this.sentInvites.get(data.fromUserId) || []
        sentInvites.push(data.toUserId)
        this.sentInvites.set(data.fromUserId, sentInvites)
      }
    }
  }

  private handleCancelInvite(socket: Socket, data: any): void {
    const { fromUserId, toUserId } = data
    console.log(`Cancel invite from ${fromUserId} to ${toUserId}`)

    // Remove from pending invites for the recipient
    const pendingInvites = this.pendingInvites.get(toUserId)
    if (pendingInvites) {
      const filteredInvites = pendingInvites.filter((invite) => invite.fromUserId !== fromUserId)
      if (filteredInvites.length > 0) {
        this.pendingInvites.set(toUserId, filteredInvites)
      } else {
        this.pendingInvites.delete(toUserId)
      }
    }

    // Remove from sent invites for the sender
    const sentInvites = this.sentInvites.get(fromUserId)
    if (sentInvites) {
      const filteredSentInvites = sentInvites.filter((userId) => userId !== toUserId)
      if (filteredSentInvites.length > 0) {
        this.sentInvites.set(fromUserId, filteredSentInvites)
      } else {
        this.sentInvites.delete(fromUserId)
      }
    }

    // Notify the recipient that the invite was cancelled
    const recipientSocketId = onlineUsers.get(toUserId)
    if (recipientSocketId) {
      this.io.to(recipientSocketId).emit("invite-cancelled", { fromUserId })
    }

    console.log(`Invite from ${fromUserId} to ${toUserId} cancelled successfully`)
  }

  private async handleFindMatch(socket: Socket, data: any): Promise<void> {
    const { userId } = data
    console.log(`Find match request from ${userId}`)

    // If user is already in queue, ignore
    if (this.matchmakingQueue.includes(userId)) {
      console.log(`User ${userId} is already in matchmaking queue`)
      return
    }

    this.matchmakingQueue.push(userId)
    console.log(`User ${userId} added to matchmaking queue. Queue size: ${this.matchmakingQueue.length}`)

    // If queue has 2+ players, match the first two
    if (this.matchmakingQueue.length >= 2) {
      const player1Id = this.matchmakingQueue.shift()!
      const player2Id = this.matchmakingQueue.shift()!
      console.log(`Matchmaking: pairing ${player1Id} with ${player2Id}`)
      await this.createPreGame(player1Id, player2Id)
    }
  }

  private handleCancelFindMatch(socket: Socket, data: any): void {
    const { userId } = data
    console.log(`Cancel find match from ${userId}`)

    const index = this.matchmakingQueue.indexOf(userId)
    if (index !== -1) {
      this.matchmakingQueue.splice(index, 1)
      console.log(`User ${userId} removed from matchmaking queue. Queue size: ${this.matchmakingQueue.length}`)
    }

    // Confirm cancellation to the player
    socket.emit("find-match-cancelled")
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

    const gameId = `game-${Date.now()}`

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
    this.cleanupInvitesForPlayer(player1Id)
    this.cleanupInvitesForPlayer(player2Id)

    // Notify all players about invite cleanup
    this.broadcastInviteCleanup(player1Id)
    this.broadcastInviteCleanup(player2Id)

    // Update online users list to hide players who are now in pre-game
    this.broadcastOnlineUsers()
  }

  private async handleAcceptInvite(socket: Socket, data: any): Promise<void> {
    try {
      // Check if invite still exists (race condition protection)
      const pendingInvites = this.pendingInvites.get(data.toUserId) || []
      const inviteExists = pendingInvites.some((invite) => invite.fromUserId === data.fromUserId)

      if (!inviteExists) {
        console.log(`Invite from ${data.fromUserId} to ${data.toUserId} no longer exists (likely cancelled)`)
        socket.emit("accept-invite-failure", { message: "Invite was cancelled" })
        return
      }

      // Manage invites
      this.pendingInvites.delete(data.toUserId)

      // Remove from sent invites
      let sentInvites = this.sentInvites.get(data.fromUserId) || []
      sentInvites = sentInvites.filter((userId) => userId !== data.toUserId)
      if (sentInvites.length > 0) {
        this.sentInvites.set(data.fromUserId, sentInvites)
      } else {
        this.sentInvites.delete(data.fromUserId)
      }

      this.acceptedInvites.set(data.fromUserId, {
        opponentUserId: socket.id,
        opponentUserName: ""
      })

      this.acceptedInvites.set(socket.id, {
        opponentUserId: data.fromUserId,
        opponentUserName: ""
      })

      await this.createPreGame(data.fromUserId, data.toUserId)
    } catch (error) {
      console.error("Error in handleAcceptInvite:", error)
      socket.emit("accept-invite-failure", "An error occurred while processing the invite.")
    }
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
      const queueIndex = this.matchmakingQueue.indexOf(userIdToLogout)
      if (queueIndex !== -1) {
        this.matchmakingQueue.splice(queueIndex, 1)
        console.log(`Removed ${userIdToLogout} from matchmaking queue on logout`)
      }

      // Clear guest data if guest
      if (userIdToLogout.startsWith("guest-")) {
        this.guestRatings.delete(userIdToLogout)
        this.guestStats.delete(userIdToLogout)
        this.guestLastActivity.delete(userIdToLogout)
        this.guestCountries.delete(userIdToLogout)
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
        const queueIndex = this.matchmakingQueue.indexOf(userIdToDisconnect)
        if (queueIndex !== -1) {
          this.matchmakingQueue.splice(queueIndex, 1)
          console.log(`Removed ${userIdToDisconnect} from matchmaking queue on disconnect`)
        }

        // DON'T clear guest data on disconnect - preserve it for potential registration
        // Guest data will be cleared on:
        // 1. Explicit logout (user-logout event)
        // 2. Successful registration
        // This allows guests to disconnect and still register with their earned stats
        if (userIdToDisconnect.startsWith("guest-")) {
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
    if (game) {
      console.log("QUIT GAME - Game found:", {
        gameId: data.gameId,
        player1: game.player1.id,
        player2: game.player2.id
      })
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      // Determine who quit (the player who sent the quit event)
      const quitterId = data.playerId || data.userId
      const isPlayer1Quitter = game.player1.id === quitterId
      console.log("QUIT GAME - Quitter determined:", {
        quitterId,
        isPlayer1Quitter,
        player1Id: game.player1.id,
        player2Id: game.player2.id
      })

      // Update ratings: quitter loses, other player wins
      const result = isPlayer1Quitter ? "player2Wins" : "player1Wins"
      const ratingChanges = await this.updateUserStats(game.player1.id, game.player2.id, result)

      // Passport collection: add quitter's country to winner's passports
      await this.collectPassport(game, result)

      // Notify both players with appropriate results
      if (player1SocketId) {
        const player1Result = isPlayer1Quitter ? "lose" : "win"
        this.io.to(player1SocketId).emit("game-ended", {
          result: player1Result,
          ratingChange: ratingChanges?.player1Change || 0,
          reason: isPlayer1Quitter ? "You quit the game" : "Opponent quit the game"
        })
      }
      if (player2SocketId) {
        const player2Result = isPlayer1Quitter ? "win" : "lose"
        this.io.to(player2SocketId).emit("game-ended", {
          result: player2Result,
          ratingChange: ratingChanges?.player2Change || 0,
          reason: isPlayer1Quitter ? "Opponent quit the game" : "You quit the game"
        })
      }

      // Stop the timer before cleanup
      this.timerManager.clearTimer(data.gameId)

      // Perform cleanup
      delete games[data.gameId]

      // Update online users list to show players as available again
      this.broadcastOnlineUsers()
    } else {
      console.error("QUIT GAME - Game not found:", {
        gameId: data.gameId,
        availableGames: Object.keys(games)
      })
    }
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
        const player1OldRating = this.guestRatings.get(player1Id) || 1000
        const player2OldRating = this.guestRatings.get(player2Id) || 1000

        // Get current stats or initialize
        const player1Stats = this.guestStats.get(player1Id) || { wins: 0, losses: 0, draws: 0 }
        const player2Stats = this.guestStats.get(player2Id) || { wins: 0, losses: 0, draws: 0 }

        if (result === "player1Wins") {
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player1OldRating, player2OldRating)
          // Update stored guest ratings
          this.guestRatings.set(player1Id, winnerNewRating)
          this.guestRatings.set(player2Id, loserNewRating)
          // Update W/L/D
          this.guestStats.set(player1Id, { ...player1Stats, wins: player1Stats.wins + 1 })
          this.guestStats.set(player2Id, { ...player2Stats, losses: player2Stats.losses + 1 })
          // Update last activity
          this.guestLastActivity.set(player1Id, Date.now())
          this.guestLastActivity.set(player2Id, Date.now())
          console.log(`Updated guest ratings: ${player1Id}=${winnerNewRating}, ${player2Id}=${loserNewRating}`)
          return {
            player1Change: winnerNewRating - player1OldRating,
            player2Change: loserNewRating - player2OldRating
          }
        } else if (result === "player2Wins") {
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player2OldRating, player1OldRating)
          // Update stored guest ratings
          this.guestRatings.set(player1Id, loserNewRating)
          this.guestRatings.set(player2Id, winnerNewRating)
          // Update W/L/D
          this.guestStats.set(player1Id, { ...player1Stats, losses: player1Stats.losses + 1 })
          this.guestStats.set(player2Id, { ...player2Stats, wins: player2Stats.wins + 1 })
          // Update last activity
          this.guestLastActivity.set(player1Id, Date.now())
          this.guestLastActivity.set(player2Id, Date.now())
          console.log(`Updated guest ratings: ${player1Id}=${loserNewRating}, ${player2Id}=${winnerNewRating}`)
          return {
            player1Change: loserNewRating - player1OldRating,
            player2Change: winnerNewRating - player2OldRating
          }
        } else {
          // Draw - no rating change
          this.guestStats.set(player1Id, { ...player1Stats, draws: player1Stats.draws + 1 })
          this.guestStats.set(player2Id, { ...player2Stats, draws: player2Stats.draws + 1 })
          // Update last activity
          this.guestLastActivity.set(player1Id, Date.now())
          this.guestLastActivity.set(player2Id, Date.now())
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
        const guestOldRating = this.guestRatings.get(guestId) || 1000

        // Get current guest stats or initialize
        const guestStats = this.guestStats.get(guestId) || { wins: 0, losses: 0, draws: 0 }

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
          // Update guest W/L/D
          this.guestStats.set(guestId, { ...guestStats, losses: guestStats.losses + 1 })
        } else if (registeredUserLost) {
          registeredUser.losses += 1
          const { winnerNewRating, loserNewRating } = calculateNewEloRatings(guestOldRating, registeredUser.rating)
          guestNewRating = winnerNewRating
          registeredUser.rating = loserNewRating
          guestRatingChange = winnerNewRating - guestOldRating
          // Update guest W/L/D
          this.guestStats.set(guestId, { ...guestStats, wins: guestStats.wins + 1 })
        } else {
          registeredUser.draws += 1
          // No rating change for draws
          guestRatingChange = 0
          // Update guest W/L/D
          this.guestStats.set(guestId, { ...guestStats, draws: guestStats.draws + 1 })
        }

        await registeredUser.save()

        // Update stored guest rating and last activity
        this.guestRatings.set(guestId, guestNewRating)
        this.guestLastActivity.set(guestId, Date.now())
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
        // Update Elo ratings
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player1.rating, player2.rating)
        console.log(
          `RATING DEBUG: Player1 wins - winnerNewRating: ${winnerNewRating}, loserNewRating: ${loserNewRating}`
        )
        player1.rating = winnerNewRating
        player2.rating = loserNewRating
      } else if (result === "player2Wins") {
        player1.losses += 1
        player2.wins += 1
        // Update Elo ratings
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(player2.rating, player1.rating)
        console.log(
          `RATING DEBUG: Player2 wins - winnerNewRating: ${winnerNewRating}, loserNewRating: ${loserNewRating}`
        )
        player2.rating = winnerNewRating
        player1.rating = loserNewRating
      } else {
        player1.draws += 1
        player2.draws += 1
        // No rating change for draws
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

  private handleTurnExpiry(gameId: string): void {
    const game = this.games[gameId]
    if (!game) return

    // Logic to switch turns
    game.turn = game.turn === game.player1.id ? game.player2.id : game.player1.id

    // Notify players of turn change
    const player1SocketId = onlineUsers.get(game.player1.id)
    const player2SocketId = onlineUsers.get(game.player2.id)

    if (player1SocketId) {
      this.io.to(player1SocketId).emit("turn-expired", { turn: game.turn })
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("turn-expired", { turn: game.turn })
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
    // Player 1 fills [0][0] with "C" to form "CAT" ([0][0]-[0][1]-[0][2])
    // Player 2 fills [4][4] with "G" to form "DOG" ([4][2]-[4][3]-[4][4])
    const testGrid = [
      ["",  "A", "T", "S", "E"],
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
