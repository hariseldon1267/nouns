import { expect, Page } from "@playwright/test"

// Lobby (mobile/src/app/index.tsx). React Native Web renders `testID` as
// `data-testid`, which getByTestId targets.
export class LobbyPage {
  constructor(private page: Page) {}

  // ---- locators ----
  get onlineUsersHeading() {
    return this.page.getByTestId("online-users-heading")
  }

  userRow(name: string) {
    return this.page.getByTestId(`user-row-${name}`)
  }

  inviteButton(name: string) {
    return this.userRow(name).getByTestId("invite-btn")
  }

  acceptButton(name: string) {
    return this.userRow(name).getByTestId("accept-btn")
  }

  cancelInviteButton(name: string) {
    return this.userRow(name).getByTestId("cancel-btn")
  }

  get playerName() {
    return this.page.getByTestId("player-name")
  }

  // "You're playing as a guest. Sign up to save your progress →"
  get guestBanner() {
    return this.page.getByTestId("guest-banner")
  }

  get connectionStatus() {
    return this.page.getByTestId("connection-status")
  }

  get playerStats() {
    return this.page.getByTestId("player-stats")
  }

  get rating() {
    return this.page.getByTestId("stat-rating")
  }

  get wins() {
    return this.page.getByTestId("stat-wins")
  }

  get losses() {
    return this.page.getByTestId("stat-losses")
  }

  get draws() {
    return this.page.getByTestId("stat-draws")
  }

  get findMatchButton() {
    return this.page.getByTestId("find-match")
  }

  get cancelFindMatchButton() {
    return this.page.getByTestId("cancel-find-match")
  }

  get logoutButton() {
    return this.page.getByTestId("logout")
  }

  // ---- actions ----
  // The lobby is usable once its socket is connected (invites, matchmaking and
  // the online list all go over it).
  async open() {
    await this.page.goto("/")
    await expect(this.onlineUsersHeading).toBeVisible()
    await expect(this.connectionStatus).toHaveText("Connected")
  }

  async invite(name: string) {
    await this.inviteButton(name).click()
    await expect(this.cancelInviteButton(name)).toBeVisible()
  }

  // Presses the Invite button on `name`'s row and keeps it held; the returned
  // function lifts the pointer. For checking what happens mid-press.
  async holdInvite(name: string): Promise<() => Promise<void>> {
    const button = this.inviteButton(name)
    // The list can move between finding the button and pressing it, so check
    // what the pointer actually went down on; if it missed, slide off before
    // letting go (so nothing is clicked) and try again.
    await expect(async () => {
      await button.scrollIntoViewIfNeeded()
      const box = await button.boundingBox()
      if (!box) throw new Error(`no Invite button for ${name}`)
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await this.page.mouse.move(point.x, point.y)
      await this.page.mouse.down()
      const onButton = await this.page.evaluate(
        ({ x, y, rowId }) =>
          !!document.elementFromPoint(x, y)?.closest(`[data-testid="${rowId}"] [data-testid="invite-btn"]`),
        { ...point, rowId: `user-row-${name}` }
      )
      if (!onButton) {
        await this.page.mouse.move(0, 0)
        await this.page.mouse.up()
        throw new Error(`the pointer missed ${name}'s Invite button`)
      }
    }).toPass()
    return () => this.page.mouse.up()
  }

  async accept(name: string) {
    await this.acceptButton(name).click()
  }

  async findMatch() {
    await this.findMatchButton.click()
    await expect(this.cancelFindMatchButton).toBeVisible()
  }

  async cancelFindMatch() {
    await this.cancelFindMatchButton.click()
    await expect(this.findMatchButton).toBeVisible()
  }

  // Opens the profile screen (country / passports / admin live there).
  async openProfile() {
    await this.playerStats.click()
  }

  async logout() {
    await this.logoutButton.click()
  }

  // A guest's logout warns first (it ends the guest for good).
  get guestLogoutDialog() {
    return this.page.getByTestId("guest-logout-dialog")
  }

  get guestLogoutConfirmButton() {
    return this.page.getByTestId("guest-logout-confirm")
  }

  get guestLogoutSignUpButton() {
    return this.page.getByTestId("guest-logout-signup")
  }

  get guestLogoutCancelButton() {
    return this.page.getByTestId("guest-logout-cancel")
  }

  // Logs a guest out, through the warning.
  async logoutGuest() {
    await this.logoutButton.click()
    await expect(this.guestLogoutDialog).toBeVisible()
    await this.guestLogoutConfirmButton.click()
  }

  // Opens the guest → registered sign-up screen.
  async openSignUp() {
    await this.guestBanner.click()
  }

  // ---- assertions ----
  async expectStats(stats: { rating?: number; wins?: number; losses?: number; draws?: number }) {
    if (stats.rating !== undefined) await expect(this.rating).toHaveText(String(stats.rating))
    if (stats.wins !== undefined) await expect(this.wins).toHaveText(String(stats.wins))
    if (stats.losses !== undefined) await expect(this.losses).toHaveText(String(stats.losses))
    if (stats.draws !== undefined) await expect(this.draws).toHaveText(String(stats.draws))
  }
}
