import { loadScriptedBoard, openLobbies, playScriptedGame, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"
import { screenshotOptions } from "../support/visual"

// Screenshot comparisons of the key screens. Each test runs on desktop Chromium
// (wide layout) and on a Pixel 7 (phone layout), with one baseline per project in
// visual.spec.ts-snapshots/. Baselines come from the Playwright Docker image, so
// these only run there: `npm run test:e2e:visual` (and in CI). To accept a
// deliberate UI change: `npm run test:e2e:visual:update`, then review and commit
// the new PNGs. Generated names, the turn clock and the online-users list are
// hidden (support/screenshot.css, support/visual.ts).
test.describe("Visual regression", { tag: "@visual" }, () => {
  test("Login screen", async ({ players }) => {
    const visitor = await players.visitor()

    await test.step("A visitor opens the login screen", async () => {
      await visitor.login.open()
    })

    await test.step("It matches the baseline", async () => {
      await expect(visitor.page).toHaveScreenshot("login.png", screenshotOptions(visitor.page))
    })
  })

  test("Lobby", async ({ players }) => {
    const alice = await players.create("alice")

    await test.step("Alice opens the lobby", async () => {
      await alice.lobby.open()
    })

    await test.step("It matches the baseline", async () => {
      await expect(alice.page).toHaveScreenshot("lobby.png", screenshotOptions(alice.page))
    })
  })

  test("Pre-game screen", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice invites Bob and Bob accepts", async () => {
      await openLobbies(alice, bob)
      await alice.lobby.invite(bob.name)
      await bob.lobby.accept(alice.name)
      await alice.preGame.expectVisible()
    })

    await test.step("It matches the baseline", async () => {
      await expect(alice.page).toHaveScreenshot("pre-game.png", screenshotOptions(alice.page))
    })
  })

  test("Game screen", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("It matches the baseline", async () => {
      await expect(alice.page).toHaveScreenshot("game.png", screenshotOptions(alice.page))
    })
  })

  test("Game-end banner", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob play the scripted game; Alice wins", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await playScriptedGame(api, alice, bob)
      await expect(alice.end.lobbyButton).toBeVisible()
    })

    await test.step("It matches the baseline", async () => {
      await expect(alice.page).toHaveScreenshot("game-end.png", screenshotOptions(alice.page))
    })
  })
})
