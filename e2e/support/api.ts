import { APIRequestContext, BrowserContext } from "@playwright/test"

import { API_URL } from "../env"
import { SCRIPTED_GRID, SCRIPTED_SCORES } from "./board"

export interface TestUser {
  id: string
  email: string
  userName: string
  password: string
  rating: number
}

export const DEFAULT_PASSWORD = "password123"
export const DEFAULT_RATING = 1000

// Unique per call so specs never share accounts or leak state into each other.
// `label` keeps reports readable ("alice_k3x9q"); userNames are capped at 20 chars.
export function uniqueName(label: string) {
  const suffix = Math.random().toString(36).slice(2, 7)
  return `${label.slice(0, 13)}_${suffix}`
}

// Shapes of the backend responses the suite reads (only the fields it uses).
interface GamePlayer {
  id: string
  userName: string
  score: number
  [field: string]: unknown
}
type LiveGames = Record<string, { player1: GamePlayer; player2: GamePlayer }>

// Optional game history loaded alongside the scripted board (see fillGrid).
export interface GameHistory {
  words?: { player1?: string[]; player2?: string[] }
  startingWord?: string
  // Overrides SCRIPTED_SCORES (e.g. level scores for a draw).
  scores?: { player1: number; player2: number }
}

function wordsOf(words: string[] | undefined) {
  return words ? { words } : {}
}

async function ok<T = unknown>(res: Awaited<ReturnType<APIRequestContext["get"]>>, what: string): Promise<T> {
  if (!res.ok()) throw new Error(`${what} failed: ${res.status()} ${await res.text()}`)
  return (await res.json()) as T
}

// Client for the backend's public API and its test-only /api/test/* routes
// (enabled in the e2e stack). Used to arrange state that would be slow or flaky to
// reach through the UI — never to perform the behaviour a spec is verifying.
export class TestApi {
  // `baseUrl`: the backend to talk to; the stack's by default, a second
  // backend's (deployFreshBackend) with `onBackend`.
  constructor(
    private readonly request: APIRequestContext,
    private readonly baseUrl: string = API_URL
  ) {}

  // The same client, pointed at another backend on the stack's database.
  onBackend(url: string): TestApi {
    return new TestApi(this.request, url)
  }

  // Creates a user directly in the database.
  async seedUser(label: string, opts: { rating?: number; admin?: boolean } = {}): Promise<TestUser> {
    const userName = uniqueName(label)
    const user = {
      email: `${userName}@e2e.test`,
      userName,
      password: DEFAULT_PASSWORD,
      rating: opts.rating ?? DEFAULT_RATING
    }
    const role = opts.admin ? "admin" : "user"
    const body = await ok<{ userId: string }>(
      await this.request.post(`${this.baseUrl}/api/test/seedUser`, { data: { ...user, role } }),
      "seedUser"
    )
    return { ...user, id: String(body.userId) }
  }

  // Registers through the public endpoint from a browser context, so request
  // headers set on that context (e.g. cf-ipcountry for country detection) apply.
  async register(context: BrowserContext, label: string): Promise<TestUser> {
    const userName = uniqueName(label)
    const data = { email: `${userName}@e2e.test`, userName, password: DEFAULT_PASSWORD }
    const body = await ok<{ user?: { _id?: string; id?: string } }>(
      await context.request.post(`${this.baseUrl}/register`, { data }),
      `register ${userName}`
    )
    return { ...data, id: String(body.user?._id ?? body.user?.id), rating: DEFAULT_RATING }
  }

  // Logs `user` in through the browser context's own request client, which
  // shares the context's cookie jar: the httpOnly refresh cookie the server
  // sets lands in the browser, exactly as after a login through the UI.
  async signIn(context: BrowserContext, user: TestUser): Promise<void> {
    await ok(
      await context.request.post(`${this.baseUrl}/login`, { data: { email: user.email, password: user.password } }),
      `login ${user.email}`
    )
  }

  // GET /api/getOnlineUsers as `user` (a REST twin of the lobby's socket list),
  // returned as raw text so specs can check exactly what was sent.
  async onlineUsersAs(user: TestUser): Promise<string> {
    const login = await ok<{ accessToken: string }>(
      await this.request.post(`${this.baseUrl}/login`, { data: { email: user.email, password: user.password } }),
      `login ${user.email}`
    )
    const res = await this.request.get(`${this.baseUrl}/api/getOnlineUsers`, {
      headers: { Authorization: `Bearer ${login.accessToken}` }
    })
    if (!res.ok()) throw new Error(`getOnlineUsers failed: ${res.status()} ${await res.text()}`)
    return res.text()
  }

  async games(): Promise<LiveGames> {
    return ok(await this.request.get(`${this.baseUrl}/api/test/games`), "list games")
  }

  // Id of the live game `user` is playing in.
  async gameIdFor(user: TestUser): Promise<string> {
    const games = await this.games()
    for (const [gameId, game] of Object.entries(games)) {
      if ([game.player1, game.player2].some((p) => p?.id === user.id)) return gameId
    }
    throw new Error(`no live game for ${user.userName}`)
  }

  // Loads SCRIPTED_GRID + SCRIPTED_SCORES into a live game and broadcasts it to
  // both players. The endpoint shallow-merges, so full player objects are sent.
  // `history` adds what happened "earlier" in the game (words already played, the
  // starting word) for specs that need it; by default neither is touched.
  async fillGrid(gameId: string, history: GameHistory = {}) {
    const game = (await this.games())[gameId]
    if (!game) throw new Error(`fillGrid: game ${gameId} not found`)
    const scores = history.scores ?? SCRIPTED_SCORES
    const gameState = {
      gameGrid: SCRIPTED_GRID,
      player1: { ...game.player1, score: scores.player1, ...wordsOf(history.words?.player1) },
      player2: { ...game.player2, score: scores.player2, ...wordsOf(history.words?.player2) },
      ...(history.startingWord ? { startingWord: history.startingWord } : {})
    }
    await ok(
      await this.request.post(`${this.baseUrl}/api/test/updateGameState`, { data: { gameId, gameState } }),
      "updateGameState"
    )
  }

  // Expires the current turn immediately — a missed turn without the 90s wait.
  async expireTurn(gameId: string) {
    await ok(await this.request.post(`${this.baseUrl}/api/test/expireTurn`, { data: { gameId } }), "expireTurn")
  }

  // Makes the stack's backend let go of one game the way a shutdown does
  // (timer stopped, saved, dropped from memory), before a spec moves its
  // players to deployFreshBackend(). Without it the stack's backend, which keeps
  // running for the other tests, would expire the turn and save over the game.
  async releaseGame(gameId: string) {
    await ok(await this.request.post(`${this.baseUrl}/api/test/releaseGame`, { data: { gameId } }), "releaseGame")
  }

  // User ids waiting in the Find Match queue, oldest first.
  async matchmakingQueue(): Promise<string[]> {
    const body = await ok<{ queue: string[] }>(
      await this.request.get(`${this.baseUrl}/api/test/matchmaking`),
      "matchmaking queue"
    )
    return body.queue
  }
}
