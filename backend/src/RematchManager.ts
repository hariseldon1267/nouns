import { Server as SocketIOServer, Socket } from "socket.io"
import { onlineUsers } from "./state"
import type { RematchPayload } from "./contracts/payloads"
import { actorOf } from "./socketActor"

type CreatePreGameFn = (player1Id: string, player2Id: string) => Promise<void>
type IsInGameFn = (playerId: string) => boolean

// How long after a game ends a rematch can still be agreed. In memory only,
// like invites: a restart forgets it (the players re-invite).
export const REMATCH_OPEN_MS = 10 * 60 * 1000

interface FinishedGame {
  player1Id: string
  player2Id: string
  // Players who pressed Rematch.
  offeredBy: Set<string>
  endedAt: number
}

// Rematches: after a game ends both players stay on the result screen; either
// may offer a rematch, and once both have, a new pre-game starts with the other
// player moving first. Leaving for the lobby (or going offline, or starting
// another game) withdraws it, and the opponent is told (`rematch-unavailable`).
export default class RematchManager {
  private finished = new Map<string, FinishedGame>()
  // Each player's last finished game that can still be rematched.
  private byPlayer = new Map<string, string>()

  constructor(
    private io: SocketIOServer,
    private createPreGame: CreatePreGameFn,
    private isInGame: IsInGameFn
  ) {}

  // A game has just ended: its players may now ask for a rematch.
  open(gameId: string, player1Id: string, player2Id: string): void {
    const now = Date.now()
    for (const [id, game] of this.finished) {
      if (now - game.endedAt > REMATCH_OPEN_MS) this.close(id)
    }
    this.leave(player1Id)
    this.leave(player2Id)
    this.finished.set(gameId, { player1Id, player2Id, offeredBy: new Set(), endedAt: now })
    this.byPlayer.set(player1Id, gameId)
    this.byPlayer.set(player2Id, gameId)
  }

  // `offer-rematch`: the actor asks for (or accepts) a rematch of `gameId`.
  async handleOffer(socket: Socket, data: any): Promise<void> {
    const actor = actorOf(socket)
    if (!actor) return
    const gameId = data?.gameId
    const game = typeof gameId === "string" ? this.finished.get(gameId) : undefined
    if (!game || (game.player1Id !== actor && game.player2Id !== actor)) {
      if (typeof gameId === "string") socket.emit("rematch-unavailable", { gameId } satisfies RematchPayload)
      return
    }
    const opponent = game.player1Id === actor ? game.player2Id : game.player1Id
    const opponentSocketId = onlineUsers.get(opponent)
    if (Date.now() - game.endedAt > REMATCH_OPEN_MS || !opponentSocketId || this.isInGame(opponent)) {
      this.close(gameId)
      socket.emit("rematch-unavailable", { gameId } satisfies RematchPayload)
      return
    }

    game.offeredBy.add(actor)
    if (game.offeredBy.size < 2) {
      this.io.to(opponentSocketId).emit("rematch-offered", { gameId } satisfies RematchPayload)
      return
    }
    // Both agreed. The last game's player 2 moves first this time.
    this.close(gameId)
    await this.createPreGame(game.player2Id, game.player1Id)
  }

  // `leave-finished-game`: the actor left the result screen for the lobby.
  handleLeave(socket: Socket, _data?: unknown): void {
    const actor = actorOf(socket)
    if (actor) this.leave(actor)
  }

  // The player is gone from their last result (lobby, offline, a new game):
  // the rematch is off, and the opponent hears it.
  leave(playerId: string): void {
    const gameId = this.byPlayer.get(playerId)
    if (!gameId) return
    const game = this.finished.get(gameId)
    this.close(gameId)
    if (!game) return
    const opponent = game.player1Id === playerId ? game.player2Id : game.player1Id
    const socketId = onlineUsers.get(opponent)
    if (socketId) this.io.to(socketId).emit("rematch-unavailable", { gameId } satisfies RematchPayload)
  }

  // An offer the opponent made while this player was reconnecting.
  offerPendingFor(playerId: string): RematchPayload | null {
    const gameId = this.byPlayer.get(playerId)
    const game = gameId ? this.finished.get(gameId) : undefined
    if (!gameId || !game) return null
    const opponent = game.player1Id === playerId ? game.player2Id : game.player1Id
    return game.offeredBy.has(opponent) ? { gameId } : null
  }

  private close(gameId: string): void {
    const game = this.finished.get(gameId)
    if (!game) return
    this.finished.delete(gameId)
    for (const id of [game.player1Id, game.player2Id]) {
      if (this.byPlayer.get(id) === gameId) this.byPlayer.delete(id)
    }
  }
}
