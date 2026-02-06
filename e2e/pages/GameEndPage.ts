import { Page } from "@playwright/test"

export class GameEndPage {
  constructor(private page: Page) {}

  get resultText() {
    return this.page.getByText(/You Win!|You Lose!|Draw!/i)
  }

  get lobbyButton() {
    return this.page.getByRole("button", { name: "Lobby" })
  }
}
