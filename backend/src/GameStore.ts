import Game, { type IGame } from "../models/Game"
import { logger } from "./logger"

// How long a game nobody touches is kept: every save pushes the TTL index's
// `expiresAt` this far ahead. A game whose players vanish ends by missed-turn
// forfeits within minutes once loaded, so a day is generous.
export const GAME_GRACE_MS = 24 * 60 * 60 * 1000

// Ended game ids are remembered this long, so a load that was already in flight
// when the game ended can't bring it back.
const ENDED_MEMORY_MS = 60 * 1000

type LiveGame = Omit<IGame, "_id" | "expiresAt" | "turnEndsAt"> & { turnEndsAt?: number | null }

// Running games survive a deploy (handoff 19). A write-through cache over the
// Game collection, like GuestManager for guests: the in-memory `games` object
// (src/state.ts) stays the working copy that every handler reads; each change
// is saved here, and a game missing from memory (a new instance after a
// deploy) is loaded when a player comes back.
//
// - Saves are queued per game and write the game as it is when the write
//   runs, so writes can't overtake each other and the last one always holds
//   the newest state. They never throw (a failed save is logged; the game goes
//   on in memory).
// - Games are loaded lazily, never all at start-up: during a deploy the old
//   instance still plays its games for a moment.
// - `remove` (the game ended) deletes the document; `release` (shutdown) saves
//   it one last time and lets go of it without deleting.
export default class GameStore {
  private queues = new Map<string, Promise<void>>()
  private loading = new Map<string, Promise<string | null>>()
  private ended = new Map<string, number>()
  private closed = false

  // `onLoaded` runs once for each game taken from the database into memory
  // (restart its timer, apply missed turns).
  constructor(
    private games: Record<string, any>,
    private onLoaded: (gameId: string) => void | Promise<void> = () => {}
  ) {}

  private static toDoc(gameId: string, game: LiveGame): IGame {
    return {
      _id: gameId,
      player1: game.player1,
      player2: game.player2,
      gameGrid: game.gameGrid,
      turn: game.turn,
      lastSubmittedWord: game.lastSubmittedWord,
      lastSubmittedCells: game.lastSubmittedCells,
      lastNewLetterCell: game.lastNewLetterCell,
      status: game.status,
      startingWord: game.startingWord,
      messages: game.messages,
      wordDefinitions: game.wordDefinitions,
      ratingChanges: game.ratingChanges,
      turnEndsAt: game.turnEndsAt ?? null,
      expiresAt: new Date(Date.now() + GAME_GRACE_MS)
    }
  }

  private static fromDoc(doc: any): LiveGame {
    const player = (p: any) => ({
      id: p.id,
      userName: p.userName,
      rating: p.rating,
      score: p.score ?? 0,
      selectedCells: p.selectedCells ?? [],
      words: p.words ?? [],
      isReady: !!p.isReady,
      country: p.country ?? null
    })
    return {
      player1: player(doc.player1),
      player2: player(doc.player2),
      gameGrid: doc.gameGrid,
      turn: doc.turn,
      lastSubmittedWord: doc.lastSubmittedWord ?? "",
      lastSubmittedCells: doc.lastSubmittedCells ?? [],
      lastNewLetterCell: doc.lastNewLetterCell ?? null,
      status: doc.status ?? "inProgress",
      startingWord: doc.startingWord,
      messages: doc.messages ?? [],
      wordDefinitions: doc.wordDefinitions ?? {},
      ...(doc.ratingChanges ? { ratingChanges: doc.ratingChanges } : {}),
      turnEndsAt: doc.turnEndsAt ?? null
    }
  }

  // Runs `task` after every earlier write for this game.
  private enqueue(gameId: string, task: () => Promise<void>): Promise<void> {
    const run = (this.queues.get(gameId) ?? Promise.resolve()).then(task).catch((error) => {
      logger.error(`Game store write failed for ${gameId}:`, error)
    })
    this.queues.set(gameId, run)
    void run.then(() => {
      if (this.queues.get(gameId) === run) this.queues.delete(gameId)
    })
    return run
  }

  // Saves the game as memory holds it when the write runs. No-op once the game
  // left memory (ended or released).
  save(gameId: string): Promise<void> {
    return this.enqueue(gameId, async () => {
      const game = this.games[gameId]
      if (!game) return
      await Game.replaceOne({ _id: gameId }, GameStore.toDoc(gameId, game), { upsert: true })
    })
  }

  // The game ended: out of memory, document deleted.
  remove(gameId: string): Promise<void> {
    delete this.games[gameId]
    const now = Date.now()
    for (const [id, at] of this.ended) if (now - at > ENDED_MEMORY_MS) this.ended.delete(id)
    this.ended.set(gameId, now)
    return this.enqueue(gameId, async () => {
      await Game.deleteOne({ _id: gameId })
    })
  }

  // Shutdown (or the e2e harness, for one game): save it one last time and
  // drop it from memory. Its document stays for the next instance.
  async release(gameId: string): Promise<void> {
    if (!this.games[gameId]) return
    await this.save(gameId)
    delete this.games[gameId]
  }

  // No more loads: the instance is shutting down and must not take back games
  // it has released.
  close(): void {
    this.closed = true
  }

  // Waits for every queued write.
  async flush(): Promise<void> {
    await Promise.all([...this.queues.values()])
  }

  // A game by id: memory first, else the database. Null when it doesn't exist.
  async load(gameId: unknown): Promise<any | null> {
    if (typeof gameId !== "string") return null
    if (this.games[gameId]) return this.games[gameId]
    const id = await this.dedupe(`game:${gameId}`, () => Game.findOne({ _id: gameId }).lean())
    return id ? this.games[id] ?? null : null
  }

  // The game `playerId` plays: memory first, else the database.
  async loadForPlayer(playerId: string): Promise<[string, any] | null> {
    const inMemory = this.findInMemory(playerId)
    if (inMemory) return inMemory
    const id = await this.dedupe(`player:${playerId}`, () =>
      Game.findOne({ $or: [{ "player1.id": playerId }, { "player2.id": playerId }] }).lean()
    )
    return id && this.games[id] ? [id, this.games[id]] : null
  }

  findInMemory(playerId: string): [string, any] | null {
    const entry = Object.entries(this.games).find(
      ([, game]) => game.player1?.id === playerId || game.player2?.id === playerId
    )
    return entry ?? null
  }

  // One database read per key at a time; the document found is adopted into
  // memory once. Resolves to the game id, or null.
  private dedupe(key: string, find: () => Promise<any>): Promise<string | null> {
    if (this.closed) return Promise.resolve(null)
    const pending = this.loading.get(key)
    if (pending) return pending
    const run = (async () => {
      try {
        const doc = await find()
        return doc ? await this.adopt(doc) : null
      } catch (error) {
        logger.error("Game load failed:", error)
        return null
      } finally {
        this.loading.delete(key)
      }
    })()
    this.loading.set(key, run)
    return run
  }

  private async adopt(doc: any): Promise<string | null> {
    const gameId = String(doc._id)
    if (this.games[gameId]) return gameId
    if (this.closed || this.ended.has(gameId)) return null
    this.games[gameId] = GameStore.fromDoc(doc)
    logger.info(`Loaded game ${gameId} from the database`)
    await this.onLoaded(gameId)
    // onLoaded may have ended it (missed turns while nobody held it).
    return this.games[gameId] ? gameId : null
  }
}
