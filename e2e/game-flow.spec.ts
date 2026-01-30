import { test, expect, apiLogin, resetUser } from "./helpers"

// Increase timeout for this test (multiplayer with sockets needs more time)
test.setTimeout(60000)

test.beforeEach(async () => {
  await resetUser("john@test.com")
  await resetUser("jane@test.com")
})

test("two players can play a full game", async ({ browser }) => {
  const player1Context = await browser.newContext()
  const player2Context = await browser.newContext()

  const player1 = await apiLogin(player1Context, "john@test.com", "password123")
  const player2 = await apiLogin(player2Context, "jane@test.com", "password123")

  // Navigate and wait for page to fully load
  await player1.goto("/", { waitUntil: "networkidle" })
  await player2.goto("/", { waitUntil: "networkidle" })

  // Wait for lobby
  await expect(player1.getByRole("heading", { name: "Online Users" })).toBeVisible()
  await expect(player2.getByRole("heading", { name: "Online Users" })).toBeVisible()

  // Wait for players to see each other, then invite
  await player1.locator("li", { hasText: "jane@test.com" }).getByRole("button", { name: "Invite" }).click()
  await player2.locator("li", { hasText: "john@test.com" }).getByRole("button", { name: "Accept" }).click()

  // Pre-game ready
  await player1.getByRole("button", { name: "Ready" }).click()
  await player2.getByRole("button", { name: "Ready" }).click()

  // Game starts - wait for grid
  await expect(player1.locator("#game-grid")).toBeVisible()
  await expect(player2.locator("#game-grid")).toBeVisible()

  // Debug fill grid
  await player1.getByRole("button", { name: "[DEBUG] Fill Grid" }).click()

  // Wait for grid to populate
  await expect(player1.locator('[data-cell="0-1"]')).toContainText("A")
  await expect(player2.locator('[data-cell="0-1"]')).toContainText("A")

  // Player 1: CAT
  await player1.locator('[data-cell="0-0"]').fill("C")
  await player1.locator('[data-cell="0-0"]').click()
  await player1.locator('[data-cell="0-1"]').click()
  await player1.locator('[data-cell="0-2"]').click()
  await player1.getByRole("button", { name: "V" }).click()

  // Wait for turn switch
  await expect(player2.locator('[data-cell="0-0"]')).toContainText("C")

  // Player 2: DOG
  await player2.locator('[data-cell="4-4"]').fill("G")
  await player2.locator('[data-cell="4-2"]').click()
  await player2.locator('[data-cell="4-3"]').click()
  await player2.locator('[data-cell="4-4"]').click()
  await player2.getByRole("button", { name: "V" }).click()

  // Game ends
  await expect(player1.getByRole("heading", { name: /You Win!|You Lose!|Draw!/i })).toBeVisible()
  await expect(player2.getByRole("heading", { name: /You Win!|You Lose!|Draw!/i })).toBeVisible()

  // Return to lobby
  await player1.getByRole("button", { name: "OK" }).click()
  await player2.getByRole("button", { name: "OK" }).click()

  await expect(player1.getByRole("heading", { name: "Online Users" })).toBeVisible()
  await expect(player2.getByRole("heading", { name: "Online Users" })).toBeVisible()

  // Can invite again
  await expect(player1.locator("li", { hasText: "jane@test.com" }).getByRole("button", { name: "Invite" })).toBeVisible()
  await expect(player2.locator("li", { hasText: "john@test.com" }).getByRole("button", { name: "Invite" })).toBeVisible()

  await player1Context.close()
  await player2Context.close()
})
