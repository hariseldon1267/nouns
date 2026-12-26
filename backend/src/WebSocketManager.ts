// backend/src/WebSocketManager.ts

import { randomUUID } from "crypto"
import { Server as SocketIOServer, Socket } from "socket.io"
import { Server as HTTPServer } from "http"
import User from "../models/User"
import Word from "../models/Word"
import { onlineUsers, games } from "./state"
import { getRandomWord } from "./utils"
import { ratingChangesForResult, ratingOutcomes, type GameResult, type RatingOutcomes } from "./elo"
import TimerManager from "./TimerManager"
import GuestManager from "./GuestManager"
import GameStore from "./GameStore"
import RematchManager from "./RematchManager"
import InviteManager from "./InviteManager"
import MatchmakingManager from "./MatchmakingManager"
import { verifyAccessToken } from "./auth/tokens"
import { actorClaiming, actorOf } from "./socketActor"
import { allowedOrigins } from "./origins"
import { logger } from "./logger"
import { validateMove, type Cell } from "./moveValidation"
import { displayName, guestDisplayName, toPublicGame, toPublicOnlineUser } from "./publicPayloads"
import type {
  ChatMessage,
  GameEndedPayload,
  OnlineUsersUpdatePayload,
  PreGamePayload,
  TimerStartPayload,
  TurnExpiredPayload
} from "./contracts/payloads"

// Placeholder pushed into a player's word list when their turn expires without a
// submission, so the missed turn is visible instead of silently leaving a gap.
// The frontend renders this value specially (see SubmittedWords.tsx).
export const MISSED_TURN_PLACEHOLDER = "---"

// Total missed turns (cumulative, not necessarily consecutive) that forfeit the
// game. Reaching this loses, like quitting — keeps players from stalling.
export const MAX_MISSED_TURNS = 2

// How long a player's last result is kept to be sent again on reconnect (see
// sendGameEnded). In memory only, like invites: a restart forgets it.
export const RESULT_KEPT_MS = 10 * 60 * 1000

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
  // Rating each player stands to gain or lose, shown in the pre-game lobby.
  // Kept on the game so a player who reloads during pre-game sees it again.
  ratingChanges?: RatingChanges
  // When the current turn runs out (ms since epoch); null before the game
  // starts. Saved with the game, so a restart can rebuild the turn timer.
  turnEndsAt?: number | null
}

type RatingChanges = { player1: RatingOutcomes; player2: RatingOutcomes }

interface Player {
  id: string
  userName: string
  // Rating at the start of the game (shown to both players; the stored rating
  // changes only once the game ends).
  rating: number
  score: number
  selectedCells: any[]
  words: string[]
  isReady?: boolean
  country: string | null
}

class WebSocketManager {
  private io: SocketIOServer
  private games: { [key: string]: Game }
  private disconnectTimeouts: Map<string, NodeJS.Timeout>
  private timerManager: TimerManager
  private timerDuration: number = 90000 // 90 seconds in milliseconds
  private guestManager: GuestManager
  private gameStore: GameStore
  private shuttingDown = false
  private recentResults = new Map<string, { payload: GameEndedPayload; at: number }>()
  private inviteManager: InviteManager
  private matchmakingManager: MatchmakingManager
  private rematchManager: RematchManager

