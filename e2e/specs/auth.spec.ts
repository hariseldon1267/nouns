import { DEFAULT_PASSWORD, DEFAULT_RATING, type TestApi, uniqueName } from "../support/api"
import { CAT, DOG } from "../support/board"
import { canDeploy, deployFreshBackend } from "../support/deploy"
import { elo } from "../support/elo"
import { loadScriptedBoard, openLobbies, returnToLobby, startGameByInvite } from "../support/flows"
import type { Player } from "../support/player"
import { expect, test, type Players } from "../support/test"

// The real login, register and guest screens. Every other spec skips them and
// logs in over the API; these start from a browser with nobody logged in.

const CAT_DEFINITION = /feline mammal/

// Details for an account that doesn't exist yet.
function newAccount(label: string) {
  const userName = uniqueName(label)
  return { userName, email: `${userName}@e2e.test`, password: DEFAULT_PASSWORD }
}

// The guest invites Bob, so the guest is player 1 and wins the scripted game.
async function guestBeatsBob(guest: Player, players: Players, api: TestApi) {
  const bob = await players.create("bob")
  await openLobbies(guest, bob)
  await startGameByInvite(guest, bob)
  await loadScriptedBoard(api, guest, bob)
  return bob
}

test.describe("Logging in", () => {
  test("Log in with email and password", async ({ players, api }) => {
    const alice = await api.seedUser("alice")
    const visitor = await players.visitor()

    await test.step("Alice opens the login screen and logs in", async () => {
      await visitor.login.open()
      await visitor.login.logIn(alice.email, alice.password)
    })

    await test.step("The lobby shows her name and stats", async () => {
      await expect(visitor.lobby.playerName).toHaveText(alice.userName)
      await visitor.lobby.expectStats({ rating: alice.rating, wins: 0, losses: 0 })
      await expect(visitor.lobby.guestBanner).toBeHidden()
    })
  })

  test("The session survives a reload, and no script on the page can read its token", async ({ players, api }) => {
    const alice = await api.seedUser("alice")
    const visitor = await players.visitor()

    await test.step("Alice logs in and reloads the page", async () => {
      await visitor.login.open()
      await visitor.login.logIn(alice.email, alice.password)
      await expect(visitor.lobby.playerName).toHaveText(alice.userName)
      await visitor.page.reload()
    })

    await test.step("She is still logged in", async () => {
      await expect(visitor.lobby.playerName).toHaveText(alice.userName)
    })

    await test.step("The refresh token is an httpOnly cookie, out of reach of page scripts", async () => {
      const seenByPage = await visitor.page.evaluate(() => ({
        cookies: document.cookie,
        storage: Object.keys(window.localStorage).map((key) => `${key}=${window.localStorage.getItem(key)}`)
      }))
      expect(seenByPage.cookies).not.toContain("refreshToken")
      expect(seenByPage.storage.join(" ")).not.toMatch(/refreshToken/i)

      const cookies = await visitor.page.context().cookies()
      expect(cookies.find((c) => c.name === "refreshToken")).toMatchObject({
        httpOnly: true,
        sameSite: "Strict",
        path: "/auth"
      })
    })
  })

  test("A wrong password is rejected", async ({ players, api }) => {
    const alice = await api.seedUser("alice")
    const visitor = await players.visitor()

    await test.step("Alice logs in with the wrong password", async () => {
      await visitor.login.open()
      await visitor.login.logIn(alice.email, "not-her-password")
    })

    await test.step("She sees an error and stays on the login screen", async () => {
      await visitor.login.expectError("Login failed. Check your email and password.")
      await visitor.login.expectVisible()
    })
  })

  test("Logging out returns to the login screen, also after a reload", async ({ players }) => {
    const alice = await players.create("alice")

    await test.step("Alice opens the lobby and logs out", async () => {
      await alice.lobby.open()
      await alice.lobby.logout()
    })

    await test.step("She is on the login screen", async () => {
      await alice.login.expectVisible()
    })

    await test.step("Reloading the page keeps her logged out", async () => {
      await alice.page.reload()
      await alice.login.expectVisible()
    })
  })

  test("If loading her profile fails at start-up, the app shows the login screen, not an endless spinner", async ({
    players
  }) => {
    const alice = await players.create("alice")

    await test.step("Alice opens the app while the profile request fails on the network", async () => {
      await alice.page.route("**/api/currentUserData", (route) => route.abort())
      await alice.page.goto("/")
    })

    await test.step("She lands on the login screen", async () => {
      await alice.login.expectVisible()
    })
  })
})

