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

// Auth helpers
export async function apiLogin(
  context: BrowserContext,
  email: string,
  password: string
): Promise<Page> {
  const response = await context.request.post(`${API_URL}/login`, {
    data: { email, password },
  })

  if (!response.ok()) {
    throw new Error(`Login failed for ${email}: ${response.status()}`)
  }

  return await context.newPage()
}
