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
