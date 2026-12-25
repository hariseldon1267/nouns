import { CAT, DOG, SCRIPTED_SCORES } from "../support/board"
import type { TestApi } from "../support/api"
import { canDeploy, deployFreshBackend, type DeployedBackend } from "../support/deploy"
import { elo } from "../support/elo"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import type { Player } from "../support/player"
import { expect, test } from "../support/test"
import { Traffic } from "../support/traffic"

// A reload drops the socket and rebuilds the app from scratch, so the player
// has to be restored from the server: the same screen, board, scores and turn,
// with the opponent unaffected and the game still playable.

// The turn clock shows whole seconds, so two readings can differ by one more
// second than the time between them.
const DISPLAY_ROUNDING_S = 1
// How far into Bob's turn the restart happens. More than a restart takes, so
// a turn clock that started over would show more time than it should.
const RESTART_INTO_TURN_S = 5
const TURN_S = 90

const AFTER_CAT = { player1: SCRIPTED_SCORES.player1 + CAT.word.length, player2: SCRIPTED_SCORES.player2 }

// Alice and Bob open a backend of their own (the stack's serves the other
// tests and can't be restarted), start a game there and Alice plays CAT.
async function gameWithCatOn(backend: DeployedBackend, api: TestApi, alice: Player, bob: Player) {
  for (const player of [alice, bob]) {
    await player.page.goto(`${backend.url}/`)
    await expect(player.lobby.connectionStatus).toHaveText("Connected")
  }
  await startGameByInvite(alice, bob)
  await loadScriptedBoard(api.onBackend(backend.url), alice, bob)
  await alice.game.playWord(CAT)
  await bob.game.expectTurn("mine")
}

// Marks the pages; a reload or navigation wipes the mark.
async function markPages(...players: Player[]) {
  for (const player of players) await player.page.evaluate(() => Object.assign(window, { notReloaded: true }))
}

