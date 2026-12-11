import { Page } from "@playwright/test"

export class PreGamePage {
  constructor(private page: Page) {}

  get readyButton() {
    return this.page.getByTestId("ready-btn")
  }

  get backToLobbyButton() {
    return this.page.getByTestId("back-to-lobby")
  }

  async ready() {
    await this.readyButton.click()
  }
}
