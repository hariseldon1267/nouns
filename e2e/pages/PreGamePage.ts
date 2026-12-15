import { expect, Page } from "@playwright/test"

export class PreGamePage {
  constructor(private page: Page) {}

  get readyButton() {
    return this.page.getByTestId("ready-btn")
  }

  // "Opponent is ready!" / "Waiting for opponent…"
  get opponentStatus() {
    return this.page.getByTestId("opponent-status")
  }

  get backToLobbyButton() {
    return this.page.getByTestId("back-to-lobby")
  }

  async ready() {
    await this.readyButton.click()
  }

  async expectVisible() {
    await expect(this.readyButton).toBeVisible()
  }
}