async function expectNotReloaded(...players: Player[]) {
  for (const player of players) {
    expect(await player.page.evaluate(() => "notReloaded" in window), `${player.name}'s page kept its state`).toBe(true)
  }
}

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

  // A deploy: the old backend saves the game and lets go of it, a new backend
  // with nothing in memory loads it from the database when the players come
  // back. (Here the stack's backend releases just this game through a
  // test-only route, the way its shutdown would, since it keeps serving the
  // other tests.)
  test("Mid-game, a deploy leaves the game playable for both players", async ({ players, api }) => {
    test.skip(!canDeploy, "needs the stack Playwright boots (not E2E_BASE_URL servers)")
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(alice.user.rating, bob.user.rating)

    const gameId = await test.step("Alice and Bob start a game and Alice plays CAT", async () => {
      await openLobbies(alice, bob)
      await startGameByInvite(alice, bob)
      await loadScriptedBoard(api, alice, bob)
      await alice.game.playWord(CAT)
      await bob.game.expectTurn("mine")
      return api.gameIdFor(alice.user)
    })

    const secondsLeft = await test.step("The old backend saves the game and lets go of it", async () => {
      const shown = await bob.game.secondsLeft()
      await api.releaseGame(gameId)
      return shown
    })

    const deployed = await test.step("A new backend process starts on the same database", () => deployFreshBackend())

    try {
      await test.step("Both players open it", async () => {
        await alice.page.goto(`${deployed.url}/`)
        await bob.page.goto(`${deployed.url}/`)
      })

      await test.step("Bob is back on the same board, with the scores, his turn and the time left", async () => {
        await bob.game.expectVisible()
        await bob.game.expectCell(CAT.place.cell, CAT.place.letter)
        await expect(bob.game.player1Words).toContainText(CAT.word)
        await bob.game.expectScores(AFTER_CAT)
        await bob.game.expectTurn("mine")
        await bob.game.expectTimerRunning()
        // The turn clock went on from where it was, it didn't restart.
        expect(await bob.game.secondsLeft()).toBeLessThan(secondsLeft)
      })

      await test.step("Alice is back too, waiting for Bob", async () => {
        await alice.game.expectVisible()
        await alice.game.expectCell(CAT.place.cell, CAT.place.letter)
        await alice.game.expectScores(AFTER_CAT)
        await alice.game.expectTurn("opponent")
      })

      await test.step("Bob plays DOG and the game ends normally, ratings included", async () => {
        await bob.game.playWord(DOG)
        await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
        await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
      })
    } finally {
      await deployed.stop()
    }
  })

  // A real restart, as the open app sees it: the backend gets SIGTERM (saves
  // its games, closes the sockets) and a new process starts on the same port.
  // Nobody reloads: the app's socket reconnects by itself and the server puts
  // it back in the game (it re-sends the board, which the spec waits for). The game is played on a backend of its own, since
  // the stack's backend serves the other tests and can't be restarted.
  test("Mid-game, a backend restart is invisible: no reload, the game goes on", async ({ players, api }) => {
    test.skip(!canDeploy, "needs the stack Playwright boots (not E2E_BASE_URL servers)")
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(alice.user.rating, bob.user.rating)
    const traffic = [new Traffic(alice.page), new Traffic(bob.page)]

    let backend = await test.step("A backend of their own starts on the stack's database", () => deployFreshBackend())

    try {
      await test.step("Alice and Bob open it, start a game and Alice plays CAT", () =>
        gameWithCatOn(backend, api, alice, bob))

      const clock = await test.step("The backend gets SIGTERM and a new process starts on the same port", async () => {
        await markPages(alice, bob)
        await bob.game.expectSecondsLeftAtMost(TURN_S - RESTART_INTO_TURN_S, {
          timeout: 2 * RESTART_INTO_TURN_S * 1000
        })
        const shown = { seconds: await bob.game.secondsLeft(), at: Date.now() }
        const marks = traffic.map((t) => t.mark())
        await backend.stop()
        backend = await deployFreshBackend({ port: backend.port })
        // Both sockets reconnected by themselves and the server sent each the
        // board again (it does on user-connected for a player in a game).
        await Promise.all(traffic.map((t, i) => t.expectSocketEventSince(marks[i], "game-state-update")))
        return shown
      })

      await test.step("Bob is still on the board, with the scores, his turn and the time left", async () => {
        await bob.game.expectCell(CAT.place.cell, CAT.place.letter)
        await bob.game.expectScores(AFTER_CAT)
        await bob.game.expectTurn("mine")
        await bob.game.expectTimerRunning()
        // The turn clock went on from where it was, it didn't restart: it lost
        // at least the time the restart took (give or take the display's
        // rounding to whole seconds).
        const elapsed = Math.floor((Date.now() - clock.at) / 1000)
        expect(await bob.game.secondsLeft()).toBeLessThanOrEqual(clock.seconds - elapsed + DISPLAY_ROUNDING_S)
      })

      await test.step("Bob plays DOG on the new process and the game ends normally, ratings included", async () => {
        await bob.game.playWord(DOG)
        await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
        await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
      })

      await test.step("Neither page was reloaded", async () => {
        await expectNotReloaded(alice, bob)
      })
    } finally {
      await backend.stop()
    }
  })

  // The move is made while no backend is up: the app holds it and sends it as
  // soon as its socket reconnects, before it says who it is (Socket.io sends
  // buffered events first). The move must count, and both players must see the
  // result, though it was sent before their new sockets were known.
  test("A move made while the backend restarts counts, and both players see the result", async ({ players, api }) => {
    test.skip(!canDeploy, "needs the stack Playwright boots (not E2E_BASE_URL servers)")
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const rating = elo(alice.user.rating, bob.user.rating)

    let backend = await test.step("A backend of their own starts on the stack's database", () => deployFreshBackend())

    try {
      await test.step("Alice and Bob open it, start a game and Alice plays CAT", () =>
        gameWithCatOn(backend, api, alice, bob))

      await test.step("The backend gets SIGTERM; while it is down, Bob plays DOG, the last word", async () => {
        await markPages(alice, bob)
        await backend.stop()
        await bob.game.playWord(DOG)
      })

      await test.step("A new process starts on the same port", async () => {
        backend = await deployFreshBackend({ port: backend.port })
      })

      await test.step("Bob's move counted: both see the game end, ratings included", async () => {
        await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
        await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
      })

      await test.step("Neither page was reloaded", () => expectNotReloaded(alice, bob))
    } finally {
      await backend.stop()
    }
  })
})
