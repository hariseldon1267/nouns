import { Page } from "@playwright/test"

export class PreGamePage {
  constructor(private page: Page) {}

  get readyButton() {
    return this.page.getByRole("button", { name: "Ready" })
  }

  get backToLobbyButton() {
    return this.page.getByRole("button", { name: "Back to Lobby" })
  }
}
