import { test, expect, apiLogin, seedUser } from "./helpers"
import { LobbyPage } from "./pages/LobbyPage"
import { PreGamePage } from "./pages/PreGamePage"
import { GamePage } from "./pages/GamePage"
import { GameEndPage } from "./pages/GameEndPage"

// Increase timeout for this test (multiplayer with sockets needs more time)
test.setTimeout(60000)

test.beforeEach(async () => {
  await seedUser({ email: "john@test.com", userName: "john", password: "password123", rating: 1000, wins: 0, losses: 0, draws: 0 })
  await seedUser({ email: "jane@test.com", userName: "jane", password: "password123", rating: 1000, wins: 0, losses: 0, draws: 0 })
  await seedUser({ email: "test@test.com", userName: "testplayer", password: "password123", rating: 1000, wins: 0, losses: 0, draws: 0 })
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

test("two players can find match and play, third player is unaffected", async ({ browser }) => {
  const player1Context = await browser.newContext()
  const player2Context = await browser.newContext()
  const player3Context = await browser.newContext()

  const player1 = await apiLogin(player1Context, "john@test.com", "password123")
  const player2 = await apiLogin(player2Context, "jane@test.com", "password123")
  const player3 = await apiLogin(player3Context, "test@test.com", "password123")

  const p1Lobby = new LobbyPage(player1)
  const p2Lobby = new LobbyPage(player2)
  const p3Lobby = new LobbyPage(player3)
  const p1PreGame = new PreGamePage(player1)
  const p2PreGame = new PreGamePage(player2)
  const p1Game = new GamePage(player1)
  const p2Game = new GamePage(player2)
  const p1End = new GameEndPage(player1)
  const p2End = new GameEndPage(player2)

  // Navigate and wait for page to fully load
  await player1.goto("/", { waitUntil: "networkidle" })
  await player2.goto("/", { waitUntil: "networkidle" })
  await player3.goto("/", { waitUntil: "networkidle" })

  // Wait for lobby
  await expect(p1Lobby.onlineUsersHeading).toBeVisible()
  await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  await expect(p3Lobby.onlineUsersHeading).toBeVisible()

  // Player 1 invites player 3 before finding match
  await p1Lobby.inviteButton("test").click()
  await expect(p3Lobby.acceptButton("john")).toBeVisible()

  // Player 1 clicks Find Match
  await p1Lobby.findMatchButton.click()
  await expect(p1Lobby.cancelFindMatchButton).toBeVisible()

  // Player 2 should NOT go to pre-game yet (only player 1 is searching)
  await player2.waitForTimeout(2000)
  await expect(p2Lobby.onlineUsersHeading).toBeVisible()

  // Player 2 clicks Find Match → both get matched
  await p2Lobby.findMatchButton.click()

  // Players 1 and 2 are now in pre-game
  // Player 3 should still be in lobby, and invite from player 1 should be cleared
  await expect(p3Lobby.onlineUsersHeading).toBeVisible()
  await expect(p3Lobby.acceptButton("john")).not.toBeVisible()

  // Player 3 clicks Find Match while players 1 and 2 are still in pre-game - no match available
  await p3Lobby.findMatchButton.click()
  await expect(p3Lobby.cancelFindMatchButton).toBeVisible()
  await player3.waitForTimeout(2000)
  await expect(p3Lobby.cancelFindMatchButton).toBeVisible()

  // Player 3 cancels search
  await p3Lobby.cancelFindMatchButton.click()
  await expect(p3Lobby.findMatchButton).toBeVisible()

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

  await player1Context.close()
  await player2Context.close()
  await player3Context.close()
})
