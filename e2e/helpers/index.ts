import { test, expect, BrowserContext, Page, request } from "@playwright/test"

const API_URL = "http://localhost:4000"

// Re-export playwright essentials
export { test, expect }

// Creates or updates a test user and cleans up any active game state
export async function seedUser(data: {
  email: string
  userName: string
  password: string
  rating?: number
  wins?: number
  losses?: number
  draws?: number
}) {
  const context = await request.newContext()
  const response = await context.post(`${API_URL}/api/test/seedUser`, { data })
  if (!response.ok()) {
    throw new Error(`seedUser failed for ${data.email}: ${response.status()}`)
  }
  await context.dispose()
}

// Deletes a user by email (for tests that need fresh registration)
export async function deleteUser(email: string) {
  const context = await request.newContext()
  const response = await context.post(`${API_URL}/api/test/deleteUser`, { data: { email } })
  if (!response.ok()) {
    throw new Error(`deleteUser failed for ${email}: ${response.status()}`)
  }
  await context.dispose()
}

// Registers a new user via the given browser context (to preserve custom headers like cf-ipcountry)
export async function registerUser(
  context: BrowserContext,
  data: { email: string; password: string; userName: string }
) {
  const response = await context.request.post(`${API_URL}/register`, { data })
  if (!response.ok()) {
    const body = await response.text()
    throw new Error(`registerUser failed for ${data.email}: ${response.status()} - ${body}`)
  }
}

// Finds the active game id containing the given user (by email or userName)
export async function getGameIdForPlayer(context: BrowserContext, identifier: string): Promise<string> {
  const response = await context.request.get(`${API_URL}/api/debug/games`)
  if (!response.ok()) {
    throw new Error(`getGameIdForPlayer failed: ${response.status()}`)
  }
  const games = await response.json()
  for (const [gameId, game] of Object.entries<any>(games)) {
    const players = [game.player1, game.player2]
    if (players.some((p) => p?.email === identifier || p?.userName === identifier)) {
      return gameId
    }
  }
  throw new Error(`No active game found for ${identifier}`)
}

// Forces the current turn to expire (simulates a missed turn without the 90s wait)
export async function expireTurn(context: BrowserContext, gameId: string) {
  const response = await context.request.post(`${API_URL}/api/test/expireTurn`, { data: { gameId } })
  if (!response.ok()) {
    throw new Error(`expireTurn failed for game ${gameId}: ${response.status()}`)
  }
}

// Auth helper. The Expo web app reads its refresh token from localStorage (not an
// httpOnly cookie like the old Next.js app), so we log in over HTTP, grab the
// refresh token from the response body, and seed it into localStorage via an init
// script that runs before the app boots on every page in this context.
export async function apiLogin(context: BrowserContext, email: string, password: string): Promise<Page> {
  const response = await context.request.post(`${API_URL}/login`, {
    data: { email, password }
  })

  if (!response.ok()) {
    throw new Error(`Login failed for ${email}: ${response.status()}`)
  }

  const body = await response.json()
  const refreshToken = body.refreshToken
  if (!refreshToken) {
    throw new Error(`Login for ${email} returned no refreshToken`)
  }

  // "refreshToken" is the storage key used by mobile/src/api/client.ts.
  await context.addInitScript((token) => {
    try {
      window.localStorage.setItem("refreshToken", token)
    } catch {
      // localStorage may be unavailable on the very first about:blank — ignored.
    }
  }, refreshToken)

  return await context.newPage()
}

// Fills the board with a deterministic grid + scores for tests, replacing the old
// in-UI "[DEBUG] Fill Grid" button (not ported to the mobile app). Mirrors
// handleDebugFillGrid in backend/src/WebSocketManager.ts: a grid with exactly two
// empty cells ([0][0], [4][4]) and scores 45/42, broadcast to both players via the
// existing /api/test/updateGameState endpoint.
const DEBUG_GRID = [
  ["", "A", "T", "S", "E"],
  ["B", "E", "D", "R", "N"],
  ["P", "I", "N", "T", "O"],
  ["L", "O", "T", "I", "C"],
  ["R", "A", "D", "O", ""]
]

export async function fillGrid(context: BrowserContext, gameId: string) {
  // Read the current game so we can preserve the player objects (the test endpoint
  // shallow-merges, so we must send full player objects, not just the scores).
  const gamesRes = await context.request.get(`${API_URL}/api/debug/games`)
  if (!gamesRes.ok()) throw new Error(`fillGrid: failed to read games: ${gamesRes.status()}`)
  const games = await gamesRes.json()
  const game = games[gameId]
  if (!game) throw new Error(`fillGrid: game ${gameId} not found`)

  const gameState = {
    gameGrid: DEBUG_GRID,
    player1: { ...game.player1, score: 45 },
    player2: { ...game.player2, score: 42 }
  }

  const res = await context.request.post(`${API_URL}/api/test/updateGameState`, {
    data: { gameId, gameState }
  })
  if (!res.ok()) throw new Error(`fillGrid failed for game ${gameId}: ${res.status()}`)
}
