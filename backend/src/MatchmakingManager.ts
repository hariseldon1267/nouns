import { Socket } from "socket.io"
import { actorClaiming } from "./socketActor"

type CreatePreGameFn = (player1Id: string, player2Id: string) => Promise<void>

export default class MatchmakingManager {
  private queue: string[] = []
  private createPreGame: CreatePreGameFn

  constructor(createPreGame: CreatePreGameFn) {
    this.createPreGame = createPreGame
  }

  // Snapshot of queued user ids, oldest first (read-only; for test inspection).
  getQueue(): string[] {
    return [...this.queue]
  }

  isInQueue(userId: string): boolean {
    return this.queue.includes(userId)
  }

  removeFromQueue(userId: string): void {
    const index = this.queue.indexOf(userId)
    if (index !== -1) {
      this.queue.splice(index, 1)
      console.log(`Removed ${userId} from matchmaking queue. Queue size: ${this.queue.length}`)
    }
  }

  // The queued user is the socket's verified user; a `userId` in the payload
  // may only repeat it.
  async handleFindMatch(socket: Socket, data: any): Promise<void> {
    const userId = actorClaiming(socket, data?.userId, "find-match")
    if (!userId) return
    console.log(`Find match request from ${userId}`)

    // If user is already in queue, ignore
    if (this.queue.includes(userId)) {
      console.log(`User ${userId} is already in matchmaking queue`)
      return
    }

    this.queue.push(userId)
    console.log(`User ${userId} added to matchmaking queue. Queue size: ${this.queue.length}`)

    // If queue has 2+ players, match the first two
    if (this.queue.length >= 2) {
      const player1Id = this.queue.shift()!
      const player2Id = this.queue.shift()!
      console.log(`Matchmaking: pairing ${player1Id} with ${player2Id}`)
      await this.createPreGame(player1Id, player2Id)
    }
  }

  handleCancelFindMatch(socket: Socket, data: any): void {
    const userId = actorClaiming(socket, data?.userId, "cancel-find-match")
    if (!userId) return
    console.log(`Cancel find match from ${userId}`)

    this.removeFromQueue(userId)

    // Confirm cancellation to the player
    socket.emit("find-match-cancelled")
  }
}
