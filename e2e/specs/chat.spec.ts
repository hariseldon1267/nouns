import { openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// In-game chat on the wide (desktop) layout, where it sits beside the board.
test.describe("In-game chat", () => {
  test("Messages reach the opponent, in order, under the sender's name", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
    })

    await test.step("Alice says good luck and Bob sees it", async () => {
      await alice.game.sendChat("good luck!")
      await expect(bob.game.chatMessages).toHaveCount(1)
      await expect(bob.game.chatMessages.first()).toContainText(alice.name)
      await expect(bob.game.chatMessages.first()).toContainText("good luck!")
    })

    await test.step("Bob replies and both see the conversation in order", async () => {
      await bob.game.sendChat("you too")
      for (const player of [alice, bob]) {
        await expect(player.game.chatMessages).toHaveCount(2)
        await expect(player.game.chatMessages.nth(0)).toContainText("good luck!")
        await expect(player.game.chatMessages.nth(1)).toContainText("you too")
      }
    })

    await test.step("Sending clears the message box", async () => {
      await expect(bob.game.chatInput).toHaveValue("")
    })
  })
})
