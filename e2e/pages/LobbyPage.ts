import { Page } from "@playwright/test"

export class LobbyPage {
  constructor(private page: Page) {}

  get onlineUsersHeading() {
    return this.page.getByRole("heading", { name: "Online Users" })
  }

  userRow(name: string) {
    return this.page.locator("li", { hasText: name })
  }

  inviteButton(name: string) {
    return this.userRow(name).getByRole("button", { name: "Invite" })
  }

  acceptButton(name: string) {
    return this.userRow(name).getByRole("button", { name: "Accept" })
  }
}
