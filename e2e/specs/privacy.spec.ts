import { CAT, DOG } from "../support/board"
import { elo } from "../support/elo"
import { loadScriptedBoard, openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"
import { Traffic } from "../support/traffic"

// Nothing on screen shows another player's email, but the browser can still
// receive it: in the dev tools, a Socket.io frame or an API response is as good
// as a page. These tests read everything the server sent to each browser.
test.describe("Privacy", () => {
  test("No browser ever receives another player's email", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")
    const carol = await players.create("carol")
    const rating = elo(alice.user.rating, bob.user.rating) // Alice will win
    const traffic = {
      alice: new Traffic(alice.page),
      bob: new Traffic(bob.page),
      carol: new Traffic(carol.page)
    }

    await test.step("Carol, Alice and Bob are in the lobby and see each other", async () => {
      await openLobbies(carol, alice, bob)
      await expect(alice.lobby.userRow(bob.name)).toBeVisible()
      await expect(alice.lobby.userRow(carol.name)).toBeVisible()
      await expect(bob.lobby.userRow(alice.name)).toBeVisible()
      await expect(carol.lobby.userRow(alice.name)).toBeVisible()
    })

    await test.step("Alice invites Bob and they start a game", async () => {
      await startGameByInvite(alice, bob)
    })

    await test.step("They chat and Alice plays CAT", async () => {
      await loadScriptedBoard(api, alice, bob)
      await bob.game.sendChat("good luck!")
      await expect(alice.game.chatMessages).toHaveCount(1)
      await alice.game.playWord(CAT)
      await bob.game.expectTurn("mine")
    })

    await test.step("Bob reloads mid-game and the game is restored from the server", async () => {
      await bob.page.reload()
      await bob.game.expectVisible()
      await bob.game.expectCell(CAT.place.cell, CAT.place.letter)
    })

    await test.step("Bob plays DOG and the game ends", async () => {
      await bob.game.playWord(DOG)
      await alice.end.expectOutcome({ result: "win", ratingChange: rating.winner })
      await bob.end.expectOutcome({ result: "lose", ratingChange: rating.loser })
    })

    await test.step("Each browser received the other players' names", async () => {
      await traffic.alice.expectReceived(bob.name)
      await traffic.alice.expectReceived(carol.name)
      await traffic.bob.expectReceived(alice.name)
      await traffic.carol.expectReceived(alice.name)
      await traffic.carol.expectReceived(bob.name)
    })

    await test.step("No browser received another player's email", async () => {
      await traffic.alice.expectNeverReceived(bob.user.email)
      await traffic.alice.expectNeverReceived(carol.user.email)
      await traffic.bob.expectNeverReceived(alice.user.email)
      await traffic.bob.expectNeverReceived(carol.user.email)
      await traffic.carol.expectNeverReceived(alice.user.email)
      await traffic.carol.expectNeverReceived(bob.user.email)
    })
  })

  test("The online players endpoint lists names, not emails", async ({ players, api }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice and Bob are in the lobby", async () => {
      await openLobbies(alice, bob)
    })

    await test.step("Alice asks the API who is online and gets Bob's name but not his email", async () => {
      const response = await api.onlineUsersAs(alice.user)
      expect(response).toContain(bob.name)
      expect(response).not.toContain(bob.user.email)
    })
  })
})
