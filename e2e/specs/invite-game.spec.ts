import { CAT, DOG } from "../support/board"
import { elo } from "../support/elo"
import { loadScriptedBoard, openLobbies, returnToLobby, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

const DOG_DEFINITION = /a member of the genus Canis/

test.describe("Playing a game by invitation", () => {
  test("Invite, accept and play a full game", { tag: "@smoke" }, async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    // Both start at 1000; the winner gains exactly what the loser drops.
    const rating = elo(alice.user.rating, bob.user.rating)

    await test.step("Both players open the lobby and see each other", async () => {
      await openLobbies(alice, bob)
      await expect(alice.lobby.userRow(bob.name)).toBeVisible()
      await expect(bob.lobby.userRow(alice.name)).toBeVisible()
    })

    await test.step("Alice invites Bob, Bob accepts, both ready up", async () => {
      await startGameByInvite(alice, bob)
    })

    await test.step("Both see the starting word in the word box, to look it up", async () => {
      const startingWord = await alice.game.startingWord()
      expect(startingWord).toMatch(/^[A-Z]{5}$/)
      await expect(alice.game.currentWordButton).toHaveText(startingWord)
      await expect(bob.game.currentWordButton).toHaveText(startingWord)
    })

    await test.step("Load the scripted board where Alice leads 45-42", async () => {
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Alice plays CAT and both players see it", async () => {
      await alice.game.playWord(CAT)
      await bob.game.expectCell(CAT.place.cell, CAT.place.letter)
      await expect(bob.game.player1Words).toContainText(CAT.word)
      // The last submitted word shows in the word box for both players.
      await expect(alice.game.currentWordButton).toHaveText(CAT.word)
      await expect(bob.game.currentWordButton).toHaveText(CAT.word)
    })

    await test.step("Bob builds DOG and checks its definition before submitting", async () => {
      await bob.game.buildWord(DOG)
      await bob.game.openDefinition(DOG.word)
      await expect(bob.game.definitionText).toContainText(DOG_DEFINITION)
      await bob.game.closeDefinition()
    })

    await test.step("Bob submits DOG, which fills the board", async () => {
      await bob.game.submitButton.click()
      await expect(alice.game.player2Words).toContainText(DOG.word)
    })

    await test.step("Alice opens the definition of Bob's submitted word", async () => {
      await alice.game.openDefinition(DOG.word, "player2")
      await expect(alice.game.definitionText).toContainText(DOG_DEFINITION)
      await alice.game.closeDefinition()
    })

    await test.step("Game ends: Alice wins, Bob loses, ratings move by Elo", async () => {
      await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
    })

    await test.step("Back in the lobby, both players' stats reflect the result", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: rating.winnerNew, wins: 1, losses: 0 })
      await bob.lobby.expectStats({ rating: rating.loserNew, wins: 0, losses: 1 })
    })

    await test.step("Both players can invite each other again", async () => {
      await expect(alice.lobby.inviteButton(bob.name)).toBeVisible()
      await expect(bob.lobby.inviteButton(alice.name)).toBeVisible()
    })
  })
})
