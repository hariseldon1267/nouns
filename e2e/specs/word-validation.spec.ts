import type { GameHistory, TestApi } from "../support/api"
import { AT_PATH, CAT, NOT_A_WORD, RADON, SCRIPTED_SCORES } from "../support/board"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import type { Player } from "../support/player"
import { expect, test, type Players } from "../support/test"

// Every test tries one illegal move as Alice (player 1, whose turn it is on the
// scripted board) and checks the move had no effect: she sees why, keeps her
// turn, and both scores stay as loaded.
//
// Three client-side checks have no test here because the UI cannot produce them:
// "Cannot use the same letter twice", "Letters must be connected" and "You must
// place a new letter". Tile selection only accepts an unselected, adjacent tile,
// and only once this turn's letter is placed, so no click sequence reaches them.
// (The server's copies are covered by backend/src/__tests__/moveValidation.test.ts.)

async function startScriptedGame(players: Players, api: TestApi, history?: GameHistory) {
  const alice = await players.create("alice")
  const bob = await players.create("bob")
  await openLobbies(alice, bob)
  await startGameByInvite(alice, bob)
  await loadScriptedBoard(api, alice, bob, history)
  return { alice, bob }
}

async function expectMoveRejected(alice: Player, bob: Player, message: string) {
  await alice.game.expectError(message)
  await alice.game.expectTurn("mine")
  await bob.game.expectTurn("opponent")
  for (const player of [alice, bob]) await player.game.expectScores(SCRIPTED_SCORES)
}

test.describe("Rejected moves", () => {
  test("A one-letter word is rejected", async ({ players, api }) => {
    const { alice, bob } = await test.step("Alice and Bob start a game on the scripted board", () =>
      startScriptedGame(players, api)
    )

    await test.step("Alice places C and submits it on its own", async () => {
      await alice.game.placeLetter(CAT.place.cell, CAT.place.letter)
      await alice.game.selectPath([CAT.place.cell])
      await alice.game.submitButton.click()
    })

    await test.step("Alice is told the word is too short and keeps her turn", async () => {
      await expectMoveRejected(alice, bob, "Word must be at least 2 letters long")
    })
  })

  test("Board letters cannot be traced before the new letter is placed", async ({ players, api }) => {
    const { alice } = await test.step("Alice and Bob start a game on the scripted board", () =>
      startScriptedGame(players, api)
    )

    await test.step("Alice taps AT on the board but nothing is selected", async () => {
      await alice.game.selectPath(AT_PATH)
      await alice.game.expectSelected(AT_PATH, false)
      await expect(alice.game.currentWordButton).not.toHaveText("AT")
    })

    await test.step("Once Alice places C, the same taps select AT", async () => {
      await alice.game.placeLetter(CAT.place.cell, CAT.place.letter)
      await alice.game.selectPath(AT_PATH)
      await alice.game.expectSelected(AT_PATH, true)
      await expect(alice.game.currentWordButton).toHaveText("AT")
    })
  })

  test("Only Latin letters can be placed on the board", async ({ players, api }) => {
    const { alice, bob } = await test.step("Alice and Bob start a game on the scripted board", () =>
      startScriptedGame(players, api)
    )

    await test.step("Alice types a Cyrillic С: the cell stays empty and she is asked to switch layout", async () => {
      await alice.game.cell(...CAT.place.cell).pressSequentially("С")
      await alice.game.expectEmptyCell(CAT.place.cell)
      await alice.game.expectError("Switch your keyboard to English (Latin letters)")
    })

    await test.step("Alice types a digit: the cell stays empty and she is told only letters count", async () => {
      await alice.game.cell(...CAT.place.cell).pressSequentially("7")
      await alice.game.expectEmptyCell(CAT.place.cell)
      await alice.game.expectError("Only letters A–Z can be placed")
      await bob.game.expectEmptyCell(CAT.place.cell)
    })

    await test.step("The board still waits for a letter: tapping AT selects nothing", async () => {
      await alice.game.selectPath(AT_PATH)
      await alice.game.expectSelected(AT_PATH, false)
    })

    await test.step("A Latin C in the same cell is accepted and CAT can be played", async () => {
      await alice.game.playWord(CAT)
      await expect(bob.game.player1Words).toContainText(CAT.word)
    })
  })

  test("A word that leaves out the new letter is rejected", async ({ players, api }) => {
    const { alice, bob } = await test.step("Alice and Bob start a game on the scripted board", () =>
      startScriptedGame(players, api)
    )

    await test.step("Alice places C but traces AT next to it and submits", async () => {
      await alice.game.placeLetter(CAT.place.cell, CAT.place.letter)
      await alice.game.selectPath(AT_PATH)
      await alice.game.submitButton.click()
    })

    await test.step("Alice is told to use the new letter and keeps her turn", async () => {
      await expectMoveRejected(alice, bob, "Must use the new letter you added")
    })
  })

  test("A word that is not in the dictionary is rejected", async ({ players, api }) => {
    const { alice, bob } = await test.step("Alice and Bob start a game on the scripted board", () =>
      startScriptedGame(players, api)
    )

    await test.step("Alice submits CBP", async () => {
      await alice.game.playWord(NOT_A_WORD)
    })

    await test.step("Alice is told the word was not found and keeps her turn", async () => {
      await expectMoveRejected(alice, bob, "Word not found")
    })

    await test.step("The letter Alice placed is removed from both boards", async () => {
      await alice.game.expectEmptyCell(NOT_A_WORD.place.cell)
      await bob.game.expectEmptyCell(NOT_A_WORD.place.cell)
    })

    await test.step("Alice can still play a valid word on the same turn", async () => {
      await alice.game.playWord(CAT)
      await expect(bob.game.player1Words).toContainText(CAT.word)
      await bob.game.expectTurn("mine")
    })
  })

  test("A word that was already played is rejected", async ({ players, api }) => {
    const { alice, bob } = await test.step("Alice and Bob start a game where Bob already played CAT", () =>
      startScriptedGame(players, api, { words: { player2: [CAT.word] } })
    )

    await test.step("Alice submits CAT", async () => {
      await alice.game.playWord(CAT)
    })

    await test.step("Alice is told the word was already used and keeps her turn", async () => {
      await expectMoveRejected(alice, bob, "Word already used")
      await expect(alice.game.player1Words).not.toContainText(CAT.word)
    })
  })

  test("The starting word cannot be played again", async ({ players, api }) => {
    const { alice, bob } = await test.step("Alice and Bob start a game whose starting word is RADON", () =>
      startScriptedGame(players, api, { startingWord: RADON.word })
    )

    await test.step("Alice submits RADON", async () => {
      await alice.game.playWord(RADON)
    })

    await test.step("Alice is told she can't use the starting word and keeps her turn", async () => {
      await expectMoveRejected(alice, bob, "Can't use starting word")
    })
  })
})
