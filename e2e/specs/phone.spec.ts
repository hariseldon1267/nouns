import { CAT } from "../support/board"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// Phone layout only (the mobile-* projects): chat lives in a modal behind a
// "Chat" button, and the board is played by touch.
test.describe("Phone layout", { tag: "@phone" }, () => {
  test("The Chat button counts unread messages until the chat is opened", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
    })

    await test.step("Bob's Chat button has no badge before any message", async () => {
      await expect(bob.game.openChatButton).toBeVisible()
      await expect(bob.game.unreadBadge).toBeHidden()
    })

    await test.step("Alice sends two messages; Bob's badge shows 2", async () => {
      await alice.game.sendChat("hi")
      await alice.game.sendChat("good luck!")
      await expect(bob.game.unreadBadge).toHaveText("2")
    })

    await test.step("Bob opens the chat: both messages are there and the badge is gone", async () => {
      await bob.game.openChat()
      await expect(bob.game.chatMessages).toHaveCount(2)
      await bob.game.closeChat()
      await expect(bob.game.unreadBadge).toBeHidden()
    })

    await test.step("Alice's own messages never count as unread for her", async () => {
      await alice.game.closeChat()
      await expect(alice.game.unreadBadge).toBeHidden()
    })
  })

  test("A word built by tapping cells", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Alice places C and taps C-A-T", async () => {
      await alice.game.placeLetter(CAT.place.cell, CAT.place.letter)
      await alice.game.tapPath(CAT.path)
      await expect(alice.game.currentWordButton).toHaveText(CAT.word)
    })

    await test.step("Alice submits CAT and Bob sees it", async () => {
      await alice.game.submitButton.tap()
      await expect(bob.game.player1Words).toContainText(CAT.word)
    })
  })

  test("A word built by dragging across the board", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Alice places C and drags from C through A to T in one stroke", async () => {
      await alice.game.placeLetter(CAT.place.cell, CAT.place.letter)
      await alice.game.dragPath(CAT.path)
      await expect(alice.game.currentWordButton).toHaveText(CAT.word)
    })

    await test.step("Alice submits CAT and Bob sees it", async () => {
      await alice.game.submitButton.click()
      await expect(bob.game.player1Words).toContainText(CAT.word)
    })
  })
})
