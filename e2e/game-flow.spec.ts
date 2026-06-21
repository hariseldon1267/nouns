import {
  test,
  expect,
  apiLogin,
  seedUser,
  deleteUser,
  registerUser,
  getGameIdForPlayer,
  expireTurn,
  fillGrid
} from "./helpers"
import { LobbyPage } from "./pages/LobbyPage"
import { PreGamePage } from "./pages/PreGamePage"
import { GamePage } from "./pages/GamePage"
import { GameEndPage } from "./pages/GameEndPage"

// Increase timeout for this test (multiplayer with sockets needs more time)
test.setTimeout(60000)

test.beforeEach(async () => {
  await seedUser({
    email: "john@test.com",
    userName: "john",
    password: "password123",
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0
  })
  await seedUser({
    email: "jane@test.com",
    userName: "jane",
    password: "password123",
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0
  })
  await seedUser({
    email: "test@test.com",
    userName: "testplayer",
    password: "password123",
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0
  })
})

test("Invite, accept, play", async ({ browser }) => {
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

  await test.step("Both players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Player 1 invites Player 2, Player 2 accepts", async () => {
    await p1Lobby.inviteButton("jane").click()
    await p2Lobby.acceptButton("john").click()
  })

  await test.step("Both players ready up in pre-game", async () => {
    await p1PreGame.readyButton.click()
    await p2PreGame.readyButton.click()
  })

  await test.step("Game starts, grid is visible", async () => {
    await expect(p1Game.grid).toBeVisible()
    await expect(p2Game.grid).toBeVisible()
  })

  await test.step("Fill grid with debug data", async () => {
    const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
    await fillGrid(player1Context, gameId)
    await expect(p1Game.cell(0, 1)).toContainText("A")
    await expect(p2Game.cell(0, 1)).toContainText("A")
  })

  await test.step("Player 1 submits word CAT", async () => {
    await p1Game.cell(0, 0).fill("C")
    await p1Game.cell(0, 0).click()
    await p1Game.cell(0, 1).click()
    await p1Game.cell(0, 2).click()
    await p1Game.submitButton.click()
    await expect(p2Game.cell(0, 0)).toContainText("C")
    // The last submitted word shows in the word box for BOTH players (the active
    // player's selection clears on submit and falls back to it; the opponent
    // receives it via game-state-update).
    await expect(p1Game.currentWordButton).toHaveText("CAT")
    await expect(p2Game.currentWordButton).toHaveText("CAT")
  })

  await test.step("Player 2 selects DOG and checks definition before submitting", async () => {
    await p2Game.cell(4, 4).fill("G")
    await p2Game.cell(4, 2).click()
    await p2Game.cell(4, 3).click()
    await p2Game.cell(4, 4).click()
    // Click the current word to check its definition before submitting
    await p2Game.currentWordButton.click()
    await expect(player2.getByTestId("def-word")).toHaveText("DOG")
    await expect(player2.getByTestId("def-text")).toContainText("a member of the genus Canis")
    await player2.getByTestId("def-backdrop").click({ position: { x: 5, y: 5 } })
    await p2Game.submitButton.click()
  })

  await test.step("Player 1 clicks submitted word DOG and sees definition", async () => {
    await p1Game.player2Words.getByText("DOG").click()
    await expect(player1.getByTestId("def-word")).toHaveText("DOG")
    await expect(player1.getByTestId("def-text")).toContainText("a member of the genus Canis")
    await player1.getByTestId("def-backdrop").click({ position: { x: 5, y: 5 } })
  })

  await test.step("Game ends — Player 1 wins with +16, Player 2 loses with -16", async () => {
    await expect(p1End.resultText).toContainText("You Win!")
    await expect(p1End.ratingChange).toContainText("+16")
    await expect(p2End.resultText).toContainText("You Lose!")
    await expect(p2End.ratingChange).toContainText("-16")
  })

  await test.step("Both players return to lobby", async () => {
    await p1End.lobbyButton.click()
    await p2End.lobbyButton.click()
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Lobby stats updated — P1: 1016 rating, 1W. P2: 984 rating, 1L", async () => {
    await expect(p1Lobby.rating).toHaveText("1016")
    await expect(p1Lobby.wins).toHaveText("1")
    await expect(p2Lobby.rating).toHaveText("984")
    await expect(p2Lobby.losses).toHaveText("1")
  })

  await test.step("Both players can invite again", async () => {
    await expect(p1Lobby.inviteButton("jane")).toBeVisible()
    await expect(p2Lobby.inviteButton("john")).toBeVisible()
  })

  await player1Context.close()
  await player2Context.close()
})

