import { Page } from "@playwright/test"

export class GamePage {
  constructor(private page: Page) {}

  get grid() {
    return this.page.locator("#game-grid")
  }

  cell(row: number, col: number) {
    return this.page.locator(`[data-cell="${row}-${col}"]`)
  }

  get currentWordButton() {
    return this.page.locator(".current-word")
  }

  get submitButton() {
    return this.page.getByRole("button", { name: "V" })
  }

  get debugFillGridButton() {
    return this.page.getByRole("button", { name: "[DEBUG] Fill Grid" })
  }

  get quitGameButton() {
    return this.page.getByRole("button", { name: "Quit Game" })
  }

  get confirmQuitButton() {
    return this.page.getByRole("button", { name: "Quit" }).last()
  }

  // Submitted-words columns (player1 = inviter/first mover, player2 = opponent)
  get player1Words() {
    return this.page.getByTestId("words-player1")
  }

  get player2Words() {
    return this.page.getByTestId("words-player2")
  }

  // Missed-turn "---" markers within a given player's column
  missedTurns(column: "player1" | "player2") {
    return this.page.getByTestId(`words-${column}`).getByTestId("missed-turn")
  }
}
