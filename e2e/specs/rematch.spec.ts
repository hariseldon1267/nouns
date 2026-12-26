import { openLobbies, readyUp, returnToLobby, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// After a game both players stay on the result screen, where either can offer a
// rematch. Alice invites in every test, so she is player 1 and moves first.
test.describe("Rematch", () => {
  test("Both agree to a rematch and play again, Bob moving first this time", { tag: "@phone" }, async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob play a game that Alice quits", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await alice.game.sendChat("sorry, misclick")
      await alice.game.hideChat()
      await alice.game.quit()
      await alice.end.expectResult("lose")
      await bob.end.expectResult("win")
    })

    await test.step("Bob offers a rematch and waits for Alice", async () => {
      await bob.end.rematch()
      await expect(bob.end.rematchButton).toHaveText("Waiting…")
      await expect(bob.end.rematchStatus).toHaveText("Rematch offered, waiting for your opponent")
    })

    await test.step("Alice sees the offer and accepts it", async () => {
      await expect(alice.end.rematchStatus).toHaveText("Your opponent wants a rematch")
      await expect(alice.end.rematchButton).toHaveText("Accept rematch")
      await alice.end.rematch()
    })

    await test.step("Both get a new pre-game and start the game", async () => {
      await alice.preGame.expectVisible()
      await bob.preGame.expectVisible()
      await readyUp(alice, bob)
    })

    await test.step("Bob moves first, and the new game's chat starts empty", async () => {
      await bob.game.expectTurn("mine")
      await alice.game.expectTurn("opponent")
      await alice.game.openChat()
      await expect(alice.game.chatMessages).toHaveCount(0)
    })
  })

  test("Going back to the lobby takes the rematch off the table", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob play a game that Bob quits", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await bob.game.quit()
      await alice.end.expectResult("win")
    })

    await test.step("Alice offers a rematch, but Bob goes back to the lobby", async () => {
      await alice.end.rematch()
      await expect(alice.end.rematchButton).toHaveText("Waiting…")
      await returnToLobby(bob)
    })

    await test.step("Alice is told Bob left, and can only go back to the lobby", async () => {
      await expect(alice.end.rematchStatus).toHaveText("Your opponent left: no rematch")
      await expect(alice.end.rematchButton).toBeHidden()
      await returnToLobby(alice)
    })
  })
})
