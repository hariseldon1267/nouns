import { test, expect, apiLogin, resetUser } from "./helpers"
import { LobbyPage } from "./pages/LobbyPage"
import { PreGamePage } from "./pages/PreGamePage"
import { GamePage } from "./pages/GamePage"
import { GameEndPage } from "./pages/GameEndPage"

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

  const p1Lobby = new LobbyPage(player1)
  const p2Lobby = new LobbyPage(player2)
  const p1PreGame = new PreGamePage(player1)
  const p2PreGame = new PreGamePage(player2)
  const p1Game = new GamePage(player1)
  const p2Game = new GamePage(player2)
  const p1End = new GameEndPage(player1)
  const p2End = new GameEndPage(player2)

  // Navigate and wait for page to fully load
  await player1.goto("/", { waitUntil: "networkidle" })
  await player2.goto("/", { waitUntil: "networkidle" })

  // Wait for lobby
  await expect(p1Lobby.onlineUsersHeading).toBeVisible()
  await expect(p2Lobby.onlineUsersHeading).toBeVisible()

  // Wait for players to see each other, then invite
  await p1Lobby.inviteButton("jane").click()
  await p2Lobby.acceptButton("john").click()

  // Pre-game ready
  await p1PreGame.readyButton.click()
  await p2PreGame.readyButton.click()

  // Game starts - wait for grid
  await expect(p1Game.grid).toBeVisible()
  await expect(p2Game.grid).toBeVisible()

  // Debug fill grid
  await p1Game.debugFillGridButton.click()

  // Wait for grid to populate
  await expect(p1Game.cell(0, 1)).toContainText("A")
  await expect(p2Game.cell(0, 1)).toContainText("A")

  // Player 1: CAT
  await p1Game.cell(0, 0).fill("C")
  await p1Game.cell(0, 0).click()
  await p1Game.cell(0, 1).click()
  await p1Game.cell(0, 2).click()
  await p1Game.submitButton.click()

  // Wait for turn switch
  await expect(p2Game.cell(0, 0)).toContainText("C")

  // Player 2: DOG
  await p2Game.cell(4, 4).fill("G")
  await p2Game.cell(4, 2).click()
  await p2Game.cell(4, 3).click()
  await p2Game.cell(4, 4).click()
  await p2Game.submitButton.click()

  // Game ends - modal appears on game screen
  await expect(p1End.resultText).toBeVisible()
  await expect(p2End.resultText).toBeVisible()

  // Return to lobby
  await p1End.lobbyButton.click()
  await p2End.lobbyButton.click()

  await expect(p1Lobby.onlineUsersHeading).toBeVisible()
  await expect(p2Lobby.onlineUsersHeading).toBeVisible()

  // Can invite again
  await expect(p1Lobby.inviteButton("jane")).toBeVisible()
  await expect(p2Lobby.inviteButton("john")).toBeVisible()

  await player1Context.close()
  await player2Context.close()
})
