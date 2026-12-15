import { openLobbies } from "../support/flows"
import { expect, test } from "../support/test"

test.describe("Lobby presence", () => {
  test("A player who logs out disappears from other players' lobbies", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Both players open the lobby; Bob sees Alice online", async () => {
      await openLobbies(alice, bob)
      await expect(bob.lobby.userRow(alice.name)).toBeVisible()
    })

    await test.step("Alice logs out and drops off Bob's list right away", async () => {
      await alice.lobby.logout()
      await expect(bob.lobby.userRow(alice.name)).toBeHidden()
    })
  })
})

test.describe("Invites and the pre-game lobby", () => {
  test("Cancelling an invite withdraws it from the other player", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice invites Bob, who sees an Accept button", async () => {
      await openLobbies(alice, bob)
      await alice.lobby.invite(bob.name)
      await expect(bob.lobby.acceptButton(alice.name)).toBeVisible()
    })

    await test.step("Alice cancels the invite", async () => {
      await alice.lobby.cancelInviteButton(bob.name).click()
    })

    await test.step("Bob's Accept button is gone and both can invite again", async () => {
      await expect(bob.lobby.acceptButton(alice.name)).toBeHidden()
      await expect(bob.lobby.inviteButton(alice.name)).toBeVisible()
      await expect(alice.lobby.inviteButton(bob.name)).toBeVisible()
    })
  })

  test("Leaving the pre-game lobby sends both players back to the lobby", async ({ players }) => {
    const alice = await players.create("alice")
    const bob = await players.create("bob")

    await test.step("Alice invites Bob and Bob accepts", async () => {
      await openLobbies(alice, bob)
      await alice.lobby.invite(bob.name)
      await bob.lobby.accept(alice.name)
      await alice.preGame.expectVisible()
      await bob.preGame.expectVisible()
    })

    await test.step("Bob leaves the pre-game lobby", async () => {
      await bob.preGame.backToLobbyButton.click()
    })

    await test.step("Both are back in the lobby and can invite each other again", async () => {
      await expect(alice.lobby.onlineUsersHeading).toBeVisible()
      await expect(bob.lobby.onlineUsersHeading).toBeVisible()
      await expect(alice.lobby.inviteButton(bob.name)).toBeVisible()
      await expect(bob.lobby.inviteButton(alice.name)).toBeVisible()
    })
  })
})
