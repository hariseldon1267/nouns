import { test, expect, apiLogin, resetUser } from "./helpers"

test.beforeEach(async () => {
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

  // Debug fill grid - leaves [0][0] and [4][4] empty
  await player1.getByRole("button", { name: "[DEBUG] Fill Grid" }).click()

  // Wait for grid to populate
  await expect(player1.locator('[data-cell="0-1"]')).toContainText("A")
  await expect(player2.locator('[data-cell="0-1"]')).toContainText("A")

  // Player 1's turn: fill [0][0] with "C", form word "CAT" (C-A-T horizontal)
  await player1.locator('[data-cell="0-0"]').fill("C")
  await player1.locator('[data-cell="0-0"]').click()  // Select C
  await player1.locator('[data-cell="0-1"]').click()  // Select A
  await player1.locator('[data-cell="0-2"]').click()  // Select T
  await player1.getByRole("button", { name: "V" }).click()

  // Wait for turn to switch to player 2
  await expect(player2.locator('[data-cell="0-0"]')).toContainText("C")

  // Player 2's turn: fill [4][4] with "G", form word "DOG" (D-O-G horizontal)
  await player2.locator('[data-cell="4-4"]').fill("G")
  await player2.locator('[data-cell="4-2"]').click()  // Select D
  await player2.locator('[data-cell="4-3"]').click()  // Select O
  await player2.locator('[data-cell="4-4"]').click()  // Select G
  await player2.getByRole("button", { name: "V" }).click()

  // Game should end - grid is now full
  // Both players should see the after-game screen
  await expect(player1.getByRole("heading", { name: /You Win!|You Lose!|Draw!/i })).toBeVisible()
  await expect(player2.getByRole("heading", { name: /You Win!|You Lose!|Draw!/i })).toBeVisible()

  // Rating change should be displayed
  await expect(player1.getByText("Rating Change")).toBeVisible()
  await expect(player2.getByText("Rating Change")).toBeVisible()

  // Click OK to return to lobby
  await player1.getByRole("button", { name: "OK" }).click()
  await player2.getByRole("button", { name: "OK" }).click()

  // Both should be back in lobby
  await expect(player1.getByRole("heading", { name: "Online Users" })).toBeVisible()
  await expect(player2.getByRole("heading", { name: "Online Users" })).toBeVisible()

  // They should see each other and be able to invite again
  await expect(player1.locator("li", { hasText: "jane@test.com" }).getByRole("button", { name: "Invite" })).toBeVisible()
  await expect(player2.locator("li", { hasText: "john@test.com" }).getByRole("button", { name: "Invite" })).toBeVisible()

  await player1Context.close()
  await player2Context.close()
})
