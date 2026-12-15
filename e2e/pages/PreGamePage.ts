import { expect, Page } from "@playwright/test"

import { signed } from "../support/elo"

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

  // One of the "Potential Rating Changes" numbers.
  ratingChange(outcome: "win" | "draw" | "lose") {
    return this.page.getByTestId(`rating-change-${outcome}`)
  }

  async ready() {
    await this.readyButton.click()
  }

  async expectVisible() {
    await expect(this.readyButton).toBeVisible()
  }

  async expectRatingChanges(changes: { win: number; draw: number; lose: number }) {
    await expect(this.ratingChange("win")).toHaveText(signed(changes.win))
    await expect(this.ratingChange("draw")).toHaveText(signed(changes.draw))
    await expect(this.ratingChange("lose")).toHaveText(signed(changes.lose))
  }
}
