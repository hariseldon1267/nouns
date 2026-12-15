import { expect, test } from "../support/test"

test.describe("Admin access", () => {
  test("A regular player sees no admin entry and is turned away from /admin", async ({ players }) => {
    const alice = await players.create("alice")

    await test.step("Alice's profile has no admin button", async () => {
      await alice.lobby.open()
      await alice.lobby.openProfile()
      await expect(alice.profile.backButton).toBeVisible()
      await expect(alice.profile.adminButton).toBeHidden()
    })

    await test.step("Opening /admin directly sends her back to the lobby", async () => {
      await alice.admin.open()
      await expect(alice.lobby.onlineUsersHeading).toBeVisible()
      await expect(alice.admin.title).toBeHidden()
    })
  })

  test("An admin reaches the dashboard from the profile", async ({ players }) => {
    const admin = await players.create("admin", { admin: true })

    await test.step("The admin opens their profile and taps Admin", async () => {
      await admin.lobby.open()
      await admin.lobby.openProfile()
      await admin.profile.adminButton.click()
    })

    await test.step("The admin dashboard is shown", async () => {
      await admin.admin.expectVisible()
    })
  })
})
