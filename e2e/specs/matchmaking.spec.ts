import { elo } from "../support/elo"
import { openLobbies, playScriptedGame, readyUp, returnToLobby } from "../support/flows"
import { expect, test } from "../support/test"

// The Find Match queue is global on the server: tests that search must never
// overlap. Serial here; playwright.config.ts runs this spec on Chromium only.
test.describe.configure({ mode: "serial" })

test.describe("Find Match", () => {
  test("Two searching players are matched; a third player is unaffected", { tag: "@smoke" }, async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const carol = await players.create("carol")
    const rating = elo(alice.user.rating, bob.user.rating)

    await test.step("All three players open the lobby", async () => {
      await openLobbies(alice, bob, carol)
    })

    await test.step("Alice sends Carol an invite before searching", async () => {
      await alice.lobby.invite(carol.name)
      await expect(carol.lobby.acceptButton(alice.name)).toBeVisible()
    })

    await test.step("Alice searches and is queued alone; Bob stays in the lobby", async () => {
      await alice.lobby.findMatch()
      // Assert the server's queue rather than sleeping and hoping no match happened.
      await expect.poll(() => api.matchmakingQueue()).toEqual([alice.user.id])
      await expect(bob.lobby.findMatchButton).toBeVisible()
    })

    await test.step("Bob searches and the two are matched into a pre-game", async () => {
      await bob.lobby.findMatch()
      await expect(alice.preGame.readyButton).toBeVisible()
      await expect(bob.preGame.readyButton).toBeVisible()
      await expect.poll(() => api.matchmakingQueue()).toEqual([])
    })

    await test.step("Carol stays in the lobby and Alice's pending invite is withdrawn", async () => {
      await expect(carol.lobby.onlineUsersHeading).toBeVisible()
      await expect(carol.lobby.acceptButton(alice.name)).toBeHidden()
    })

    await test.step("Carol searches with nobody else waiting, stays queued, then cancels", async () => {
      await carol.lobby.findMatch()
      await expect.poll(() => api.matchmakingQueue()).toEqual([carol.user.id])
      await carol.lobby.cancelFindMatch()
      await expect.poll(() => api.matchmakingQueue()).toEqual([])
    })

    await test.step("The matched players ready up and play the scripted game to the end", async () => {
      await readyUp(alice, bob)
      await playScriptedGame(api, alice, bob)
      await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
    })

    await test.step("Back in the lobby, both players' stats reflect the result", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: rating.winnerNew, wins: 1 })
      await bob.lobby.expectStats({ rating: rating.loserNew, losses: 1 })
    })
  })
})
