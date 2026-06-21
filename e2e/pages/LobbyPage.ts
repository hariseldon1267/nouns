import { Page } from "@playwright/test"

// Locators for the Expo web lobby (mobile/src/app/index.tsx). React Native Web
// renders `testID` as `data-testid`, which getByTestId targets.
export class LobbyPage {
  constructor(private page: Page) {}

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

  get findMatchButton() {
    return this.page.getByTestId("find-match")
  }

  get cancelFindMatchButton() {
    return this.page.getByTestId("cancel-find-match")
  }

  get logoutButton() {
    return this.page.getByTestId("logout")
  }

  // Opens the profile screen (country / passports / admin live there now).
  openProfile() {
    return this.playerStats.click()
  }
}
