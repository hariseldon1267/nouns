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