test("2 players find match, play. 3rd player is unaffected", async ({ browser }) => {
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

  await test.step("All three players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await player3.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
    await expect(p3Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Player 1 invites Player 3 before finding match", async () => {
    await p1Lobby.inviteButton("testplayer").click()
    await expect(p3Lobby.acceptButton("john")).toBeVisible()
  })

  await test.step("Player 1 clicks Find Match, Player 2 is not matched yet", async () => {
    await p1Lobby.findMatchButton.click()
    await expect(p1Lobby.cancelFindMatchButton).toBeVisible()
    await player2.waitForTimeout(2000)
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Player 2 clicks Find Match, both get matched", async () => {
    await p2Lobby.findMatchButton.click()
  })

  await test.step("Player 3 stays in lobby, invite from Player 1 is cleared", async () => {
    await expect(p3Lobby.onlineUsersHeading).toBeVisible()
    await expect(p3Lobby.acceptButton("john")).not.toBeVisible()
  })

  await test.step("Player 3 searches for match but nobody available, then cancels", async () => {
    await p3Lobby.findMatchButton.click()
    await expect(p3Lobby.cancelFindMatchButton).toBeVisible()
    await player3.waitForTimeout(2000)
    await expect(p3Lobby.cancelFindMatchButton).toBeVisible()
    await p3Lobby.cancelFindMatchButton.click()
    await expect(p3Lobby.findMatchButton).toBeVisible()
  })

  await test.step("Both matched players ready up in pre-game", async () => {
    await p1PreGame.readyButton.click()
    await p2PreGame.readyButton.click()
  })

  await test.step("Game starts, grid is visible", async () => {
    await expect(p1Game.grid).toBeVisible()
    await expect(p2Game.grid).toBeVisible()
  })

  await test.step("Fill grid with debug data", async () => {
    const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
    await fillGrid(player1Context, gameId)
    await expect(p1Game.cell(0, 1)).toContainText("A")
    await expect(p2Game.cell(0, 1)).toContainText("A")
  })

  await test.step("Player 1 submits word CAT", async () => {
    await p1Game.cell(0, 0).fill("C")
    await p1Game.cell(0, 0).click()
    await p1Game.cell(0, 1).click()
    await p1Game.cell(0, 2).click()
    await p1Game.submitButton.click()
    await expect(p2Game.cell(0, 0)).toContainText("C")
  })

  await test.step("Player 2 submits word DOG", async () => {
    await p2Game.cell(4, 4).fill("G")
    await p2Game.cell(4, 2).click()
    await p2Game.cell(4, 3).click()
    await p2Game.cell(4, 4).click()
    await p2Game.submitButton.click()
  })

  await test.step("Game ends — Player 1 wins with +16, Player 2 loses with -16", async () => {
    await expect(p1End.resultText).toContainText("You Win!")
    await expect(p1End.ratingChange).toContainText("+16")
    await expect(p2End.resultText).toContainText("You Lose!")
    await expect(p2End.ratingChange).toContainText("-16")
  })

  await test.step("Both players return to lobby", async () => {
    await p1End.lobbyButton.click()
    await p2End.lobbyButton.click()
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Lobby stats updated — P1: 1016 rating, 1W. P2: 984 rating, 1L", async () => {
    await expect(p1Lobby.rating).toHaveText("1016")
    await expect(p1Lobby.wins).toHaveText("1")
    await expect(p2Lobby.rating).toHaveText("984")
    await expect(p2Lobby.losses).toHaveText("1")
  })

  await player1Context.close()
  await player2Context.close()
  await player3Context.close()
})