test.describe("Registering", () => {
  test("Register a new account", async ({ players }) => {
    const visitor = await players.visitor()
    const account = newAccount("newbie")

    await test.step("A visitor switches to the register form and signs up", async () => {
      await visitor.login.open()
      await visitor.login.switchToRegister()
      await visitor.login.register(account)
    })

    await test.step("They land in the lobby with a new player's stats", async () => {
      await expect(visitor.lobby.playerName).toHaveText(account.userName)
      await visitor.lobby.expectStats({ rating: DEFAULT_RATING, wins: 0, losses: 0, draws: 0 })
    })
  })

  test("Registration rejects bad or taken usernames and emails", async ({ players, api }) => {
    const existing = await api.seedUser("taken")
    const visitor = await players.visitor()
    const account = newAccount("newbie")

    await test.step("A visitor opens the register form", async () => {
      await visitor.login.open()
      await visitor.login.switchToRegister()
    })

    await test.step("A two-letter username is too short", async () => {
      await visitor.login.register({ ...account, userName: "ab" })
      await visitor.login.expectError("Username must be between 3 and 20 characters")
    })

    await test.step("A username with spaces or symbols is refused", async () => {
      await visitor.login.register({ ...account, userName: "bad name!" })
      await visitor.login.expectError("Username can only contain letters, numbers, and underscores")
    })

    await test.step("A username someone already has is refused", async () => {
      await visitor.login.register({ ...account, userName: existing.userName })
      await visitor.login.expectError("Username is already taken")
    })

    await test.step("An email someone already registered is refused", async () => {
      await visitor.login.register({ ...account, email: existing.email })
      await visitor.login.expectError("Email is already registered")
    })

    await test.step("The visitor is still on the register form", async () => {
      await visitor.login.expectVisible()
    })
  })
})

