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
