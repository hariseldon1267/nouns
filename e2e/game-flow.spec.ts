import { test, expect, apiLogin, resetUser } from "./helpers"

test.beforeEach(async () => {
  // Clean up any leftover game state from previous runs
  await resetUser("john@test.com")
  await resetUser("jane@test.com")
})

test("two players can play a full game", async ({ browser }) => {
  const player1Context = await browser.newContext()
  const player2Context = await browser.newContext()

  const player1 = await apiLogin(player1Context, "john@test.com", "password123")
  const player2 = await apiLogin(player2Context, "jane@test.com", "password123")

  await player1.goto("/")
  await player2.goto("/")

  await expect(player1.getByRole("heading", { name: "Online Users" })).toBeVisible()
  await expect(player2.getByRole("heading", { name: "Online Users" })).toBeVisible()

  // Player 1 invites Player 2
  await player1.locator("li", { hasText: "jane@test.com" }).getByRole("button", { name: "Invite" }).click()

  // Player 2 accepts
  await player2.locator("li", { hasText: "john@test.com" }).getByRole("button", { name: "Accept" }).click()

  // Both ready
  await player1.getByRole("button", { name: "Ready" }).click()
  await player2.getByRole("button", { name: "Ready" }).click()

  // Game starts
  await expect(player1.locator(".timer-display")).toBeVisible()
  await expect(player2.locator(".timer-display")).toBeVisible()

  // Debug fill grid
  await player1.getByRole("button", { name: "[DEBUG] Fill Grid" }).click()

  // TODO: Game moves and end

  await player1Context.close()
  await player2Context.close()
})