test.describe("Playing as a guest", () => {
  test("Play as guest", async ({ players }) => {
    const visitor = await players.visitor()

    await test.step("A visitor chooses Play as guest", async () => {
      await visitor.login.open()
      await visitor.login.playAsGuest()
    })

    await test.step("The lobby shows a guest name, starting stats and the sign-up banner", async () => {
      await expect(visitor.lobby.playerName).toHaveText(/^Guest-/)
      await visitor.lobby.expectStats({ rating: DEFAULT_RATING, wins: 0, losses: 0, draws: 0 })
      await expect(visitor.lobby.guestBanner).toBeVisible()
      await expect(visitor.lobby.logoutButton).toHaveText("Log out (guest)")
    })
  })

  test("A guest who signs up keeps the stats they earned", async ({ players, api }) => {
    const visitor = await players.visitor()
    const account = newAccount("convert")
    const rating = elo(DEFAULT_RATING, DEFAULT_RATING)

    const guest = await test.step("A visitor plays as a guest", () => visitor.playAsGuest())

    const bob = await test.step("The guest starts a game with Bob on the scripted board", () =>
      guestBeatsBob(guest, players, api)
    )

    // Regression: the word box's definition lookup always said "not found" for guests.
    await test.step("The guest looks up the word they are building", async () => {
      await guest.game.buildWord(CAT)
      await guest.game.openDefinition(CAT.word)
      await expect(guest.game.definitionText).toContainText(CAT_DEFINITION)
      await guest.game.closeDefinition()
    })

    await test.step("The guest plays CAT and Bob plays DOG, filling the board", async () => {
      await guest.game.submitButton.click()
      await bob.game.playWord(DOG)
    })

    await test.step("The guest wins and the lobby shows the new rating", async () => {
      await guest.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await returnToLobby(guest)
      await guest.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
    })

    await test.step("The guest signs up from the banner, keeping their stats", async () => {
      await guest.lobby.openSignUp()
      await visitor.signUp.register(account, "keep")
    })

    await test.step("The new account shows the stats the guest earned", async () => {
      await expect(visitor.lobby.playerName).toHaveText(account.userName)
      await expect(visitor.lobby.guestBanner).toBeHidden()
      await visitor.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
    })

    await test.step("The stats are saved on the server: they survive a reload", async () => {
      await visitor.page.reload()
      await expect(visitor.lobby.playerName).toHaveText(account.userName)
      await visitor.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
    })
  })

  // No waiting allowed: the old guest id used to linger for the 10 s reconnect
  // grace, longer than the default expect timeout.
  test("After a guest signs up, others see only the new name, at once", async ({ players }) => {
    const visitor = await players.visitor()
    const account = newAccount("newname")
    const bob = await players.create("bob")

    const guest = await test.step("A guest and Bob are in the lobby; Bob sees the guest", async () => {
      const g = await visitor.playAsGuest()
      await bob.lobby.open()
      await expect(bob.lobby.userRow(g.name)).toBeVisible()
      return g
    })

    await test.step("The guest signs up, starting fresh", async () => {
      await guest.lobby.openSignUp()
      await visitor.signUp.register(account, "fresh")
      await expect(visitor.lobby.playerName).toHaveText(account.userName)
    })

    await test.step("Bob sees the new name and no guest left behind", async () => {
      await expect(bob.lobby.userRow(account.userName)).toBeVisible()
      // Only this guest's row: guests from tests running in parallel may be online.
      await expect(bob.lobby.userRow(guest.name)).toBeHidden()
    })
  })

  // Guests are one-time players: logging out ends the guest for good.
  test("A guest who logs out is warned, then ends: Play as guest is a new guest", async ({ players, api }) => {
    const visitor = await players.visitor()
    const rating = elo(DEFAULT_RATING, DEFAULT_RATING)

    const guest = await test.step("A visitor plays as a guest", () => visitor.playAsGuest())

    const bob = await test.step("The guest beats Bob on the scripted board", async () => {
      const opponent = await guestBeatsBob(guest, players, api)
      await guest.game.playWord(CAT)
      await opponent.game.playWord(DOG)
      await guest.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await returnToLobby(guest, opponent)
      await expect(opponent.lobby.userRow(guest.name)).toBeVisible()
      return opponent
    })

    await test.step("Log out warns that the guest's results will be gone; Cancel keeps them in the lobby", async () => {
      await guest.lobby.logoutButton.click()
      await expect(guest.lobby.guestLogoutDialog).toContainText("Your guest rating and results will be gone")
      await guest.lobby.guestLogoutCancelButton.click()
      await expect(guest.lobby.guestLogoutDialog).toBeHidden()
      await guest.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
    })

    await test.step("The guest logs out anyway: login screen, and Bob no longer sees them online", async () => {
      await guest.lobby.logoutGuest()
      await visitor.login.expectVisible()
      await expect(bob.lobby.userRow(guest.name)).toBeHidden()
    })

    await test.step("Reloading the page keeps them logged out", async () => {
      await visitor.page.reload()
      await visitor.login.expectVisible()
    })

    const next = await test.step("Play as guest starts a new guest", () => visitor.playAsGuest())

    await test.step("With a new name and starting stats", async () => {
      expect(next.name).not.toBe(guest.name)
      await expect(next.lobby.playerName).toHaveText(next.name)
      await next.lobby.expectStats({ rating: DEFAULT_RATING, wins: 0, losses: 0, draws: 0 })
    })
  })

  test("The guest logout warning offers to sign up instead", async ({ players }) => {
    const visitor = await players.visitor()

    const guest = await test.step("A visitor plays as a guest", () => visitor.playAsGuest())

    await test.step("The guest presses Log out and chooses Sign up to keep them", async () => {
      await guest.lobby.logoutButton.click()
      await guest.lobby.guestLogoutSignUpButton.click()
    })

    await test.step("The sign-up screen opens", async () => {
      await visitor.signUp.expectVisible()
    })
  })

  test("A guest survives a reload, and their session ends with the browser", async ({ players }) => {
    const visitor = await players.visitor()

    const guest = await test.step("A visitor plays as a guest", () => visitor.playAsGuest())

    await test.step("Reloading the page keeps the same guest", async () => {
      await visitor.page.reload()
      await expect(guest.lobby.playerName).toHaveText(guest.name)
    })

    await test.step("The guest's session is a session cookie, which the browser drops when it closes", async () => {
      const cookie = (await visitor.context.cookies()).find((c) => c.name === "refreshToken")
      expect(cookie).toMatchObject({ httpOnly: true, expires: -1 })
    })

    await test.step("A browser without that cookie (closed and reopened) shows the login screen", async () => {
      await visitor.context.clearCookies({ name: "refreshToken" })
      await visitor.page.reload()
      await visitor.login.expectVisible()
    })
  })

  // A deploy starts a new backend process with nothing in memory: the guest's
  // session and stats live in MongoDB, so they carry on (see support/deploy.ts).
  test("A guest survives a deploy, with their rating", async ({ players, api }) => {
    test.skip(!canDeploy, "needs the stack Playwright boots (not E2E_BASE_URL servers)")
    const visitor = await players.visitor()
    const rating = elo(DEFAULT_RATING, DEFAULT_RATING)

    const guest = await test.step("A visitor plays as a guest and beats Bob", async () => {
      const g = await visitor.playAsGuest()
      const bob = await guestBeatsBob(g, players, api)
      await g.game.playWord(CAT)
      await bob.game.playWord(DOG)
      await g.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await returnToLobby(g)
      await g.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
      return g
    })

    const deployed = await test.step("A new backend process starts on the same database", () => deployFreshBackend())

    try {
      await test.step("The guest opens it: same guest, same stats, connected", async () => {
        await guest.page.goto(`${deployed.url}/`)
        await expect(guest.lobby.playerName).toHaveText(guest.name)
        await guest.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
        await expect(guest.lobby.connectionStatus).toHaveText("Connected")
      })
    } finally {
      await deployed.stop()
    }
  })

  test("A guest who signs up can start fresh instead", async ({ players, api }) => {
    const visitor = await players.visitor()
    const account = newAccount("fresh")
    const rating = elo(DEFAULT_RATING, DEFAULT_RATING)

    const guest = await test.step("A visitor plays as a guest", () => visitor.playAsGuest())

    await test.step("The guest beats Bob in a game", async () => {
      const bob = await guestBeatsBob(guest, players, api)
      await guest.game.playWord(CAT)
      await bob.game.playWord(DOG)
      await guest.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await returnToLobby(guest)
    })

    await test.step("The guest signs up from the banner, choosing to start fresh", async () => {
      await guest.lobby.openSignUp()
      await visitor.signUp.register(account, "fresh")
    })

    await test.step("The new account starts with default stats", async () => {
      await expect(visitor.lobby.playerName).toHaveText(account.userName)
      await visitor.lobby.expectStats({ rating: DEFAULT_RATING, wins: 0, losses: 0, draws: 0 })
    })
  })
})
