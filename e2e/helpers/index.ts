import { test, expect, BrowserContext, Page, request } from "@playwright/test"

const API_URL = "http://localhost:4000"

// Re-export playwright essentials
export { test, expect }

// Reset user's game state on backend
export async function resetUser(email: string) {
  const context = await request.newContext()
  await context.post(`${API_URL}/api/test/reset`, {
    data: { email },
  })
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
