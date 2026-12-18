import { seriousA11yViolations } from "../support/a11y"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// Automated accessibility checks (axe-core) on the main screens: no serious or
// critical violations, in both layouts (the phone projects run it too). Any rule
// switched off is listed, with the reason, in support/a11y.ts.
test.describe("Accessibility", { tag: "@phone" }, () => {
  test("The login screen has no serious accessibility violations", async ({ players }) => {
    const visitor = await players.visitor()

    await test.step("A visitor opens the login screen", async () => {
      await visitor.login.open()
    })

    await test.step("Axe finds no serious or critical violations", async () => {
      expect(await seriousA11yViolations(visitor.page)).toEqual([])
    })
  })

  test("The lobby has no serious accessibility violations", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice opens the lobby with Bob online", async () => {
      await openLobbies(alice, bob)
      await expect(alice.lobby.userRow(bob.name)).toBeVisible()
    })

    await test.step("Axe finds no serious or critical violations", async () => {
      expect(await seriousA11yViolations(alice.page)).toEqual([])
    })
  })

  test("The game screen has no serious accessibility violations", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Axe finds no serious or critical violations", async () => {
      expect(await seriousA11yViolations(alice.page)).toEqual([])
    })
  })
})