  constructor(private httpServer: HTTPServer) {
    // Cross-origin browsers allowed in (see origins.ts). Native apps send no
    // Origin, so they connect regardless of this list.
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: allowedOrigins(),
        methods: ["GET", "POST"]
      }
    })
    this.games = games
    this.disconnectTimeouts = new Map()
    this.timerManager = new TimerManager()
    this.guestManager = new GuestManager(() => Array.from(onlineUsers.keys()).filter((id) => id.startsWith("guest-")))
    this.gameStore = new GameStore(games, (gameId) => this.resumeGame(gameId))
    this.inviteManager = new InviteManager(this.io, this.getUserDetails.bind(this), this.createPreGame.bind(this))
    this.matchmakingManager = new MatchmakingManager(this.createPreGame.bind(this))
    this.rematchManager = new RematchManager(
      this.io,
      this.createPreGame.bind(this),
      (playerId) => this.gameStore.findInMemory(playerId) !== null
    )
    this.setupAuthMiddleware()
    this.setupEvents()
  }

  // Verify the handshake token and stamp the authenticated id onto the socket.
  // A connection without a valid token (user or guest) is refused. Every handler
  // takes the acting player from socket.data.userId (actorOf), never from the
  // payload, so a client can only ever act as the user its token proves.
  private setupAuthMiddleware(): void {
    this.io.use((socket: Socket, next: (err?: Error) => void) => {
      const token = socket.handshake.auth?.token
      const payload = verifyAccessToken(typeof token === "string" ? token : undefined)
      if (!payload?.sub) {
        next(new Error("unauthorized"))
        return
      }
      const userId = String(payload.sub)
      socket.data.userId = userId
      socket.data.guest = !!payload.guest
      // The player's game is loaded before the connection is accepted (after a
      // deploy it is only in the database), so `user-connected` and every event
      // sent right behind it find it in memory. A failed load doesn't refuse
      // the connection (loadForPlayer never rejects).
      const game = this.gameStore.loadForPlayer(userId)
      if (!userId.startsWith("guest-")) {
        game.then(() => next())
        return
      }
      // A guest's record is loaded before the connection is accepted, so every
      // handler can read it synchronously; a guest whose record is gone (ended,
      // expired) is refused, and the app starts a new guest.
      Promise.all([this.guestManager.load(userId), game]).then(
        ([exists]) => next(exists ? undefined : new Error("unauthorized")),
        (error) => next(error instanceof Error ? error : new Error("unauthorized"))
      )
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

  // The game `playerId` plays, loading it from the database if this instance
  // doesn't hold it yet (GET /api/getCurrentGameState after a deploy).
  loadGameForPlayer(playerId: string): Promise<[string, Game] | null> {
    return this.gameStore.loadForPlayer(playerId)
  }

  // Saves a game changed from outside the handlers (test routes).
  saveGame(gameId: string): Promise<void> {
    return this.gameStore.save(gameId)
  }

  // Ends a game without a result (test-only seedUser): out of memory and the
  // database, timer stopped.
  async discardGame(gameId: string): Promise<void> {
    this.timerManager.clearTimer(gameId)
    await this.gameStore.remove(gameId)
  }

  // Lets go of one game the way shutdown does: timer stopped, saved, dropped
  // from memory; the next instance picks it up from the database. Shutdown
  // does this for every game; the e2e "survives a deploy" spec calls it for
  // one game through a test-only route, since the stack's backend keeps
  // serving other tests.
  async releaseGame(gameId: string): Promise<void> {
    this.timerManager.clearTimer(gameId)
    await this.gameStore.release(gameId)
  }

  // Clean shutdown (SIGTERM on a deploy; see server.ts). Running games are not
  // ended: each one is saved and released, so the new instance loads it when
  // its players reconnect. Then every socket is closed without a disconnect
  // packet, which makes Socket.io clients reconnect on their own (to the new
  // instance). Events that arrive meanwhile are dropped.
  async shutdown(): Promise<void> {
    if (this.shuttingDown) return
    this.shuttingDown = true
    this.gameStore.close()
    // Stop accepting new connections; open sockets stay until io.close below.
    this.httpServer.close?.(() => {})
    for (const timeout of this.disconnectTimeouts.values()) clearTimeout(timeout)
    this.disconnectTimeouts.clear()
    this.guestManager.stopCleanup()

    const gameIds = Object.keys(this.games)
    gameIds.forEach((gameId) => this.timerManager.clearTimer(gameId))
    await this.gameStore.flush()
    await Promise.all(gameIds.map((gameId) => this.gameStore.release(gameId)))
    logger.info(`Shutdown: saved ${gameIds.length} running game(s)`)

    await new Promise<void>((resolve) => this.io.close(() => resolve()))
  }

  // A game just taken from the database into memory (GameStore.onLoaded):
  // restart its turn timer for the time left. Turns that ran out while no
  // instance held the game are applied the normal way (handleTurnExpiry), each
  // one starting when the one before ran out, so a deploy can neither freeze a
  // game nor skip a forfeit.
  private async resumeGame(gameId: string): Promise<void> {
    const game = this.games[gameId]
    if (!game?.player1.isReady || !game.player2.isReady || !game.turnEndsAt) return
    while (this.games[gameId] && game.turnEndsAt <= Date.now()) {
      await this.handleTurnExpiry(gameId, game.turnEndsAt)
    }
    if (!this.games[gameId]) return
    this.timerManager.startTimer(gameId, game.turnEndsAt - Date.now(), () => this.handleTurnExpiry(gameId))
  }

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


  // A guest who ended (logged out, or signed up and now has a new id) is never
  // coming back: take the guest id offline at once instead of after the 10 s
  // reconnect grace, so nobody sees (or invites) a "Guest-…" ghost.
  dropEndedGuest(guestId: string): void {
    const timeout = this.disconnectTimeouts.get(guestId)
    if (timeout) {
      clearTimeout(timeout)
      this.disconnectTimeouts.delete(guestId)
    }
    onlineUsers.delete(guestId)
    this.matchmakingManager.removeFromQueue(guestId)
    this.inviteManager.cleanupInvitesForPlayer(guestId)
    this.inviteManager.broadcastInviteCleanup(guestId)
    this.broadcastOnlineUsers()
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
      socket.on("cancel-pre-game", (data: any) => this.handleCancelPreGame(socket, data))
      socket.on("cancel-invite", (data: any) => this.inviteManager.handleCancelInvite(socket, data))
      socket.on("find-match", (data: any) => this.matchmakingManager.handleFindMatch(socket, data))
      socket.on("cancel-find-match", (data: any) => this.matchmakingManager.handleCancelFindMatch(socket, data))
      socket.on("disconnect", () => this.handleDisconnect(socket))
      socket.on("quit-game", (data: any) => this.handleQuitGame(socket, data))
      socket.on("offer-rematch", (data: any) => this.rematchManager.handleOffer(socket, data))
      socket.on("leave-finished-game", (data: any) => this.rematchManager.handleLeave(socket, data))
    })
  }

  // The game `gameId` names, if the actor is one of its two players. A game
  // held in memory comes back synchronously (not a promise), so the handler
  // acts on it before any later event: `await` would yield even for a plain
  // value, and an event sent right behind this one could overtake it. Only a
  // game this instance doesn't hold (after a deploy) is loaded from the
  // database first. Callers await only a promise:
  //   const found = this.gameOfPlayer(...)
  //   const game = found instanceof Promise ? await found : found
  private gameOfPlayer(gameId: unknown, actor: string, event: string): Game | null | Promise<Game | null> {
    if (this.shuttingDown) return null
    const check = (game: Game | null): Game | null => {
      if (!game) {
        logger.debug(`${event}: game not found`)
        return null
      }
      if (game.player1?.id !== actor && game.player2?.id !== actor) {
        logger.warn(`${event}: rejected, sender is not a player of the game`)
        return null
      }
      return game
    }
    const held = typeof gameId === "string" ? this.games[gameId] : undefined
    return held ? check(held) : this.gameStore.load(gameId).then(check)
  }

  private async getUserDetails(userId: string) {
    // Handle guests (no DB lookup needed)
    if (userId.startsWith("guest-")) {
      return {
        id: userId,
        userName: guestDisplayName(userId),
        rating: this.guestManager.getRating(userId),
        country: this.guestManager.getCountry(userId)
      }
    }

    // Regular user DB fetch
    try {
      const user = await User.findById(userId, "userName _id rating country").lean()
      if (user) {
        return {
          id: user._id,
          userName: displayName(user),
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

      // Fetch registered users from DB. Everyone online receives this list, so
      // only public fields: never the email.
      const registeredUsers = (
        await User.find({ _id: { $in: availableRegisteredIds } }, "userName rating country").lean()
      ).map(toPublicOnlineUser)

      // Create guest user objects (no DB)
      const guestUsers = availableGuestIds.map((guestId) =>
        toPublicOnlineUser({
          _id: guestId,
          userName: guestDisplayName(guestId),
          rating: this.guestManager.getRating(guestId),
          country: this.guestManager.getCountry(guestId)
        })
      )

      // Combine and broadcast
      const allUsers = [...registeredUsers, ...guestUsers]
      logger.debug(
        `BROADCAST ONLINE USERS - ${onlineUserIds.length} online, ${allUsers.length} available (${registeredUsers.length} registered, ${guestUsers.length} guests)`
      )
      onlineUsers.forEach((socketId) => {
        const payload: OnlineUsersUpdatePayload = { onlineUsers: allUsers }
        this.io.to(socketId).emit("online-users-update", payload)
      })
      logger.debug("BROADCAST ONLINE USERS - Sent to", onlineUsers.size, "connected sockets")
    } catch (error) {
      console.error("Error broadcasting online users:", error)
    }
  }

  // Synchronous on purpose: a client sends its next event (find-match, an
  // invite) right after this one, and that must find the user online already.
  // A guest's record was loaded by the handshake (setupAuthMiddleware).
  private handleUserConnected(socket: Socket, _data?: unknown): void {
    // The token-verified id is the user; anything in the payload (an id, a
    // guest's rating) is ignored: a guest plays at the rating the server holds.
    const userId = actorOf(socket)
    if (!userId) return
    // Dropped from the cache since the handshake (the hourly sweep): reload.
    if (userId.startsWith("guest-") && !this.guestManager.has(userId)) void this.guestManager.load(userId)

    console.log(`User with ID ${userId} connected with socket ID ${socket.id}`)
    onlineUsers.set(userId, socket.id)

    // Clear the disconnect timeout if it exists (for both guests and registered users)
    if (this.disconnectTimeouts.has(userId)) {
      clearTimeout(this.disconnectTimeouts.get(userId))
      this.disconnectTimeouts.delete(userId)
      console.log(`Cleared disconnect timeout for user ID ${userId}`)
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

    // In a running game (loaded by the handshake if it came from the
    // database): send the board as it is now and the time left on the turn. A
    // socket that dropped and came back (a deploy) may have missed moves or an
    // expired turn meanwhile, and its app is still showing the old board.
    const gameEntry = this.gameStore.findInMemory(userId)
    if (gameEntry) {
      const [gameId, game] = gameEntry
      const started = game.player1.isReady && game.player2.isReady
      const remainingTime = game.turnEndsAt ? game.turnEndsAt - Date.now() : 0
      logger.debug(`user-connected: ${userId} in game ${gameId}, ${remainingTime}ms left on the turn`)
      if (started) socket.emit("game-state-update", this.sanitizeGame(game))
      if (remainingTime > 0) {
        socket.emit("timer-start", { duration: remainingTime } satisfies TimerStartPayload)
      }
    } else {
      // Not in a game: a result this player may have missed while reconnecting.
      const missed = this.recentResults.get(userId)
      if (missed) {
        this.recentResults.delete(userId)
        socket.emit("game-ended", missed.payload)
      }
      // A rematch the opponent offered while this player was reconnecting.
      const offer = this.rematchManager.offerPendingFor(userId)
      if (offer) socket.emit("rematch-offered", offer)
    }

    // Broadcast updated online users list to all connected users
    this.broadcastOnlineUsers()
  }

  private async createPreGame(player1Id: string, player2Id: string): Promise<void> {
    if (this.shuttingDown) return
    const player1Details = await this.getUserDetails(player1Id)
    const player2Details = await this.getUserDetails(player2Id)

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
        userName: player1Details.userName,
        rating: player1Details.rating,
        score: 0,
        selectedCells: [],
        words: [],
        country: player1Details.country
      },
      player2: {
        id: player2Id,
        userName: player2Details.userName,
        rating: player2Details.rating,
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
    logger.info(`Created game ${gameId}: ${player1Id} vs ${player2Id} (${Object.keys(games).length} live)`)

    // Potential rating changes, from the same Elo function the result uses
    const ratingChanges: RatingChanges = {
      player1: ratingOutcomes(player1Details.rating, player2Details.rating),
      player2: ratingOutcomes(player2Details.rating, player1Details.rating)
    }
    games[gameId].ratingChanges = ratingChanges
    void this.gameStore.save(gameId)

    // Both players get the same lobby; only the opponent's name differs.
    const players = {
      player1: {
        id: player1Id,
        userName: player1Details.userName,
        rating: player1Details.rating,
        country: player1Details.country
      },
      player2: {
        id: player2Id,
        userName: player2Details.userName,
        rating: player2Details.rating,
        country: player2Details.country
      }
    }
    const preGameFor = (opponentUserName: string): PreGamePayload => ({
      gameId,
      ...players,
      opponentUserName,
      ratingChanges
    })
    this.io.to(player1SocketId).emit("pre-game", preGameFor(player2Details.userName))
    this.io.to(player2SocketId).emit("pre-game", preGameFor(player1Details.userName))

    // A new game: their last results are old news, and so is a rematch of
    // their last games (the other player of one is told).
    this.recentResults.delete(player1Id)
    this.recentResults.delete(player2Id)
    this.rematchManager.leave(player1Id)
    this.rematchManager.leave(player2Id)

    // Clean up all invites for both players
    this.inviteManager.cleanupInvitesForPlayer(player1Id)
    this.inviteManager.cleanupInvitesForPlayer(player2Id)

    // Notify all players about invite cleanup
    this.inviteManager.broadcastInviteCleanup(player1Id)
    this.inviteManager.broadcastInviteCleanup(player2Id)

    // Update online users list to hide players who are now in pre-game
    this.broadcastOnlineUsers()
  }

  private async handlePlayerReady(socket: Socket, data: any): Promise<void> {
    const { gameId } = data ?? {}
    const playerId = actorClaiming(socket, data?.playerId, "player-ready")
    if (!playerId) return
    const found = this.gameOfPlayer(gameId, playerId, "player-ready")
    const game = found instanceof Promise ? await found : found
    if (!game) return

    logger.debug(`player-ready: player ${playerId} in game ${gameId}`)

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
        this.io.to(player1SocketId).emit("game-start", { gameId, gameData: toPublicGame(game) })
        this.io.to(player2SocketId).emit("game-start", { gameId, gameData: toPublicGame(game) })

        console.log(
          `Emitting 'game-start' to Player 1 (ID: ${game.player1.id}, Socket ID: ${player1SocketId}) and Player 2 (ID: ${game.player2.id}, Socket ID: ${player2SocketId}) with Game ID: ${gameId}`
        )

        // Update online users list to hide players who are now in game
        this.broadcastOnlineUsers()

        game.turnEndsAt = Date.now() + this.timerDuration
        this.timerManager.startTimer(gameId, this.timerDuration, () => this.handleTurnExpiry(gameId))

        console.log(`Starting turn timer for game ${gameId} with duration ${this.timerDuration}ms`)
        this.io.to(player1SocketId).emit("timer-start", { duration: this.timerDuration } satisfies TimerStartPayload)
        this.io.to(player2SocketId).emit("timer-start", { duration: this.timerDuration } satisfies TimerStartPayload)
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
    void this.gameStore.save(gameId)
  }

  private async handleSubmitWord(socket: Socket, data: any): Promise<void> {
    try {
      // Any gameGrid the client sends is ignored: the new grid is built from the
      // server's own copy (see validateMove).
      const { gameId } = data ?? {}

      if (!gameId) {
        console.error("Game ID is undefined")
        socket.emit("submit-word-failure", "Game ID is missing")
        return
      }

      if (this.shuttingDown) return
      // A game this instance doesn't hold yet (after a deploy) is loaded first.
      const game = this.games[gameId] ?? (await this.gameStore.load(gameId))

      if (!game) {
        console.error(`Game with ID ${gameId} not found.`)
        socket.emit("submit-word-failure", "Game not found")
        return
      }

      // Validate it's the player's turn: the player the token proves, not the
      // socket id in onlineUsers. A move the app buffered while disconnected
      // (a deploy, a network blip) arrives before its user-connected, when
      // onlineUsers doesn't know the new socket yet; it must still count.
      if (actorOf(socket) !== game.turn) {
        console.error("Not player's turn.")
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }

      // Check the move against the server's grid before touching the database.
      const move = validateMove(game.gameGrid, data)
      if (move.ok === false) {
        logger.debug(`submit-word: rejected move in game ${gameId}: ${move.reason}`)
        socket.emit("submit-word-failure", move.reason)
        socket.emit("game-state-update", this.sanitizeGame(game))
        return
      }
      const { word } = move

      // Check if the word exists in the database
      const wordExists = await Word.findOne({ word: word.toLowerCase() })
      logger.debug(`submit-word: "${word}" in game ${gameId} ${wordExists ? "found" : "not found"} in dictionary`)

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

      // Update the game state
      game.gameGrid = move.grid
      const currentPlayer = game.turn === game.player1.id ? game.player1 : game.player2
      currentPlayer.words.push(word)
      currentPlayer.score += word.length
      game.wordDefinitions[word.toLowerCase()] = wordExists.description || "No definition available"
      game.lastSubmittedWord = word
      game.lastSubmittedCells = move.cells
      game.lastNewLetterCell = move.newLetterCell

      // Switch turns
      game.turn = game.turn === game.player1.id ? game.player2.id : game.player1.id

      // Reset the turn timer
      game.turnEndsAt = Date.now() + this.timerDuration
      this.timerManager.resetTimer(gameId, this.timerDuration, () => this.handleTurnExpiry(gameId))
      // Saved before the result is checked: a full board deletes it again.
      void this.gameStore.save(gameId)

      // Get socket IDs for both players
      const player1SocketId = onlineUsers.get(game.player1.id)
      const player2SocketId = onlineUsers.get(game.player2.id)

      // Broadcast updated game state to both players
      if (player1SocketId) {
        this.io.to(player1SocketId).emit("game-state-update", this.sanitizeGame(game))
        this.io.to(player1SocketId).emit("timer-start", { duration: this.timerDuration } satisfies TimerStartPayload)
      }
      if (player2SocketId) {
        this.io.to(player2SocketId).emit("game-state-update", this.sanitizeGame(game))
        this.io.to(player2SocketId).emit("timer-start", { duration: this.timerDuration } satisfies TimerStartPayload)
      }

      console.log(`Resetting turn timer for game ${gameId} with duration ${this.timerDuration}ms`)
      console.log("Game state broadcasted successfully.")

      await this.checkGameEnd(gameId)
    } catch (error) {
      console.error("Error processing word submission:", error)
      socket.emit("submit-word-failure", "Error processing your action")
    }
  }

  private async handleSendChatMessage(socket: Socket, data: any): Promise<void> {
    const { gameId, message } = data ?? {}
    if (!gameId || typeof message !== "string" || !message.trim()) return

    const senderId = actorClaiming(socket, data.senderId, "send-chat-message")
    if (!senderId) return
    const found = this.gameOfPlayer(gameId, senderId, "send-chat-message")
    const game = found instanceof Promise ? await found : found
    if (!game) return

    const isPlayer1 = game.player1.id === senderId

    // Get sender display name
    const senderName = isPlayer1 ? game.player1.userName : game.player2.userName

    // Create chat message object
    const chatMessage: ChatMessage = {
      senderId,
      senderName,
      message: message.trim(),
      timestamp: Date.now()
    }

    // Add to game messages
    game.messages.push(chatMessage)
    void this.gameStore.save(gameId)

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

  // What both players may see of a game (allow-list: no emails, no server state)
  private sanitizeGame(game: any) {
    return toPublicGame(game)
  }

  private async handleCancelPreGame(socket: Socket, data: any): Promise<void> {
    const gameId = data?.gameId
    const actor = actorOf(socket)
    if (!actor) return
    const found = this.gameOfPlayer(gameId, actor, "cancel-pre-game")
    const game = found instanceof Promise ? await found : found
    if (!game) return
    // Once both players are ready the game has started: leaving it is a quit
    // (which costs rating), not a free cancel.
    if (game.player1.isReady && game.player2.isReady) {
      logger.warn("cancel-pre-game: rejected, the game has already started")
      return
    }
    console.log(`Pre-game cancelled for game ID: ${gameId}`)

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
    void this.gameStore.remove(gameId)
    console.log(`Game ${gameId} removed due to pre-game cancellation`)

    // Update online users list to show players as available again
    this.broadcastOnlineUsers()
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
      this.rematchManager.leave(userIdToLogout)

      // A guest's record is deleted by POST /auth/logout, which ends the guest
      // (one-time players, handoff 18); this only takes the socket offline.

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
      // A guest's record expires a day after they were last seen: now.
      void this.guestManager.touch(userIdToDisconnect)
      console.log(`Setting disconnect timeout for user ${userIdToDisconnect}`)
      const timeout = setTimeout(() => {
        // Remove the user from the online users list after the timeout
        console.log(`Timeout expired, removing user ${userIdToDisconnect} from online users`)
        onlineUsers.delete(userIdToDisconnect)
        this.disconnectTimeouts.delete(userIdToDisconnect)

        // Remove from matchmaking queue if present
        this.matchmakingManager.removeFromQueue(userIdToDisconnect!)
        this.rematchManager.leave(userIdToDisconnect!)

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

  private async handleQuitGame(socket: Socket, data: any): Promise<void> {
    // The player who sent the quit event forfeits: the one the token proves,
    // never an id from the payload (that would let anyone make their opponent
    // forfeit).
    const quitterId = actorClaiming(socket, data?.playerId ?? data?.userId, "quit-game")
    if (!quitterId) return
    const gameId = data?.gameId
    const found = this.gameOfPlayer(gameId, quitterId, "quit-game")
    if (!(found instanceof Promise ? await found : found)) return
    await this.endGameByForfeit(gameId, quitterId, "You quit the game", "Opponent quit the game")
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

    this.sendGameEnded(game.player1.id, {
      gameId,
      result: isPlayer1Loser ? "lose" : "win",
      ratingChange: ratingChanges?.player1Change || 0,
      reason: isPlayer1Loser ? loserReason : winnerReason
    })
    this.sendGameEnded(game.player2.id, {
      gameId,
      result: isPlayer1Loser ? "win" : "lose",
      ratingChange: ratingChanges?.player2Change || 0,
      reason: isPlayer1Loser ? winnerReason : loserReason
    })

    // Stop the timer before cleanup
    this.timerManager.clearTimer(gameId)
    this.rematchManager.open(gameId, game.player1.id, game.player2.id)

    // Perform cleanup: the game ends here, so does its document
    void this.gameStore.remove(gameId)

    // Update online users list to show players as available again
    this.broadcastOnlineUsers()
  }

  // Sends a player their result, and keeps it for a while: a player whose
  // socket is reconnecting (a deploy, a network blip) isn't registered under
  // the new socket yet and would never get it, and their app would go on
  // showing a game that is over. user-connected sends it again (once); the
  // app shows it only for the game on its screen, so a duplicate is harmless.
  private sendGameEnded(playerId: string, payload: GameEndedPayload): void {
    const now = Date.now()
    for (const [id, kept] of this.recentResults) {
      if (now - kept.at > RESULT_KEPT_MS) this.recentResults.delete(id)
    }
    this.recentResults.set(playerId, { payload, at: now })
    const socketId = onlineUsers.get(playerId)
    if (socketId) this.io.to(socketId).emit("game-ended", payload)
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
      this.sendGameEnded(game.player1.id, {
        gameId,
        result: result === "player1Wins" ? "win" : result === "player2Wins" ? "lose" : "draw",
        ratingChange: ratingChanges?.player1Change || 0
      })
      this.sendGameEnded(game.player2.id, {
        gameId,
        result: result === "player2Wins" ? "win" : result === "player1Wins" ? "lose" : "draw",
        ratingChange: ratingChanges?.player2Change || 0
      })

      // Stop the timer before cleanup
      this.timerManager.clearTimer(gameId)
      this.rematchManager.open(gameId, game.player1.id, game.player2.id)

      // Perform cleanup: the game ends here, so does its document
      void this.gameStore.remove(gameId)

      // Update online users list to show players as available again
      this.broadcastOnlineUsers()
    }
  }

  // Applies a finished game to both players: rating (Elo, draws included) and the
  // win/loss/draw count. Registered players are saved to the database, guests are
  // kept in memory. Returns each player's rating change for `game-ended`.
  private async updateUserStats(
    player1Id: string,
    player2Id: string,
    result: GameResult
  ): Promise<{ player1Change: number; player2Change: number } | null> {
    try {
      const isGuest = (id: string) => id.startsWith("guest-")
      const user1 = isGuest(player1Id) ? null : await User.findById(player1Id)
      const user2 = isGuest(player2Id) ? null : await User.findById(player2Id)
      if ((!isGuest(player1Id) && !user1) || (!isGuest(player2Id) && !user2)) {
        console.error("One or both players not found for updating stats.")
        return null
      }

      // A guest may have dropped out of the cache (disconnected for a while):
      // load their stored stats before computing anything from them.
      for (const id of [player1Id, player2Id]) {
        if (isGuest(id) && !(await this.guestManager.load(id))) {
          console.error(`Guest ${id} has no record; not updating stats.`)
          return null
        }
      }
      const ratingOf = (id: string, user: any): number => (user ? user.rating ?? 1000 : this.guestManager.getRating(id))
      const player1Rating = ratingOf(player1Id, user1)
      const player2Rating = ratingOf(player2Id, user2)
      const changes = ratingChangesForResult(player1Rating, player2Rating, result)

      const outcome1 = result === "player1Wins" ? "wins" : result === "draw" ? "draws" : "losses"
      const outcome2 = result === "player2Wins" ? "wins" : result === "draw" ? "draws" : "losses"
      await this.applyResult(player1Id, user1, player1Rating + changes.player1Change, outcome1)
      await this.applyResult(player2Id, user2, player2Rating + changes.player2Change, outcome2)

      logger.debug(
        `Ratings after ${result}: ${player1Id} ${player1Rating}→${player1Rating + changes.player1Change}, ` +
          `${player2Id} ${player2Rating}→${player2Rating + changes.player2Change}`
      )
      return changes
    } catch (error) {
      console.error("Error updating user stats:", error)
      return null
    }
  }

  private async applyResult(
    playerId: string,
    user: any,
    newRating: number,
    outcome: "wins" | "losses" | "draws"
  ): Promise<void> {
    if (user) {
      user.rating = newRating
      user[outcome] = (user[outcome] ?? 0) + 1
      await user.save()
      return
    }
    const stats = { ...this.guestManager.getStats(playerId), rating: newRating }
    stats[outcome] += 1
    await this.guestManager.saveResult(playerId, stats)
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

  // `expiredAt`: when the turn ran out, if that was a while ago (a game loaded
  // after a deploy, see resumeGame); the next turn's clock starts from it.
  private async handleTurnExpiry(gameId: string, expiredAt?: number): Promise<void> {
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
      this.io.to(player1SocketId).emit("turn-expired", { turn: game.turn } satisfies TurnExpiredPayload)
      this.io.to(player1SocketId).emit("game-state-update", this.sanitizeGame(game))
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("turn-expired", { turn: game.turn } satisfies TurnExpiredPayload)
      this.io.to(player2SocketId).emit("game-state-update", this.sanitizeGame(game))
    }

    console.log(`Turn expired for game ${gameId}. New turn: ${game.turn}`)

    // Restart the timer for the next turn
    game.turnEndsAt = (expiredAt ?? Date.now()) + this.timerDuration
    const duration = expiredAt === undefined ? this.timerDuration : Math.max(0, game.turnEndsAt - Date.now())
    this.timerManager.resetTimer(gameId, duration, () => this.handleTurnExpiry(gameId))
    void this.gameStore.save(gameId)

    // Emit timer-start event to both players
    if (player1SocketId) {
      this.io.to(player1SocketId).emit("timer-start", { duration } satisfies TimerStartPayload)
    }
    if (player2SocketId) {
      this.io.to(player2SocketId).emit("timer-start", { duration } satisfies TimerStartPayload)
    }
  }

}

export default WebSocketManager