test("Country - detection, collection, change", async ({ browser }) => {
  const aliceEmail = "alice_country@test.com"
  const bobEmail = "bob_country@test.com"

  // Create contexts with different country headers
  const aliceContext = await browser.newContext({ extraHTTPHeaders: { "cf-ipcountry": "US" } })
  const bobContext = await browser.newContext({ extraHTTPHeaders: { "cf-ipcountry": "FR" } })

  let alice: Awaited<ReturnType<typeof apiLogin>>
  let bob: Awaited<ReturnType<typeof apiLogin>>

  await test.step("Delete, register, and login both players with country headers", async () => {
    await deleteUser(aliceEmail)
    await deleteUser(bobEmail)
    await registerUser(aliceContext, { email: aliceEmail, password: "password123", userName: "alice_cty" })
    await registerUser(bobContext, { email: bobEmail, password: "password123", userName: "bob_cty" })
    alice = await apiLogin(aliceContext, aliceEmail, "password123")
    bob = await apiLogin(bobContext, bobEmail, "password123")
  })

  const aliceLobby = new LobbyPage(alice!)
  const bobLobby = new LobbyPage(bob!)
  const alicePreGame = new PreGamePage(alice!)
  const bobPreGame = new PreGamePage(bob!)
  const aliceGame = new GamePage(alice!)
  const bobGame = new GamePage(bob!)
  const aliceEnd = new GameEndPage(alice!)
  const bobEnd = new GameEndPage(bob!)

  await test.step("Both players navigate to lobby", async () => {
    await alice.goto("/", { waitUntil: "networkidle" })
    await bob.goto("/", { waitUntil: "networkidle" })
    await expect(aliceLobby.onlineUsersHeading).toBeVisible()
    await expect(bobLobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Verify country flags in lobby", async () => {
    // Alice sees bob with French flag, Bob sees alice with US flag
    await expect(aliceLobby.userRow("bob_cty")).toContainText("\u{1F1EB}\u{1F1F7}")
    await expect(bobLobby.userRow("alice_cty")).toContainText("\u{1F1FA}\u{1F1F8}")
  })

  await test.step("Play game 1: invite, accept, ready", async () => {
    await aliceLobby.inviteButton("bob_cty").click()
    await bobLobby.acceptButton("alice_cty").click()
    await alicePreGame.readyButton.click()
    await bobPreGame.readyButton.click()
  })

  await test.step("Game 1 starts, grid is visible", async () => {
    await expect(aliceGame.grid).toBeVisible()
    await expect(bobGame.grid).toBeVisible()
  })

  await test.step("Fill grid with debug data", async () => {
    const gameId = await getGameIdForPlayer(aliceContext, aliceEmail)
    await fillGrid(aliceContext, gameId)
    await expect(aliceGame.cell(0, 1)).toContainText("A")
    await expect(bobGame.cell(0, 1)).toContainText("A")
  })

  await test.step("Alice submits CAT", async () => {
    await aliceGame.cell(0, 0).fill("C")
    await aliceGame.cell(0, 0).click()
    await aliceGame.cell(0, 1).click()
    await aliceGame.cell(0, 2).click()
    await aliceGame.submitButton.click()
    await expect(bobGame.cell(0, 0)).toContainText("C")
  })

  await test.step("Bob submits DOG", async () => {
    await bobGame.cell(4, 4).fill("G")
    await bobGame.cell(4, 2).click()
    await bobGame.cell(4, 3).click()
    await bobGame.cell(4, 4).click()
    await bobGame.submitButton.click()
  })

  await test.step("Game 1 ends — Alice wins with +16, Bob loses with -16", async () => {
    await expect(aliceEnd.resultText).toContainText("You Win!")
    await expect(aliceEnd.ratingChange).toContainText("+16")
    await expect(bobEnd.resultText).toContainText("You Lose!")
    await expect(bobEnd.ratingChange).toContainText("-16")
  })

  await test.step("Both return to lobby", async () => {
    await aliceEnd.lobbyButton.click()
    await bobEnd.lobbyButton.click()
    await expect(aliceLobby.onlineUsersHeading).toBeVisible()
    await expect(bobLobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Alice has 1 passport (FR), Bob has 0", async () => {
    // Passports live on the profile screen now — open it from the lobby stats card.
    await aliceLobby.openProfile()
    await alice.getByTestId("passports").click()
    await expect(alice.getByText(/Passports \(1\//)).toBeVisible()
    await expect(alice.getByTestId("passport-FR-collected")).toBeVisible()
    await alice.getByTestId("passports-close").click()
    await alice.getByTestId("profile-back").click()

    await bobLobby.openProfile()
    await bob.getByTestId("passports").click()
    await expect(bob.getByText(/Passports \(0\//)).toBeVisible()
    await bob.getByTestId("passports-close").click()
    await bob.getByTestId("profile-back").click()
  })

  await test.step("Bob changes country to Germany", async () => {
    await bobLobby.openProfile()
    await bob.getByTestId("change-country").click()
    await bob.getByTestId("country-search").fill("Germany")
    await bob.getByTestId("country-DE").click()
    // The modal closes on select (no page reload on RN); return to the lobby.
    await bob.getByTestId("profile-back").click()
    await expect(bobLobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Alice sees Bob's new German flag", async () => {
    // Wait for online users to update with new country
    await expect(aliceLobby.userRow("bob_cty")).toContainText("\u{1F1E9}\u{1F1EA}")
  })

  await test.step("Play game 2: invite, accept, ready", async () => {
    await aliceLobby.inviteButton("bob_cty").click()
    await bobLobby.acceptButton("alice_cty").click()
    await alicePreGame.readyButton.click()
    await bobPreGame.readyButton.click()
  })

  await test.step("Game 2 starts, grid is visible", async () => {
    await expect(aliceGame.grid).toBeVisible()
    await expect(bobGame.grid).toBeVisible()
  })

  await test.step("Fill grid with debug data", async () => {
    const gameId = await getGameIdForPlayer(aliceContext, aliceEmail)
    await fillGrid(aliceContext, gameId)
    await expect(aliceGame.cell(0, 1)).toContainText("A")
    await expect(bobGame.cell(0, 1)).toContainText("A")
  })

  await test.step("Alice submits CAT", async () => {
    await aliceGame.cell(0, 0).fill("C")
    await aliceGame.cell(0, 0).click()
    await aliceGame.cell(0, 1).click()
    await aliceGame.cell(0, 2).click()
    await aliceGame.submitButton.click()
    await expect(bobGame.cell(0, 0)).toContainText("C")
  })

  await test.step("Bob submits DOG", async () => {
    await bobGame.cell(4, 4).fill("G")
    await bobGame.cell(4, 2).click()
    await bobGame.cell(4, 3).click()
    await bobGame.cell(4, 4).click()
    await bobGame.submitButton.click()
  })

  await test.step("Game 2 ends — Alice wins with +15, Bob loses with -15", async () => {
    await expect(aliceEnd.resultText).toContainText("You Win!")
    await expect(aliceEnd.ratingChange).toContainText("+15")
    await expect(bobEnd.resultText).toContainText("You Lose!")
    await expect(bobEnd.ratingChange).toContainText("-15")
  })

  await test.step("Both return to lobby", async () => {
    await aliceEnd.lobbyButton.click()
    await bobEnd.lobbyButton.click()
    await expect(aliceLobby.onlineUsersHeading).toBeVisible()
    await expect(bobLobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Alice now has 2 passports (FR and DE)", async () => {
    await aliceLobby.openProfile()
    await alice.getByTestId("passports").click()
    await expect(alice.getByText(/Passports \(2\//)).toBeVisible()
    await expect(alice.getByTestId("passport-FR-collected")).toBeVisible()
    await expect(alice.getByTestId("passport-DE-collected")).toBeVisible()
  })

  await aliceContext.close()
  await bobContext.close()
})

test("Quit - right after game starts", async ({ browser }) => {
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

  await test.step("Both players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Invite, accept, ready up", async () => {
    await p1Lobby.inviteButton("jane").click()
    await p2Lobby.acceptButton("john").click()
    await p1PreGame.readyButton.click()
    await p2PreGame.readyButton.click()
  })

  await test.step("Game starts", async () => {
    await expect(p1Game.grid).toBeVisible()
    await expect(p2Game.grid).toBeVisible()
  })

  await test.step("Player 1 quits immediately", async () => {
    await p1Game.quitGameButton.click()
    await p1Game.confirmQuitButton.click()
  })

  await test.step("Player 1 loses with -16, Player 2 wins with +16", async () => {
    await expect(p1End.resultText).toContainText("You Lose!")
    await expect(p1End.ratingChange).toContainText("-16")
    await expect(player1.getByText("You quit the game")).toBeVisible()
    await expect(p2End.resultText).toContainText("You Win!")
    await expect(p2End.ratingChange).toContainText("+16")
    await expect(player2.getByText("Opponent quit the game")).toBeVisible()
  })

  await test.step("Both return to lobby", async () => {
    await p1End.lobbyButton.click()
    await p2End.lobbyButton.click()
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Lobby stats updated — P1: 984 rating, 1L. P2: 1016 rating, 1W", async () => {
    await expect(p1Lobby.rating).toHaveText("984")
    await expect(p1Lobby.losses).toHaveText("1")
    await expect(p2Lobby.rating).toHaveText("1016")
    await expect(p2Lobby.wins).toHaveText("1")
  })

  await player1Context.close()
  await player2Context.close()
})

test("Quit - after submitting a word", async ({ browser }) => {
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

  await test.step("Both players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Invite, accept, ready up", async () => {
    await p1Lobby.inviteButton("jane").click()
    await p2Lobby.acceptButton("john").click()
    await p1PreGame.readyButton.click()
    await p2PreGame.readyButton.click()
  })

  await test.step("Game starts", async () => {
    await expect(p1Game.grid).toBeVisible()
    await expect(p2Game.grid).toBeVisible()
  })

  await test.step("Fill grid with debug data", async () => {
    const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
    await fillGrid(player1Context, gameId)
    await expect(p1Game.cell(0, 1)).toContainText("A")
    await expect(p2Game.cell(0, 1)).toContainText("A")
  })

  await test.step("Player 1 submits word CAT", async () => {
    await p1Game.cell(0, 0).fill("C")
    await p1Game.cell(0, 0).click()
    await p1Game.cell(0, 1).click()
    await p1Game.cell(0, 2).click()
    await p1Game.submitButton.click()
    await expect(p2Game.cell(0, 0)).toContainText("C")
  })

  await test.step("Player 1 quits after submitting", async () => {
    await p1Game.quitGameButton.click()
    await p1Game.confirmQuitButton.click()
  })

  await test.step("Player 1 loses with -16, Player 2 wins with +16", async () => {
    await expect(p1End.resultText).toContainText("You Lose!")
    await expect(p1End.ratingChange).toContainText("-16")
    await expect(player1.getByText("You quit the game")).toBeVisible()
    await expect(p2End.resultText).toContainText("You Win!")
    await expect(p2End.ratingChange).toContainText("+16")
    await expect(player2.getByText("Opponent quit the game")).toBeVisible()
  })

  await test.step("Both return to lobby", async () => {
    await p1End.lobbyButton.click()
    await p2End.lobbyButton.click()
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Lobby stats updated — P1: 984 rating, 1L. P2: 1016 rating, 1W", async () => {
    await expect(p1Lobby.rating).toHaveText("984")
    await expect(p1Lobby.losses).toHaveText("1")
    await expect(p2Lobby.rating).toHaveText("1016")
    await expect(p2Lobby.wins).toHaveText("1")
  })

  await player1Context.close()
  await player2Context.close()
})

test("Missed turn - placeholder appears for the player who timed out", async ({ browser }) => {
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

  await test.step("Both players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Invite, accept, ready up", async () => {
    await p1Lobby.inviteButton("jane").click()
    await p2Lobby.acceptButton("john").click()
    await p1PreGame.readyButton.click()
    await p2PreGame.readyButton.click()
  })

  await test.step("Game starts", async () => {
    await expect(p1Game.grid).toBeVisible()
    await expect(p2Game.grid).toBeVisible()
  })

  // It is player 1's (john's) turn first. Force the timer to expire instead of
  // waiting 90s, simulating a missed turn.
  await test.step("Player 1 misses their turn", async () => {
    const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
    await expireTurn(player1Context, gameId)
  })

  await test.step("A '---' placeholder appears in player 1's column for both players", async () => {
    // Player 1 sees their own missed turn
    await expect(p1Game.missedTurns("player1")).toHaveCount(1)
    await expect(p1Game.player1Words.getByText("---")).toBeVisible()
    // Player 2 sees it too (synced via game-state-update)
    await expect(p2Game.missedTurns("player1")).toHaveCount(1)
    // Player 2's column has no placeholder yet
    await expect(p1Game.missedTurns("player2")).toHaveCount(0)
  })

  await test.step("Player 2 misses their turn too", async () => {
    const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
    await expireTurn(player1Context, gameId)
  })

  await test.step("Player 2's column now shows a placeholder, player 1 still has one", async () => {
    await expect(p1Game.missedTurns("player2")).toHaveCount(1)
    await expect(p1Game.missedTurns("player1")).toHaveCount(1)
  })

  await player1Context.close()
  await player2Context.close()
})

test("Missed turns - missing 2 turns forfeits the game (lose, like a quit)", async ({ browser }) => {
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

  await test.step("Both players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Invite, accept, ready up", async () => {
    await p1Lobby.inviteButton("jane").click()
    await p2Lobby.acceptButton("john").click()
    await p1PreGame.readyButton.click()
    await p2PreGame.readyButton.click()
  })

  await test.step("Game starts", async () => {
    await expect(p1Game.grid).toBeVisible()
    await expect(p2Game.grid).toBeVisible()
  })

  // Player 1 (john) moves first. Force alternating misses so player 1 reaches
  // 2 missed turns (cumulative) and forfeits, while player 2 has only missed once.
  await test.step("Player 1 misses twice (player 2 once) via forced timeouts", async () => {
    const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
    await expireTurn(player1Context, gameId) // player 1 miss #1 -> player 2's turn
    await expireTurn(player1Context, gameId) // player 2 miss #1 -> player 1's turn
    await expireTurn(player1Context, gameId) // player 1 miss #2 -> forfeit
  })

  await test.step("Player 1 loses with -16, Player 2 wins with +16", async () => {
    await expect(p1End.resultText).toContainText("You Lose!")
    await expect(p1End.ratingChange).toContainText("-16")
    await expect(player1.getByText("You missed 2 turns")).toBeVisible()
    await expect(p2End.resultText).toContainText("You Win!")
    await expect(p2End.ratingChange).toContainText("+16")
    await expect(player2.getByText("Opponent missed 2 turns")).toBeVisible()
  })

  await test.step("Both return to lobby with updated stats", async () => {
    await p1End.lobbyButton.click()
    await p2End.lobbyButton.click()
    await expect(p1Lobby.rating).toHaveText("984")
    await expect(p1Lobby.losses).toHaveText("1")
    await expect(p2Lobby.rating).toHaveText("1016")
    await expect(p2Lobby.wins).toHaveText("1")
  })

  await player1Context.close()
  await player2Context.close()
})

test("Logout - other player sees user disappear from lobby", async ({ browser }) => {
  const player1Context = await browser.newContext()
  const player2Context = await browser.newContext()

  const player1 = await apiLogin(player1Context, "john@test.com", "password123")
  const player2 = await apiLogin(player2Context, "jane@test.com", "password123")

  const p1Lobby = new LobbyPage(player1)
  const p2Lobby = new LobbyPage(player2)

  await test.step("Both players navigate to lobby", async () => {
    await player1.goto("/", { waitUntil: "networkidle" })
    await player2.goto("/", { waitUntil: "networkidle" })
    await expect(p1Lobby.onlineUsersHeading).toBeVisible()
    await expect(p2Lobby.onlineUsersHeading).toBeVisible()
  })

  await test.step("Player 2 sees Player 1 in user list", async () => {
    await expect(p2Lobby.userRow("john")).toBeVisible()
  })

  await test.step("Player 1 logs out, Player 2 sees them disappear", async () => {
    await p1Lobby.logoutButton.click()
    await expect(p2Lobby.userRow("john")).not.toBeVisible()
  })

  await player1Context.close()
  await player2Context.close()
})
