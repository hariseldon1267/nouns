import { CAT, DOG } from "../support/board"
import { elo, eloDraw, eloPreview } from "../support/elo"
import { loadScriptedBoard, openLobbies, readyUp, returnToLobby, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

// In every test Alice invites, so she is player 1 and moves first.
test.describe("Ending a game early", () => {
  test("Quitting right after the game starts loses it", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(bob.user.rating, alice.user.rating) // Bob wins

    await test.step("Alice and Bob start a game", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
    })

    await test.step("Alice quits immediately", async () => {
      await alice.game.quit()
    })

    await test.step("Alice loses and Bob wins, each told why", async () => {
      await alice.end.expectOutcome({ result: "lose", ratingChange: rating.loser, reason: "You quit the game" })
      await bob.end.expectOutcome({ result: "win", ratingChange: rating.winner, reason: "Opponent quit the game" })
    })

    await test.step("Back in the lobby, both players' stats reflect the result", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: rating.loserNew, losses: 1 })
      await bob.lobby.expectStats({ rating: rating.winnerNew, wins: 1 })
    })
  })

  test("Quitting after scoring a word still loses it", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(bob.user.rating, alice.user.rating) // Bob wins

    await test.step("Alice and Bob start a game on the scripted board", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
    })

    await test.step("Alice plays CAT, then quits", async () => {
      await alice.game.playWord(CAT)
      await bob.game.expectCell(CAT.place.cell, CAT.place.letter)
      await alice.game.quit()
    })

    await test.step("Alice loses and Bob wins despite Alice's lead", async () => {
      await alice.end.expectOutcome({ result: "lose", ratingChange: rating.loser, reason: "You quit the game" })
      await bob.end.expectOutcome({ result: "win", ratingChange: rating.winner, reason: "Opponent quit the game" })
    })

    await test.step("Back in the lobby, both players' stats reflect the result", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: rating.loserNew, losses: 1 })
      await bob.lobby.expectStats({ rating: rating.winnerNew, wins: 1 })
    })
  })

  test("A missed turn shows a '---' placeholder to both players", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    let gameId = ""

    await test.step("Alice and Bob start a game", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      gameId = await api.gameIdFor(alice.user)
    })

    // Expiring the turn on the server stands in for waiting out the 90s timer.
    await test.step("Alice's turn runs out", async () => {
      await api.expireTurn(gameId)
    })

    await test.step("Both players see one placeholder in Alice's column and none in Bob's", async () => {
      for (const player of [alice, bob]) {
        await expect(player.game.missedTurns("player1")).toHaveCount(1)
        await expect(player.game.missedTurns("player2")).toHaveCount(0)
      }
    })

    await test.step("Bob's turn runs out too", async () => {
      await api.expireTurn(gameId)
    })

    await test.step("Each column now shows one placeholder", async () => {
      for (const player of [alice, bob]) {
        await expect(player.game.missedTurns("player1")).toHaveCount(1)
        await expect(player.game.missedTurns("player2")).toHaveCount(1)
      }
    })
  })

  test("Missing two turns forfeits the game", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(bob.user.rating, alice.user.rating) // Bob wins

    await test.step("Alice and Bob start a game", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
    })

    await test.step("Alice misses two turns (Bob misses one in between)", async () => {
      const gameId = await api.gameIdFor(alice.user)
      await api.expireTurn(gameId) // Alice miss #1 → Bob's turn
      await api.expireTurn(gameId) // Bob miss #1 → Alice's turn
      await api.expireTurn(gameId) // Alice miss #2 → forfeit
    })

    await test.step("Alice forfeits and Bob wins, each told why", async () => {
      await alice.end.expectOutcome({ result: "lose", ratingChange: rating.loser, reason: "You missed 2 turns" })
      await bob.end.expectOutcome({ result: "win", ratingChange: rating.winner, reason: "Opponent missed 2 turns" })
    })

    await test.step("Back in the lobby, both players' stats reflect the result", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: rating.loserNew, losses: 1 })
      await bob.lobby.expectStats({ rating: rating.winnerNew, wins: 1 })
    })
  })
})

test.describe("A full board", () => {
  test("Level scores when the board fills end in a draw", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    // Level at 45-45; CAT and DOG both score 3, so the full board is 48-48.
    const level = { player1: 45, player2: 45 }

    await test.step("Alice and Bob start a game on the scripted board, level at 45-45", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob, { scores: level })
      await alice.game.expectScores(level)
    })

    await test.step("Alice plays CAT and Bob plays DOG, filling the board", async () => {
      await alice.game.playWord(CAT)
      await bob.game.expectTurn("mine")
      await bob.game.playWord(DOG)
    })

    // Both rated 1000: a draw moves neither rating.
    await test.step("Both players see a draw with no rating change", async () => {
      await alice.end.expectOutcome({ result: "draw", ratingChange: 0 })
      await bob.end.expectOutcome({ result: "draw", ratingChange: 0 })
    })

    await test.step("Back in the lobby, both players have one draw", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: alice.user.rating, wins: 0, losses: 0, draws: 1 })
      await bob.lobby.expectStats({ rating: bob.user.rating, wins: 0, losses: 0, draws: 1 })
    })
  })

  test("A draw against a stronger player gains rating, and matches the pre-game preview", async ({
    players,
    api
  }) => {
    const alice = await players.create("alice", { rating: 1000 })
    const bob = await players.create("bob", { rating: 1200 })
    const draw = eloDraw(alice.user.rating, bob.user.rating) // Alice gains, Bob loses
    const level = { player1: 45, player2: 45 }

    await test.step("Alice invites Bob and the pre-game shows each their possible changes", async () => {
      await openLobbies(alice, bob)
      await alice.lobby.invite(bob.name)
      await bob.lobby.accept(alice.name)
      await alice.preGame.expectRatingChanges(eloPreview(alice.user.rating, bob.user.rating))
      await bob.preGame.expectRatingChanges(eloPreview(bob.user.rating, alice.user.rating))
    })

    await test.step("They play the scripted board to a 48-48 draw", async () => {
      await readyUp(alice, bob)
      await loadScriptedBoard(api, alice, bob, { scores: level })
      await alice.game.playWord(CAT)
      await bob.game.expectTurn("mine")
      await bob.game.playWord(DOG)
    })

    await test.step("Alice gains and Bob loses the same amount, as previewed", async () => {
      expect(draw.a).toBeGreaterThan(0)
      expect(draw.b).toBe(-draw.a)
      await alice.end.expectOutcome({ result: "draw", ratingChange: draw.a })
      await bob.end.expectOutcome({ result: "draw", ratingChange: draw.b })
    })

    await test.step("Back in the lobby, both have one draw and their new ratings", async () => {
      await returnToLobby(alice, bob)
      await alice.lobby.expectStats({ rating: draw.aNew, wins: 0, losses: 0, draws: 1 })
      await bob.lobby.expectStats({ rating: draw.bNew, wins: 0, losses: 0, draws: 1 })
    })
  })
})
