import { expect, Page } from "@playwright/test"

import { signed } from "../support/elo"

const RESULT_TEXT = { win: "You Win!", lose: "You Lose!", draw: "Draw!" } as const

export class GameEndPage {
  constructor(private page: Page) {}

  get resultText() {
    return this.page.getByText(/You Win!|You Lose!|Draw!/i)
  }

  get ratingChange() {
    return this.page.getByTestId("rating-change")
  }

  get lobbyButton() {
    return this.page.getByTestId("end-lobby")
  }

  // "Rematch", "Waiting…" (offered) or "Accept rematch" (the opponent offered);
  // gone once the opponent has left.
  get rematchButton() {
    return this.page.getByTestId("end-rematch")
  }

  get rematchStatus() {
    return this.page.getByTestId("rematch-status")
  }

  async expectOutcome(outcome: { result: keyof typeof RESULT_TEXT; ratingChange: number; reason?: string }) {
    await expect(this.resultText).toHaveText(RESULT_TEXT[outcome.result])
    await expect(this.ratingChange).toHaveText(signed(outcome.ratingChange))
    if (outcome.reason) await expect(this.page.getByText(outcome.reason)).toBeVisible()
  }

  async expectResult(result: keyof typeof RESULT_TEXT) {
    await expect(this.resultText).toHaveText(RESULT_TEXT[result])
  }

  // Asks for a rematch, or accepts the opponent's.
  async rematch() {
    await this.rematchButton.click()
  }

  async backToLobby() {
    await this.lobbyButton.click()
  }
}
