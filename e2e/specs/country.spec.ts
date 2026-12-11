import { elo } from "../support/elo"
import { openLobbies, playScriptedGame, returnToLobby, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

const FLAG = { US: "\u{1F1FA}\u{1F1F8}", FR: "\u{1F1EB}\u{1F1F7}", DE: "\u{1F1E9}\u{1F1EA}" }

test.describe("Countries and passports", () => {
  test("Country is detected at sign-up, shown as a flag, collected as a passport and can be changed", async ({
    players,
    api
  }) => {
    // Registered (not seeded) so the backend detects country from cf-ipcountry.
    const alice = await players.create("alice", { country: "US" })
    const bob = await players.create("bob", { country: "FR" })
    const game1 = elo(alice.user.rating, bob.user.rating)
    const game2 = elo(game1.winnerNew, game1.loserNew)

    await test.step("Each player sees the other's flag in the lobby", async () => {
      await openLobbies(alice, bob)
      await expect(alice.lobby.userRow(bob.name)).toContainText(FLAG.FR)
      await expect(bob.lobby.userRow(alice.name)).toContainText(FLAG.US)
    })

    await test.step("Game 1: Alice beats Bob", async () => {
      await startGameByInvite(alice, bob)
      await playScriptedGame(api, alice, bob)
      await alice.end.expectOutcome({ result: "win", ratingChange: game1.winner })
      await bob.end.expectOutcome({ result: "lose", ratingChange: game1.loser })
      await returnToLobby(alice, bob)
    })

    await test.step("Alice has collected a French passport; Bob has none", async () => {
      await alice.lobby.openProfile()
      await alice.profile.openPassports()
      await alice.profile.expectPassports(1, ["FR"])
      await alice.profile.closePassports()
      await alice.profile.back()

      await bob.lobby.openProfile()
      await bob.profile.openPassports()
      await bob.profile.expectPassports(0)
      await bob.profile.closePassports()
      await bob.profile.back()
    })

    await test.step("Bob changes his country to Germany and Alice sees the new flag", async () => {
      await bob.lobby.openProfile()
      await bob.profile.changeCountry("Germany", "DE")
      await bob.profile.back()
      await expect(bob.lobby.onlineUsersHeading).toBeVisible()
      await expect(alice.lobby.userRow(bob.name)).toContainText(FLAG.DE)
    })

    await test.step("Game 2: Alice beats Bob again; the higher-rated winner gains less", async () => {
      await startGameByInvite(alice, bob)
      await playScriptedGame(api, alice, bob)
      await alice.end.expectOutcome({ result: "win", ratingChange: game2.winner })
      await bob.end.expectOutcome({ result: "lose", ratingChange: game2.loser })
      await returnToLobby(alice, bob)
    })

    await test.step("Alice now holds French and German passports", async () => {
      await alice.lobby.openProfile()
      await alice.profile.openPassports()
      await alice.profile.expectPassports(2, ["FR", "DE"])
    })
  })
})
