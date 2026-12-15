import { CAT } from "../support/board"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// Web keyboard shortcuts on the board. Regression guard: a focused board cell
// used to swallow Enter (see the capture-phase listener in mobile/src/app/game.tsx).
test.describe("Keyboard shortcuts", () => {
  test("Enter submits the selected word", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Alice builds CAT and presses Enter", async () => {
      await alice.game.buildWord(CAT)
      await alice.game.pressKey("Enter")
    })

    await test.step("CAT is played and it is Bob's turn", async () => {
      await expect(bob.game.player1Words).toContainText(CAT.word)
      await bob.game.expectTurn("mine")
    })
  })

  test("Escape clears the selection and the placed letter", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Alice builds CAT and presses Escape", async () => {
      await alice.game.buildWord(CAT)
      await alice.game.pressKey("Escape")
    })

    await test.step("The word box is empty, the C is gone and it is still her turn", async () => {
      await expect(alice.game.currentWordButton).toHaveText("")
      await alice.game.expectEmptyCell(CAT.place.cell)
      await alice.game.expectTurn("mine")
    })
  })
})
