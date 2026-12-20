import { CAT, DOG, SCRIPTED_SCORES } from "../support/board"
import { elo } from "../support/elo"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// A reload drops the socket and rebuilds the app from scratch, so the player
// has to be restored from the server: the same screen, board, scores and turn,
// with the opponent unaffected and the game still playable.

const AFTER_CAT = { player1: SCRIPTED_SCORES.player1 + CAT.word.length, player2: SCRIPTED_SCORES.player2 }

test.describe("Reloading the page", () => {
  test("Mid-game, the player is back on the same board and can play on", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(alice.user.rating, bob.user.rating)

    await test.step("Alice and Bob start a game and Alice plays CAT", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
      await alice.game.playWord(CAT)
      await bob.game.expectTurn("mine")
    })

    await test.step("Bob reloads the page on his turn", async () => {
      await bob.page.reload()
    })

    await test.step("Bob is back on the board with CAT, the scores and his turn", async () => {
      await bob.game.expectVisible()
      await bob.game.expectCell(CAT.place.cell, CAT.place.letter)
      await expect(bob.game.player1Words).toContainText(CAT.word)
      await bob.game.expectScores(AFTER_CAT)
      await bob.game.expectTurn("mine")
      await bob.game.expectTimerRunning()
    })

    await test.step("Alice still sees the game, waiting for Bob", async () => {
      await alice.game.expectTurn("opponent")
      await alice.game.expectScores(AFTER_CAT)
    })

    await test.step("Bob plays DOG and the game ends normally", async () => {
      await bob.game.playWord(DOG)
      await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
    })
  })

  test("In the pre-game lobby, the player is back there and can still start", async ({ players }) => {
    // Not the default 1000: that is also the app's fallback, which would hide a lost rating.
    const alice = await players.create("alice", { rating: 1150 })
    const bob = await players.create("bob", { rating: 1300 })

    await test.step("Alice invites Bob and Bob accepts", async () => {
      await openLobbies(alice, bob)
      await alice.lobby.invite(bob.name)
      await bob.lobby.accept(alice.name)
      await alice.preGame.expectVisible()
      await bob.preGame.expectVisible()
      await alice.preGame.expectPlayerRatings({ you: 1150, opponent: 1300 })
    })

    await test.step("Bob gets ready, then Alice reloads the page", async () => {
      await bob.preGame.ready()
      await expect(alice.preGame.opponentStatus).toHaveText("Opponent is ready!")
      await alice.page.reload()
    })

    await test.step("Alice is back in the pre-game lobby, with both ratings, and sees Bob is ready", async () => {
      await alice.preGame.expectVisible()
      await alice.preGame.expectPlayerRatings({ you: 1150, opponent: 1300 })
      await expect(alice.preGame.opponentStatus).toHaveText("Opponent is ready!")
    })

    await test.step("Alice gets ready and the game starts for both", async () => {
      await alice.preGame.ready()
      await alice.game.expectVisible()
      await bob.game.expectVisible()
    })
  })

  test("In the lobby, a sent invite is still pending and can be accepted", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice invites Bob", async () => {
      await openLobbies(alice, bob)
      await alice.lobby.invite(bob.name)
      await expect(bob.lobby.acceptButton(alice.name)).toBeVisible()
    })

    await test.step("Alice reloads the page", async () => {
      await alice.lobby.open()
    })

    await test.step("Alice still sees her invite to Bob as pending", async () => {
      await expect(alice.lobby.cancelInviteButton(bob.name)).toBeVisible()
    })

    await test.step("Bob accepts and both reach the pre-game lobby", async () => {
      await bob.lobby.accept(alice.name)
      await alice.preGame.expectVisible()
      await bob.preGame.expectVisible()
    })
  })

  test("Mid-game, a guest is back on the same board", async ({ players, api }) => {
    const visitor = await players.visitor()

    const guest = await test.step("A visitor plays as a guest", () => visitor.playAsGuest())

    const bob = await players.create("bob")

    await test.step("The guest and Bob start a game and the guest plays CAT", async () => {
      await openLobbies(guest, bob)
      await startGameByInvite(guest, bob)
      await loadScriptedBoard(api, guest, bob)
      await guest.game.playWord(CAT)
      await bob.game.expectTurn("mine")
    })

    await test.step("The guest reloads the page", async () => {
      await guest.page.reload()
    })

    await test.step("The guest is back on the board with CAT and the scores", async () => {
      await guest.game.expectVisible()
      await guest.game.expectCell(CAT.place.cell, CAT.place.letter)
      await guest.game.expectScores(AFTER_CAT)
      await guest.game.expectTurn("opponent")
    })

    await test.step("Bob plays DOG and the guest sees the game end", async () => {
      await bob.game.playWord(DOG)
      await guest.end.expectOutcome({ result: "win", ratingChange: elo(guest.user.rating, bob.user.rating).winner })
    })
  })
})
